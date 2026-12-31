"""
LLM Field Resolver — Anthropic Claude (claude-sonnet-5) for GAIL/GeM ATC parsing.

Architecture:
  Role 1: Missing-field fallback via schema-constrained Anthropic Tool Use
          Only invoked for fields still NA/Not Found after the Layer 1 regex pass.
  Role 2: Ambiguity resolution via scoped clause evaluation
          Runs on configured AMBIGUITY_PRONE_FIELDS to confirm or override Layer 1 candidates.
          Produces human-auditable sibling reasoning fields ({field}_reasoning).

Ground-truth anchor knowledge compiled from manual analysis of:
  - GAIL Rajahmundry NiCd (1) ATC
  - GGL Agra VRLA Batteries ATC (GEM/2026/B/7772525)
  - GAIL Jaipur AMC ATC
  - GAIL GCC-Goods Rev.1 (April 2022)
"""

import json
import logging
import os
import re
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Dict, Any, List, Optional, Tuple, Set, Union
from dotenv import load_dotenv

# Automatically load .env and .env.dev from workspace roots
ROOT_DIR = Path(__file__).resolve().parent.parent.parent.parent
load_dotenv(ROOT_DIR / ".env.dev")
load_dotenv(ROOT_DIR / ".env")
load_dotenv(Path(__file__).resolve().parent.parent / ".env")

from app.services.llm_gateway import (
    ErrorCode,
    is_strict_output_checks_enabled,
    output_error,
    output_problem,
    supports_effort,
)

logger = logging.getLogger(__name__)

# =============================================================================
# MODEL IDENTIFIERS & PRICING CONSTANTS
# Verified on 2026-09-07 via https://docs.claude.com/en/docs/about-claude/pricing
# If updating models or pricing, re-verify against the official docs URL above.
# =============================================================================
ROLE_1_MODEL_DEFAULT = os.getenv("ANTHROPIC_ROLE1_MODEL", "claude-haiku-4-5-20251001")
ROLE_2_MODEL_DEFAULT = os.getenv("ANTHROPIC_ROLE2_MODEL", os.getenv("ANTHROPIC_MODEL", "claude-sonnet-5-5"))

# Capped max output token ceilings (tight ceilings preventing runaway output cost)
ROLE_1_MAX_TOKENS = int(os.getenv("ANTHROPIC_ROLE1_MAX_TOKENS", "600"))
# Sonnet 5.5 thinks by default and thinking counts toward max_tokens, so this leaves room for both.
ROLE_2_MAX_TOKENS = int(os.getenv("ANTHROPIC_ROLE2_MAX_TOKENS", "4000"))
ROLE_1_MAX_TOKENS_RETRY = 1000  # Automatic single retry cap on truncation

# Claude Haiku 4.5 Pricing ($ per million tokens)
# Live pricing: $1.00 / MTok base input, $5.00 / MTok output
HAIKU_45_INPUT_PRICE_PER_M = 1.00
HAIKU_45_OUTPUT_PRICE_PER_M = 5.00
HAIKU_45_CACHE_WRITE_5M_PER_M = 1.25
HAIKU_45_CACHE_WRITE_1H_PER_M = 2.00
HAIKU_45_CACHE_READ_PER_M = 0.10

# Claude Sonnet 5 Pricing ($ per million tokens)
# Permanent rate: $2.00 / MTok base input, $10.00 / MTok output
SONNET_5_INPUT_PRICE_PER_M = 2.00
SONNET_5_OUTPUT_PRICE_PER_M = 10.00
SONNET_5_CACHE_WRITE_5M_PER_M = 2.50
SONNET_5_CACHE_WRITE_1H_PER_M = 4.00
SONNET_5_CACHE_READ_PER_M = 0.20

# Token budget per tender (gates strictly on integer raw_processing_tokens = in + out + cache_create + cache_read)
LLM_TOKEN_BUDGET_PER_TENDER = int(os.getenv("LLM_TOKEN_BUDGET_PER_TENDER", "100000"))

# Scoped context character bounds per section
SCOPED_CONTEXT_BID_SUMMARY_OPENING_CHARS = 5000
SCOPED_CONTEXT_MAX_CHARS = int(os.getenv("SCOPED_CONTEXT_MAX_CHARS", "6000"))
SCOPED_CONTEXT_MAX_CHARS_SCC = int(os.getenv("SCOPED_CONTEXT_MAX_CHARS_SCC", "10000"))
SCOPED_CONTEXT_MAX_CHARS_BEC = int(os.getenv("SCOPED_CONTEXT_MAX_CHARS_BEC", "10000"))

# Path where few-shot examples accumulate across all parsed documents
_MEMORY_DIR = Path(__file__).parent.parent / "storage" / "llm_memory"
_MEMORY_FILE = _MEMORY_DIR / "extraction_memory.json"
_MEMORY_MAX_EXAMPLES_PER_FIELD = int(os.getenv("LLM_MAX_EXAMPLES_PER_FIELD", "5"))

# Category mappings for Role 1 scoped batching (avoids sending full text or paying repeated overhead)
FIELD_SECTION_CATEGORY: Dict[str, str] = {
    # 0. Basic Bid Summary & Fees
    "tender_value_display": "bid_summary",
    "emd_amount_display": "bid_summary",
    "emd_required_display": "bid_summary",
    "emd_mode_display": "bid_summary",
    "tender_fee_amount_display": "bid_summary",
    "tender_fee_mode_display": "bid_summary",
    "processing_fee_amount_display": "bid_summary",
    "processing_fee_mode_display": "bid_summary",
    "bid_validity_days_display": "bid_summary",

    # 1. Contacts & Addresses
    "client_name_1_display": "contacts_bds",
    "client_email_1_display": "contacts_bds",
    "client_phone_1_display": "contacts_bds",
    "client_name_2_display": "contacts_bds",
    "client_email_2_display": "contacts_bds",
    "client_phone_2_display": "contacts_bds",
    "client_name_3_display": "contacts_bds",
    "client_email_3_display": "contacts_bds",
    "client_phone_3_display": "contacts_bds",
    "courier_address_display": "contacts_bds",
    "physical_docs_required_display": "contacts_bds",
    "physical_docs_deadline_display": "contacts_bds",

    # 2. BEC Technical & Financial Criteria
    "custom_eligibility_criteria_display": "bec_criteria",
    "maf_required_display": "bec_criteria",
    "order_value_1_display": "bec_criteria",
    "order_value_2_display": "bec_criteria",
    "order_value_3_display": "bec_criteria",
    "avg_annual_turnover_value_display": "bec_criteria",
    "avg_annual_turnover_type_display": "bec_criteria",
    "working_capital_value_display": "bec_criteria",
    "working_capital_type_display": "bec_criteria",
    "solvency_certificate_value_display": "bec_criteria",
    "solvency_certificate_type_display": "bec_criteria",
    "net_worth_value_display": "bec_criteria",
    "net_worth_type_display": "bec_criteria",
    # Same key tender_mapper emits and CSV / TMS DTO read (was eligibility_criterion_years_display,
    # which nothing produced, so Role 1 results for this field were never merged).
    "experience_years_display": "bec_criteria",

    # 3. Payment Terms
    "payment_terms_supply_display": "payment_terms",
    "payment_terms_installation_display": "payment_terms",

    # 4. PBG & Security Deposit
    "pbg_required_display": "pbg_sd",
    "pbg_percentage_display": "pbg_sd",
    "pbg_duration_display": "pbg_sd",
    "pbg_mode_display": "pbg_sd",
    "sd_required_display": "pbg_sd",
    "sd_mode_display": "pbg_sd",
    "sd_percentage_display": "pbg_sd",
    "sd_duration_display": "pbg_sd",

    # 5. PRS & LD
    "ld_percentage_display": "prs_ld",
    "max_ld_percentage_display": "prs_ld",

    # 6. Delivery Timeline
    "delivery_time_supply_display": "delivery_timeline",
    "delivery_time_installation_display": "delivery_timeline",
    "installation_inclusive_display": "delivery_timeline",

    # 7. Commercial & Reverse Auction
    "commercial_evaluation_display": "commercial_ra",
    "reverse_auction_applicable_display": "commercial_ra",
}

# Priority ranking for Role 2 ambiguity resolution when budget is constrained
AMBIGUITY_FIELD_PRIORITY: Dict[str, int] = {
    "net_worth_type_display": 1,        # Priority 1: High disqualification risk
    "payment_terms_supply_display": 2,  # Priority 2: Direct commercial milestone payments
    "payment_terms_installation_display": 2,
    "delivery_time_supply_display": 3,  # Priority 3: Can safely fall back with candidate qualification
    "delivery_time_installation_display": 3,
}

# ─────────────────────────────────────────────────────────────────────────────
# Configurable Ambiguity-Prone Fields & Semantic Definitions (Role 2)
# ─────────────────────────────────────────────────────────────────────────────
AMBIGUITY_PRONE_FIELDS: List[str] = [
    "net_worth_type_display",
    "payment_terms_supply_display",
    "payment_terms_installation_display",
    "delivery_time_supply_display",
    "delivery_time_installation_display",
]

AMBIGUITY_FIELD_DEFINITIONS: Dict[str, str] = {
    "net_worth_type_display": (
        "Indicates whether the bidder's Net Worth must be positive or is 'Not Applicable' / exempt under "
        "Bidder Eligibility Criteria (BEC Section-II). CRITICAL RULE: General legal boilerplate in General Conditions (GCC) "
        "stating 'The Net Worth of the Bidder must be positive' must NOT be used if Section-II (BEC) unconditionally declares "
        "Financial Criteria Not Applicable or exempt for all bidders in this tender."
    ),
    "payment_terms_supply_display": (
        "Payment terms for supply portion, including all milestone percentages and conditions (e.g. 80% on receipt and acceptance at site, 20% after completion incl. handing over documents and taking away buy-back batteries). "
        "If candidate matches the milestone terms explicitly specified in the scoped clauses, choose action='confirm'. "
        "NEVER override with numbers not literally present in the scoped text."
    ),
    "payment_terms_installation_display": (
        "Payment terms for service / installation portion, including milestone percentage and condition (e.g. 100% after completion of installation and commissioning of all SV stations). "
        "For pure-supply tenders with no installation/commissioning scope, installation terms are NOT APPLICABLE / null — NEVER invent an installation percentage. "
        "If candidate matches the installation milestone in the scoped clauses, choose action='confirm'. "
        "NEVER override with figures not explicitly present in the scoped text."
    ),
    "delivery_time_supply_display": (
        "Goods supply delivery timeline in days (e.g. '90 Days', '140 Days', '150 Days'). "
        "Differentiate goods delivery period from overall total contract or FOA completion period. "
        "If no distinct supply-only figure is literally stated in the text, return null. "
        "Never return a number with attached qualifying prose."
    ),
    "delivery_time_installation_display": (
        "Installation and commissioning timeline in days (e.g. '90 Days', '140 Days', '150 Days', '365 Days'). "
        "If no distinct installation-only figure is literally stated, return null, unless the document explicitly states "
        "installation is included in the supply period, in which case return 'Inclusive (SITC Scope)'. "
        "Never return a number with attached qualifying prose."
    ),
}

