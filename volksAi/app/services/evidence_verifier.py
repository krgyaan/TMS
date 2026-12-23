"""
Two-Step Deterministic Evidence Verifier for VolksAI (Workstream C — Trust & Verification).

Verifies every critical LLM-extracted {value, quote, page} against source text:
  Step (a): `quote` must match the source page text (whitespace, line-break hyphens,
            punctuation, and ₹ / Rs. / INR normalized; digits kept STRICT).
            If matched on a different page, updates `page` and flags `page_corrected=True`.
  Step (b): The normalized `value` (or equivalent numeric / date / percentage
            representation) must appear inside that verified `quote`.

On failure, safely nulls `value` while preserving `rejected_value`, `reason`,
and the raw `quote`/`page` for auditability.
"""
from __future__ import annotations

import re
from typing import Any, Dict, List, Optional, Tuple

from app.services.normalizer import (
    NormalizationResult,
    normalize_date,
    normalize_duration,
    normalize_inr,
    normalize_percentage,
)

REASON_QUOTE_NOT_FOUND = "quote_not_found"
REASON_VALUE_NOT_IN_QUOTE = "value_not_in_quote"
REASON_OUT_OF_BOUNDS = "out_of_bounds"
REASON_PARSE_ERROR = "parse_error"

_PAGE_TAG_RE = re.compile(r"\[(Main|ATC)\s+Page\s+(\d+)\]:", re.IGNORECASE)

# Field-to-normalizer mapping (canonical display keys)
INR_FIELDS = frozenset({
    "tender_value_display",
    "emd_amount_display",
    "tender_fee_amount_display",
    "processing_fee_amount_display",
    "order_value_1_display",
    "order_value_2_display",
    "order_value_3_display",
    "avg_annual_turnover_value_display",
    "working_capital_value_display",
    "solvency_certificate_value_display",
    "net_worth_value_display",
})

PERCENTAGE_FIELDS = frozenset({
    "pbg_percentage_display",
    "sd_percentage_display",
    "ld_percentage_display",
    "max_ld_percentage_display",
})

DURATION_FIELDS = frozenset({
    "pbg_duration_display",
    "sd_duration_display",
    "delivery_time_supply_display",
    "delivery_time_installation_display",
    "bid_validity_days_display",
})

DATE_FIELDS = frozenset({
    "physical_docs_deadline_display",
})


def parse_page_tagged_dict(page_tagged_text: str) -> Dict[Tuple[str, int], str]:
    """Parse `[Main Page N]: ...` / `[ATC Page N]: ...` into `{(doc, page): text}`."""
    pages: Dict[Tuple[str, int], str] = {}
    if not page_tagged_text:
        return pages
    matches = list(_PAGE_TAG_RE.finditer(page_tagged_text))
    if not matches:
        # Fallback: treat untagged text as ('main', 1)
        cleaned = page_tagged_text.strip()
        if cleaned:
            pages[("main", 1)] = cleaned
        return pages
    for idx, m in enumerate(matches):
        end = matches[idx + 1].start() if idx + 1 < len(matches) else len(page_tagged_text)
        doc = m.group(1).lower()
        page_num = int(m.group(2))
        pages[(doc, page_num)] = page_tagged_text[m.end():end].strip()
    return pages


def _normalize_for_quote_match(text: str) -> str:
    """
    Normalize text for deterministic substring matching:
      - Join line-break hyphens (`foo-\\nbar` -> `foobar`)
      - Normalize ₹ / Rs. / Rs / INR -> `rs `
      - Collapse whitespace and strip decorative punctuation, keeping DIGITS strict.
    """
    if not text:
        return ""
    s = str(text)
    s = re.sub(r"-\s*\n\s*", "", s)
    s = s.lower()
    s = re.sub(r"₹\s*", "rs ", s)
    s = re.sub(r"\b(?:rs\.?|inr)\s*", "rs ", s)
    # Keep alphanumeric + spaces; collapse commas inside numbers so 1,50,000 == 150000
    s = re.sub(r"(?<=\d),(?=\d)", "", s)
    s = re.sub(r"[^\w\s.%/-]", " ", s)
    s = re.sub(r"\s+", " ", s).strip()
    return s


