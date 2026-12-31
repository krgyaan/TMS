import asyncio
import hashlib
import logging
import os
import shutil
import sys
import tempfile
import time
import uuid
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from fastapi import APIRouter, File, Form, HTTPException, UploadFile, status
from pydantic import BaseModel

from app.services.gem_field_aliases import MAIN_FIELD_ALIASES
from app.services.pdf_parent_ingest import build_document_identity_check, ingest_parent_tender_pdf
from app.services.tms_field_mapper import map_to_tms_dto
from app.services.evidence_verifier import verify_quote_and_value
from app.services.claim_resolution import ConfidenceAssessment, FieldPolicyEngine, JsonPolicyProvider, resolve_field_candidates
from app.services.decision_timeline import attach_replay_result, replay_resolution_history, resolution_id_for
from app.services.tender_mapper import (
    FIELD_STATUS_MISSING,
    FIELD_STATUS_NOT_APPLICABLE,
    FIELD_STATUS_OK,
    FIELD_STATUS_OK_FALLBACK,
)

router = APIRouter(tags=["Extract"])
logger = logging.getLogger(__name__)
EXTRACTION_VERSION = "1.4.0"
EXTRACTION_SCHEMA_VERSION = "3"


class ResolutionReplayRequest(BaseModel):
    resolution_history: Dict[str, Any]
    policy_snapshot: Optional[Dict[str, Any]] = None


# Map internal source identifiers to canonical API sources
SOURCE_MAP: Dict[str, str] = {
    "main_tender": "regex",
    "regex": "regex",
    "atc": "atc",
    "ambiguous_preserved": "atc",
    "atc_llm": "llm",
    "llm": "llm",
    "llm_override": "llm",
    "atc_llm_override": "llm",
}

# Mapping between TMS DTO field names and Python-native extraction display keys
TMS_TO_SOURCE_KEY_MAP: Dict[str, str] = {
    # Fees & EMD
    "processingFeeAmount": "processing_fee_amount_display",
    "processingFeeModes": "processing_fee_mode_display",
    "tenderFeeAmount": "tender_fee_amount_display",
    "tenderFeeModes": "tender_fee_mode_display",
    "emdAmount": "emd_amount_display",
    "emdRequired": "emd_required_display",
    "emdModes": "emd_mode_display",
    "tenderValue": "tender_value_display",

    # Evaluation & Terms
    "bidValidityDays": "bid_validity_days_display",
    "commercialEvaluation": "commercial_evaluation_display",
    "reverseAuctionApplicable": "reverse_auction_applicable_display",
    "mafRequired": "maf_required_display",

    # Delivery Time
    "deliveryTimeSupply": "delivery_time_supply_display",
    "deliveryTimeInstallationDays": "delivery_time_installation_display",
    "deliveryTimeInstallationInclusive": "installation_inclusive_display",

    # Payment Terms
    "paymentTermsSupply": "payment_terms_supply_display",
    "paymentTermsInstallation": "payment_terms_installation_display",

    # PBG & SD
    "pbgRequired": "pbg_required_display",
    "pbgMode": "pbg_mode_display",
    "pbgPercentage": "pbg_percentage_display",
    "pbgDurationMonths": "pbg_duration_display",
    "sdMode": "sd_mode_display",
    "sdPercentage": "sd_percentage_display",
    "sdDurationMonths": "sd_duration_display",

    # LD (Liquidated Damages)
    "ldPercentagePerWeek": "ld_percentage_display",
    "maxLdPercentage": "max_ld_percentage_display",
    "ldType": "ld_type_display",

    # Physical Documents
    "physicalDocsRequired": "physical_docs_required_display",
    "physicalDocType": "physical_doc_type_display",
    "physicalDocsDeadline": "physical_docs_deadline_display",

    # Before-Bidding Requirements
    "preBidMeeting": "pre_bid_meeting_display",
    "siteVisit": "site_visit_display",
    "siteVisitRequired": "site_visit_display",
    "sampleSubmission": "sample_submission_display",
    "sampleSubmissionRequired": "sample_submission_display",

    # Make in India (MII)
    "miiPreference": "mii_preference_display",
    "miiRequired": "mii_preference_display",

    # Seller Required Documents
    "requiredDocuments": "doc_1_display",
    "doc1": "doc_1_display",
    "doc2": "doc_2_display",
    "doc3": "doc_3_display",
    "doc4": "doc_4_display",
    "doc5": "doc_5_display",
    "doc6": "doc_6_display",
    "doc7": "doc_7_display",
    "doc8": "doc_8_display",
    "doc9": "doc_9_display",

    # BEC Financial & Work Orders
    "orderValue1": "order_value_1_display",
    "orderValue2": "order_value_2_display",
    "orderValue3": "order_value_3_display",
    "avgAnnualTurnoverType": "avg_annual_turnover_type_display",
    "avgAnnualTurnoverValue": "avg_annual_turnover_value_display",
    "workingCapitalType": "working_capital_type_display",
    "workingCapitalValue": "working_capital_value_display",
    "netWorthType": "net_worth_type_display",
    "netWorthValue": "net_worth_value_display",
    "solvencyCertificateType": "solvency_certificate_type_display",
    "solvencyCertificateValue": "solvency_certificate_value_display",
    "customEligibilityCriteria": "custom_eligibility_criteria_display",
    "techEligibilityAge": "experience_years_display",

    # Selected Documents
    "technicalWorkOrders": "po_selected_documents_display",
    "commercialDocuments": "commercial_eligibility_documents_display",

    # Contacts & Address
    "clients": "client_name_1_display",
    "grievanceContact": "grievance_contact_display",
    "grievanceEmail": "grievance_email_display",
    "courierAddress": "courier_address_display",
    "gemBidEndDate": "gem_bid_end_date_display",
    "gemBidOpeningDate": "gem_bid_opening_date_display",
}