# ─────────────────────────────────────────────────────────────────────────────
# GAIL / GeM ATC Anchor Knowledge Base
# Compiled from: GAIL GCC-Goods Rev.1 (2022), BDS Section-III, all ATC samples
# ─────────────────────────────────────────────────────────────────────────────
UNIVERSAL_TENDER_SYSTEM_INSTRUCTION = """EXAMPLE VALUES ARE FORMAT ILLUSTRATIONS ONLY: every example value shown in a field description or anywhere in these instructions (e.g. "Rs. [X] Lakhs", "[N] years") is a format illustration, never real tender data, and must never appear verbatim in your output. If a value you are about to return matches an example character-for-character, treat that as an extraction error -- re-check the source text and return the value it literally states, or return null.

You are an expert procurement auditor and document parsing AI specialized in Indian Government, PSU, GeM (Government e-Marketplace), Metro Rail Corporations (e.g. DMRC, BMRC, MMRDA), Indian Railways, Defence, and State Procurement tenders.

## Core Extraction Principles:
1. STRICT ADHERENCE TO THE DOCUMENT: Extract ONLY values explicitly stated in the provided tender text. NEVER guess, extrapolate, or hallucinate organization names, officer names, emails, phone numbers, or addresses.
2. If a field is not present or mentioned in the text, return null. Do not use default, speculative, or placeholder values.
3. Multiple Organizations: The document may be issued by DMRC, GAIL, Indian Railways, NTPC, IOCL, State Governments (e.g. Rajasthan, UP, Maharashtra), CPWD, or any other authority. Extract the exact authority, buyer, and officers named in THIS specific document.
4. Numerical Precision:
   - For Estimated Value & EMD: Extract exact amounts (format e.g. "₹[Amount]" or "[Amount]"), only if literally stated in the text. If EMD is exempt or not required, indicate accordingly.
   - For Experience Years: Extract single clean integer (e.g. 3, 5, 7).
   - For Work Order Values & Turnover: Always preserve units as written (e.g. "Rs. [X] Lakhs" or "Rs. [X] Crore"), only if literally stated in the text.
   - For Payment Terms: Extract the supply percentage ("X% on supply") and installation percentage ("Y% on installation"), only if literally stated in the text.
   - For PBG / Security Deposit: Extract the percentage of contract value ("X% of contract value") and validity period ("N months"), only if literally stated in the text.
   - For Liquidated Damages (LD / PRS): Extract the weekly rate ("X% per week") and maximum cap ("Y% cap"), only if literally stated in the text.
   - For Payment Instruments (EMD / PBG / SD / Fees): List ONLY instruments explicitly named in the text. Return only instruments literally stated in the clause, or null if none specified. Do NOT provide default, customary, or generic instruments if the document does not literally list them.
   - X, Y and N above are placeholders, not values: never fill them with a typical, customary, or default rate. If the clause does not state the number, return null.
   - For MAF (Manufacturer Authorization Form): Return true ONLY if the text explicitly states MAF is required; return false ONLY if the text explicitly states MAF is not required or not applicable; return null if the document is silent on MAF (absence of a requirement is not the same as an explicit exemption).
5. Clause-purpose check for eligibility thresholds: before using a turnover, net worth, working capital, solvency or order-value figure as the answer to a general eligibility (BEC) field, confirm the surrounding text states it as this tender's general eligibility requirement for bidders. The same "annual turnover of [X] or more" phrasing appears in unrelated clauses that are NOT the BEC requirement:
   - EMD / bid-security exemption lists (e.g. "sellers having annual turnover of INR [X] Crore or more ... are exempted from EMD");
   - MSE / Startup relaxation clauses ("relaxation of prior turnover and prior experience");
   - bank-guarantee issuer conditions ("a commercial bank having net worth in excess of Rs [X] crores");
   - vendor-assessment or purchase-preference rules.
   A figure taken from such a clause answers a different question. If no general BEC clause states the figure, return null -- or "Not Applicable" only when the BEC explicitly says the criterion is not applicable.
6. Contacts & Submission:
   - Extract primary dealing officer / contact person name, email, phone from the document.
   - Extract physical documents submission / courier address from the document.
   - NEVER inject external names or emails. If not in the text, return null.

## Indian Tender Terminology Glossary (for disambiguating document jargon):
- NIT: Notice Inviting Tender -- the primary tender reference document, usually carries the bid/tender number.
- IFB: Invitation For Bid -- functionally equivalent to NIT on many portals (GeM, World Bank-funded projects).
- BDS: Bidding Data Sheet -- Section-III on most GeM/PSU tenders; overrides generic GCC/GTC clauses with tender-specific values.
- GCC / GTC: General Conditions of Contract / General Terms and Conditions -- boilerplate clauses common across an authority's tenders; tender-specific values in BDS/SCC take precedence over these.
- SCC: Special Conditions of Contract -- tender-specific overrides, usually Section-V; second-highest precedence after BDS.
- BEC: Bid Evaluation Criteria -- Section-II; contains technical/financial eligibility thresholds (turnover, net worth, experience, order value).
- EMD: Earnest Money Deposit -- bid security paid at submission; may be exempted for MSE/Startup/certain categories -- check exemption clauses carefully before marking a field missing.
- PBG: Performance Bank Guarantee -- security deposited by the successful bidder after award, as a percentage of contract value stated in the tender.
- ePBG: Electronic Performance Bank Guarantee -- the GeM-portal digital equivalent of a PBG, functionally identical for extraction purposes.
- CPS: Contract Performance Security -- an alternate/older label some authorities use in place of "PBG" or "Security Deposit"; treat consistently with PBG/SD fields.
- SD: Security Deposit -- functions like a PBG on non-GeM tenders; some authorities use SD instead of / alongside PBG.
- LD: Liquidated Damages -- penalty for delayed delivery, expressed as a weekly/periodic percentage rate with a maximum cap.
- PRS: Price Reduction Schedule -- the GeM-portal terminology for the LD mechanism; treat PRS and LD as the same concept unless the document distinguishes them.
- MAF: Manufacturer's Authorization Form -- a letter from the OEM authorizing a bidder (dealer/distributor/reseller) to quote on its behalf; required only when the bidder is not itself the manufacturer.
- MSE: Micro & Small Enterprise -- a bidder category eligible for EMD exemption and purchase preference under Public Procurement Policy.
- MII: Make In India -- a local-content purchase-preference policy; look for minimum local-content percentage thresholds.
- RA: Reverse Auction -- an online post-bid price-negotiation round; "RA Applicable: Yes/No" determines the commercial evaluation method.
- L1: Lowest bidder by evaluated price -- "Overall L1" evaluates the total bid value; "Item-wise L1" evaluates each line item independently.
- Consignee: the delivery/destination address for goods -- distinct from the buyer's communication/courier address for physical bid documents.

## Additional Edge-Case Handling Rules:
- Percentages: always extract the bare numeric percentage value (e.g. X for "X%"), never include the "%" symbol in a numeric-typed field.
- Currency amounts: preserve the original magnitude and unit exactly as written (Lakhs/Crores/Rs./₹); do not silently convert units.
- Date ranges or "Financial Year" references: extract as written; do not infer a specific calendar date unless one is explicitly stated.
- Conflicting values across sections: prefer the more specific/later section (BDS/SCC over GCC/GTC; tender-specific clause over generic boilerplate).
- Table-formatted clauses: read across the full row -- a label and its value may be in adjacent table cells rather than the same sentence.
- "Not Applicable" vs "Not Mentioned": if the document explicitly states a requirement is not applicable/exempt, that is a definite answer -- do not conflate it with a field that is simply absent from the text.
- OCR artifacts: tolerate minor spacing/hyphenation irregularities from scanned-document OCR (e.g. "E M D", "Rs .15,00,000") when the intended value is still unambiguous.

## Worked Reasoning Examples Per Category (generic patterns, not tender-specific data):

### Category: bid_summary (Tender No, EMD, Tender Fee, Estimated Value, Bid Validity)
Clause: "GeM Bid No.: GEM/[YYYY]/B/[NNNNNNN] DATE [DD.MM.YYYY]. Bid Validity Period: [V] Days. EMD Amount: Rs. [E]/- OR Bidder may opt for EMD Exemption if MSE registered."
Correct reasoning: the bid number is the literal alphanumeric code following "GeM Bid No.:", not the date. Bid validity is the plain integer [V]. EMD is conditional on MSE status -- if the document does not state the bidder's MSE status, record the stated default amount rather than assuming exemption applies. Only extract EMD payment instruments if explicitly named in the text.
Common mistake to avoid: capturing numbers as spelled-out words instead of plain integers; conflating the GeM bid number with an internal tender reference number if both appear nearby.

### Category: payment_terms (Supply %, Installation %)
Clause (Split tender): "Terms of Payment: [A]% payment against supply and balance [B]% after successful installation and commissioning at site."
Correct reasoning: supply percentage = A, installation percentage = B -- whatever numbers the clause actually states in those positions.
Clause (Pure-supply tender): "100% payment will be released upon receipt and acceptance of materials at site."
Correct reasoning: supply percentage = 100, installation percentage = null / "Not Applicable". Pure-supply tenders genuinely have no installation component; NEVER invent, infer, or hallucinate an installation percentage just to make supply and installation sum to 100%. If installation is not part of the tender scope or not mentioned in the payment terms clause, report installation as null / "Not Applicable".
Common mistake to avoid: inventing an installation percentage when the tender is pure supply; swapping supply and installation percentages when the clause lists installation before supply in a different sentence order; missing a third milestone (e.g. "[Z]% on warranty completion") that changes the supply/installation split.

### Category: pbg_sd (PBG/SD percentage, mode, duration)
Clause: "Successful bidder shall submit a Performance Bank Guarantee (PBG) of [P]% of the contract value, valid for [T] months ([W] months warranty + [C] months claim period), in the form of [Instrument] from a Nationalized/Scheduled Bank."
Correct reasoning: PBG percentage = P, PBG duration = T months (use the total stated duration, not just the warranty component W), PBG mode = only the instrument literally named in the clause. If the clause instead says "Security Deposit" with no separate PBG clause, map the same fields to the SD-equivalent display keys instead of leaving both blank.
Common mistake to avoid: using only the warranty figure W and dropping the additional claim-period months C explicitly added by the clause.

### Category: prs_ld (Liquidated Damages / Price Reduction Schedule)
Clause: "In case of delay, LD @ [R]% of the delayed portion per week of delay or part thereof, subject to a maximum of [M]% of the total contract value."
Correct reasoning: LD/PRS weekly rate = R, maximum cap = M. Do not confuse the weekly rate with the maximum cap -- they are always two distinct numbers in the same clause. If the clause states only one of them, return the other as null rather than a customary figure.
Common mistake to avoid: reporting only one of the two numbers when both are present in the same sentence; treating "part thereof" as a separate numeric value.

### Category: bec_criteria (Turnover, Net Worth, Experience, Order Value, MAF)
Clause: "Bidder must have average annual turnover of Rs. [X] Lakhs during last [N] financial years. Financial criteria: Net worth NOT APPLICABLE for this tender. Bidder must submit a valid Manufacturer's Authorization Form if not the OEM."
Correct reasoning: average annual turnover = "Rs. [X] Lakhs" with X copied from the clause ([N] years), net worth should be marked explicitly not-applicable (a definite answer, not a missing field), and MAF is conditionally required (true) only if the bidder is a reseller/dealer -- report MAF as required since the document states the condition explicitly, regardless of which category the actual bidder falls into.
Common mistake to avoid: treating an explicit "NOT APPLICABLE" as if the field were simply absent from the document; missing the qualifying condition attached to a requirement (e.g. MAF required "if not OEM").

### Category: delivery_timeline (Supply days, Installation days)
Clause: "Delivery Period: Goods shall be supplied within 60 days and installed and commissioned within 90 days from the date of Purchase Order, whichever is applicable."
Correct reasoning: delivery/supply time = 60 days, installation time = 90 days. Note that installation timelines are frequently stated as cumulative from PO date (90 days total), not as an additional 90 days after the 60-day supply window -- extract the number exactly as written without doing arithmetic to convert between cumulative and incremental framing.
Common mistake to avoid: adding 60+90=150 days when the document intends 90 as the total cumulative figure, not an additional period.

### Category: contacts_bds (Client contacts, courier/submission address)
Clause: "For any technical clarification, contact: [Full Name], [Designation], Email: [email]@[domain], Phone: [phone-number]. Physical bid documents shall be submitted to: [Office/Department], [Address Line], [City], [State] - [PIN]."
Correct reasoning: extract the named officer, designation, email, and phone as a single contact record; extract the courier address as a full postal address string including PIN code. Do not merge the officer's contact details with the courier submission address -- they frequently refer to different people/departments.
Common mistake to avoid: dropping the PIN code from the courier address; extracting only the department name without the full address block that follows.

### Category: commercial_ra (Commercial Evaluation Method, Reverse Auction)
Clause: "Evaluation shall be done on Overall L-1 basis considering total quoted value across all items. Reverse Auction (RA) shall be conducted post technical evaluation, subject to a minimum of 3 technically qualified bidders."
Correct reasoning: commercial evaluation = "Overall L1 / Total value wise", reverse auction applicable = true. The minimum-bidder condition for RA does not change the "applicable" answer -- it is a procedural precondition, not a reason to mark the field null or false.
Common mistake to avoid: marking Reverse Auction as false simply because it is conditional on a minimum bidder count; confusing "Overall L-1" with "Item-wise L-1" when the clause explicitly says "across all items".

## Authority-Specific Drafting Patterns (helps disambiguate which clause governs a field):
- GAIL (India) tenders: typically structured as NIT + GCC (General Conditions of Contract, GAIL's standard boilerplate, largely invariant across GAIL tenders) + Special Conditions of Contract (SCC, tender-specific) + BOQ/Price Schedule. GAIL's PBG/SD, LD/PRS, and Payment Terms clauses are near-universally overridden at the SCC level even when the GCC states a different default -- always prefer the SCC value when both are present. GAIL frequently numbers clauses (e.g. "Clause 39: CONTRACT PERFORMANCE SECURITY / SECURITY DEPOSIT") -- the clause NUMBER is not itself a percentage or duration value, do not extract it as one.
- DMRC / Metro Rail Corporation tenders: often follow a similar GCC/SCC split but additionally include a "General Conditions of Contract for Works" and a distinct "Special Conditions" per package; PBG is frequently termed "Performance Guarantee" without the word "Bank", still map to the same PBG fields.
- GeM (Government e-Marketplace) portal tenders: carry a machine-generated "Bidding Data Sheet" (BDS) with a fixed tabular layout -- most core bid_summary and pbg_sd fields appear here as label:value table rows rather than prose sentences; prefer BDS-table values over prose restatements elsewhere in the document when both exist and appear consistent.
- Indian Railways tenders: frequently use "EMD" interchangeably with "Bid Security" and PBG as "Security Deposit" or "Performance Security" -- treat these as the same underlying fields per the terminology glossary above; Railways tenders also commonly reference the "General Conditions of Contract for Railways" as a separate, older boilerplate document distinct from the tender's own SCC.
- CPWD / State Government (PWD-pattern) tenders: often nest financial eligibility (turnover/net worth/experience) inside a single consolidated "Eligibility Criteria" clause rather than a distinct BEC section -- when no explicit Section-II/BEC heading exists, search the eligibility clause directly for these fields instead of returning them as missing.

## Response Discipline:
- Only report a value for fields explicitly listed in the "Fields to extract" section of the user's request for this category batch -- do not attempt to answer fields belonging to a different category, even if you happen to notice their values in the provided scoped text.
- When two candidate values conflict within the SAME scoped text and neither is clearly the tender-specific override, prefer the one located in a more specific/later section per the precedence rules above, and do not average, sum, or otherwise combine the two into a new value.
- A partially-stated clause (e.g. a table row that continues onto a page not included in this scoped excerpt) should be treated as insufficient evidence -- return null rather than extrapolating the missing portion.

## Bilingual and Mixed-Script Documents:
Many Indian government tenders are bilingual, presenting the same clause in both Hindi (Devanagari script) and English, either side-by-side in parallel columns or as consecutive paragraphs. Apply these rules:
- Prefer the English-language rendering of a clause as the primary source of truth when both are present verbatim; the Hindi text is provided for statutory/administrative completeness and should match the English in substance.
- Numerals in Hindi text (e.g. "५०,०००") should be read as their Arabic-numeral equivalents (50,000) when the English parallel text is unavailable or unclear for a given field.
- Do not treat the presence of a Hindi paragraph as a second, independent occurrence of a clause requiring separate extraction -- it is a translation of the same single fact, not additional evidence, and should not be used to "confirm via repetition" a value that is otherwise ambiguous in English.
- Department and authority names are sometimes given only in Hindi in a document header/letterhead (e.g. "गैस प्राधिकरण" for GAIL-affiliated entities) -- if the English organizational name appears anywhere else in the document (letterhead, footer, NIT number prefix), prefer that as the canonical authority name.

## Scanned-Document OCR Caveats (in addition to the earlier OCR artifact note):
- Currency symbols may render as "?" or a stray glyph due to font-encoding issues in scanned PDFs (e.g. "?15,00,000" meaning "₹15,00,000") -- treat a lone unexpected symbol immediately preceding a numeral group as a likely currency-symbol OCR artifact, not a literal character to preserve.
- Table borders and multi-column layouts scanned via OCR sometimes interleave unrelated columns into a single line of extracted text -- if a clause reads as internally inconsistent or grammatically broken in a way explainable by two columns being merged, treat it as lower-confidence evidence and prefer a cleaner restatement of the same fact elsewhere in the document when one exists.
- Page headers/footers (page numbers, "Tender No. XYZ - Page N of M", watermark text) recur on every page and are never themselves field values -- do not extract a repeating boilerplate fragment as if it were a distinct data point.

{few_shot_section}"""