def _match_quote_in_pages(
    quote: str,
    cited_page: Optional[int],
    cited_doc: str,
    page_texts: Dict[Tuple[str, int], str],
) -> Tuple[bool, Optional[int], str, bool]:
    """
    Step (a): Check if `quote` matches the cited page, else search all pages.
    Returns (found, actual_page, actual_doc, page_corrected).
    """
    norm_quote = _normalize_for_quote_match(quote)
    if not norm_quote or len(norm_quote) < 3:
        return False, cited_page, cited_doc, False

    # 1. Try exact cited (doc, page)
    if isinstance(cited_page, int) and (cited_doc, cited_page) in page_texts:
        if norm_quote in _normalize_for_quote_match(page_texts[(cited_doc, cited_page)]):
            return True, cited_page, cited_doc, False

    # 2. Try same page number across either doc ('main' / 'atc')
    if isinstance(cited_page, int):
        for (doc, pnum), ptext in page_texts.items():
            if pnum == cited_page and norm_quote in _normalize_for_quote_match(ptext):
                return True, pnum, doc, (doc != cited_doc)

    # 3. Search all pages; if matched elsewhere, correct page and flag
    for (doc, pnum), ptext in page_texts.items():
        if norm_quote in _normalize_for_quote_match(ptext):
            return True, pnum, doc, True

    return False, cited_page, cited_doc, False


def _run_field_normalizer(
    value: Any,
    field_name: Optional[str],
) -> Optional[NormalizationResult]:
    """Run the appropriate Indian-tender normalizer if `field_name` is typed."""
    if not field_name:
        return None
    if field_name in INR_FIELDS:
        allow_zero = field_name != "tender_value_display"
        return normalize_inr(value, allow_zero=allow_zero, field_name=field_name)
    if field_name in PERCENTAGE_FIELDS:
        return normalize_percentage(value, field_name=field_name)
    if field_name in DURATION_FIELDS:
        return normalize_duration(value)
    if field_name in DATE_FIELDS:
        return normalize_date(value)
    return None