# Explicit alias map from TMS display keys and DTO field names to Layer-1 snapshot labels,
# reusing MAIN_FIELD_ALIASES to cover GeM document conventions and specific document variations.
TMS_KEY_TO_LAYER1_LABELS: Dict[str, List[str]] = {
    # Bid validity
    "bidValidityDays": MAIN_FIELD_ALIASES.get("bid_validity", []) + [
        "Bid Validity Period", "Bid Validity (Days)", "Bid Validity Days", "Bid Validity", "Validity of Offer"
    ],
    "bid_validity_days_display": MAIN_FIELD_ALIASES.get("bid_validity", []) + [
        "Bid Validity Period", "Bid Validity (Days)", "Bid Validity Days", "Bid Validity", "Validity of Offer"
    ],

    # PBG
    "pbgDurationMonths": MAIN_FIELD_ALIASES.get("pbg_duration", []) + [
        "PBG Duration (Months)", "Duration of ePBG required", "Duration of ePBG", "pbg_duration_months"
    ],
    "pbg_duration_display": MAIN_FIELD_ALIASES.get("pbg_duration", []) + [
        "PBG Duration (Months)", "Duration of ePBG required", "Duration of ePBG", "pbg_duration_months"
    ],
    "pbgPercentage": MAIN_FIELD_ALIASES.get("pbg_percentage", []) + [
        "PBG Percentage", "ePBG Percentage", "ePBG Detail", "Performance Bank Guarantee", "PBG %"
    ],
    "pbg_percentage_display": MAIN_FIELD_ALIASES.get("pbg_percentage", []) + [
        "PBG Percentage", "ePBG Percentage", "ePBG Detail", "Performance Bank Guarantee", "PBG %"
    ],
    "pbgMode": MAIN_FIELD_ALIASES.get("pbg_mode", []),
    "pbg_mode_display": MAIN_FIELD_ALIASES.get("pbg_mode", []),
    "pbgRequired": MAIN_FIELD_ALIASES.get("pbg_required", []) + [
        "PBG Required", "ePBG Detail", "Performance Bank Guarantee"
    ],
    "pbg_required_display": MAIN_FIELD_ALIASES.get("pbg_required", []) + [
        "PBG Required", "ePBG Detail", "Performance Bank Guarantee"
    ],

    # Security Deposit
    "sdPercentage": MAIN_FIELD_ALIASES.get("sd_percentage", []) + [
        "Security Deposit %", "Security Deposit Percentage", "SD Percentage"
    ],
    "sd_percentage_display": MAIN_FIELD_ALIASES.get("sd_percentage", []) + [
        "Security Deposit %", "Security Deposit Percentage", "SD Percentage"
    ],
    "sdDurationMonths": MAIN_FIELD_ALIASES.get("sd_duration", []) + [
        "Security Deposit Duration", "SD Duration (Months)"
    ],
    "sd_duration_display": MAIN_FIELD_ALIASES.get("sd_duration", []) + [
        "Security Deposit Duration", "SD Duration (Months)"
    ],
    "sdMode": MAIN_FIELD_ALIASES.get("sd_mode", []),
    "sd_mode_display": MAIN_FIELD_ALIASES.get("sd_mode", []),
    "sdRequired": MAIN_FIELD_ALIASES.get("sd_required", []) + [
        "SD Required", "Security Deposit Required", "Contract Performance Security"
    ],
    "sd_required_display": MAIN_FIELD_ALIASES.get("sd_required", []) + [
        "SD Required", "Security Deposit Required", "Contract Performance Security"
    ],

    # Payment Terms
    "paymentTermsSupply": MAIN_FIELD_ALIASES.get("payment_terms_supply", []) + [
        "Payment Terms Supply (%)", "Payment Terms Supply", "payment_terms_supply_percent"
    ],
    "payment_terms_supply_display": MAIN_FIELD_ALIASES.get("payment_terms_supply", []) + [
        "Payment Terms Supply (%)", "Payment Terms Supply", "payment_terms_supply_percent"
    ],
    "paymentTermsInstallation": MAIN_FIELD_ALIASES.get("payment_terms_installation", []) + [
        "Payment Terms Installation (%)", "Payment Terms Installation", "payment_terms_installation_percent"
    ],
    "payment_terms_installation_display": MAIN_FIELD_ALIASES.get("payment_terms_installation", []) + [
        "Payment Terms Installation (%)", "Payment Terms Installation", "payment_terms_installation_percent"
    ],

    # Delivery Time
    "deliveryTimeSupply": MAIN_FIELD_ALIASES.get("delivery_time_supply", []) + [
        "Delivery Time Supply (Days)", "Delivery Time Supply", "Delivery Period (In Days)", "Delivery Schedules", "Delivery Period", "Delivery Days"
    ],
    "delivery_time_supply_display": MAIN_FIELD_ALIASES.get("delivery_time_supply", []) + [
        "Delivery Time Supply (Days)", "Delivery Time Supply", "Delivery Period (In Days)", "Delivery Schedules", "Delivery Period", "Delivery Days"
    ],
    "deliveryTimeInstallationDays": MAIN_FIELD_ALIASES.get("delivery_time_installation", []) + [
        "Delivery Time Installation (Days)", "Delivery Time Installation"
    ],
    "delivery_time_installation_display": MAIN_FIELD_ALIASES.get("delivery_time_installation", []) + [
        "Delivery Time Installation (Days)", "Delivery Time Installation"
    ],
    "deliveryTimeInstallationInclusive": [
        "Installation Inclusive", "installation_inclusive", "installation_inclusive_display"
    ],
    "installation_inclusive_display": [
        "Installation Inclusive", "installation_inclusive", "installation_inclusive_display"
    ],

    # Commercial Evaluation & Terms
    "commercialEvaluation": [
        "Commercial Evaluation Type", "Commercial Evaluation", "evaluation_method", "commercial_evaluation", "commercial_evaluation_display"
    ],
    "commercial_evaluation_display": [
        "Commercial Evaluation Type", "Commercial Evaluation", "evaluation_method", "commercial_evaluation", "commercial_evaluation_display"
    ],
    "reverseAuctionApplicable": [
        "Reverse Auction Applicable", "Reverse Auction", "reverse_auction_enabled", "reverse_auction", "reverse_auction_applicable", "reverse_auction_applicable_display"
    ],
    "reverse_auction_applicable_display": [
        "Reverse Auction Applicable", "Reverse Auction", "reverse_auction_enabled", "reverse_auction", "reverse_auction_applicable", "reverse_auction_applicable_display"
    ],
    "mafRequired": MAIN_FIELD_ALIASES.get("maf_required", []) + [
        "MAF Required", "Manufacturer Authorization Form", "OEM Authorization Certificate"
    ],
    "maf_required_display": MAIN_FIELD_ALIASES.get("maf_required", []) + [
        "MAF Required", "Manufacturer Authorization Form", "OEM Authorization Certificate"
    ],

    # Liquidated Damages / PRS
    "ldPercentagePerWeek": MAIN_FIELD_ALIASES.get("ld_percentage_per_week", []) + [
        "LD Percentage Per Week", "Price Reduction Schedule", "PRS", "Price Reduction Schedule (PRS)", "prs_ld", "prs_rate", "Price Reduction Schedule (PRS) for Delayed Delivery"
    ],
    "ld_percentage_display": MAIN_FIELD_ALIASES.get("ld_percentage_per_week", []) + [
        "LD Percentage Per Week", "Price Reduction Schedule", "PRS", "Price Reduction Schedule (PRS)", "prs_ld", "prs_rate", "Price Reduction Schedule (PRS) for Delayed Delivery"
    ],
    "maxLdPercentage": MAIN_FIELD_ALIASES.get("max_ld_percentage", []) + [
        "Max LD Percentage", "prs_max"
    ],
    "max_ld_percentage_display": MAIN_FIELD_ALIASES.get("max_ld_percentage", []) + [
        "Max LD Percentage", "prs_max"
    ],
    "ldType": [
        "LD Type", "ld_type", "ld_type_display"
    ],
    "ld_type_display": [
        "LD Type", "ld_type", "ld_type_display"
    ],

    # EMD & Fees
    "emdAmount": MAIN_FIELD_ALIASES.get("emd_amount", []) + [
        "EMD Amount", "Earnest Money Deposit", "EMD Detail", "EMD", "Bid Security Amount", "(E) BID SECURITY"
    ],
    "emd_amount_display": MAIN_FIELD_ALIASES.get("emd_amount", []) + [
        "EMD Amount", "Earnest Money Deposit", "EMD Detail", "EMD", "Bid Security Amount", "(E) BID SECURITY"
    ],
    "emdRequired": [
        "EMD Required", "EMD Detail", "Earnest Money Deposit", "(E) BID SECURITY", "emd_required", "emd_required_display"
    ] + MAIN_FIELD_ALIASES.get("emd_amount", []),
    "emd_required_display": [
        "EMD Required", "EMD Detail", "Earnest Money Deposit", "(E) BID SECURITY", "emd_required", "emd_required_display"
    ] + MAIN_FIELD_ALIASES.get("emd_amount", []),
    "emdModes": MAIN_FIELD_ALIASES.get("emd_mode", []) + [
        "EMD Mode", "EMD Modes", "emd_mode", "emd_modes"
    ],
    "emd_mode_display": MAIN_FIELD_ALIASES.get("emd_mode", []) + [
        "EMD Mode", "EMD Modes", "emd_mode", "emd_modes"
    ],
    "tenderValue": [
        "Estimated Tender Value", "Tender Value", "tender_value", "tender_value_display"
    ],
    "tender_value_display": [
        "Estimated Tender Value", "Tender Value", "tender_value", "tender_value_display"
    ],
    "tenderFeeAmount": [
        "Tender Fee", "Tender Fee Amount", "Cost of Tender Document", "tender_fee_amount", "tender_fee_amount_display"
    ],
    "tender_fee_amount_display": [
        "Tender Fee", "Tender Fee Amount", "Cost of Tender Document", "tender_fee_amount", "tender_fee_amount_display"
    ],
    "tenderFeeModes": [
        "Tender Fee Mode", "Tender Fee Modes", "tender_fee_mode", "tender_fee_mode_display"
    ],
    "tender_fee_mode_display": [
        "Tender Fee Mode", "Tender Fee Modes", "tender_fee_mode", "tender_fee_mode_display"
    ],
    "processingFeeAmount": [
        "Processing Fee Amount", "Processing Fee", "processing_fee_amount", "processing_fee_amount_display"
    ],
    "processing_fee_amount_display": [
        "Processing Fee Amount", "Processing Fee", "processing_fee_amount", "processing_fee_amount_display"
    ],
    "processingFeeModes": [
        "Processing Fee Mode", "Processing Fee Modes", "processing_fee_mode", "processing_fee_mode_display"
    ],
    "processing_fee_mode_display": [
        "Processing Fee Mode", "Processing Fee Modes", "processing_fee_mode", "processing_fee_mode_display"
    ],

    # Physical Docs
    "physicalDocsRequired": [
        "Physical Docs Required", "Address for Submission of Physical Documents", "physical_docs_required", "physical_docs_required_display"
    ],
    "physical_docs_required_display": [
        "Physical Docs Required", "Address for Submission of Physical Documents", "physical_docs_required", "physical_docs_required_display"
    ],
    "physicalDocsDeadline": [
        "Physical Docs Deadline", "physical_docs_deadline", "physical_docs_deadline_display"
    ],
    "physical_docs_deadline_display": [
        "Physical Docs Deadline", "physical_docs_deadline", "physical_docs_deadline_display"
    ],
    "physicalDocType": [
        "Physical Doc Type", "physical_doc_type", "physical_doc_type_display"
    ],
    "physical_doc_type_display": [
        "Physical Doc Type", "physical_doc_type", "physical_doc_type_display"
    ],

    # Pre-Bid, Site Visit, Sample
    "preBidMeeting": MAIN_FIELD_ALIASES.get("pre_bid_meeting", []) + [
        "Pre-Bid Meeting Details", "Pre-Bid Date and Time", "Pre-Bid Venue", "Pre-Bid Meeting Date", "Pre-Bid Meeting", "(F) DATE, TIME & VENUE OF PRE-BID MEETING"
    ],
    "pre_bid_meeting_display": MAIN_FIELD_ALIASES.get("pre_bid_meeting", []) + [
        "Pre-Bid Meeting Details", "Pre-Bid Date and Time", "Pre-Bid Venue", "Pre-Bid Meeting Date", "Pre-Bid Meeting", "(F) DATE, TIME & VENUE OF PRE-BID MEETING"
    ],
    "siteVisit": MAIN_FIELD_ALIASES.get("site_visit", []) + [
        "Site Visit", "Site Inspection", "Site Survey", "Mandatory Site Visit", "Site Visit Required"
    ],
    "site_visit_display": MAIN_FIELD_ALIASES.get("site_visit", []) + [
        "Site Visit", "Site Inspection", "Site Survey", "Mandatory Site Visit", "Site Visit Required"
    ],
    "siteVisitRequired": MAIN_FIELD_ALIASES.get("site_visit", []) + [
        "Site Visit Required", "Site Visit", "Site Inspection"
    ],
    "sampleSubmission": MAIN_FIELD_ALIASES.get("sample_submission", []) + [
        "Sample Submission", "Sample Testing", "Sample Required"
    ],
    "sample_submission_display": MAIN_FIELD_ALIASES.get("sample_submission", []) + [
        "Sample Submission", "Sample Testing", "Sample Required"
    ],
    "sampleSubmissionRequired": MAIN_FIELD_ALIASES.get("sample_submission", []) + [
        "Sample Submission", "Sample Testing", "Sample Required"
    ],

    # MII & Preferences
    "miiPreference": MAIN_FIELD_ALIASES.get("mii_purchase_preference", []) + [
        "MII Purchase Preference", "MII Purchase Preference / एमआईआई खरीद वरीयता", "Make In India Preference"
    ],
    "mii_preference_display": MAIN_FIELD_ALIASES.get("mii_purchase_preference", []) + [
        "MII Purchase Preference", "MII Purchase Preference / एमआईआई खरीद वरीयता", "Make In India Preference"
    ],
    "miiRequired": MAIN_FIELD_ALIASES.get("mii_purchase_preference", []) + [
        "MII Purchase Preference", "Make In India Preference"
    ],

    # Seller & Work Orders Documents
    "requiredDocuments": [
        "Required Documents", "required_documents", "doc_1_display"
    ],
    "doc_1_display": [
        "Required Documents", "required_documents", "doc_1_display"
    ],

    # Financial & Technical BEC
    "techEligibilityAge": MAIN_FIELD_ALIASES.get("eligibility_criterion_years", []) + [
        "Eligibility Criterion (Years)", "Eligibility Criterion", "Years of Past Experience Required", "Experience Required", "years_of_past_experience", "experience_years_display", "eligibility_criterion_years_display"
    ],
    "experience_years_display": MAIN_FIELD_ALIASES.get("eligibility_criterion_years", []) + [
        "Eligibility Criterion (Years)", "Eligibility Criterion", "Years of Past Experience Required", "Experience Required", "years_of_past_experience", "experience_years_display", "eligibility_criterion_years_display"
    ],
    "eligibility_criterion_years_display": MAIN_FIELD_ALIASES.get("eligibility_criterion_years", []) + [
        "Eligibility Criterion (Years)", "Eligibility Criterion", "Years of Past Experience Required", "Experience Required", "years_of_past_experience", "experience_years_display", "eligibility_criterion_years_display"
    ],
    "customEligibilityCriteria": MAIN_FIELD_ALIASES.get("custom_eligibility_criteria", []) + [
        "Custom Eligibility Criteria", "custom_eligibility_criteria"
    ],
    "custom_eligibility_criteria_display": MAIN_FIELD_ALIASES.get("custom_eligibility_criteria", []) + [
        "Custom Eligibility Criteria", "custom_eligibility_criteria"
    ],

    # Contacts & Courier
    "clients": MAIN_FIELD_ALIASES.get("client_name_1", []) + [
        "Client Contacts", "Client Contact Person", "Nodal Officer", "client_name_1", "client_contacts", "client_contact_person"
    ],
    "client_name_1_display": MAIN_FIELD_ALIASES.get("client_name_1", []) + [
        "Client Contacts", "Client Contact Person", "Nodal Officer", "client_name_1", "client_contacts", "client_contact_person"
    ],
    "courierAddress": MAIN_FIELD_ALIASES.get("courier_address", []) + [
        "Courier Address", "Courier Information", "full_courier_address_with_pincode", "courier_address"
    ],
    "courier_address_display": MAIN_FIELD_ALIASES.get("courier_address", []) + [
        "Courier Address", "Courier Information", "full_courier_address_with_pincode", "courier_address"
    ],
    "grievanceContact": [
        "Grievance Contact", "grievance_contact", "grievance_contact_display"
    ],
    "grievance_contact_display": [
        "Grievance Contact", "grievance_contact", "grievance_contact_display"
    ],
    "grievanceEmail": [
        "Grievance Email", "grievance_email", "grievance_email_display"
    ],
    "grievance_email_display": [
        "Grievance Email", "grievance_email", "grievance_email_display"
    ],
    "gemBidEndDate": [
        "Bid End Date/Time", "bid_end_datetime", "Bid End Date", "Bid Submission Deadline", "Due Date & Time", "bid_due_date_time", "gem_bid_end_date_display"
    ],
    "gem_bid_end_date_display": [
        "Bid End Date/Time", "bid_end_datetime", "Bid End Date", "Bid Submission Deadline", "Due Date & Time", "bid_due_date_time", "gem_bid_end_date_display"
    ],
    "gemBidOpeningDate": [
        "Bid Opening Date/Time", "bid_opening_datetime", "Bid Opening Date & Time", "bid_opening_date_time", "gem_bid_opening_date_display"
    ],
    "gem_bid_opening_date_display": [
        "Bid Opening Date/Time", "bid_opening_datetime", "Bid Opening Date & Time", "bid_opening_date_time", "gem_bid_opening_date_display"
    ],
}