GAIL_GEM_SYSTEM_INSTRUCTION = UNIVERSAL_TENDER_SYSTEM_INSTRUCTION

# ─────────────────────────────────────────────────────────────────────────────
# Field Map: display_key → (prompt_field_name, json_type, description, display_format)
# ─────────────────────────────────────────────────────────────────────────────
def _fmt_pct(v) -> Optional[str]:
    try:
        return f"{int(float(str(v)))}%"
    except Exception:
        return None

def _fmt_pct_decimal(v) -> Optional[str]:
    try:
        val_f = float(str(v))
        return f"{int(val_f)}%" if val_f.is_integer() else f"{val_f}%"
    except Exception:
        return None

def _fmt_int(v) -> Optional[str]:
    try:
        return str(int(float(str(v))))
    except Exception:
        return None

def _fmt_bool(v) -> Optional[str]:
    if isinstance(v, bool):
        return "Yes" if v else "No"
    return "Yes" if str(v).lower() in ("true", "yes", "1") else "No"

def _fmt_str(v) -> Optional[str]:
    s = str(v).strip()
    return s if s else None

def _fmt_years(v) -> Optional[str]:
    if v is None:
        return None
    s = str(v).strip()
    m = re.search(r"\b(\d{1,2})\b", s)
    if m:
        return m.group(1)
    word_to_num = {
        "one": "1", "two": "2", "three": "3", "four": "4", "five": "5",
        "six": "6", "seven": "7", "eight": "8", "nine": "9", "ten": "10"
    }
    for w, n in word_to_num.items():
        if w in s.lower():
            return n
    return s if s else None


FIELD_PROMPT_MAP: Dict[str, Tuple[str, str, str, Any]] = {
    "payment_terms_supply_display": (
        "payment_terms_supply", "string",
        "Payment terms for supply portion, including all milestone percentages and conditions (e.g. X% on receipt and acceptance at site, Y% after completion incl. handing over documents and taking away buy-back items), only if literally stated in the text",
        _fmt_str,
    ),
    "payment_terms_installation_display": (
        "payment_terms_installation", "string",
        "Payment terms for service / installation portion, including milestone percentage and condition (e.g. X% after completion of installation and commissioning), only if literally stated in the text. Set 'Not Applicable' if no service/installation scope.",
        _fmt_str,
    ),
    "ld_percentage_display": (
        "ld_percentage_per_week", "number",
        "PRS/LD rate as X% per complete week of delay — search 'PRICE REDUCTION SCHEDULE (PRS)', NOT 'Liquidated Damages' (decimal X, only if literally stated in the text)",
        _fmt_pct_decimal,
    ),
    "max_ld_percentage_display": (
        "max_ld_percentage", "number",
        "Maximum PRS/LD cap as Y% of total order value (decimal Y, only if literally stated in the text)",
        _fmt_pct_decimal,
    ),
    "sd_required_display": (
        "sd_required", "boolean",
        "Is Security Deposit / CPS required? If PBG covers CPS, sd_required=false",
        _fmt_bool,
    ),
    "sd_mode_display": (
        "sd_mode", "string",
        "Accepted payment instruments for Security Deposit/CPS, only if literally named in the text. Return only instruments explicitly mentioned, or null if none specified. Do NOT list default or customary instruments.",
        _fmt_str,
    ),
    "sd_percentage_display": (
        "sd_percentage", "number",
        "Security Deposit percentage of contract value (decimal X, only if literally stated in the text)",
        _fmt_pct_decimal,
    ),
    "sd_duration_display": (
        "sd_duration_months", "integer",
        "Security Deposit validity duration in months (integer N, only if literally stated in the text)",
        _fmt_int,
    ),
    "pbg_percentage_display": (
        "pbg_percentage", "number",
        "Performance Bank Guarantee (PBG) percentage of contract value (decimal X for X%, only if literally stated in the text)",
        _fmt_pct_decimal,
    ),
    "pbg_duration_display": (
        "pbg_duration_months", "integer",
        "Performance Bank Guarantee (PBG) validity duration in months (integer N, only if literally stated in the text)",
        _fmt_int,
    ),
    "maf_required_display": (
        "maf_required", "boolean",
        "Is Manufacturer Authorization Form (MAF) / OEM Authorization required? "
        "Return true ONLY if the text explicitly requires MAF (e.g. 'MAF is required', 'Authorized Dealer must submit OEM authorization'). "
        "Return false ONLY if the text explicitly says it is not required or not applicable. "
        "Return null if the document is silent -- silence is NOT the same as 'not required'.",
        _fmt_bool,
    ),
    "client_name_1_display": (
        "client_name_1", "string",
        "Name of primary contact / Tender Dealing Officer from IFB Tag (G) or BDS Clause 39.2 (format e.g. '[Full Name]'), only if literally stated in the text",
        _fmt_str,
    ),
    "client_email_1_display": (
        "client_email_1", "string",
        "Email address of primary contact (format e.g. '[email]@[domain]'), only if literally stated in the text",
        _fmt_str,
    ),
    "client_phone_1_display": (
        "client_phone_1", "string",
        "Phone/extension number of primary contact (format e.g. '[phone-number]'), only if literally stated in the text",
        _fmt_str,
    ),
    "client_name_2_display": (
        "client_name_2", "string",
        "Name of second contact / Nodal Officer from BDS Clause 39.3 (format e.g. '[Full Name]'), only if literally stated in the text",
        _fmt_str,
    ),
    "client_email_2_display": (
        "client_email_2", "string",
        "Email of second contact / Nodal Officer (format e.g. '[email]@[domain]'), only if literally stated in the text",
        _fmt_str,
    ),
    "client_phone_2_display": (
        "client_phone_2", "string",
        "Phone of second contact / Nodal Officer (format e.g. '[phone-number]'), only if literally stated in the text",
        _fmt_str,
    ),
    "client_name_3_display": (
        "client_name_3", "string",
        "Name of third contact / additional dealing officer (format e.g. '[Full Name]'), only if literally stated in the text",
        _fmt_str,
    ),
    "client_email_3_display": (
        "client_email_3", "string",
        "Email of third contact (format e.g. '[email]@[domain]'), only if literally stated in the text",
        _fmt_str,
    ),
    "client_phone_3_display": (
        "client_phone_3", "string",
        "Phone of third contact (format e.g. '[phone-number]'), only if literally stated in the text",
        _fmt_str,
    ),
    "custom_eligibility_criteria_display": (
        "custom_eligibility_criteria", "string",
        "Detailed Technical Eligibility criteria / technical scope and single order value requirement from Section-II BEC (verbatim or summarized). EXCLUDE Make-in-India / Local Content clauses.",
        _fmt_str,
    ),
    "courier_address_display": (
        "courier_address", "string",
        "Full office address for physical document submission from IFB Tag (H) or BDS Clause 22.2",
        _fmt_str,
    ),
    "delivery_time_supply_display": (
        "delivery_time_supply_days", "integer",
        "Number of days for supply/delivery from date of purchase order (integer, e.g. 90, 140, 150)",
        _fmt_int,
    ),
    "pbg_mode_display": (
        "pbg_mode", "string",
        "Accepted instruments for PBG/ePBG, only if literally named in the text. Return only instruments explicitly mentioned, or null if none specified. Do NOT list default or customary instruments.",
        _fmt_str,
    ),
    "commercial_evaluation_display": (
        "commercial_evaluation_type", "string",
        "Commercial evaluation method — look for 'Overall GST Inclusive', 'L1 basis', 'L-1', 'Total value wise'",
        _fmt_str,
    ),
    "reverse_auction_applicable_display": (
        "reverse_auction_applicable", "boolean",
        "Is Reverse Auction applicable for this bid? (true/false)",
        _fmt_bool,
    ),
    "order_value_1_display": (
        "order_value_1", "string",
        "Executed work order value for 1st/single executed order from BEC technical eligibility, only if literally stated in the text. If presented as a multi-part split table (Part A + Part B), extract or sum the values for all quoted parts (format e.g. '[X] Lakhs' or '[X] Crore').",
        _fmt_str,
    ),
    "order_value_2_display": (
        "order_value_2", "string",
        "Executed work order value for 2nd executed order (if 2 orders required in BEC criteria), only if literally stated in the text (format e.g. '[X] Lakhs' or '[X] Crore').",
        _fmt_str,
    ),
    "order_value_3_display": (
        "order_value_3", "string",
        "Executed work order value for 3rd executed order (if 3 orders required in BEC criteria), only if literally stated in the text (format e.g. '[X] Lakhs' or '[X] Crore').",
        _fmt_str,
    ),
    "avg_annual_turnover_value_display": (
        "avg_annual_turnover_value", "string",
        "Minimum Average Annual Turnover value required in BEC criteria, only if literally stated in the text. Extract single or combined multi-part total (format e.g. '[X] Lakhs' or '[X] Crore'). Use only the general BEC requirement for bidders -- never a figure from an EMD-exemption, MSE/Startup relaxation or bank-guarantee clause.",
        _fmt_str,
    ),
    "working_capital_value_display": (
        "working_capital_value", "string",
        "Minimum Working Capital value required in BEC criteria, only if literally stated in the text. Extract single or combined multi-part total (format e.g. '[X] Lakhs' or '[X] Crore'). Use only the general BEC requirement for bidders -- never a figure from an EMD-exemption, MSE/Startup relaxation or bank-guarantee clause.",
        _fmt_str,
    ),
    "solvency_certificate_value_display": (
        "solvency_certificate_value", "string",
        "Minimum Solvency Certificate value required in BEC criteria, only if literally stated in the text (format e.g. '[X] Lakhs' or '[X] Crore', or 'Not Applicable' if the BEC says so). Use only the general BEC requirement for bidders -- never a figure from an EMD-exemption, MSE/Startup relaxation or bank-guarantee clause.",
        _fmt_str,
    ),
    "net_worth_value_display": (
        "net_worth_value", "string",
        "Net worth requirement from BEC criteria (e.g. 'Must be positive' or a monetary threshold in the format '[X] Lakhs' / '[X] Crore'), only if literally stated in the text. Use only the general BEC requirement for bidders -- never a figure from an EMD-exemption, MSE/Startup relaxation or bank-guarantee clause.",
        _fmt_str,
    ),
    "experience_years_display": (
        "eligibility_criterion_years", "string",
        "Number of years of prior experience required in BEC technical criteria (e.g. '7' or '3'). Return clean integer number string only.",
        _fmt_years,
    ),
    # Bid Summary, Identity, Values, Fees, Timing & EMD
    "tender_value_display": (
        "tender_value", "number",
        "Total Estimated Tender/Bid Value in Rupees. Extract exact numeric amount (e.g. 1500000.00). Search for 'Estimated Bid Value', 'Estimated Cost', 'Tender Value', 'Total Value'. If not stated or exempt, return null.",
        _fmt_str,
    ),
    "emd_amount_display": (
        "emd_amount", "number",
        "Earnest Money Deposit (EMD) / Bid Security amount in Rupees (e.g. 50000). Look for 'EMD Amount', 'Bid Security'. If EMD is exempt or nil, return 0.",
        _fmt_str,
    ),
    "emd_required_display": (
        "emd_required", "string",
        "Is EMD / Bid Security required? Return 'Yes', 'No', or 'Exempt'. If EMD amount is > 0, return 'Yes'.",
        _fmt_str,
    ),
    "emd_mode_display": (
        "emd_mode", "string",
        "Accepted payment instruments for EMD, only if literally named in the text. Return only instruments explicitly mentioned, or null if none specified. Do NOT list default or customary instruments.",
        _fmt_str,
    ),
    "tender_fee_amount_display": (
        "tender_fee_amount", "number",
        "Tender document fee / cost in Rupees. If exempt or nil, return null or 0.",
        _fmt_str,
    ),
    "tender_fee_mode_display": (
        "tender_fee_mode", "string",
        "Accepted payment instruments for Tender Fee, only if literally named in the text. Return only instruments explicitly mentioned, or null if none specified.",
        _fmt_str,
    ),
    "processing_fee_amount_display": (
        "processing_fee_amount", "number",
        "Portal processing / transaction fee in Rupees. If nil or not applicable, return null or 0.",
        _fmt_str,
    ),
    "processing_fee_mode_display": (
        "processing_fee_mode", "string",
        "Accepted payment instruments for Processing Fee.",
        _fmt_str,
    ),
    "bid_validity_days_display": (
        "bid_validity_days", "integer",
        "Bid offer validity period in number of days (integer, e.g. 90, 120, 180). Look for 'Bid Offer Validity (From End Date)' or 'Bid Validity'.",
        _fmt_int,
    ),
    "delivery_time_installation_display": (
        "delivery_time_installation_days", "integer",
        "Installation and commissioning timeline in days (integer, e.g. 30, 60). If installation period is included in supply period, return null.",
        _fmt_int,
    ),
    "installation_inclusive_display": (
        "installation_inclusive", "boolean",
        "Is installation and commissioning period inclusive within the total supply delivery time? (true/false)",
        _fmt_bool,
    ),
    "physical_docs_required_display": (
        "physical_docs_required", "boolean",
        "Are physical / original paper documents required to be submitted offline / by courier? (true/false)",
        _fmt_bool,
    ),
    "physical_docs_deadline_display": (
        "physical_docs_deadline", "string",
        "Date and time deadline for submission of physical offline documents (e.g. '2025-01-15 15:00:00' or verbatim timestamp).",
        _fmt_str,
    ),
    "pbg_required_display": (
        "pbg_required", "boolean",
        "Is Performance Bank Guarantee (PBG) / ePBG / Performance Security required? (true/false). If PBG % > 0, return true.",
        _fmt_bool,
    ),
    "avg_annual_turnover_type_display": (
        "avg_annual_turnover_type", "string",
        "Average annual turnover requirement status: return 'Amount' (if numeric value required), 'Exempt' or 'Not Applicable' (if exempt).",
        _fmt_str,
    ),
    "working_capital_type_display": (
        "working_capital_type", "string",
        "Working capital requirement status: return 'Amount' (if monetary requirement), 'Positive' (if positive), or 'Not Applicable' / 'Exempt'.",
        _fmt_str,
    ),
    "net_worth_type_display": (
        "net_worth_type", "string",
        "Net worth requirement status: return 'Positive' (if net worth must be positive), 'Amount' (if numeric threshold), or 'Not Applicable' / 'Exempt'.",
        _fmt_str,
    ),
    "solvency_certificate_type_display": (
        "solvency_certificate_type", "string",
        "Bank Solvency Certificate requirement status: return 'Amount' (if numeric solvency required), or 'Not Applicable' / 'Exempt'.",
        _fmt_str,
    ),
}