def _value_appears_in_quote(
    raw_value: Any,
    norm_res: Optional[NormalizationResult],
    quote: str,
) -> bool:
    """
    Step (b): Verify that the normalized value (or equivalent numeric/date/pct
    representation) appears inside the verified `quote`.
    """
    norm_quote = _normalize_for_quote_match(quote)
    if not norm_quote:
        return False

    # 1. Exact/normalized string presence
    raw_norm = _normalize_for_quote_match(str(raw_value or ""))
    if raw_norm and raw_norm in norm_quote:
        return True

    # 2. Numeric / INR / percentage / duration / date equivalence
    if norm_res is not None:
        if norm_res.status in ("exempt", "not_applicable"):
            return True
        if isinstance(norm_res.value, (int, float)):
            target_num = float(norm_res.value)
            # Direct integer/float token check (commas already stripped in norm_quote)
            num_tokens = re.findall(r"\d+(?:\.\d+)?", norm_quote)
            for tok in num_tokens:
                try:
                    n = float(tok)
                except ValueError:
                    continue
                if abs(n - target_num) < 1e-6:
                    return True
                # Check Lakh / Crore / K scaled representations in quote
                if any(abs(n * m - target_num) < 1e-3 for m in (1_000.0, 100_000.0, 10_000_000.0)):
                    return True
        if norm_res.days is not None:
            # e.g. "12 Months" -> "12" in quote
            if str(norm_res.display or "").lower() in norm_quote:
                return True
            m_qty = re.search(r"\d+", str(norm_res.display or ""))
            if m_qty and m_qty.group(0) in re.findall(r"\d+", norm_quote):
                return True
        if norm_res.display and re.match(r"^\d{4}-\d{2}-\d{2}$", str(norm_res.display)):
            # ISO date 2026-07-04 -> check YYYY, MM/DD, month name in quote
            yyyy, mm, dd = str(norm_res.display).split("-")
            if yyyy in norm_quote and (
                f"{int(dd):02d}/{int(mm):02d}/{yyyy}" in norm_quote
                or f"{int(dd)}/{int(mm)}/{yyyy}" in norm_quote
                or f"{int(dd):02d}-{int(mm):02d}-{yyyy}" in norm_quote
                or f"{yyyy}-{mm}-{dd}" in norm_quote
                or str(int(dd)) in re.findall(r"\d+", norm_quote)
            ):
                return True

    # 3. Fallback for text/boolean fields: check significant alphanumeric tokens
    if isinstance(raw_value, bool):
        return True
    tokens = [t for t in re.findall(r"[a-z0-9]+", raw_norm) if len(t) >= 2]
    if tokens:
        matched = sum(1 for t in tokens if t in norm_quote)
        if matched >= max(1, (len(tokens) + 1) // 2):
            return True

    return False


def verify_quote_and_value(
    *,
    value: Any,
    quote: Optional[str],
    page: Optional[int],
    page_texts: Dict[Tuple[str, int], str],
    document: str = "main",
    field_name: Optional[str] = None,
    repaired: bool = False,
) -> Dict[str, Any]:
    """
    Execute two-step deterministic verification on `{value, quote, page}`.
    Always returns a structured evidence dict; on failure, `value` is None
    and `rejected_value` + `reason` are populated.
    """
    doc = (document or "main").lower()

    # Run normalizer & sanity bounds first
    norm_res = _run_field_normalizer(value, field_name)
    if norm_res is not None:
        if norm_res.status == "rejected":
            return {
                "value": None,
                "rejected_value": value,
                "reason": norm_res.reason or REASON_OUT_OF_BOUNDS,
                "quote": quote or "",
                "page": page,
                "document": doc,
                "verified": False,
                "repaired": False,
                "status": "unverified",
                "page_corrected": False,
            }
        if norm_res.status in ("missing", "not_applicable"):
            return {
                "value": None,
                "quote": quote or "",
                "page": page,
                "document": doc,
                "verified": True,
                "repaired": False,
                "status": norm_res.status,
                "page_corrected": False,
            }

    # Step (a): Verify quote exists in source text
    if not quote or not str(quote).strip():
        return {
            "value": None,
            "rejected_value": value,
            "reason": REASON_QUOTE_NOT_FOUND,
            "quote": "",
            "page": page,
            "document": doc,
            "verified": False,
            "repaired": False,
            "status": "unverified",
            "page_corrected": False,
        }

    found, actual_page, actual_doc, page_corrected = _match_quote_in_pages(
        quote=str(quote),
        cited_page=page,
        cited_doc=doc,
        page_texts=page_texts,
    )
    if not found:
        return {
            "value": None,
            "rejected_value": value,
            "reason": REASON_QUOTE_NOT_FOUND,
            "quote": str(quote),
            "page": page,
            "document": doc,
            "verified": False,
            "repaired": False,
            "status": "unverified",
            "page_corrected": False,
        }

    # Step (b): Verify normalized value appears inside that verified quote
    if not _value_appears_in_quote(value, norm_res, str(quote)):
        return {
            "value": None,
            "rejected_value": value,
            "reason": REASON_VALUE_NOT_IN_QUOTE,
            "quote": str(quote),
            "page": actual_page,
            "document": actual_doc,
            "verified": False,
            "repaired": False,
            "status": "unverified",
            "page_corrected": page_corrected,
        }

    final_val = norm_res.value if (norm_res is not None and norm_res.value is not None) else value
    out: Dict[str, Any] = {
        "value": final_val,
        "quote": str(quote).strip(),
        "page": actual_page,
        "document": actual_doc,
        "verified": True,
        "repaired": bool(repaired),
        "status": "repaired" if repaired else "verified",
        "page_corrected": page_corrected,
    }
    if norm_res is not None:
        if norm_res.display is not None:
            out["normalized_display"] = norm_res.display
        if norm_res.warning:
            out["warning"] = norm_res.warning
    return out


def build_verification_summary(evidences: Dict[str, Dict[str, Any]]) -> Dict[str, int]:
    """
    Compute mutually exclusive counts of `verified`, `repaired`, and `unverified`
    across all LLM evidence entries.
    """
    counts = {"verified": 0, "repaired": 0, "unverified": 0}
    for ev in (evidences or {}).values():
        if not isinstance(ev, dict):
            continue
        st = ev.get("status")
        if st == "verified":
            counts["verified"] += 1
        elif st == "repaired":
            counts["repaired"] += 1
        elif st == "unverified":
            counts["unverified"] += 1
    return counts