def _normalize_extracted_value_for_key(tms_key: str, raw_val: Any) -> Any:
    """Normalizes raw string extraction to typed value matching TMS DTO schema."""
    if raw_val is None or str(raw_val).strip() in ("", "None", "NA", "N/A", "Not Found", "⚠️ MISSING"):
        return None
    if isinstance(raw_val, (int, float, bool)):
        return raw_val
    s = str(raw_val).strip()

    float_keys = {
        "emdAmount", "tenderValue", "processingFeeAmount", "tenderFeeAmount",
        "orderValue1", "orderValue2", "orderValue3", "avgAnnualTurnoverValue",
        "workingCapitalValue", "netWorthValue", "solvencyCertificateValue",
        "pbgPercentage", "sdPercentage", "ldPercentagePerWeek", "maxLdPercentage",
        "paymentTermsSupply", "paymentTermsInstallation"
    }
    if tms_key in float_keys:
        from app.services.tms_field_mapper import _parse_float
        parsed = _parse_float(s)
        return parsed if parsed is not None else s

    int_keys = {
        "bidValidityDays", "deliveryTimeSupply", "deliveryTimeInstallationDays",
        "pbgDurationMonths", "sdDurationMonths", "techEligibilityAge"
    }
    if tms_key in int_keys:
        from app.services.tms_field_mapper import _parse_int
        parsed = _parse_int(s)
        return parsed if parsed is not None else s

    bool_keys = {
        "reverseAuctionApplicable", "deliveryTimeInstallationInclusive", "physicalDocsRequired",
        "siteVisitRequired", "sampleSubmissionRequired", "miiRequired"
    }
    if tms_key in bool_keys:
        s_lower = s.lower()
        if "yes" in s_lower or "true" in s_lower or "applicable" in s_lower:
            return True
        if "no" in s_lower or "false" in s_lower or "not" in s_lower:
            return False

    return s


UNLOCATED_NO_SOURCE_RECORD = "no_source_record"          # no Layer-1 record exists for this field
UNLOCATED_VALUE_CHANGED = "value_changed_after_extraction"  # snapshot exists but no longer matches the value
UNLOCATED_NO_PAGE = "no_page_recorded"                  # value matches, but the page was never captured
UNLOCATED_RULE_DERIVED = "Derived from tender rules/mode without dedicated text citation"

RULE_DERIVED_FIELDS = {
    "pbgMode",
    "siteVisit",
    "siteVisitRequired",
    "physicalDocsRequired",
    "physicalDocType",
    "physicalDocsDeadline",
    "ldType",
    "mafRequired",
}


def _has_real_page(page: Any) -> bool:
    return isinstance(page, int) and not isinstance(page, bool) and page >= 1


def _build_citation(tms_key: str, item: Dict[str, Any]) -> Dict[str, Any]:
    """Normalizes a snapshot record and states honestly whether its location is known."""
    raw = item.get("value")
    norm = _normalize_extracted_value_for_key(tms_key, raw)
    if norm is not None:
        if "raw_value" in item and item["raw_value"] is None:
            item["raw_value"] = None
        else:
            item["raw_value"] = str(raw if raw is not None else "")
        item["value"] = norm
    snippet = item.get("snippet") or None
    item["snippet"] = snippet
    if _has_real_page(item.get("page")):
        item["located"] = True
        item["unlocated_reason"] = None
    else:
        item["page"] = None
        item["located"] = False
        item["unlocated_reason"] = UNLOCATED_NO_PAGE
    return item


def _unlocated_citation(
    value: Any, source: Optional[str], is_self_classified_atc: bool, reason: str
) -> Dict[str, Any]:
    if is_self_classified_atc or source == "atc":
        document: Optional[str] = "atc"
    elif source == "regex":
        document = "main_tender"
    else:
        document = None  # LLM-resolved: no document/page attribution is known
    return {
        "value": value,
        "raw_value": None if value is None else str(value),
        "page": None,
        "snippet": None,
        "located": False,
        "unlocated_reason": reason,
        "document": document,
    }


def _normalize_for_compare(val: Any) -> Any:
    if isinstance(val, str):
        return " ".join(val.split()).casefold()
    if isinstance(val, dict):
        name = val.get("name")
        if name:
            return _normalize_for_compare(name)
        return tuple(sorted((str(k), str(v).casefold()) for k, v in val.items() if v not in (None, "")))
    return val


_BOOL_TRUE_STRINGS = frozenset({"yes", "true"})
_BOOL_FALSE_STRINGS = frozenset({"no", "false"})


def _bool_meaning(value: Any) -> Optional[bool]:
    """True/False for a bool or a YES/NO/true/false string (any case); None if neither."""
    if isinstance(value, bool):
        return value
    if isinstance(value, str):
        token = value.strip().casefold()
        if token in _BOOL_TRUE_STRINGS:
            return True
        if token in _BOOL_FALSE_STRINGS:
            return False
    return None


def _values_match(a: Any, b: Any) -> bool:
    if a is None or b is None:
        return a is None and b is None
    if isinstance(a, bool) or isinstance(b, bool):
        # A Layer-1 snapshot often stores a yes/no field as a Python bool while the DTO
        # value is 'YES'/'NO' (e.g. Morena emdRequired: False vs 'NO'). Compare meanings:
        # True == 'YES'/'true', False == 'NO'/'false'. A string that is not a yes/no token
        # never matches a bool, and opposite meanings (False vs 'YES') stay a mismatch.
        meaning_a, meaning_b = _bool_meaning(a), _bool_meaning(b)
        return meaning_a is not None and meaning_b is not None and meaning_a == meaning_b
    if isinstance(a, (int, float)) and isinstance(b, (int, float)):
        return abs(float(a) - float(b)) <= 1e-4 * max(1.0, abs(float(a)), abs(float(b)))
    if isinstance(a, list) and isinstance(b, list):
        return {repr(_normalize_for_compare(x)) for x in a} == {repr(_normalize_for_compare(x)) for x in b}
    return _normalize_for_compare(str(a) if not isinstance(a, (str, dict)) else a) == _normalize_for_compare(
        str(b) if not isinstance(b, (str, dict)) else b
    )


def _citation_supports_value(
    tms_key: str, source_field_name: Optional[str], raw_item: Optional[Dict[str, Any]], final_value: Any
) -> bool:
    """
    True when a Layer-1 snapshot record's value, projected through the same DTO
    transform as the final value, equals the final value. Any overwrite after the
    snapshot (regex BEC merge, Role 1 / Role 2 LLM writes) makes this False.
    """
    if not raw_item:
        return False
    raw_val = raw_item.get("value")
    candidates: List[Any] = []
    if source_field_name:
        try:
            candidates.append(map_to_tms_dto({source_field_name: raw_val}).get(tms_key))
        except Exception:
            pass
    candidates.append(_normalize_extracted_value_for_key(tms_key, raw_val))
    candidates.append(raw_val)
    return any(_values_match(c, final_value) for c in candidates)