# ─────────────────────────────────────────────────────────────────────────────
# Scoped Context Extractor for Role 1 & Role 2
# ─────────────────────────────────────────────────────────────────────────────
def _find_section_slice(
    text: str,
    heading_patterns: List[str],
    stop_pattern: Optional[str] = None,
    max_chars: int = 10000,
    min_body_chars: int = 300,
) -> Tuple[str, Optional[int], Optional[int]]:
    """
    Finds real section headings by filtering out table-of-contents, checklists,
    and cross-references, and selecting the LAST heading followed by substantial body text.
    Returns (scoped_text, start_page, end_page).
    """
    candidates = []
    for pat in heading_patterns:
        for m in re.finditer(pat, text, re.IGNORECASE | re.MULTILINE):
            start = m.start()
            end = m.end()

            window_before = text[max(0, start - 200):start]
            window_after = text[end:min(len(text), end + 400)]

            # 1. Skip if preceded by TOC or checklist indicators
            if re.search(
                r"\b(?:CONTENTS\s+OF|TABLE\s+OF\s+CONTENTS|\bINDEX\b|CHECKLIST|LIST\s+OF\s+FORMS|PROFORMA|FORMAT)\b",
                window_before,
                re.IGNORECASE,
            ):
                continue

            # 2. Skip TOC style lines where multiple sections are listed with ➢ or followed within 200 chars by another section
            if re.search(
                r"(?:➢\s*Section|Section\s*[-–—]?\s*[IVX]+|\.\.\.|\bPage\s+\d+)",
                window_after[:200],
                re.IGNORECASE,
            ):
                continue

            # 3. Skip in-text cross references like 'as per Section-II'
            if re.search(
                r"\b(?:as\s+per|in\s+accordance\s+with|refer\s+to|meets\s+the|clause\s+no\.?|stipulated\s+in)\b\s*$",
                window_before.strip(),
                re.IGNORECASE,
            ):
                continue

            # 4. Check substantial body text after heading
            body_sample = text[end:min(len(text), end + 1000)].strip()
            if len(body_sample) < min_body_chars:
                continue

            candidates.append((start, end, m.group(0)))

    if not candidates:
        return "", None, None

    # Pick the LAST candidate followed by substantial body text
    candidates.sort(key=lambda x: x[0])
    chosen_start, chosen_end, _ = candidates[-1]

    text_slice = text[chosen_start:]
    if stop_pattern:
        stop_m = re.search(stop_pattern, text_slice[chosen_end - chosen_start:], re.IGNORECASE)
        if stop_m:
            text_slice = text_slice[:chosen_end - chosen_start + stop_m.start()]

    scoped = text_slice[:max_chars].strip()

    prev_pages = list(re.finditer(r"--- \[PAGE (\d+)\] ---", text[:chosen_start + 50]))
    start_page = int(prev_pages[-1].group(1)) if prev_pages else 1

    slice_pages = list(re.finditer(r"--- \[PAGE (\d+)\] ---", text[:chosen_start + len(scoped)]))
    end_page = int(slice_pages[-1].group(1)) if slice_pages else start_page

    return scoped, start_page, end_page


def extract_scoped_context_with_pages(full_text: str, target: str) -> Tuple[str, List[int]]:
    """
    Extracts scoped document sections relevant to specific ambiguous fields or categories,
    returning `(scoped_text, pages_sent)`.
    When primary heading-based matching finds nothing and `LLM_RETRIEVAL_FALLBACK_ENABLED=true`,
    falls back to table-preserving keyword-window + BM25 retrieval.
    """
    if not full_text:
        logger.info("[SCOPED_CONTEXT] Target '%s': empty full_text provided (0 chars)", target)
        print(f"[SCOPED_CONTEXT] Category '{target}': not_found (0 chars)")
        return "", []

    t_lower = target.lower()
    is_bec = (
        "bec" in t_lower or "eligibility" in t_lower or "net_worth" in t_lower
        or "order_value" in t_lower or "turnover" in t_lower or "working_capital" in t_lower
        or "solvency" in t_lower or "maf" in t_lower or "years" in t_lower
    )
    is_payment = "payment" in t_lower
    is_prs_ld = "prs" in t_lower or "ld" in t_lower or "liquidated" in t_lower or "delay" in t_lower
    is_delivery = "delivery" in t_lower or "timeline" in t_lower or "completion" in t_lower or "period" in t_lower
    is_scc_cat = is_payment or is_prs_ld or is_delivery
    is_pbg_sd = "pbg" in t_lower or "epbg" in t_lower or "sd" in t_lower or "security" in t_lower or "cps" in t_lower
    is_contacts = "contacts" in t_lower or "client" in t_lower or "courier" in t_lower or "address" in t_lower or "bds" in t_lower
    is_bid_summary = (
        "bid_summary" in t_lower
        or "tender_value" in t_lower
        or "emd" in t_lower
        or "fee" in t_lower
        or "validity" in t_lower
        or "identity" in t_lower
    )
    is_commercial = "commercial" in t_lower or "reverse_auction" in t_lower or "ra" in t_lower or "evaluation" in t_lower

    scoped_text = ""
    start_page: Optional[int] = None
    end_page: Optional[int] = None

    if is_bec:
        bec_pats = [
            r"^[^\n\w]{0,10}(?:SECTION\s*[-–—]?\s*II\b[^\n]*\n+)?\s*(?:SECTION\s*[-–—]?\s*II\s*[-–—:]?\s*)?BID\s+EVALUATION\s+CRITERIA(?:\s*&?\s*EVALUATION\s+METHODOLOGY)?",
            r"^[^\n\w]{0,10}SECTION\s*[-–—]?\s*II\b[^\n]*\n+\s*BID\s+EVALUATION\s+CRITERIA",
            r"BID\s+EVALUATION\s+CRITERIA\s*&\s*EVALUATION\s+METHODOLOGY",
        ]
        scoped_text, start_page, end_page = _find_section_slice(
            full_text, bec_pats, stop_pattern=r"\n[^\n\w]{0,10}SECTION\s*[-–—]?\s*III\b", max_chars=SCOPED_CONTEXT_MAX_CHARS_BEC
        )

    elif is_scc_cat:
        scc_pats = [
            r"^[^\n\w]{0,10}(?:SECTION\s*[-–—]?\s*V\b[^\n]*\n+)?\s*(?:SECTION\s*[-–—]?\s*V\s*[-–—:]?\s*)?SPECIAL\s+CONDITIONS\s+OF\s+CONTRACT(?:\s*\[SCC\])?",
            r"^[^\n\w]{0,10}SECTION\s*[-–—]?\s*V\b[^\n]*\n+\s*SPECIAL\s+CONDITIONS\s+OF\s+CONTRACT",
            r"SPECIAL\s+CONDITIONS\s+OF\s+CONTRACT\s*\[SCC\]",
        ]
        scoped_text, start_page, end_page = _find_section_slice(
            full_text, scc_pats, stop_pattern=r"\n[^\n\w]{0,10}SECTION\s*[-–—]?\s*VI\b", max_chars=SCOPED_CONTEXT_MAX_CHARS_SCC
        )

    elif is_pbg_sd:
        # Target the exact CPS / Security Deposit clause in GCC/SCC
        cps_pats = [
            r"\n\s*(?:\d+(?:\.\d+)*\s+)?CONTRACT\s+PERFORMANCE\s+SECURITY(?:\s*\(CPS\))?(?:\s*/\s*SECURITY\s+DEPOSIT(?:\s*\[CPS/SD\])?)?\s*[:\-]?\s*\n",
            r"\n\s*(?:\d+(?:\.\d+)*\s+)?CONTRACT\s+PERFORMANCE\s+SECURITY\s*\(CPS\)[:\s\n]",
            r"\n\s*(?:\d+(?:\.\d+)*\s+)?CONTRACT\s+PERFORMANCE\s+SECURITY\s*/\s*SECURITY\s+DEPOSIT\s*\[CPS/SD\]",
        ]
        cps_text, cps_sp, cps_ep = _find_section_slice(
            full_text, cps_pats, stop_pattern=r"\n\s*(?:(?:1[3-9]|[2-9]\d)\.0\b|SECTION\s*[-–—]?\s*(?:VI|VII)\b|13\.0\b)", max_chars=4000
        )

        # Target GeM Bid ePBG detail table from main tender
        epbg_m = re.search(
            r"(?:ईपीबीजी\s*विवरण|ePBG\s+Detail|ePBG\s+Percentage)[\s\S]{0,1200}?(?=(?:\n\s*--- \[PAGE|\Z))",
            full_text, re.IGNORECASE
        )
        epbg_text = ""
        epbg_page = None
        if epbg_m:
            epbg_text = epbg_m.group(0).strip()
            pre_pages = list(re.finditer(r"--- \[PAGE (\d+)\] ---", full_text[:epbg_m.start() + 100]))
            if pre_pages:
                epbg_page = int(pre_pages[-1].group(1))

        combined_pbg = []
        if epbg_text:
            combined_pbg.append(f"=== GeM Bid ePBG Detail (Page {epbg_page or 3}) ===\n{epbg_text}")
        if cps_text:
            combined_pbg.append(f"=== Contract Performance Security (CPS) Clause (Pages {cps_sp}-{cps_ep}) ===\n{cps_text}")

        scoped_text = "\n\n".join(combined_pbg)[:SCOPED_CONTEXT_MAX_CHARS_SCC].strip()
        if scoped_text:
            start_page = epbg_page or cps_sp or 3
            end_page = cps_ep or cps_sp or epbg_page or 115

    elif is_contacts:
        snippets = []
        for m in re.finditer(
            r"(?:TAG\s*[\(\[]?[GgHh][\)\]]?|CONTACT\s+DETAILS|TENDER\s+DEALING\s+OFFICER|NODAL\s+OFFICER|OFFICER\s+DETAILS|BUYER\s+DETAILS|BUYER\s+CONTACT|CONSIGNEE\s+DETAILS|COURIER\s+ADDRESS|COMMUNICATION\s+ADDRESS|OFFICE\s+ADDRESS|SUBMISSION\s+ADDRESS)[\s\S]{0,2500}",
            full_text, re.IGNORECASE
        ):
            snippets.append(m.group(0).strip())
            if len("\n\n".join(snippets)) > 5000:
                break

        bds_m = re.search(
            r"(?:SECTION\s*[-–—]?\s*III\b|BIDDING\s+DATA\s+SHEET|\bBDS\b)[\s\S]{0,5000}?(?=(?:SECTION\s*[-–—]?\s*IV|\Z))",
            full_text, re.IGNORECASE
        )
        if bds_m:
            snippets.append("=== SECTION-III / BDS ===\n" + bds_m.group(0).strip())

        scoped_text = "\n\n".join(snippets)[:SCOPED_CONTEXT_MAX_CHARS].strip()
        if scoped_text:
            start_page = 3
            end_page = 30

    elif is_bid_summary:
        snippets = ["=== Tender Document Opening & Bid Summary (Pages 1-5) ===\n" + full_text[:SCOPED_CONTEXT_BID_SUMMARY_OPENING_CHARS].strip()]
        for m in re.finditer(
            r"(?:NOTICE\s+INVITING\s+TENDER|INVITATION\s+FOR\s+BIDS|\bNIT\b|\bIFB\b|EMD\s+DETAIL|EARNEST\s+MONEY|TENDER\s+FEE|PROCESSING\s+FEE|ESTIMATED\s+(?:BID\s+)?VALUE|BID\s+SECURITY)[\s\S]{0,2000}",
            full_text, re.IGNORECASE
        ):
            if m.start() > SCOPED_CONTEXT_BID_SUMMARY_OPENING_CHARS:
                snippets.append(m.group(0).strip())
                if len("\n\n".join(snippets)) > 7000:
                    break
        scoped_text = "\n\n".join(snippets)[:SCOPED_CONTEXT_MAX_CHARS].strip()
        start_page = 1
        end_page = 5

    elif is_commercial:
        snippets = []
        for m in re.finditer(
            r"(?:COMMERCIAL\s+EVALUATION|EVALUATION\s+METHOD|REVERSE\s+AUCTION|BID\s+TO\s+RA)[\s\S]{0,2500}",
            full_text, re.IGNORECASE
        ):
            snippets.append(m.group(0).strip())
        scoped_text = "\n\n".join(snippets)[:SCOPED_CONTEXT_MAX_CHARS].strip()
        if scoped_text:
            start_page = 8
            end_page = 12

    if not scoped_text:
        from app.services.retrieval_fallback import (
            is_retrieval_fallback_enabled,
            retrieve_keyword_bm25_windows,
        )
        if is_retrieval_fallback_enabled():
            fb_text, fb_pages = retrieve_keyword_bm25_windows(
                full_text, target, max_chars=SCOPED_CONTEXT_MAX_CHARS_BEC
            )
            if fb_text:
                logger.info(
                    "[SCOPED_CONTEXT][BM25_FALLBACK] Category '%s': recovered pages=%s (%d chars)",
                    target, fb_pages, len(fb_text),
                )
                return fb_text, fb_pages

        logger.warning(
            "[SCOPED_CONTEXT] Category '%s': NO specific section matched! Returning empty context (not_found).",
            target
        )
        print(f"[SCOPED_CONTEXT] Category '{target}': not_found (0 chars)")
        return "", []

    pages_sent: List[int] = []
    if isinstance(start_page, int) and isinstance(end_page, int) and end_page >= start_page:
        pages_sent = list(range(start_page, end_page + 1))
    elif isinstance(start_page, int):
        pages_sent = [start_page]

    first_120 = scoped_text[:120].replace('\n', ' ')
    logger.info(
        "[SCOPED_CONTEXT] Category '%s': Pages %s-%s (%d chars). First 120 chars: %r",
        target, start_page, end_page, len(scoped_text), first_120
    )
    print(
        f"[SCOPED_CONTEXT] Category '{target}': Pages {start_page}-{end_page} ({len(scoped_text)} chars). First 120 chars: {first_120!r}"
    )
    return scoped_text, pages_sent