def _resolve_dual_source_for_tms_key(
    tms_key: str,
    source_field_name: Optional[str],
    dual_sources: Dict[str, Any],
    is_self_classified_atc: bool,
    has_atc: bool,
    clean_value: Any,
    source: Optional[str],
    field_flags: Optional[List[Dict[str, Any]]] = None,
) -> Dict[str, Any]:
    candidates = [tms_key, tms_key.lower()]
    if source_field_name:
        base_name = source_field_name.replace("_display", "")
        with_spaces = base_name.replace("_", " ")
        candidates.extend([
            source_field_name,
            source_field_name.lower(),
            base_name,
            base_name.lower(),
            with_spaces,
            with_spaces.lower(),
            with_spaces.title(),
            base_name.replace("_percent", ""),
            base_name.replace("_percent", "").replace("_", " ").lower(),
        ])

    for k in (tms_key, source_field_name):
        if k and k in TMS_KEY_TO_LAYER1_LABELS:
            for alias in TMS_KEY_TO_LAYER1_LABELS[k]:
                candidates.extend([alias, alias.lower()])

    dual_entry = None
    for cand in candidates:
        if cand in dual_sources:
            dual_entry = dual_sources[cand]
            break
    if not dual_entry:
        lower_dual = {k.lower(): v for k, v in dual_sources.items()}
        for cand in candidates:
            if cand.lower() in lower_dual:
                dual_entry = lower_dual[cand.lower()]
                break

    # Layer-1 snapshot records for this field. Self-classified ATC tenders have
    # only one document, so any record belongs in the ATC slot.
    if is_self_classified_atc:
        raw_items: Dict[str, Optional[Dict[str, Any]]] = {
            "main_tender": None,
            "atc": (dual_entry.get("atc") or dual_entry.get("main_tender")) if dual_entry else None,
        }
    else:
        raw_items = {
            "main_tender": dual_entry.get("main_tender") if dual_entry else None,
            "atc": dual_entry.get("atc") if dual_entry else None,
        }

    items: Dict[str, Optional[Dict[str, Any]]] = {}
    for slot, item in raw_items.items():
        items[slot] = _build_citation(tms_key, dict(item)) if item else None

    present = {slot: item for slot, item in items.items() if item is not None}
    supports = {
        slot: _citation_supports_value(tms_key, source_field_name, raw_items[slot], clean_value)
        for slot in present
    }

    has_unmapped_flag = any(f.get("code") == "UNMAPPED_VALUE" for f in (field_flags or []))
    if has_unmapped_flag:
        for slot in present:
            if raw_items.get(slot):
                supports[slot] = True

    has_per_schedule_emd_flag = any(f.get("code") == "PER_SCHEDULE_EMD" for f in (field_flags or []))
    if has_per_schedule_emd_flag:
        for slot in present:
            if items.get(slot):
                items[slot]["raw_value"] = None
            supports[slot] = True

    unlocated: Optional[Dict[str, Any]] = None
    if present and not any(supports.values()):
        # Every snapshot record disagrees with the final value: the value was
        # overwritten after Layer 1 (regex BEC block, Role 1 / Role 2 LLM, DTO
        # mapping). Showing the old page/snippet would cite text that does not
        # contain the displayed value, so drop them and say so.
        items = {"main_tender": None, "atc": None}
        if clean_value is not None:
            unlocated = _unlocated_citation(clean_value, source, is_self_classified_atc, UNLOCATED_VALUE_CHANGED)
    elif not present and clean_value is not None:
        unlocated = _unlocated_citation(clean_value, source, is_self_classified_atc, UNLOCATED_NO_SOURCE_RECORD)

    main_item, atc_item = items["main_tender"], items["atc"]

    has_conflict = False
    if (
        not is_self_classified_atc
        and main_item is not None
        and atc_item is not None
        and main_item.get("value") is not None
        and atc_item.get("value") is not None
    ):
        has_conflict = not _values_match(main_item.get("value"), atc_item.get("value"))

    located = any(item.get("located") for item in (main_item, atc_item) if item)

    return {
        "self_classified_atc": bool(is_self_classified_atc),
        "has_conflict": has_conflict,
        "main_tender": main_item,
        "atc": atc_item,
        "located": located,
        "unlocated": unlocated,
    }


def _format_field_object(
    tms_key: str,
    dto_value: Any,
    source_field_name: Optional[str],
    field_statuses: Dict[str, str],
    field_sources: Dict[str, str],
    dual_sources: Optional[Dict[str, Any]] = None,
    is_self_classified_atc: bool = False,
    has_atc: bool = False,
    raw_display_value: Optional[Any] = None,
    field_flags: Optional[List[Dict[str, Any]]] = None,
    llm_evidence: Optional[Dict[str, Any]] = None,
    source_page_texts: Optional[Dict[Any, str]] = None,
    source_hashes: Optional[Dict[str, str]] = None,
    source_documents: Optional[List[Dict[str, Any]]] = None,
    ambiguous: bool = False,
) -> Dict[str, Any]:
    """
    Transforms an extracted TMS DTO field into a structured object containing:
    - value: Any (None for missing fields, or DTO-converted value)
    - confidence: "high" | "fallback" | "missing" | "not_applicable"
    - source: "regex" | "atc" | "llm" | None
    - sources: { self_classified_atc: bool, has_conflict: bool, main_tender: dict | None, atc: dict | None }
    - flags: [{ code: str, message: str, rawValue: str | null }]
    """
    status_val = field_statuses.get(source_field_name) if source_field_name else None
    raw_source = field_sources.get(source_field_name) if source_field_name else None

    flags_list = list(field_flags or [])
    if (
        tms_key == "commercialEvaluation"
        and dto_value is None
        and raw_display_value is not None
        and str(raw_display_value).strip() not in ("", "NA", "N/A", "None", "Not Found", "NOT_APPLICABLE", "Not Applicable", "⚠️ MISSING")
    ):
        raw_eval_str = str(raw_display_value).strip()
        if not any(f.get("code") == "UNMAPPED_VALUE" for f in flags_list):
            flags_list.append({
                "code": "UNMAPPED_VALUE",
                "message": f"Raw value '{raw_eval_str}' could not be mapped to known evaluation modes ('item-wise', 'overall')",
                "rawValue": raw_eval_str,
            })

    # Derive not-applicable status for fee amounts if sibling mode is not-applicable
    if (
        source_field_name == "processing_fee_amount_display"
        and field_statuses.get("processing_fee_mode_display") == FIELD_STATUS_NOT_APPLICABLE
    ):
        status_val = FIELD_STATUS_NOT_APPLICABLE
    elif (
        source_field_name == "tender_fee_amount_display"
        and field_statuses.get("tender_fee_mode_display") == FIELD_STATUS_NOT_APPLICABLE
    ):
        status_val = FIELD_STATUS_NOT_APPLICABLE

    # 1. Determine confidence & clean value using exact status constants & DTO value
    if dto_value is None:
        if (
            tms_key in ("paymentTermsSupply", "paymentTermsInstallation")
            and raw_display_value
            and str(raw_display_value).strip() not in ("", "NA", "Not Found", "None", "⚠️ MISSING", "Not Applicable")
        ):
            confidence = "high"
            clean_value = str(raw_display_value).strip()
        elif (
            status_val == FIELD_STATUS_NOT_APPLICABLE
            or (source_field_name and "not applicable" in str(field_statuses.get(source_field_name, "")).lower())
        ):
            confidence = "not_applicable"
            clean_value = None
        else:
            confidence = "missing"
            clean_value = None
    elif isinstance(dto_value, list) and len(dto_value) == 0:
        confidence = "missing"
        clean_value = []
    else:
        if dto_value == "NOT_APPLICABLE" or status_val == FIELD_STATUS_NOT_APPLICABLE:
            confidence = "not_applicable"
            # Numeric zero or dummy placeholder paired with not_applicable must map to null
            clean_value = None if (isinstance(dto_value, (int, float)) and dto_value == 0.0) else dto_value
        elif status_val == FIELD_STATUS_OK_FALLBACK:
            confidence = "fallback"
            clean_value = dto_value
        elif status_val == FIELD_STATUS_OK:
            confidence = "high"
            clean_value = dto_value
        else:
            confidence = "high"
            clean_value = dto_value

    # 2. Determine source: 'regex' | 'atc' | 'llm' | None
    has_unmapped_flag = any(f.get("code") == "UNMAPPED_VALUE" for f in flags_list)
    if (confidence == "missing" or clean_value is None) and not has_unmapped_flag:
        source: Optional[str] = None
    else:
        if not raw_source:
            source = "atc" if "atc" in str(source_field_name) else "regex"
        else:
            source_key = str(raw_source).lower().strip()
            source = SOURCE_MAP.get(source_key)
            if source is None:
                if "llm" in source_key or "override" in source_key:
                    source = "llm"
                elif "atc" in source_key:
                    source = "atc"
                elif "main" in source_key or "regex" in source_key:
                    source = "regex"
                else:
                    source = None

    if tms_key in RULE_DERIVED_FIELDS:
        source = "rule"
        sources_obj = {
            "self_classified_atc": bool(is_self_classified_atc),
            "has_conflict": False,
            "main_tender": None,
            "atc": None,
            "located": False,
            "page": None,
            "snippet": None,
            "unlocated_reason": UNLOCATED_RULE_DERIVED,
            "unlocated": {
                "value": clean_value,
                "raw_value": None if clean_value is None else str(clean_value),
                "page": None,
                "snippet": None,
                "located": False,
                "unlocated_reason": UNLOCATED_RULE_DERIVED,
                "document": None,
            },
        }
    else:
        sources_obj = _resolve_dual_source_for_tms_key(
            tms_key=tms_key,
            source_field_name=source_field_name,
            dual_sources=dual_sources or {},
            is_self_classified_atc=is_self_classified_atc,
            has_atc=has_atc,
            clean_value=clean_value,
            source=source,
            field_flags=flags_list,
        )

    # 3. Build evidence then apply the same acceptance gate to every candidate.
    if isinstance(llm_evidence, dict):
        ev_status = llm_evidence.get("status", "unverified")
        if ev_status == "unverified":
            clean_value = None
            confidence = "missing"
            source = None
            if not any(f.get("code") == "UNVERIFIED_LLM_VALUE" for f in flags_list):
                flags_list.append({
                    "code": "UNVERIFIED_LLM_VALUE",
                    "severity": "warning",
                    "message": f"LLM value rejected ({llm_evidence.get('reason') or 'unverified'})",
                })
        if llm_evidence.get("page_corrected") and not any(f.get("code") == "PAGE_CORRECTED" for f in flags_list):
            flags_list.append({
                "code": "PAGE_CORRECTED",
                "severity": "info",
                "message": f"Citation page corrected to {llm_evidence.get('page')}",
            })
        evidence_obj: Dict[str, Any] = {
            "value": None if ev_status == "unverified" else clean_value,
            "quote": llm_evidence.get("quote") or "",
            "page": llm_evidence.get("page"),
            "document": llm_evidence.get("document") or ("atc" if has_atc else "main"),
            "verified": bool(llm_evidence.get("verified", False)) and ev_status != "unverified",
            "repaired": bool(llm_evidence.get("repaired", False)),
            "status": ev_status,
        }
        if ev_status == "unverified":
            evidence_obj["rejected_value"] = llm_evidence.get("rejected_value")
            evidence_obj["reason"] = llm_evidence.get("reason")
    else:
        src_main = sources_obj.get("main_tender") if isinstance(sources_obj, dict) else None
        src_atc = sources_obj.get("atc") if isinstance(sources_obj, dict) else None
        chosen = src_atc if (isinstance(src_atc, dict) and src_atc.get("snippet")) else src_main
        ev_quote = (chosen.get("snippet") if isinstance(chosen, dict) else None) or sources_obj.get("snippet") or ""
        ev_page = (chosen.get("page") if isinstance(chosen, dict) else None) or sources_obj.get("page")
        ev_doc = "atc" if (chosen is src_atc and isinstance(src_atc, dict)) else "main"
        if tms_key in RULE_DERIVED_FIELDS:
            det_status = "rule_derived"
        elif confidence == "not_applicable":
            det_status = "not_applicable"
        elif clean_value is None:
            det_status = "missing"
        elif ev_quote and ev_page is not None:
            det_status = "verified"
        else:
            det_status = "unverified"
        evidence_obj = {
            "value": clean_value,
            "quote": ev_quote,
            "page": ev_page,
            "document": ev_doc if ev_quote else None,
            "verified": det_status == "verified",
            "repaired": False,
            "status": det_status,
        }

    candidate = clean_value
    citation_value = llm_evidence.get("rejected_value", candidate) if isinstance(llm_evidence, dict) else (raw_display_value if raw_display_value is not None else candidate)
    evidence_doc = str(evidence_obj.get("document") or "main").lower()
    evidence_page = evidence_obj.get("page")
    # Resolve a legacy role/page citation to one exact document only when the
    # quote and field association validate against exactly one manifest entry.
    acceptable_roles = {evidence_doc}
    if evidence_doc == "atc":
        acceptable_roles.update({"corrigendum", "addendum"})
    role_candidates = [d for d in (source_documents or []) if d.get("document_role") in acceptable_roles]
    matches: List[Tuple[Dict[str, Any], Dict[str, Any]]] = []
    for doc_meta in role_candidates:
        doc_id = str(doc_meta.get("document_id") or "")
        doc_hash = str(doc_meta.get("document_hash") or "")
        if not doc_id or not doc_hash or source_hashes.get(doc_id) != doc_hash:
            continue
        result = verify_quote_and_value(
            value=citation_value, quote=evidence_obj.get("quote"),
            page=evidence_page if isinstance(evidence_page, int) else None,
            document=evidence_doc, document_id=doc_id,
            page_texts=source_page_texts or {}, field_name=source_field_name,
        )
        if result.get("status") == "verified":
            matches.append((doc_meta, result))
    if len(matches) == 1:
        doc_meta, gate = matches[0]
        evidence_obj.update(document_id=doc_meta["document_id"], document_hash=doc_meta["document_hash"],
                            document=doc_meta["document_role"], document_role=doc_meta["document_role"],
                            source_filename=doc_meta.get("source_filename"))
    else:
        has_ocr_text = any(str(text or "").strip() for text in (source_page_texts or {}).values())
        gate = {"value": None, "rejected_value": citation_value, "verified": False,
                "status": "ambiguous" if len(matches) > 1 else ("unverified" if has_ocr_text else "ocr_failed"),
                "reason": "multiple_documents_match" if len(matches) > 1 else ("document_identity_unresolved" if has_ocr_text else "ocr_failed")}
    if candidate is not None and gate.get("status") == "verified":
        verified_candidate = gate.get("value")
        if isinstance(candidate, (int, float)) and isinstance(verified_candidate, (int, float)):
            consistent = abs(float(candidate) - float(verified_candidate)) < 1e-6
        else:
            consistent = str(candidate).strip().casefold() == str(verified_candidate).strip().casefold()
        if not consistent:
            gate.update(value=None, rejected_value=candidate, verified=False,
                        status="unverified", reason="normalization_mismatch")
    raw_dual_conflict = any(
        isinstance((dual_sources or {}).get(k), dict) and bool((dual_sources or {})[k].get("has_conflict"))
        for k in (tms_key, source_field_name, (source_field_name or "").replace("_display", ""))
    )
    if sources_obj.get("has_conflict") or raw_dual_conflict:
        gate.update(value=None, rejected_value=candidate, verified=False, status="conflict", reason="conflicting_documents")
    elif ambiguous:
        gate.update(value=None, rejected_value=candidate, verified=False, status="ambiguous", reason="multiple_unresolved_candidates")
    if candidate is not None and gate.get("status") != "verified":
        evidence_obj.update(gate)
        evidence_obj["document_hash"] = evidence_obj.get("document_hash")
        evidence_obj["candidate_value"] = candidate
        evidence_obj["value"] = None
        clean_value, confidence = None, "missing"
        source = "rule" if tms_key in RULE_DERIVED_FIELDS else None
        if not any(f.get("code") == "EVIDENCE_REJECTED" for f in flags_list):
            flags_list.append({"code": "EVIDENCE_REJECTED", "severity": "warning", "message": f"Candidate rejected: {gate.get('status')} ({gate.get('reason', 'evidence_not_verified')})"})
    elif candidate is not None:
        evidence_obj.update(gate)
        evidence_obj["value"] = candidate
        evidence_obj["status"] = "verified"
        evidence_obj["document_hash"] = evidence_obj.get("document_hash")
    elif clean_value is None and evidence_obj.get("status") in ("missing", "not_applicable", "rule_derived"):
        evidence_obj["status"] = "not_found" if evidence_obj.get("status") == "missing" else evidence_obj.get("status")

    return {
        "value": clean_value,
        "confidence": confidence,
        "source": source,
        "sources": sources_obj,
        "flags": flags_list,
        "evidence": evidence_obj,
    }


_EXTRACT_SEMAPHORE: Optional[asyncio.Semaphore] = None
_EXTRACT_SEMAPHORE_LIMIT: Optional[int] = None
_EXTRACT_SEMAPHORE_LOOP: Optional[int] = None


def _get_extract_semaphore() -> asyncio.Semaphore:
    global _EXTRACT_SEMAPHORE, _EXTRACT_SEMAPHORE_LIMIT, _EXTRACT_SEMAPHORE_LOOP
    limit = max(1, int(os.getenv("VOLKSAI_MAX_CONCURRENT_EXTRACTIONS", "2")))
    try:
        current_loop_id: Optional[int] = id(asyncio.get_running_loop())
    except RuntimeError:
        current_loop_id = None
    if (
        _EXTRACT_SEMAPHORE is None
        or _EXTRACT_SEMAPHORE_LIMIT != limit
        or (current_loop_id is not None and _EXTRACT_SEMAPHORE_LOOP != current_loop_id)
    ):
        _EXTRACT_SEMAPHORE = asyncio.Semaphore(limit)
        _EXTRACT_SEMAPHORE_LIMIT = limit
        _EXTRACT_SEMAPHORE_LOOP = current_loop_id
    return _EXTRACT_SEMAPHORE


def _revalidate_cached_response(
    cached_response: Dict[str, Any],
    *,
    page_texts: Dict[Any, str],
    source_hashes: Dict[str, str],
) -> Dict[str, Any]:
    """Reapply current evidence rules to a cached DTO without trusting old flags."""
    from copy import deepcopy

    response = deepcopy(cached_response)
    fields = response.get("fields") if isinstance(response, dict) else None
    if not isinstance(fields, dict):
        return response

    for key, field in fields.items():
        if not isinstance(field, dict) or field.get("value") is None:
            continue
        evidence = field.get("evidence")
        if not isinstance(evidence, dict):
            evidence = {}
        candidate = field.get("value")
        prior_candidate = evidence.get("candidate_value", evidence.get("value", candidate))
        document = str(evidence.get("document") or "").lower()
        document_id = evidence.get("document_id")
        expected_hash = source_hashes.get(str(document_id)) if document_id else None
        cited_hash = evidence.get("document_hash")
        if not expected_hash or not cited_hash or cited_hash != expected_hash:
            outcome: Dict[str, Any] = {"value": None, "rejected_value": prior_candidate, "verified": False,
                                       "status": "unverified", "reason": "document_hash_mismatch"}
        elif evidence.get("status") != "verified" or evidence.get("verified") is not True:
            outcome = {"value": None, "rejected_value": prior_candidate, "verified": False,
                       "status": "unverified", "reason": evidence.get("reason") or "cached_evidence_not_verified"}
        else:
            outcome = verify_quote_and_value(
                value=candidate,
                quote=evidence.get("quote"),
                page=evidence.get("page") if isinstance(evidence.get("page"), int) else None,
                document=document,
                document_id=str(document_id),
                page_texts=page_texts,
                field_name=TMS_TO_SOURCE_KEY_MAP.get(key),
            )
            verified_value = outcome.get("value")
            same = (
                abs(float(candidate) - float(verified_value)) < 1e-6
                if isinstance(candidate, (int, float)) and isinstance(verified_value, (int, float))
                else str(candidate).strip().casefold() == str(verified_value).strip().casefold()
            ) if outcome.get("status") == "verified" else False
            if not same:
                outcome.update(value=None, rejected_value=prior_candidate, verified=False,
                               status="unverified", reason=outcome.get("reason") or "cached_value_mismatch")

        if outcome.get("status") != "verified":
            evidence.update(outcome)
            evidence["candidate_value"] = prior_candidate
            evidence["value"] = None
            evidence["verified"] = False
            field["value"] = None
            field["confidence"] = "missing"
            field["evidence"] = evidence
            flags = field.setdefault("flags", [])
            if isinstance(flags, list) and not any(isinstance(flag, dict) and flag.get("code") == "EVIDENCE_REJECTED" for flag in flags):
                flags.append({"code": "EVIDENCE_REJECTED", "severity": "warning", "message": "Cached candidate failed current evidence validation"})

    response["missing_fields"] = sorted(set(response.get("missing_fields") or []) | {
        key for key, field in fields.items() if isinstance(field, dict) and field.get("value") is None
        and field.get("confidence") != "not_applicable"
    })
    response["extraction_version"] = EXTRACTION_VERSION
    return response