def extract_scoped_context(full_text: str, target: str) -> str:
    """Backwards-compatible wrapper returning only the scoped text string."""
    scoped_text, _ = extract_scoped_context_with_pages(full_text, target)
    return scoped_text


# ─────────────────────────────────────────────────────────────────────────────
# Ambiguity Filter (Change 6: Skip Role 2 on Unambiguous Layer 1 Candidates)
# ─────────────────────────────────────────────────────────────────────────────
def is_unambiguous_layer1(field_name: str, candidate_val: Any, doc_text: str) -> bool:
    """
    Check if Layer 1 found exactly one unambiguous candidate in doc_text.
    Returns True if candidate is unambiguous (safe to skip Role 2).
    Returns False if conflicting or multiple candidate clauses exist.
    """
    if not candidate_val or str(candidate_val).strip() in ("NA", "Not Found", "None", "", "⚠️ MISSING"):
        return True  # Nothing to disambiguate

    t_lower = doc_text.lower()
    if field_name == "net_worth_type_display":
        # Conflict exists if document has positive requirement AND financial exemption/not-applicable
        has_positive = bool(re.search(r"\b(?:must\s+be\s+positive|positive\s+net\s*worth|net\s*worth[^\.\n]{0,30}positive)\b", t_lower))
        has_exempt = bool(re.search(r"\b(?:financial\s+criteria[^\.\n]{0,50}not\s+applicable|net\s*worth[^\.\n]{0,50}(?:not\s+applicable|exempt))\b", t_lower))
        if has_positive and has_exempt:
            return False
        return True

    elif field_name in ("payment_terms_supply_display", "payment_terms_installation_display"):
        # Find distinct milestone percentages in payment clauses
        pay_matches = set(re.findall(r"(?:terms\s+of\s+payment|payment\s+terms)[\s\S]{0,1000}?\b(95|90|85|80|75|70|60|50|40|30|20|15|10|5)\s*%", t_lower))
        if len(pay_matches) > 2:
            return False
        return True

    elif field_name in ("delivery_time_supply_display", "delivery_time_installation_display"):
        # Check if multiple distinct delivery periods appear
        delivery_nums = set(re.findall(r"(?:delivery|completion)[^\.\n]{0,50}?\b(\d+)\s*(?:days|months|weeks)\b", t_lower))
        if len(delivery_nums) > 1:
            return False
        return True

    return True


# ─────────────────────────────────────────────────────────────────────────────
# Extraction Memory Store (few-shot learning)
# ─────────────────────────────────────────────────────────────────────────────
def _load_memory() -> Dict[str, List[Dict]]:
    """Load few-shot examples from persistent JSON store."""
    if not _MEMORY_FILE.exists():
        return {}
    try:
        with open(_MEMORY_FILE, "r", encoding="utf-8") as f:
            data = json.load(f)
            return data.get("examples_by_field", {})
    except Exception as e:
        logger.warning("[LLM_MEMORY] Could not load extraction_memory.json: %s", e)
        return {}

def _save_memory(field_key: str, anchor_text: str, value: Any, doc_type: str, confidence: float = 0.90):
    """Persist a successful extraction example to the few-shot memory store."""
    try:
        _MEMORY_DIR.mkdir(parents=True, exist_ok=True)
        existing: Dict[str, List[Dict]] = {}
        if _MEMORY_FILE.exists():
            with open(_MEMORY_FILE, "r", encoding="utf-8") as f:
                raw = json.load(f)
                existing = raw.get("examples_by_field", {})

        examples = existing.get(field_key, [])
        examples = [ex for ex in examples if ex.get("anchor_text", "")[:100] != anchor_text[:100]]
        examples.append({
            "anchor_text": anchor_text[:300],
            "value": value,
            "doc_type": doc_type,
            "confidence": confidence,
            "timestamp": datetime.now(timezone.utc).isoformat(),
        })
        examples.sort(key=lambda x: x.get("confidence", 0), reverse=True)
        examples = examples[:_MEMORY_MAX_EXAMPLES_PER_FIELD]
        existing[field_key] = examples

        with open(_MEMORY_FILE, "w", encoding="utf-8") as f:
            json.dump({"version": 2, "examples_by_field": existing}, f, indent=2, ensure_ascii=False)
        logger.info("[LLM_MEMORY] Saved example for field '%s': %r", field_key, str(value)[:60])
    except Exception as e:
        logger.warning("[LLM_MEMORY] Could not save example: %s", e)

def record_correction(field_key: str, value: Any, anchor_text: str, doc_type: str = "GAIL_GOODS", confidence: float = 0.99):
    """Record a user or gold-standard correction into few-shot memory."""
    _save_memory(field_key, anchor_text, value, doc_type, confidence)

def _anonymize_few_shot_value(display_key: str, val: Any) -> Any:
    """Anonymize literal field values to prevent cross-tender value leakage."""
    if val is None or isinstance(val, (bool, int, float)):
        return val
    s = str(val)
    if "email" in display_key:
        return "officer@procurement.gov.in"
    if "phone" in display_key:
        return "+91-98XXXXXXXX"
    if "name" in display_key:
        return "Shri Dealing Officer"
    if "address" in display_key or "courier" in display_key:
        return "Buyer Tender Office Address, City, State - Pin Code"
    return s

def _build_few_shot_section(missing_fields: List[str], memory: Dict[str, List[Dict]]) -> str:
    """
    Zero few-shot injection to strictly prevent cross-tender hallucination or leakage.
    Every tender document is evaluated purely on its own literal text.
    """
    return ""


# ─────────────────────────────────────────────────────────────────────────────
# Anthropic Tool Schema Builders
# ─────────────────────────────────────────────────────────────────────────────
def _build_missing_fields_tool_schema(missing_fields: List[str]) -> Dict[str, Any]:
    """Build a strict JSON schema for Role 1 missing-field tool use."""
    properties = {}
    required = []
    for display_key in missing_fields:
        entry = FIELD_PROMPT_MAP.get(display_key)
        if not entry:
            continue
        prompt_field, json_type, desc, _ = entry
        if json_type == "integer":
            properties[prompt_field] = {"type": ["integer", "null"], "description": desc}
        elif json_type == "number":
            properties[prompt_field] = {"type": ["number", "null"], "description": desc}
        elif json_type == "boolean":
            properties[prompt_field] = {"type": ["boolean", "null"], "description": desc}
        else:
            properties[prompt_field] = {"type": ["string", "null"], "description": desc}
        required.append(prompt_field)

    return {
        "name": "extract_missing_fields",
        "description": "Records the extracted tender field values.",
        "input_schema": {
            "type": "object",
            "properties": properties,
            "required": required,
        }
    }


_STATIC_FULL_MISSING_FIELDS_TOOL_SCHEMA: Optional[Dict[str, Any]] = None


def _is_strict_tool_schema_enabled() -> bool:
    """Flag-gated Anthropic structured tool schema strictness (default OFF)."""
    return os.getenv("LLM_STRICT_TOOL_SCHEMA", "false").lower() == "true"


def _build_static_full_missing_fields_tool_schema() -> Dict[str, Any]:
    """
    Build the static Role 1 tool schema covering all fields in FIELD_PROMPT_MAP.
    When LLM_STRICT_TOOL_SCHEMA=true, sets strict=True and additionalProperties=False.
    """
    global _STATIC_FULL_MISSING_FIELDS_TOOL_SCHEMA
    if _STATIC_FULL_MISSING_FIELDS_TOOL_SCHEMA is None:
        properties = {}
        for display_key, entry in FIELD_PROMPT_MAP.items():
            prompt_field, json_type, desc, _ = entry
            if json_type == "integer":
                val_schema: Dict[str, Any] = {"type": ["integer", "null"]}
            elif json_type == "number":
                val_schema = {"type": ["number", "null"]}
            elif json_type == "boolean":
                val_schema = {"type": ["boolean", "null"]}
            else:
                val_schema = {"type": ["string", "null"]}

            properties[prompt_field] = {
                "description": desc,
                "anyOf": [
                    val_schema,
                    {
                        "type": "object",
                        "properties": {
                            "value": val_schema,
                            "quote": {"type": ["string", "null"]},
                            "page": {"type": ["integer", "null"]},
                        },
                        "required": ["value", "quote", "page"],
                        "additionalProperties": False,
                    },
                ],
            }

        _STATIC_FULL_MISSING_FIELDS_TOOL_SCHEMA = {
            "name": "extract_missing_fields",
            "description": (
                "Records extracted tender field values with supporting {value, quote, page} evidence. "
                "Only populate the fields explicitly named in the current request's 'Fields to extract' list."
            ),
            "input_schema": {
                "type": "object",
                "properties": properties,
                "required": [],
            },
        }

    schema = dict(_STATIC_FULL_MISSING_FIELDS_TOOL_SCHEMA)
    schema["input_schema"] = dict(_STATIC_FULL_MISSING_FIELDS_TOOL_SCHEMA["input_schema"])
    if _is_strict_tool_schema_enabled():
        props = schema["input_schema"].get("properties", {})
        req = schema["input_schema"].get("required", [])
        opt_count = len(props) - len(req)
        union_count = sum(1 for v in props.values() if "anyOf" in v or isinstance(v.get("type"), list))
        if opt_count <= 24 and union_count <= 16:
            schema["strict"] = True
            schema["input_schema"]["additionalProperties"] = False
        else:
            logger.warning(
                "[STRICT_SCHEMA] Skipping strict=True on Role 1 static schema (optional=%d > 24 or union=%d > 16)",
                opt_count, union_count,
            )
    return schema


def _build_ambiguity_tool_schema() -> Dict[str, Any]:
    """Build a JSON schema for Role 2 ambiguity resolution tool use."""
    item_schema: Dict[str, Any] = {
        "type": "object",
        "properties": {
            "field_name": {
                "type": "string",
                "description": "The exact display key being reviewed, e.g. 'net_worth_type_display'",
            },
            "action": {
                "type": "string",
                "enum": ["confirm", "override"],
                "description": "Whether to confirm the regex candidate or override it with a corrected value",
            },
            "resolved_value": {
                "type": ["string", "number", "null"],
                "description": "The final resolved display string (e.g. 'Not Applicable', '80%', '90 Days'). If confirmed, matches candidate.",
            },
            "reasoning": {
                "type": "string",
                "description": "A concise one-line rationale explaining why the candidate was confirmed or overridden.",
            },
            "quote": {
                "type": ["string", "null"],
                "description": "Exact supporting quote from the tender text.",
            },
            "page": {
                "type": ["integer", "null"],
                "description": "1-based page number where the quote appears.",
            },
        },
        "required": ["field_name", "action", "resolved_value", "reasoning"],
    }
    schema: Dict[str, Any] = {
        "name": "resolve_ambiguous_fields",
        "description": "Reviews candidate extracted fields against tender clauses to either confirm or override each field.",
        "input_schema": {
            "type": "object",
            "properties": {
                "decisions": {
                    "type": "array",
                    "items": item_schema,
                }
            },
            "required": ["decisions"],
        },
    }
    if _is_strict_tool_schema_enabled():
        schema["strict"] = True
        schema["input_schema"]["additionalProperties"] = False
        item_schema["additionalProperties"] = False
    return schema


def classify_anthropic_error(exc: Exception) -> Dict[str, Any]:
    """
    Classifies exceptions from Anthropic API calls into canonical error_type,
    stable error code, and user-friendly message. Ensures no secret key is exposed.
    """
    from app.services.llm_gateway import classify_error

    return classify_error(exc).to_dict()