@router.post("/extract")
async def extract_tender(
    pdf_file: UploadFile = File(...),
    atc_files: List[UploadFile] = File(default=[]),
    boq_file: Optional[UploadFile] = File(None),
    supporting_files: List[UploadFile] = File(default=[]),
    user_id: Optional[int] = Form(None),
) -> Dict[str, Any]:
    """
    Extracts structured fields from an uploaded tender PDF and returns
    TMS DTO-shaped fields with merged confidence and source metadata.

    Executes:
    1. Hybrid OCR / native text extraction
    2. Document classification
    3. Spatial & regex field extraction
    4. ATC child link discovery & download (or explicit atc_files, when provided)
    5. Layer 2 LLM fallback resolution (with socket and defensive timeouts)
    6. Normalization, field precedence, and 4-tier status evaluation
    7. Pure TMS DTO transformation via map_to_tms_dto()
    8. Merging value, confidence, and source metadata under canonical TMS keys

    atc_files / boq_file: explicitly user-tagged ATC/BOQ uploads (see
    document_classifier.py). Previously accepted as multipart fields by the
    caller but never declared here, so FastAPI silently dropped them and
    ingest_parent_tender_pdf() ran on the main PDF alone -- see BUG FIX note
    below. These now take priority over heuristic ATC discovery.

    Cleans up all temporary files (uploaded PDF, page PNGs, child PDFs) upon completion.
    """
    filename = pdf_file.filename or "unknown.pdf"
    if not filename.lower().endswith(".pdf"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Invalid file type for '{filename}'. Only PDF files are supported."
        )

    job_id = f"job_{uuid.uuid4().hex[:12]}"
    from app.core.logging import request_id_ctx_var
    from app.core.timing import init_stage_timings, stage_timer
    if not request_id_ctx_var.get():
        request_id_ctx_var.set(job_id)
    correlation_id = request_id_ctx_var.get() or job_id
    init_stage_timings()
    start_time = time.time()
    logger.info(
        f"[EXTRACT_API] Starting extraction request for '{filename}' "
        f"(request_id: {correlation_id}, job_id: {job_id}, user_id: {user_id}, atc_files: {len(atc_files or [])}, "
        f"boq_file: {bool(boq_file and boq_file.filename)})"
    )

    sem = _get_extract_semaphore()
    queue_wait_sec = float(os.getenv("VOLKSAI_QUEUE_WAIT_SEC", "5.0"))
    retry_after_sec = os.getenv("VOLKSAI_RETRY_AFTER_SEC", "15")
    try:
        await asyncio.wait_for(sem.acquire(), timeout=queue_wait_sec)
    except asyncio.TimeoutError:
        logger.warning(
            f"[EXTRACT_API] Concurrency limit reached while queueing '{filename}' (job_id: {job_id}, wait={queue_wait_sec}s)"
        )
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Extraction service is at capacity. Please retry shortly.",
            headers={"Retry-After": retry_after_sec},
        )

    # Use TemporaryDirectory as context manager so all generated files
    # (temp PDF, page PNGs in pages/{job_id}, and downloaded child PDFs)
    # are completely and reliably wiped upon request completion.
    try:
        with stage_timer("extract_total", request_id=job_id):
            with tempfile.TemporaryDirectory(prefix=f"volksai_{job_id}_") as temp_dir:
                temp_dir_path = Path(temp_dir)
                temp_pdf_path = temp_dir_path / filename

                # Write uploaded content to temp disk for PyMuPDF / Tesseract access
                contents = await pdf_file.read()
                temp_pdf_path.write_bytes(contents)

                logger.info(f"[EXTRACT_API] Uploaded PDF saved to '{temp_pdf_path}' ({len(contents)} bytes)")

                # BUG FIX: atc_files/boq_file were previously accepted by the NestJS
                # caller's multipart payload but never declared as parameters here,
                # so FastAPI dropped them silently and the pipeline ran without ATC
                # content on every extraction. Save them to disk and forward their
                # paths into ingest_parent_tender_pdf() so they actually participate.
                atc_paths: List[Path] = []
                for idx, atc_upload in enumerate(atc_files or []):
                    if not atc_upload or not atc_upload.filename:
                        continue
                    atc_dest = temp_dir_path / f"atc_{idx}_{atc_upload.filename}"
                    atc_contents = await atc_upload.read()
                    atc_dest.write_bytes(atc_contents)
                    atc_paths.append(atc_dest)
                    logger.info(f"[EXTRACT_API] ATC file saved to '{atc_dest}' ({len(atc_contents)} bytes)")

                boq_path: Optional[Path] = None
                if boq_file and boq_file.filename:
                    boq_dest = temp_dir_path / f"boq_{boq_file.filename}"
                    boq_contents = await boq_file.read()
                    boq_dest.write_bytes(boq_contents)
                    boq_path = boq_dest

                supporting_paths: List[Path] = []
                for idx, supporting_upload in enumerate(supporting_files or []):
                    if not supporting_upload or not supporting_upload.filename or not supporting_upload.filename.lower().endswith(".pdf"):
                        continue
                    supporting_dest = temp_dir_path / f"support_{idx}_{supporting_upload.filename}"
                    supporting_dest.write_bytes(await supporting_upload.read())
                    supporting_paths.append(supporting_dest)
                    logger.info(f"[EXTRACT_API] BOQ file saved to '{boq_dest}' ({len(boq_contents)} bytes)")

                # Optional hash-keyed extraction cache (flag-gated, default OFF)
                from app.services.llm_efficiency import (
                    compute_extraction_cache_key,
                    get_active_feature_flags,
                    get_default_extraction_cache,
                    is_extraction_cache_enabled,
                )
                from app.services.llm_gateway import get_role_configs

                cache_key: Optional[str] = None
                if is_extraction_cache_enabled():
                    hash_parts = [contents]
                    for p in atc_paths:
                        hash_parts.append(p.read_bytes())
                    if boq_path is not None:
                        hash_parts.append(boq_path.read_bytes())
                    for supporting_path in supporting_paths:
                        hash_parts.append(supporting_path.read_bytes())
                    cache_key = compute_extraction_cache_key(
                        b"||".join(hash_parts),
                        extraction_version=EXTRACTION_VERSION,
                        schema_version=EXTRACTION_SCHEMA_VERSION,
                        active_flags=get_active_feature_flags(),
                        role_models={k: v.model for k, v in get_role_configs().items()},
                    )
                    cached_resp = get_default_extraction_cache().get(cache_key)
                    if cached_resp is not None:
                        # Cache hits must be checked against the uploaded source bytes.
                        # With multiple ATCs the current evidence contract cannot assign
                        # overlapping page numbers to a unique document, so force a miss.
                        validated_cache = None
                        if len(atc_paths) <= 1 and not supporting_paths:
                            try:
                                from app.services.pdf_text_extractor import extract_pdf_text_hybrid
                                source_page_texts: Dict[Any, str] = {}
                                source_hashes: Dict[str, str] = {}
                                main_hash = hashlib.sha256(contents).hexdigest()
                                main_id = f"main:{main_hash}"
                                source_hashes[main_id] = main_hash
                                main_pages = await asyncio.to_thread(
                                    extract_pdf_text_hybrid, str(temp_pdf_path), temp_dir_path / "cache_validate_main", 150
                                )
                                source_page_texts.update({(main_id, int(p.get("page", i + 1))): str(p.get("text") or "") for i, p in enumerate(main_pages)})
                                if atc_paths:
                                    atc_file_bytes = atc_paths[0].read_bytes()
                                    atc_pages = await asyncio.to_thread(
                                        extract_pdf_text_hybrid, str(atc_paths[0]), temp_dir_path / "cache_validate_atc", 400
                                    )
                                    atc_hash = hashlib.sha256(atc_file_bytes).hexdigest()
                                    atc_id = f"atc:{atc_hash}"
                                    source_page_texts.update({(atc_id, int(p.get("page", i + 1))): str(p.get("text") or "") for i, p in enumerate(atc_pages)})
                                    source_hashes[atc_id] = atc_hash
                                validated_cache = _revalidate_cached_response(
                                    cached_resp, page_texts=source_page_texts, source_hashes=source_hashes
                                )
                            except Exception as cache_validation_error:
                                logger.warning("[EXTRACT_CACHE] Source revalidation unavailable; treating cache entry as miss: %s", cache_validation_error)
                        if validated_cache is not None:
                            cached_resp = validated_cache
                            if isinstance(cached_resp.get("llm_diagnostics"), dict):
                                cached_resp["llm_diagnostics"]["cache_hit"] = True
                            else:
                                cached_resp["llm_diagnostics"] = {"cache_hit": True, "status": "ok", "unverified_fields": []}
                            from app.services.llm_observability import emit_request_summary_log

                            emit_request_summary_log(
                                request_id=request_id_ctx_var.get() or job_id,
                                llm_usage=cached_resp.get("llm_usage"),
                                latency_ms=int((time.time() - start_time) * 1000),
                                error_codes=[],
                                cache_hit=True,
                            )
                            logger.info("[EXTRACT_CACHE] Revalidated hit for '%s' (key=%s)", filename, cache_key[:12])
                            return cached_resp

                # Run orchestrator in threadpool to prevent blocking the async event loop
                infosheet_data: Dict[str, Any] = await asyncio.to_thread(
                    ingest_parent_tender_pdf,
                    job_id=job_id,
                    pdf_path=temp_pdf_path,
                    original_filename=filename,
                    explicit_atc_paths=atc_paths,
                    explicit_boq_path=boq_path,
                    explicit_supporting_paths=supporting_paths,
                )

                with stage_timer("response_assembly", request_id=correlation_id):
                    response = _build_extract_response_from_infosheet(
                        infosheet_data=infosheet_data,
                        has_atc_default=bool(atc_paths),
                        start_time=start_time,
                        request_id=correlation_id,
                    )

                if cache_key is not None:
                    get_default_extraction_cache().set(cache_key, response)

                from app.services.llm_observability import emit_request_summary_log

                diag = response.get("llm_diagnostics") if isinstance(response.get("llm_diagnostics"), dict) else {}
                err_codes = [diag["error_code"]] if diag.get("error_code") else []
                failed_cats = response.get("failed_categories") or []
                emit_request_summary_log(
                    request_id=correlation_id,
                    llm_usage=response.get("llm_usage"),
                    latency_ms=response.get("processing_time_ms", 0),
                    error_codes=err_codes,
                    circuit_state=diag.get("circuit_state"),
                    cache_hit=False,
                    extraction_outcome=response.get("extraction_outcome"),
                    fields_count=len(response.get("fields") or {}),
                    failed_categories_count=len(failed_cats),
                )

                logger.info(
                    f"[EXTRACT_API] Extraction complete for '{filename}' "
                    f"(request_id={correlation_id}, outcome={response.get('extraction_outcome')}, "
                    f"llm_status={response.get('llm_status')}, "
                    f"{len(response['fields'])} fields, {len(response['missing_fields'])} missing, "
                    f"{len(failed_cats)} failed_categories, {response['processing_time_ms']}ms)"
                )
                return response

    except HTTPException:
        raise
    except Exception as exc:
        logger.exception(
            "[EXTRACT_API_ERROR] Extraction pipeline failed",
            extra={
                "custom_fields": {
                    "uploaded_filename": filename,
                    "request_id": job_id,
                    "error_type": type(exc).__name__,
                }
            },
        )
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Extraction pipeline failed for '{filename}': {str(exc)}"
        )
    finally:
        sem.release()


def classify_extraction_outcome(
    infosheet_data: Dict[str, Any],
    *,
    usable_fields_count: int,
    last_error: Any = None,
) -> tuple[str, str]:
    """
    Classify extraction outcome explicitly so callers never mistake deterministic
    fallback or partial LLM failure for full AI success.

    Returns (outcome, reason) where outcome is one of:
      FULL_SUCCESS | PARTIAL_SUCCESS | DETERMINISTIC_FALLBACK | FAILED
    """
    llm_status = str(infosheet_data.get("_llm_status", "ok") or "ok")
    failed_categories = infosheet_data.get("_failed_categories") or []
    is_partial = bool(infosheet_data.get("_partial", False))

    usage = infosheet_data.get("_llm_usage") if isinstance(infosheet_data.get("_llm_usage"), dict) else {}
    stages = usage.get("stages") if isinstance(usage.get("stages"), dict) else {}
    total_llm_calls = 0
    for st in stages.values():
        if isinstance(st, dict):
            total_llm_calls += int(st.get("calls_count", 0) or 0)
    if total_llm_calls == 0 and (usage.get("input_tokens") or usage.get("output_tokens") or usage.get("total_input_tokens")):
        total_llm_calls = 1

    has_error = bool(last_error)
    non_ok_status = llm_status != "ok"

    if usable_fields_count == 0 and (has_error or non_ok_status):
        err_code = last_error.get("code") if isinstance(last_error, dict) else None
        return "FAILED", str(err_code or llm_status or "no_usable_fields")

    if total_llm_calls > 0 and not failed_categories and not has_error and not non_ok_status and not is_partial:
        return "FULL_SUCCESS", "llm_completed"

    if (total_llm_calls > 0 and (failed_categories or has_error or non_ok_status)) or is_partial:
        if non_ok_status:
            return "PARTIAL_SUCCESS", f"llm_partial:{llm_status}"
        if failed_categories:
            return "PARTIAL_SUCCESS", "llm_failed_categories"
        return "PARTIAL_SUCCESS", "pipeline_partial"

    if non_ok_status:
        reason = llm_status if llm_status.startswith("llm_") else f"llm_{llm_status}"
        return "DETERMINISTIC_FALLBACK", reason
    if has_error:
        err_code = last_error.get("code") if isinstance(last_error, dict) else None
        return "DETERMINISTIC_FALLBACK", str(err_code or "llm_error")
    if failed_categories:
        return "DETERMINISTIC_FALLBACK", "llm_categories_skipped"
    return "DETERMINISTIC_FALLBACK", "no_llm_calls_needed"


@router.post("/extract/replay", summary="Replay field decisions using verified claims only")
async def replay_extraction_decisions(payload: ResolutionReplayRequest) -> Dict[str, Any]:
    """Replay stored claim decisions without opening PDFs or invoking extraction."""
    try:
        provider = JsonPolicyProvider(config=payload.policy_snapshot) if payload.policy_snapshot else JsonPolicyProvider()
        replay = replay_resolution_history(payload.resolution_history, provider)
    except (TypeError, ValueError, KeyError) as exc:
        raise HTTPException(status_code=422, detail=f"Invalid resolution history or policy snapshot: {exc}") from exc
    return {
        "replay": replay,
        "resolution_history": attach_replay_result(payload.resolution_history, replay),
    }


def _build_extract_response_from_infosheet(
    infosheet_data: Dict[str, Any],
    has_atc_default: bool,
    start_time: float,
    request_id: Optional[str] = None,
) -> Dict[str, Any]:
    """Build the canonical POST /extract response envelope from raw infosheet_data."""
    field_statuses: Dict[str, str] = infosheet_data.get("_info_sheet_statuses", {})
    field_sources: Dict[str, str] = infosheet_data.get("_info_sheet_sources", {})
    dual_sources: Dict[str, Any] = infosheet_data.get("_dual_sources", {})
    is_self_classified_atc: bool = bool(infosheet_data.get("_self_classified_atc", False))
    has_atc: bool = bool(infosheet_data.get("_has_atc", has_atc_default))
    ambiguous_field_conflicts: Dict[str, Any] = infosheet_data.get("_ambiguous_field_conflicts", {})
    document_identity_check: Dict[str, Any] = infosheet_data.get("_document_identity_check") or build_document_identity_check(
        None, None, has_atc=has_atc, same_document=is_self_classified_atc
    )

    tms_dto: Dict[str, Any] = map_to_tms_dto(infosheet_data)
    fields: Dict[str, Any] = {}
    missing_fields: List[str] = []
    field_flags_map: Dict[str, List[Dict[str, Any]]] = infosheet_data.get("_field_flags", {})
    llm_evidence_map: Dict[str, Dict[str, Any]] = infosheet_data.get("_llm_evidence", {})
    source_page_texts: Dict[Any, str] = infosheet_data.get("_source_page_texts", {})
    source_hashes: Dict[str, str] = infosheet_data.get("_source_hashes", {})
    source_documents: List[Dict[str, Any]] = infosheet_data.get("_source_documents", [])
    policy_engine = FieldPolicyEngine()
    policy_resolution: Dict[str, Any] = {}
    from app.core.logging import request_id_ctx_var
    resolved_request_id = request_id or request_id_ctx_var.get() or None
    extraction_instance_id = resolved_request_id or str(uuid.uuid4())

    for tms_key, dto_val in tms_dto.items():
        source_key = TMS_TO_SOURCE_KEY_MAP.get(tms_key)
        if tms_key == "techEligibilityAge" and "eligibility_criterion_years_display" in field_statuses:
            source_key = "eligibility_criterion_years_display"

        field_obj = _format_field_object(
            tms_key=tms_key,
            dto_value=dto_val,
            source_field_name=source_key,
            field_statuses=field_statuses,
            field_sources=field_sources,
            dual_sources=dual_sources,
            is_self_classified_atc=is_self_classified_atc,
            has_atc=has_atc,
            raw_display_value=infosheet_data.get(source_key),
            field_flags=list(field_flags_map.get(tms_key, [])),
            llm_evidence=llm_evidence_map.get(source_key) if source_key else None,
            source_page_texts=source_page_texts,
            source_hashes=source_hashes,
            source_documents=source_documents,
            ambiguous=bool(ambiguous_field_conflicts.get(tms_key)),
        )

        if field_obj.get("value") is not None:
            decision, claims, relationships = resolve_field_candidates(
                source_key or tms_key,
                field_obj.get("sources") or {},
                llm_evidence_map.get(source_key),
                source_documents,
                source_page_texts,
                engine=policy_engine,
            )
            policy_resolution[tms_key] = {
                **decision.to_dict(),
                "resolution_id": resolution_id_for(extraction_instance_id, tms_key),
                "claims": [vars(claim) for claim in claims],
                "relationships": [vars(relationship) for relationship in relationships],
            }
            if decision.outcome == "auto_accept" and decision.accepted_claim_id:
                accepted_claim = next((claim for claim in claims if claim.claim_id == decision.accepted_claim_id), None)
                if accepted_claim is not None:
                    field_obj["value"] = accepted_claim.normalized_value
                    evidence_obj = field_obj.setdefault("evidence", {})
                    evidence_obj.update({
                        "value": accepted_claim.normalized_value,
                        "quote": accepted_claim.evidence_quote,
                        "page": accepted_claim.page_number,
                        "page_number": accepted_claim.page_number,
                        "document": accepted_claim.document_role,
                        "document_id": accepted_claim.document_id,
                        "document_hash": accepted_claim.document_hash,
                        "document_role": accepted_claim.document_role,
                        "source_filename": accepted_claim.source_filename,
                        "verified": True,
                        "status": "verified",
                    })
            else:
                rejected_value = field_obj.get("value")
                field_obj["value"] = None
                field_obj["confidence"] = "missing"
                field_obj["source"] = None
                # Keep the candidate quote/page for review, but make the public
                # evidence status agree with the accepted field value.
                evidence_obj = field_obj.setdefault("evidence", {})
                evidence_obj["rejected_value"] = rejected_value
                evidence_obj["value"] = None
                evidence_obj["verified"] = False
                evidence_obj["status"] = "unverified"
                evidence_obj["reason"] = decision.reason
                evidence_obj["candidates"] = [
                    {
                        "claim_id": claim.claim_id,
                        "value": claim.extracted_value,
                        "normalized_value": claim.normalized_value,
                        "document_id": claim.document_id,
                        "document_hash": claim.document_hash,
                        "document_role": claim.document_role,
                        "source_filename": claim.source_filename,
                        "page_number": claim.page_number,
                        "quote": claim.evidence_quote,
                    }
                    for claim in claims
                ]
                if decision.outcome in ("conflict", "ambiguous"):
                    field_obj.setdefault("sources", {})["has_conflict"] = True
                field_obj.setdefault("flags", []).append({
                    "code": "POLICY_REVIEW_REQUIRED",
                    "message": f"Field policy decision: {decision.outcome} ({decision.reason})",
                    "rawValue": None if rejected_value is None else str(rejected_value),
                })
        fields[tms_key] = field_obj

        if (
            field_obj.get("confidence") == "missing"
            or (field_obj.get("value") is None and field_obj.get("confidence") != "not_applicable")
            or field_obj.get("value") == []
        ):
            missing_fields.append(tms_key)

    from app.services.evidence_verifier import build_verification_summary
    from app.services.llm_gateway import get_default_gateway

    unverified_fields = [
        k for k, f in fields.items()
        if isinstance(f.get("evidence"), dict)
        and f["evidence"].get("status") == "unverified"
        and (f["evidence"].get("rejected_value") is not None or any(fl.get("code") == "UNVERIFIED_LLM_VALUE" for fl in f.get("flags", [])))
    ]
    repaired_fields = [
        k for k, f in fields.items()
        if isinstance(f.get("evidence"), dict) and f["evidence"].get("status") == "repaired"
    ]
    last_err_obj = infosheet_data.get("_last_error")
    llm_diagnostics = {
        "status": infosheet_data.get("_llm_status", "ok"),
        "error_code": last_err_obj.get("code") if isinstance(last_err_obj, dict) else None,
        "circuit_state": get_default_gateway().circuit_breaker.state,
        "unverified_fields": unverified_fields,
        "repaired_fields": repaired_fields,
        "verification_summary": infosheet_data.get("_llm_verification_summary")
        or build_verification_summary({
            k: f.get("evidence", {})
            for k, f in fields.items()
            if f.get("source") == "llm" or k in unverified_fields
        }),
    }

    llm_diagnostics["llm_skipped"] = (
        llm_diagnostics["status"] != "ok" or llm_diagnostics["error_code"] is not None
    )

    usable_fields_count = sum(
        1 for f in fields.values()
        if isinstance(f, dict) and f.get("value") not in (None, "", [])
    )
    extraction_outcome, outcome_reason = classify_extraction_outcome(
        infosheet_data,
        usable_fields_count=usable_fields_count,
        last_error=last_err_obj,
    )

    # Every DTO field receives a policy/history record, including fields with
    # no candidate and fields explicitly marked not applicable.
    for tms_key, field_obj in fields.items():
        if tms_key in policy_resolution:
            continue
        source_key = TMS_TO_SOURCE_KEY_MAP.get(tms_key) or tms_key
        effective_policy = policy_engine.provider.resolve(source_key)
        if field_obj.get("confidence") == "not_applicable":
            policy_resolution[tms_key] = {
                "outcome": "not_applicable", "reason": "field_not_applicable",
                "resolution_id": resolution_id_for(extraction_instance_id, tms_key),
                "policy_version": effective_policy.policy_version, "policy_hash": effective_policy.policy_hash,
                "claim_ids": [], "relationship_ids": [],
                "rule_tree": {
                    "rule_id": "field_policy_evaluation", "result": "pass",
                    "code": "field_not_applicable", "detail": "Field is explicitly marked not applicable", "children": [],
                },
            }
        else:
            empty_decision = policy_engine.evaluate(
                source_key, [], [], ConfidenceAssessment(0.0, reason="no_candidate"),
            )
            policy_resolution[tms_key] = {
                **empty_decision.to_dict(),
                "resolution_id": resolution_id_for(extraction_instance_id, tms_key),
            }

    from app.services.decision_timeline import build_resolution_history
    provider_snapshot = policy_engine.provider.snapshot() if hasattr(policy_engine.provider, "snapshot") else None
    resolution_history = build_resolution_history(
        extraction_instance_id,
        fields,
        policy_resolution,
        provider_snapshot,
    )

    processing_time_ms = int((time.time() - start_time) * 1000)
    response: Dict[str, Any] = {
        "extraction_version": EXTRACTION_VERSION,
        "fields": fields,
        "missing_fields": missing_fields,
        "processing_time_ms": processing_time_ms,
        "llm_usage": infosheet_data.get("_llm_usage"),
        "llm_status": infosheet_data.get("_llm_status", "ok"),
        "llm_diagnostics": llm_diagnostics,
        "extraction_outcome": extraction_outcome,
        "extraction_outcome_reason": outcome_reason,
        "request_id": resolved_request_id,
        "failed_categories": infosheet_data.get("_failed_categories", []),
        "last_error": last_err_obj,
        "self_classified_atc": is_self_classified_atc,
        "has_atc": has_atc,
        "ambiguous_field_conflicts": ambiguous_field_conflicts,
        "documentIdentityCheck": document_identity_check,
        "policy_resolution": policy_resolution,
        "resolution_history": resolution_history,
        "replay": {
            "available": True,
            "mode": "verified_claims_only",
            "extraction_id": extraction_instance_id,
            "policy_version": provider_snapshot.get("policy_version") if provider_snapshot else None,
        },
    }
    if infosheet_data.get("_document_statuses") is not None:
        response["documents"] = infosheet_data.get("_document_statuses", [])
    if infosheet_data.get("per_schedule_emd"):
        response["per_schedule_emd"] = infosheet_data.get("per_schedule_emd")
    if infosheet_data.get("_partial"):
        response["partial"] = True
        response["skipped_stages"] = infosheet_data.get("_skipped_stages", [])
    return response