# ─────────────────────────────────────────────────────────────────────────────
# Main Anthropic Claude Resolver Class
# ─────────────────────────────────────────────────────────────────────────────
class LLMFieldResolver:
    """
    Sole LLM Resolver for VolksAI / Tender Volks.
    Role 1: Missing-field fallback via schema-constrained Anthropic Tool Use (Claude Haiku 4.5)
            Batched by category slices with scoped context and 600-token cap + 1000-token retry.
    Role 2: Ambiguity resolution via scoped clause evaluation (Claude Sonnet 5.5)
            Runs on configured AMBIGUITY_PRONE_FIELDS with ROLE_2_MAX_TOKENS cap and sibling reasoning.
    """

    def __init__(
        self,
        *,
        model: Optional[str] = None,
        role1_model: Optional[str] = None,
        role2_model: Optional[str] = None,
        api_key: Optional[str] = None,
        timeout: float = 25.0,
        time_budget_sec: Optional[float] = None,
    ):
        anthropic_key = (
            api_key
            or os.getenv("ANTHROPIC_API_KEY", "").strip()
            or os.getenv("LLM_API_KEY", "").strip()
        )

        # Fail loudly if API key is missing or placeholder
        if not anthropic_key or "placeholder" in anthropic_key.lower() or "your_claude" in anthropic_key.lower():
            raise RuntimeError(
                "FATAL: ANTHROPIC_API_KEY is not configured or is a placeholder. "
                "Anthropic Claude API key is required for tender field resolution."
            )

        self.api_key = anthropic_key
        self.provider = "anthropic"
        self.role1_model = role1_model or os.getenv("ANTHROPIC_ROLE1_MODEL") or model or ROLE_1_MODEL_DEFAULT
        self.role2_model = role2_model or os.getenv("ANTHROPIC_ROLE2_MODEL") or model or ROLE_2_MODEL_DEFAULT
        self.model_name = self.role1_model  # Backwards compatibility attribute
        self.timeout = float(timeout)
        self.time_budget_sec = float(time_budget_sec) if time_budget_sec is not None else float(os.getenv("LLM_TOTAL_TIME_BUDGET_SEC", "60.0"))
        self.start_time = time.time()
        self.enabled = os.getenv("LLM_FALLBACK_ENABLED", "true").lower() == "true"

        import threading
        from app.services.llm_gateway import get_default_gateway

        self.gateway = get_default_gateway()
        self.client = self.gateway.build_client(api_key=self.api_key, timeout=self.timeout)
        self._usage_lock = threading.Lock()
        self.llm_status: str = "ok"
        self.failed_categories: List[str] = []
        self.last_error: Optional[Dict[str, Any]] = None

        # Token and cost tracking (Multi-metric tracking)
        self.total_input_tokens: int = 0
        self.total_output_tokens: int = 0
        self.total_cache_creation_tokens: int = 0
        self.total_cache_read_tokens: int = 0
        self.total_raw_processing_tokens: int = 0
        self.total_budget_weighted_tokens: float = 0.0
        self.total_cost_usd: float = 0.0
        self.role1_retries: int = 0
        self.stages_usage: Dict[str, Dict[str, Any]] = {
            "missing_field_fallback": {
                "call_type": "missing_field_fallback",
                "model": self.role1_model,
                "input_tokens": 0,
                "output_tokens": 0,
                "cache_creation_tokens": 0,
                "cache_read_tokens": 0,
                "total_tokens": 0,
                "estimated_cost_usd": 0.0,
                "calls_count": 0,
            },
            "ambiguity_resolution": {
                "call_type": "ambiguity_resolution",
                "model": self.role2_model,
                "input_tokens": 0,
                "output_tokens": 0,
                "cache_creation_tokens": 0,
                "cache_read_tokens": 0,
                "total_tokens": 0,
                "estimated_cost_usd": 0.0,
                "calls_count": 0,
            },
        }

    def elapsed_time(self) -> float:
        """Returns seconds elapsed since resolver initialized."""
        return time.time() - self.start_time

    def remaining_time_budget(self) -> float:
        """Returns remaining seconds in the global LLM time budget."""
        return max(0.0, self.time_budget_sec - self.elapsed_time())

    def is_time_budget_exceeded(self) -> bool:
        """Checks if the global LLM time budget has been exhausted."""
        return self.elapsed_time() >= self.time_budget_sec

    def _is_non_retryable_error(self, exc: Exception) -> bool:
        """HTTP 400, 401, 403, 404, 413 or auth/permission/request-too-large errors are non-retryable."""
        status_code = getattr(exc, "status_code", None)
        if status_code in (400, 401, 403, 404, 413):
            return True
        exc_name = type(exc).__name__
        if any(err in exc_name for err in ("AuthenticationError", "PermissionDeniedError", "BadRequestError", "NotFoundError", "RequestTooLargeError", "PayloadTooLargeError")):
            return True
        return False

    def _is_retryable_error(self, exc: Exception) -> bool:
        """HTTP 429, 5xx, or timeouts are retryable with backoff."""
        status_code = getattr(exc, "status_code", None)
        if status_code == 429:
            return True
        if status_code is not None and (status_code >= 500 or status_code == 408):
            return True
        exc_name = type(exc).__name__
        if any(err in exc_name for err in ("RateLimitError", "InternalServerError", "APITimeoutError", "TimeoutError", "APIConnectionError")):
            return True
        if isinstance(exc, (TimeoutError, ConnectionError)):
            return True
        return False

    def record_usage(
        self,
        usage_or_in_tok: Any,
        out_tok_or_role: Any = None,
        role: str = "role1",
    ):
        """
        Record token counts and update estimated cost in USD.
        Gated integer tracking relies strictly on raw_processing_tokens (in + out + cache_create + cache_read).
        """
        if usage_or_in_tok is None:
            return

        if isinstance(usage_or_in_tok, (int, float)):
            in_tok = int(usage_or_in_tok)
            out_tok = int(out_tok_or_role) if isinstance(out_tok_or_role, (int, float)) else 0
            cache_create = 0
            cache_read = 0
            effective_role = role
        else:
            usage = usage_or_in_tok
            in_tok = int(getattr(usage, "input_tokens", 0) or 0)
            out_tok = int(getattr(usage, "output_tokens", 0) or 0)
            cache_create = int(getattr(usage, "cache_creation_input_tokens", 0) or 0)
            cache_read = int(getattr(usage, "cache_read_input_tokens", 0) or 0)
            effective_role = out_tok_or_role if isinstance(out_tok_or_role, str) else role

        with self._usage_lock:
            self.total_input_tokens += in_tok
            self.total_output_tokens += out_tok
            self.total_cache_creation_tokens += cache_create
            self.total_cache_read_tokens += cache_read

            raw_toks = in_tok + out_tok + cache_create + cache_read
            self.total_raw_processing_tokens += raw_toks

            from app.services.llm_efficiency import (
                compute_llm_cost_usd,
                compute_output_utilization,
                get_model_pricing,
            )

            if effective_role == "role2":
                active_model = self.role2_model
                stage_key = "ambiguity_resolution"
                role_max_tokens = ROLE_2_MAX_TOKENS
            else:
                active_model = self.role1_model
                stage_key = "missing_field_fallback"
                role_max_tokens = ROLE_1_MAX_TOKENS

            pricing = get_model_pricing(active_model)
            call_cost = compute_llm_cost_usd(
                active_model,
                input_tokens=in_tok,
                output_tokens=out_tok,
                cache_creation_tokens=cache_create,
                cache_read_tokens=cache_read,
            )
            self.total_cost_usd += call_cost

            in_rate = pricing["input_per_m"]
            cache_read_rate = pricing["cache_read_per_m"]
            cache_read_discount = cache_read_rate / in_rate if in_rate else 1.0
            self.total_budget_weighted_tokens += (
                in_tok + out_tok + cache_create + (cache_read * cache_read_discount)
            )

            # Update stage-specific breakdown
            if stage_key in self.stages_usage:
                st = self.stages_usage[stage_key]
                st["input_tokens"] += in_tok
                st["output_tokens"] += out_tok
                st["cache_creation_tokens"] += cache_create
                st["cache_read_tokens"] += cache_read
                st["total_tokens"] += raw_toks
                st["estimated_cost_usd"] = round(st["estimated_cost_usd"] + call_cost, 6)
                st["calls_count"] += 1
                st["max_tokens"] = role_max_tokens
                st["last_output_utilization"] = compute_output_utilization(out_tok, role_max_tokens)

    def get_usage_summary(self) -> Dict[str, Any]:
        """Return cumulative token usage, cache metrics, and estimated cost."""
        total_in_cache_eligible = self.total_input_tokens + self.total_cache_read_tokens
        cache_hit_rate = (
            round((self.total_cache_read_tokens / total_in_cache_eligible) * 100, 1)
            if total_in_cache_eligible > 0 else 0.0
        )
        return {
            "role1_model": self.role1_model,
            "role2_model": self.role2_model,
            "input_tokens": self.total_input_tokens,
            "output_tokens": self.total_output_tokens,
            "cache_creation_tokens": self.total_cache_creation_tokens,
            "cache_read_tokens": self.total_cache_read_tokens,
            "raw_tokens": self.total_raw_processing_tokens,
            "raw_processing_tokens": self.total_raw_processing_tokens,
            "total_tokens": self.total_raw_processing_tokens,  # alias for backwards compatibility
            # STEP 4 (option b): the budget-gate's own view of spend, with
            # cache_read tokens discounted to their real cost ratio. Exposed
            # for debugging/telemetry only -- raw_tokens/total_tokens above
            # remain the true, undiscounted counts used for DB/cost records.
            "budget_weighted_tokens": round(self.total_budget_weighted_tokens, 1),
            "cache_hit_rate_pct": cache_hit_rate,
            "role1_retries": self.role1_retries,
            "estimated_cost_usd": round(self.total_cost_usd, 5),
            "stages": self.stages_usage,
        }

    # ─────────────────────────────────────────────────────────────────────────
    # ROLE 1: Missing-Field Fallback (Category Batching & Tool Use)
    # ─────────────────────────────────────────────────────────────────────────
    def resolve_missing_fields(
        self,
        atc_full_text: str,
        missing_fields: List[str],
        doc_type: Optional[str] = None,
        *,
        page_texts: Optional[Dict[Tuple[str, int], str]] = None,
        require_evidence: bool = False,
    ) -> Dict[str, Any]:
        """
        Role 1: Extracts missing fields using schema-constrained tool use on Claude Haiku 4.5.
        Batches missing fields by section category and uses extract_scoped_context() to keep context minimal.
        Enforces ROLE_1_MAX_TOKENS (600) with a single 1000-token retry on truncation.
        Uses ephemeral prompt caching on static system instruction and tool schema.
        """
        if not self.enabled:
            logger.info("[LLM_FALLBACK] LLM resolution is disabled via LLM_FALLBACK_ENABLED=false")
            return {}

        known_missing = [f for f in missing_fields if f in FIELD_PROMPT_MAP]
        if not known_missing or not atc_full_text or not atc_full_text.strip():
            return {}

        logger.info(
            "[LLM_FALLBACK][Role 1] Resolving %d missing fields via Claude (%s): %s",
            len(known_missing), self.role1_model, known_missing,
        )

        detected_type = doc_type or self._detect_doc_type(atc_full_text)
        memory = _load_memory()

        # Group missing fields into categories
        category_batches: Dict[str, List[str]] = {}
        for f in known_missing:
            cat = FIELD_SECTION_CATEGORY.get(f, "bec_criteria")
            category_batches.setdefault(cat, []).append(f)

        prompt_to_display = {entry[0]: disp_key for disp_key, entry in FIELD_PROMPT_MAP.items()}
        results: Dict[str, Any] = {}
        self.failed_categories = []

        # Sort category batches by business criticality so highest-impact fields are resolved first
        category_order = [
            "pbg_sd",
            "payment_terms",
            "prs_ld",
            "bec_criteria",
            "delivery_timeline",
            "bid_summary",
            "contacts_bds",
            "commercial_ra",
        ]
        sorted_categories = sorted(
            category_batches.keys(),
            key=lambda c: category_order.index(c) if c in category_order else 99
        )

        import concurrent.futures
        import contextvars
        import threading
        from app.core.timing import stage_timer, call_anthropic_with_replay

        abort_event = threading.Event()
        static_system_text = GAIL_GEM_SYSTEM_INSTRUCTION.format(few_shot_section="").rstrip()
        tool_spec = _build_static_full_missing_fields_tool_schema()

        def _run_category_call(cat: str, cat_fields: List[str], scoped_text: str) -> Dict[str, Any]:
            cat_out: Dict[str, Any] = {"ok": False, "cat": cat, "fields": {}, "extracted_dict": {}, "scoped_text": scoped_text, "error": None, "status": "ok"}
            if abort_event.is_set():
                cat_out["status"] = "aborted"
                return cat_out

            few_shot_section = _build_few_shot_section(cat_fields, memory)
            system_blocks: List[Dict[str, Any]] = [
                {
                    "type": "text",
                    "text": static_system_text,
                    "cache_control": {"type": "ephemeral"},
                }
            ]
            if few_shot_section and few_shot_section.strip():
                system_blocks.append({"type": "text", "text": few_shot_section.strip()})

            field_descriptions = "\n".join(
                f"- `{entry[0]}`: {entry[2]}"
                for f in cat_fields
                for entry in [FIELD_PROMPT_MAP[f]]
            )
            user_prompt = (
                f"Extract the following missing fields from the scoped procurement tender section below.\n\n"
                f"Category: {cat}\n"
                f"Fields to extract:\n{field_descriptions}\n\n"
                f"Scoped Tender Clauses:\n--- START OF RELEVANT CLAUSES ---\n{scoped_text}\n--- END OF RELEVANT CLAUSES ---"
            )

            max_tokens_to_use = ROLE_1_MAX_TOKENS
            try:
                for attempt in range(2):
                    if abort_event.is_set():
                        cat_out["status"] = "aborted"
                        return cat_out

                    response = self.gateway.call_messages(
                        role="role1",
                        client=self.client,
                        max_retries=3,
                        backoff_base=0.5,
                        time_budget_remaining_fn=self.remaining_time_budget,
                        abort_event=abort_event,
                        stage_name=f"llm_role1:{cat}",
                        model=self.role1_model,
                        max_tokens=max_tokens_to_use,
                        system=system_blocks,
                        messages=[{"role": "user", "content": user_prompt}],
                        tools=[tool_spec],
                        tool_choice={"type": "tool", "name": "extract_missing_fields"},
                    )

                    if hasattr(response, "usage") and response.usage:
                        self.record_usage(response.usage, role="role1")
                        logger.info(
                            "[LLM_FALLBACK][Role 1] Category '%s' token usage: %d in / %d out (Est. total cost: $%.5f USD)",
                            cat, response.usage.input_tokens, response.usage.output_tokens, self.total_cost_usd
                        )

                    stop_reason = getattr(response, "stop_reason", None)
                    if stop_reason == "max_tokens" and attempt == 0:
                        with self._usage_lock:
                            self.role1_retries += 1
                        max_tokens_to_use = ROLE_1_MAX_TOKENS_RETRY
                        logger.warning(
                            "[LLM_FALLBACK][Role 1] Output truncated (stop_reason='max_tokens') for category '%s'! Retrying once with max_tokens=%d...",
                            cat, max_tokens_to_use
                        )
                        continue

                    extracted_dict: Dict[str, Any] = {}
                    tool_input: Any = None
                    for block in response.content:
                        if getattr(block, "type", "") == "tool_use" and getattr(block, "name", "") == "extract_missing_fields":
                            tool_input = getattr(block, "input", None)
                            extracted_dict = tool_input or {}
                            break

                    if is_strict_output_checks_enabled():
                        problem = output_problem(response, tool_input)
                        if problem:
                            cat_out["output_error"] = problem
                            extracted_dict = {}

                    cat_out["extracted_dict"] = extracted_dict
                    for prompt_field, raw_entry in extracted_dict.items():
                        if raw_entry is None:
                            continue
                        display_key = prompt_to_display.get(prompt_field)
                        if not display_key or display_key not in cat_fields:
                            continue

                        if isinstance(raw_entry, dict) and "value" in raw_entry:
                            raw_val = raw_entry.get("value")
                            quote = raw_entry.get("quote")
                            page = raw_entry.get("page")
                        else:
                            raw_val = raw_entry
                            quote = None
                            page = None

                        if raw_val is None:
                            continue

                        # A nested object is never a field value; formatting it would
                        # turn it into text such as "{...}%".
                        if isinstance(raw_val, dict) and is_strict_output_checks_enabled():
                            cat_out["output_error"] = ErrorCode.MALFORMED_OUTPUT
                            continue

                        cat_out["fields"][display_key] = {
                            "value": raw_val,
                            "raw_value": raw_val,
                            "quote": quote,
                            "page": page,
                            "confidence": 0.85,
                            "source": "llm",
                            "scoped_text": scoped_text,
                        }

                    cat_out["ok"] = True
                    break
            except Exception as exc:
                err_info = classify_anthropic_error(exc)
                cat_out["error"] = err_info
                cat_out["status"] = err_info["type"]
                logger.error(
                    "[LLM_FALLBACK][Role 1] Category '%s' failed via gateway: code=%s type=%s status=%s msg=%s",
                    cat, err_info.get("code"), err_info["type"], err_info.get("status"), err_info["message"]
                )
                abort_event.set()
                return cat_out

            return cat_out

        def _apply_cat_outcome(cat: str, cat_out: Dict[str, Any]) -> bool:
            if not cat_out.get("ok"):
                err_info = cat_out.get("error")
                status_str = cat_out.get("status", "llm_unavailable")
                if err_info:
                    self.last_error = err_info
                    self.llm_status = status_str
                    results["_llm_status"] = status_str
                    results["_last_error"] = err_info
                cat_idx = sorted_categories.index(cat)
                for remaining_cat in sorted_categories[cat_idx:]:
                    if remaining_cat not in self.failed_categories:
                        self.failed_categories.append(remaining_cat)
                results["_failed_categories"] = list(self.failed_categories)
                return False

            if cat_out.get("output_error"):
                # Recorded as a code only: llm_status is deliberately left unchanged.
                self.last_error = output_error(cat_out["output_error"])
                results["_last_error"] = self.last_error
                if cat not in self.failed_categories:
                    self.failed_categories.append(cat)

            results[f"_raw_tool_call_{cat}"] = cat_out["extracted_dict"]
            results[f"_scoped_text_{cat}"] = cat_out["scoped_text"]
            for disp_key, val_obj in cat_out["fields"].items():
                results[disp_key] = val_obj
            return True

        ready_categories: List[Tuple[str, List[str], str]] = []
        pages_by_cat: Dict[str, List[int]] = {}
        for cat in sorted_categories:
            cat_fields = category_batches[cat]
            if self.llm_status == "llm_unavailable":
                cat_idx = sorted_categories.index(cat)
                for remaining_cat in sorted_categories[cat_idx:]:
                    if remaining_cat not in self.failed_categories:
                        self.failed_categories.append(remaining_cat)
                break

            if self.total_budget_weighted_tokens >= LLM_TOKEN_BUDGET_PER_TENDER:
                logger.warning(
                    "[LLM_FALLBACK][Role 1] Token budget reached (%.0f / %d cost-weighted tokens, %d raw tokens). Skipping category '%s' (%d fields: %s)",
                    self.total_budget_weighted_tokens,
                    LLM_TOKEN_BUDGET_PER_TENDER,
                    self.total_raw_processing_tokens,
                    cat,
                    len(cat_fields),
                    cat_fields
                )
                cat_idx = sorted_categories.index(cat)
                for remaining_cat in sorted_categories[cat_idx:]:
                    if remaining_cat not in self.failed_categories:
                        self.failed_categories.append(remaining_cat)
                break

            if self.is_time_budget_exceeded():
                logger.error(
                    "[LLM_FALLBACK][Role 1] Global LLM time budget (%.1fs) exceeded before category '%s'. Stopping all LLM calls.",
                    self.time_budget_sec, cat
                )
                self.llm_status = "timeout"
                self.last_error = {"class": "TimeoutError", "status": 408, "type": "timeout", "message": "Global LLM time budget exceeded", "detail": "Global time budget exceeded"}
                results["_llm_status"] = "timeout"
                results["_last_error"] = self.last_error

                cat_idx = sorted_categories.index(cat)
                for remaining_cat in sorted_categories[cat_idx:]:
                    if remaining_cat not in self.failed_categories:
                        self.failed_categories.append(remaining_cat)
                results["_failed_categories"] = list(self.failed_categories)
                return results

            scoped_text, cat_pages = extract_scoped_context_with_pages(atc_full_text, cat)
            if not scoped_text or not scoped_text.strip():
                logger.warning(
                    "[SCOPED_CONTEXT][Role 1] Category '%s' section not found; marking 'not_found' without calling LLM.", cat
                )
                if cat not in self.failed_categories:
                    self.failed_categories.append(cat)
                results[f"_status_{cat}"] = "not_found"
                continue

            pages_by_cat[cat] = cat_pages
            logger.info(
                "[SCOPED_CONTEXT][Role 1] Category '%s' (%d fields: %s): Scoped %d chars from %d full doc chars (pages=%s)",
                cat, len(cat_fields), cat_fields, len(scoped_text), len(atc_full_text), cat_pages,
            )
            ready_categories.append((cat, cat_fields, scoped_text))

        if pages_by_cat:
            results["_pages_sent"] = pages_by_cat

        if ready_categories:
            from app.services.llm_efficiency import check_cache_prefix_floor

            check_cache_prefix_floor(
                role="role1",
                model=self.role1_model,
                tools=[tool_spec],
                system=[{"type": "text", "text": static_system_text, "cache_control": {"type": "ephemeral"}}],
            )
            # Wave 1: Run the highest-priority ready category first to warm the Anthropic prompt cache
            # and fail fast on non-retryable auth/quota errors without firing duplicate calls.
            first_cat, first_fields, first_scoped = ready_categories[0]
            first_out = _run_category_call(first_cat, first_fields, first_scoped)
            if not _apply_cat_outcome(first_cat, first_out):
                return results

            remaining_ready = ready_categories[1:]
            if remaining_ready:
                # Re-check budget and time before launching Wave 2
                eligible_wave2: List[Tuple[str, List[str], str]] = []
                for cat, cat_fields, scoped_text in remaining_ready:
                    if self.total_budget_weighted_tokens >= LLM_TOKEN_BUDGET_PER_TENDER:
                        logger.warning(
                            "[LLM_FALLBACK][Role 1] Token budget reached (%.0f / %d cost-weighted tokens, %d raw tokens). Skipping category '%s' (%d fields: %s)",
                            self.total_budget_weighted_tokens,
                            LLM_TOKEN_BUDGET_PER_TENDER,
                            self.total_raw_processing_tokens,
                            cat,
                            len(cat_fields),
                            cat_fields
                        )
                        cat_idx = sorted_categories.index(cat)
                        for remaining_cat in sorted_categories[cat_idx:]:
                            if remaining_cat not in self.failed_categories:
                                self.failed_categories.append(remaining_cat)
                        break
                    if self.is_time_budget_exceeded():
                        self.llm_status = "timeout"
                        self.last_error = {"class": "TimeoutError", "status": 408, "type": "timeout", "message": "Global LLM time budget exceeded", "detail": "Global time budget exceeded"}
                        results["_llm_status"] = "timeout"
                        results["_last_error"] = self.last_error
                        cat_idx = sorted_categories.index(cat)
                        for remaining_cat in sorted_categories[cat_idx:]:
                            if remaining_cat not in self.failed_categories:
                                self.failed_categories.append(remaining_cat)
                        results["_failed_categories"] = list(self.failed_categories)
                        return results
                    eligible_wave2.append((cat, cat_fields, scoped_text))

                parallel_enabled = os.getenv("LLM_PARALLEL_CATEGORIES", "false").lower() == "true"
                max_llm_workers = max(1, int(os.getenv("VOLKSAI_LLM_CONCURRENCY", "4"))) if parallel_enabled else 1
                if len(eligible_wave2) == 1 or max_llm_workers == 1:
                    for cat, cat_fields, scoped_text in eligible_wave2:
                        if self.total_budget_weighted_tokens >= LLM_TOKEN_BUDGET_PER_TENDER:
                            cat_idx = sorted_categories.index(cat)
                            for remaining_cat in sorted_categories[cat_idx:]:
                                if remaining_cat not in self.failed_categories:
                                    self.failed_categories.append(remaining_cat)
                            break
                        if self.is_time_budget_exceeded():
                            self.llm_status = "timeout"
                            self.last_error = {"class": "TimeoutError", "status": 408, "type": "timeout", "message": "Global LLM time budget exceeded", "detail": "Global time budget exceeded"}
                            results["_llm_status"] = "timeout"
                            results["_last_error"] = self.last_error
                            cat_idx = sorted_categories.index(cat)
                            for remaining_cat in sorted_categories[cat_idx:]:
                                if remaining_cat not in self.failed_categories:
                                    self.failed_categories.append(remaining_cat)
                            results["_failed_categories"] = list(self.failed_categories)
                            return results
                        cat_out = _run_category_call(cat, cat_fields, scoped_text)
                        if not _apply_cat_outcome(cat, cat_out):
                            return results
                elif eligible_wave2:
                    with concurrent.futures.ThreadPoolExecutor(max_workers=min(max_llm_workers, len(eligible_wave2))) as pool:
                        fut_by_cat = {
                            cat: pool.submit(
                                contextvars.copy_context().run,
                                _run_category_call,
                                cat,
                                cat_fields,
                                scoped_text,
                            )
                            for cat, cat_fields, scoped_text in eligible_wave2
                        }
                        for cat, _, _ in eligible_wave2:
                            cat_out = fut_by_cat[cat].result()
                            if not _apply_cat_outcome(cat, cat_out):
                                return results

        if self.failed_categories:
            results["_failed_categories"] = list(self.failed_categories)

        # ─── Workstream C: Two-Step Evidence Verification + Single Batched Repair ───
        from app.services.evidence_verifier import (
            build_verification_summary,
            parse_page_tagged_dict,
            verify_quote_and_value,
        )

        parsed_pages = page_texts if page_texts is not None else parse_page_tagged_dict(atc_full_text)
        evidences: Dict[str, Dict[str, Any]] = {}
        failed_for_repair: List[Tuple[str, Dict[str, Any], Dict[str, Any]]] = []

        candidate_keys = [k for k in list(results.keys()) if not k.startswith("_") and isinstance(results[k], dict)]
        for disp_key in candidate_keys:
            item = results[disp_key]
            raw_val = item.get("raw_value")
            quote = item.get("quote")
            page = item.get("page")

            if require_evidence or quote is not None:
                ev = verify_quote_and_value(
                    value=raw_val,
                    quote=quote,
                    page=page,
                    page_texts=parsed_pages,
                    field_name=disp_key,
                    repaired=False,
                )
                if ev.get("verified"):
                    formatter = FIELD_PROMPT_MAP[disp_key][3]
                    norm_or_raw = ev.get("value") if ev.get("value") is not None else raw_val
                    formatted_val = formatter(norm_or_raw) if callable(formatter) else str(norm_or_raw)
                    if formatted_val is not None and str(formatted_val).strip():
                        item["value"] = formatted_val
                        evidences[disp_key] = ev
                        _save_memory(disp_key, str(raw_val), formatted_val, detected_type, confidence=0.85)
                    else:
                        results.pop(disp_key, None)
                else:
                    failed_for_repair.append((disp_key, item, ev))
            else:
                formatter = FIELD_PROMPT_MAP[disp_key][3]
                formatted_val = formatter(raw_val) if callable(formatter) else str(raw_val)
                if formatted_val is not None and str(formatted_val).strip():
                    item["value"] = formatted_val
                    _save_memory(disp_key, str(raw_val), formatted_val, detected_type, confidence=0.85)
                else:
                    results.pop(disp_key, None)

        REPAIR_MIN_BUDGET_SEC = 5.0
        if failed_for_repair:
            if self.remaining_time_budget() >= REPAIR_MIN_BUDGET_SEC and self.llm_status == "ok":
                repair_lines = []
                repair_snippets = []
                seen_snippets: Set[str] = set()
                for disp_key, item, ev in failed_for_repair:
                    prompt_f, _, desc, _ = FIELD_PROMPT_MAP[disp_key]
                    repair_lines.append(
                        f"- `{prompt_f}` ({disp_key}): previous attempt failed ({ev.get('reason')}). {desc}"
                    )
                    st = item.get("scoped_text") or ""
                    if st and st not in seen_snippets:
                        seen_snippets.add(st)
                        repair_snippets.append(st)

                repair_prompt = (
                    "REPAIR PASS: The following extracted fields failed quote/value verification.\n"
                    "Re-extract ONLY these fields returning exact `{value, quote, page}` where `quote` is a verbatim "
                    "substring of the tender text containing the value, or return `null` if not literally present.\n\n"
                    "Failed fields:\n" + "\n".join(repair_lines) + "\n\n"
                    "Scoped Tender Clauses:\n--- START OF RELEVANT CLAUSES ---\n"
                    + "\n\n".join(repair_snippets)[:SCOPED_CONTEXT_MAX_CHARS_BEC]
                    + "\n--- END OF RELEVANT CLAUSES ---"
                )
                try:
                    repair_timeout = min(self.timeout, max(1.0, self.remaining_time_budget()))
                    repair_resp = self.gateway.call_messages(
                        role="role1",
                        client=self.client,
                        timeout=repair_timeout,
                        max_retries=1,
                        time_budget_remaining_fn=self.remaining_time_budget,
                        stage_name="llm_role1:repair",
                        model=self.role1_model,
                        max_tokens=ROLE_1_MAX_TOKENS,
                        system=[{"type": "text", "text": static_system_text, "cache_control": {"type": "ephemeral"}}],
                        messages=[{"role": "user", "content": repair_prompt}],
                        tools=[tool_spec],
                        tool_choice={"type": "tool", "name": "extract_missing_fields"},
                    )
                    if hasattr(repair_resp, "usage") and repair_resp.usage:
                        self.record_usage(repair_resp.usage, role="role1")

                    repaired_dict: Dict[str, Any] = {}
                    for block in getattr(repair_resp, "content", []) or []:
                        if getattr(block, "type", "") == "tool_use" and getattr(block, "name", "") == "extract_missing_fields":
                            repaired_dict = getattr(block, "input", {}) or {}
                            break

                    for disp_key, item, orig_ev in failed_for_repair:
                        prompt_f = FIELD_PROMPT_MAP[disp_key][0]
                        rep_entry = repaired_dict.get(prompt_f)
                        if isinstance(rep_entry, dict) and "value" in rep_entry:
                            r_val = rep_entry.get("value")
                            r_quote = rep_entry.get("quote")
                            r_page = rep_entry.get("page")
                        else:
                            r_val = rep_entry
                            r_quote = None
                            r_page = None

                        if r_val is None:
                            results.pop(disp_key, None)
                            evidences[disp_key] = orig_ev
                            continue

                        ev2 = verify_quote_and_value(
                            value=r_val,
                            quote=r_quote,
                            page=r_page,
                            page_texts=parsed_pages,
                            field_name=disp_key,
                            repaired=True,
                        )
                        if ev2.get("verified"):
                            formatter = FIELD_PROMPT_MAP[disp_key][3]
                            norm_or_raw = ev2.get("value") if ev2.get("value") is not None else r_val
                            formatted_val = formatter(norm_or_raw) if callable(formatter) else str(norm_or_raw)
                            if formatted_val is not None and str(formatted_val).strip():
                                item["value"] = formatted_val
                                item["raw_value"] = r_val
                                item["quote"] = ev2.get("quote")
                                item["page"] = ev2.get("page")
                                evidences[disp_key] = ev2
                                _save_memory(disp_key, str(r_val), formatted_val, detected_type, confidence=0.85)
                                continue
                        results.pop(disp_key, None)
                        evidences[disp_key] = ev2
                except Exception as rep_exc:
                    logger.warning("[LLM_REPAIR][Role 1] Repair call failed; nulling failed fields: %s", rep_exc)
                    for disp_key, _, orig_ev in failed_for_repair:
                        results.pop(disp_key, None)
                        evidences[disp_key] = orig_ev
            else:
                logger.info(
                    "[LLM_REPAIR][Role 1] Skipping repair for %d field(s) (remaining_budget=%.2fs)",
                    len(failed_for_repair), self.remaining_time_budget(),
                )
                for disp_key, _, orig_ev in failed_for_repair:
                    results.pop(disp_key, None)
                    evidences[disp_key] = orig_ev

        if evidences:
            results["_evidence"] = evidences
            results["_verification_summary"] = build_verification_summary(evidences)

        st1 = self.stages_usage.get("missing_field_fallback", {})
        logger.info(
            "[LLM_SUMMARY] role=role1 model=%s calls=%d input_tokens=%d output_tokens=%d cache_creation_tokens=%d cache_read_tokens=%d est_cost_usd=%.6f status=%s",
            self.role1_model,
            st1.get("calls_count", 0),
            st1.get("input_tokens", 0),
            st1.get("output_tokens", 0),
            st1.get("cache_creation_tokens", 0),
            st1.get("cache_read_tokens", 0),
            st1.get("estimated_cost_usd", 0.0),
            self.llm_status,
        )
        logger.info("[LLM_FALLBACK][Role 1] Successfully resolved %d/%d fields via Claude", len(results), len(known_missing))
        return results

    # ─────────────────────────────────────────────────────────────────────────
    # ROLE 2: Ambiguity Resolution (Clause Scoping & Reasoning)
    # ─────────────────────────────────────────────────────────────────────────
    def resolve_ambiguous_fields(
        self,
        full_text: str,
        candidates: Dict[str, Any],
        doc_type: Optional[str] = None,
        *,
        page_texts: Optional[Dict[Tuple[str, int], str]] = None,
        require_evidence: bool = False,
    ) -> Dict[str, Dict[str, Any]]:
        """
        Role 2: Re-evaluates ambiguity-prone fields against scoped document clauses using Claude Sonnet 5.
        Either confirms the regex candidate or overrides it with a corrected value and reasoning.
        Enforces ROLE_2_MAX_TOKENS and prompt caching.
        """
        if (
            not self.enabled
            or self.llm_status in ("llm_unavailable", "auth_error", "permission_denied", "circuit_open", "not_configured")
            or self.is_time_budget_exceeded()
        ):
            if self.is_time_budget_exceeded():
                self.llm_status = "llm_unavailable"
                if "ambiguity_resolution" not in self.failed_categories:
                    self.failed_categories.append("ambiguity_resolution")
            return {}

        fields_to_check = [f for f in AMBIGUITY_PRONE_FIELDS if f in candidates]
        if not fields_to_check or not full_text or not full_text.strip():
            return {}

        logger.info(
            "[LLM_AMBIGUITY][Role 2] Reviewing %d ambiguity-prone fields via Claude (%s): %s",
            len(fields_to_check), self.role2_model, fields_to_check,
        )

        # Build scoped context for all requested fields
        scoped_contexts = []
        r2_pages_sent: Set[int] = set()
        for f in fields_to_check:
            ctx, f_pages = extract_scoped_context_with_pages(full_text, f)
            if ctx:
                scoped_contexts.append(f"### Scoped Context for `{f}`:\n{ctx}")
                r2_pages_sent.update(f_pages)

        combined_scoped_text = "\n\n".join(scoped_contexts)
        if not combined_scoped_text.strip():
            combined_scoped_text = full_text[:15000]

        tool_spec = _build_ambiguity_tool_schema()
        tool_spec["cache_control"] = {"type": "ephemeral"}

        field_prompts = []
        for f in fields_to_check:
            cand_val = candidates.get(f)
            desc = AMBIGUITY_FIELD_DEFINITIONS.get(f, "Tender qualification attribute.")
            field_prompts.append(
                f"- Field: `{f}`\n"
                f"  Current Candidate Value: {cand_val!r}\n"
                f"  Target Meaning & Business Rule: {desc}"
            )

        system_blocks = [
            {
                "type": "text",
                "text": (
                    "You are an expert procurement auditor reviewing candidate fields extracted from an Indian government tender.\n"
                    "Layer 1 regex extraction may have matched legal boilerplate or the wrong milestone schedule.\n"
                    "Evaluate each candidate value against the scoped clauses to either confirm or override with reasoning."
                ),
                "cache_control": {"type": "ephemeral"},
            }
        ]

        user_prompt = (
            "Review each candidate field below against the provided scoped tender clauses:\n"
            "1. If the candidate value is accurate and matches the tender-specific criteria, choose action='confirm'.\n"
            "2. If the candidate value is wrong (e.g. GCC boilerplate 'Positive' when BEC declares financial criteria exempt), "
            "choose action='override', provide the corrected 'resolved_value', and a clear one-line 'reasoning'. "
            "CRITICAL: Never invent, extrapolate, or hallucinate figures not literally present in the scoped clauses.\n"
            "3. SPECIAL RULE FOR DELIVERY TIME FIELDS (delivery_time_supply_display, delivery_time_installation_display):\n"
            "   - If no distinct supply-only or installation-only figure is literally stated in the scoped clauses, "
            "choose action='override' with resolved_value=null for that field.\n"
            "   - Only return 'Inclusive (SITC Scope)' for delivery_time_installation_display when the document "
            "explicitly states installation is included in the supply period.\n"
            "   - NEVER return a number with attached qualifying prose (such as '{candidate_days} (total completion)' or any prose explanation). "
            "Return either a clean formatted string with 'Days' (e.g. '90 Days'), 'Inclusive (SITC Scope)', or null.\n\n"
            "Fields to review:\n" + "\n\n".join(field_prompts) + "\n\n"
            "Scoped Tender Clauses:\n--- START OF RELEVANT CLAUSES ---\n"
            f"{combined_scoped_text}\n--- END OF RELEVANT CLAUSES ---"
        )

        from app.services.llm_efficiency import check_cache_prefix_floor

        check_cache_prefix_floor(
            role="role2",
            model=self.role2_model,
            tools=[tool_spec],
            system=system_blocks,
        )

        r2_extra_kwargs: Dict[str, Any] = {}
        if supports_effort(self.role2_model):
            # Set explicitly: Sonnet's default is "high", too much for a short confirm/override review.
            effort = os.getenv("LLM_ROLE2_THINKING_EFFORT", "low").strip().lower()
            if effort not in ("low", "medium", "high"):
                effort = "low"
            r2_extra_kwargs["output_config"] = {"effort": effort}
            if os.getenv("LLM_ROLE2_THINKING_BETWEEN_TOOLS", "false").lower() == "true":
                r2_extra_kwargs["thinking"] = {"type": "between_tools"}

        try:
            response = self.gateway.call_messages(
                role="role2",
                client=self.client,
                time_budget_remaining_fn=self.remaining_time_budget,
                stage_name="llm_role2:ambiguity_resolution",
                model=self.role2_model,
                max_tokens=ROLE_2_MAX_TOKENS,
                system=system_blocks,
                messages=[{"role": "user", "content": user_prompt}],
                tools=[tool_spec],
                tool_choice={"type": "auto"},
                **r2_extra_kwargs,
            )

            if hasattr(response, "usage") and response.usage:
                self.record_usage(response.usage, role="role2")
                logger.info(
                    "[LLM_AMBIGUITY][Role 2] Token usage: %d in / %d out (Est. total cost: $%.5f USD)",
                    response.usage.input_tokens, response.usage.output_tokens, self.total_cost_usd
                )

            decisions_list: List[Dict[str, Any]] = []
            raw_role2_tool_call: Dict[str, Any] = {}
            tool_input: Any = None
            for block in response.content:
                if getattr(block, "type", "") == "tool_use" and getattr(block, "name", "") == "resolve_ambiguous_fields":
                    tool_input = getattr(block, "input", None)
                    input_data = tool_input or {}
                    raw_role2_tool_call = input_data
                    decisions_list = input_data.get("decisions", [])
                    break

            if is_strict_output_checks_enabled():
                problem = output_problem(response, tool_input)
                if not problem and not isinstance(tool_input.get("decisions"), list):
                    problem = ErrorCode.MALFORMED_OUTPUT
                if problem:
                    self.last_error = output_error(problem)
                    if "ambiguity_resolution" not in self.failed_categories:
                        self.failed_categories.append("ambiguity_resolution")
                    return {"_last_error": self.last_error}

            results: Dict[str, Dict[str, Any]] = {}
            if r2_pages_sent:
                results["_pages_sent"] = sorted(r2_pages_sent)
            if raw_role2_tool_call:
                results["_raw_tool_call_role2"] = raw_role2_tool_call
            for d in decisions_list:
                f_name = d.get("field_name")
                if not f_name or f_name not in fields_to_check:
                    continue
                action = d.get("action", "confirm")
                resolved_val = d.get("resolved_value")
                reasoning = d.get("reasoning", "")
                quote = d.get("quote")
                page = d.get("page")

                results[f_name] = {
                    "action": action,
                    "resolved_value": resolved_val,
                    "reasoning": reasoning,
                    "quote": quote,
                    "page": page,
                }

            if require_evidence or any(
                isinstance(v, dict) and v.get("quote") is not None
                for k, v in results.items() if not k.startswith("_")
            ):
                from app.services.evidence_verifier import (
                    build_verification_summary,
                    parse_page_tagged_dict,
                    verify_quote_and_value,
                )

                parsed_pages = page_texts if page_texts is not None else parse_page_tagged_dict(full_text)
                r2_evidences: Dict[str, Dict[str, Any]] = {}
                for k, dec in list(results.items()):
                    if k.startswith("_") or not isinstance(dec, dict):
                        continue
                    r_val = dec.get("resolved_value")
                    if r_val is None:
                        continue
                    if require_evidence or dec.get("quote") is not None:
                        ev = verify_quote_and_value(
                            value=r_val,
                            quote=dec.get("quote"),
                            page=dec.get("page"),
                            page_texts=parsed_pages,
                            field_name=k,
                            repaired=False,
                        )
                        r2_evidences[k] = ev
                        if not ev.get("verified"):
                            dec["resolved_value"] = None
                            dec["action"] = "override"
                            dec["reasoning"] = f"{dec.get('reasoning', '')} [Unverified: {ev.get('reason')}]".strip()
                if r2_evidences:
                    results["_evidence"] = r2_evidences
                    results["_verification_summary"] = build_verification_summary(r2_evidences)

            st2 = self.stages_usage.get("ambiguity_resolution", {})
            logger.info(
                "[LLM_SUMMARY] role=role2 model=%s calls=%d input_tokens=%d output_tokens=%d cache_creation_tokens=%d cache_read_tokens=%d est_cost_usd=%.6f status=%s",
                self.role2_model,
                st2.get("calls_count", 0),
                st2.get("input_tokens", 0),
                st2.get("output_tokens", 0),
                st2.get("cache_creation_tokens", 0),
                st2.get("cache_read_tokens", 0),
                st2.get("estimated_cost_usd", 0.0),
                self.llm_status,
            )
            logger.info("[LLM_AMBIGUITY][Role 2] Successfully evaluated %d decisions via Claude", len(results))
            return results

        except Exception as exc:
            status_code = getattr(exc, "status_code", None)
            err_info = classify_anthropic_error(exc)
            logger.error(
                "[LLM_AMBIGUITY][Role 2] Claude ambiguity resolution failed: type=%s, status=%s, msg=%s",
                err_info["type"], status_code, err_info["message"]
            )
            self.llm_status = err_info["type"]
            self.last_error = err_info
            if "ambiguity_resolution" not in self.failed_categories:
                self.failed_categories.append("ambiguity_resolution")
            return {
                "_llm_status": {"action": "error", "reasoning": err_info["type"]},
                "_last_error": err_info,
            }

    # Backward compatibility alias
    def resolve(
        self,
        atc_full_text: str,
        missing_fields: List[str],
        doc_type: Optional[str] = None,
    ) -> Dict[str, Any]:
        """Backward-compatible alias for resolve_missing_fields."""
        return self.resolve_missing_fields(atc_full_text, missing_fields, doc_type)

    def _detect_doc_type(self, text: str) -> str:
        """Detect tender domain/type from text keywords."""
        t = text.lower()
        if "metro" in t or "railway" in t or "dmrc" in t:
            return "METRO_RAIL"
        if "amc" in t or "annual maintenance" in t:
            return "AMC_SERVICES"
        if "battery" in t or "vrla" in t or "nicd" in t:
            return "BATTERY_ELECTRICAL"
        if "pipe" in t or "pipeline" in t:
            return "PIPELINE_MECHANICAL"
        return "GENERAL_PROCUREMENT"