# ---------------------------------------------------------------------------
# Phase 3: Additive Async Extraction Job API
# NOTE: Jobs are stored in an in-memory TTL dictionary suitable for a single
# Uvicorn worker process. A multi-worker deployment (--workers > 1 or multiple
# containers) will require a shared Redis store for cross-worker job state.
# ---------------------------------------------------------------------------
_EXTRACTION_JOBS: Dict[str, Dict[str, Any]] = {}
_ACTIVE_JOB_TASKS: set = set()

_STAGE_PROGRESS_MAP: Dict[str, float] = {
    "queued": 0.0,
    "parent_pdf_extract": 0.15,
    "pdf_open": 0.18,
    "page_text_native": 0.25,
    "page_ocr_render": 0.30,
    "page_ocr_engine": 0.35,
    "checkbox_extract": 0.38,
    "field_extractor:main_tender": 0.45,
    "tender_mapper:MAIN_ALIAS": 0.55,
    "child_pdf_extract_all": 0.65,
    "field_extractor:atc": 0.72,
    "tender_mapper:ATC_ALIAS": 0.78,
    "llm_role1_And_role2_total": 0.85,
    "llm_role2_consolidation": 0.92,
    "response_assembly": 0.97,
    "complete": 1.0,
}


def _prune_expired_jobs() -> None:
    ttl_sec = float(os.getenv("VOLKSAI_JOB_TTL_SEC", "3600"))
    max_entries = max(10, int(os.getenv("VOLKSAI_JOB_MAX_ENTRIES", "200")))
    now = time.time()
    expired = [
        jid for jid, meta in list(_EXTRACTION_JOBS.items())
        if (now - meta.get("created_at", now)) > ttl_sec
    ]
    for jid in expired:
        _EXTRACTION_JOBS.pop(jid, None)
    while len(_EXTRACTION_JOBS) > max_entries:
        oldest_key = next(iter(_EXTRACTION_JOBS))
        _EXTRACTION_JOBS.pop(oldest_key, None)


async def _execute_background_extraction_job(
    job_id: str,
    filename: str,
    temp_dir_path: Path,
    temp_pdf_path: Path,
    atc_paths: List[Path],
    boq_path: Optional[Path],
    supporting_paths: Optional[List[Path]] = None,
    correlation_id: Optional[str] = None,
) -> None:
    """Background worker coroutine executing extraction under the concurrency semaphore."""
    from app.core.logging import request_id_ctx_var
    from app.core.timing import init_stage_timings, stage_callback_ctx_var, stage_timer

    effective_req_id = correlation_id or job_id
    request_id_ctx_var.set(effective_req_id)
    init_stage_timings()

    def _on_stage(stage_name: str) -> None:
        job_entry = _EXTRACTION_JOBS.get(job_id)
        if not job_entry or job_entry.get("status") != "running":
            return
        job_entry["stage"] = stage_name
        if stage_name in _STAGE_PROGRESS_MAP:
            job_entry["progress"] = max(float(job_entry.get("progress", 0.0)), _STAGE_PROGRESS_MAP[stage_name])
        elif stage_name.startswith("llm_role1_cat:"):
            job_entry["progress"] = max(float(job_entry.get("progress", 0.0)), 0.88)

    stage_callback_ctx_var.set(_on_stage)
    sem = _get_extract_semaphore()
    await sem.acquire()
    start_time = time.time()
    try:
        job_entry = _EXTRACTION_JOBS.get(job_id)
        if job_entry is not None:
            job_entry["status"] = "running"
            job_entry["stage"] = "starting"
            job_entry["progress"] = 0.05

        with stage_timer("extract_total", request_id=effective_req_id):
            infosheet_data: Dict[str, Any] = await asyncio.to_thread(
                ingest_parent_tender_pdf,
                job_id=job_id,
                pdf_path=temp_pdf_path,
                original_filename=filename,
                explicit_atc_paths=atc_paths,
                explicit_boq_path=boq_path,
                explicit_supporting_paths=supporting_paths or [],
            )
            with stage_timer("response_assembly", request_id=effective_req_id):
                response = _build_extract_response_from_infosheet(
                    infosheet_data=infosheet_data,
                    has_atc_default=bool(atc_paths),
                    start_time=start_time,
                    request_id=effective_req_id,
                )

        job_entry = _EXTRACTION_JOBS.get(job_id)
        if job_entry is not None:
            job_entry["status"] = "complete"
            job_entry["stage"] = "complete"
            job_entry["progress"] = 1.0
            job_entry["documents"] = response.get("documents", [])
            job_entry["partial"] = bool(response.get("partial", False))
            job_entry["result"] = response
            job_entry["error"] = None
    except Exception as exc:
        logger.exception(
            "[EXTRACT_JOB_ERROR] Background extraction job failed",
            extra={
                "custom_fields": {
                    "uploaded_filename": filename,
                    "request_id": job_id,
                    "error_type": type(exc).__name__,
                }
            },
        )
        job_entry = _EXTRACTION_JOBS.get(job_id)
        if job_entry is not None:
            job_entry["status"] = "failed"
            job_entry["stage"] = "failed"
            job_entry["error"] = f"Extraction pipeline failed for '{filename}': {str(exc)}"
    finally:
        sem.release()
        shutil.rmtree(temp_dir_path, ignore_errors=True)


@router.post("/extract/jobs", status_code=status.HTTP_202_ACCEPTED)
async def create_extract_job(
    pdf_file: UploadFile = File(...),
    atc_files: List[UploadFile] = File(default=[]),
    boq_file: Optional[UploadFile] = File(None),
    supporting_files: List[UploadFile] = File(default=[]),
    user_id: Optional[int] = Form(None),
) -> Dict[str, Any]:
    """
    Additive async job submission endpoint. Accepts the exact same multipart
    input as POST /extract, persists uploaded files to a per-job temporary
    directory, schedules extraction in the background under the concurrency
    semaphore, and immediately returns HTTP 202 with job_id and status="queued".
    """
    filename = pdf_file.filename or "unknown.pdf"
    if not filename.lower().endswith(".pdf"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Invalid file type for '{filename}'. Only PDF files are supported."
        )

    from app.core.logging import request_id_ctx_var

    _prune_expired_jobs()
    job_id = f"job_{uuid.uuid4().hex[:12]}"
    correlation_id = request_id_ctx_var.get() or job_id
    temp_dir_path = Path(tempfile.mkdtemp(prefix=f"volksai_async_{job_id}_"))
    pending_docs: List[Dict[str, Any]] = [{"filename": filename, "role": "main", "status": "pending", "pages": 0, "reason": None}]
    try:
        temp_pdf_path = temp_dir_path / filename
        contents = await pdf_file.read()
        temp_pdf_path.write_bytes(contents)

        atc_paths: List[Path] = []
        for idx, atc_upload in enumerate(atc_files or []):
            if not atc_upload or not atc_upload.filename:
                continue
            atc_dest = temp_dir_path / f"atc_{idx}_{atc_upload.filename}"
            atc_contents = await atc_upload.read()
            atc_dest.write_bytes(atc_contents)
            atc_paths.append(atc_dest)
            pending_docs.append({"filename": atc_dest.name, "role": "atc", "status": "pending", "pages": 0, "reason": None})

        boq_path: Optional[Path] = None
        if boq_file and boq_file.filename:
            boq_dest = temp_dir_path / f"boq_{boq_file.filename}"
            boq_contents = await boq_file.read()
            boq_dest.write_bytes(boq_contents)
            boq_path = boq_dest
            pending_docs.append({"filename": boq_dest.name, "role": "boq", "status": "pending", "pages": 0, "reason": None})

        supporting_paths: List[Path] = []
        for idx, support_upload in enumerate(supporting_files or []):
            if not support_upload or not support_upload.filename:
                continue
            support_dest = temp_dir_path / f"support_{idx}_{support_upload.filename}"
            support_contents = await support_upload.read()
            support_dest.write_bytes(support_contents)
            supporting_paths.append(support_dest)
            pending_docs.append({"filename": support_dest.name, "role": "supporting", "status": "pending", "pages": 0, "reason": None})
    except Exception:
        shutil.rmtree(temp_dir_path, ignore_errors=True)
        raise

    _EXTRACTION_JOBS[job_id] = {
        "job_id": job_id,
        "request_id": correlation_id,
        "status": "queued",
        "stage": "queued",
        "progress": 0.0,
        "documents": pending_docs,
        "partial": False,
        "result": None,
        "error": None,
        "created_at": time.time(),
    }

    task = asyncio.create_task(
        _execute_background_extraction_job(
            job_id=job_id,
            filename=filename,
            temp_dir_path=temp_dir_path,
            temp_pdf_path=temp_pdf_path,
            atc_paths=atc_paths,
            boq_path=boq_path,
            supporting_paths=supporting_paths,
            correlation_id=correlation_id,
        )
    )
    _ACTIVE_JOB_TASKS.add(task)
    task.add_done_callback(_ACTIVE_JOB_TASKS.discard)
    return {
        "job_id": job_id,
        "request_id": correlation_id,
        "status": "queued",
        "documents": pending_docs,
    }


@router.get("/extract/jobs/{job_id}")
async def get_extract_job_status(job_id: str) -> Dict[str, Any]:
    """
    Poll status and result of an async extraction job submitted via POST /extract/jobs.
    Returns HTTP 404 if job_id is unknown or expired.
    """
    _prune_expired_jobs()
    job_entry = _EXTRACTION_JOBS.get(job_id)
    if job_entry is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Extraction job '{job_id}' not found or expired.",
        )
    return {
        "job_id": job_entry["job_id"],
        "request_id": job_entry.get("request_id"),
        "status": job_entry["status"],
        "stage": job_entry["stage"],
        "progress": job_entry["progress"],
        "documents": job_entry.get("documents", []),
        "partial": bool(job_entry.get("partial", False)),
        "result": job_entry["result"],
        "error": job_entry["error"],
    }

