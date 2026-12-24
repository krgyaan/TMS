"""Verify field evidence against its cited source page and document.

Numeric, percentage, currency, duration, and date candidates must be associated
with labels from the shared GeM field-alias contract. A number elsewhere in the
quote is not sufficient evidence for the requested field.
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
from app.services.gem_field_aliases import MAIN_FIELD_ALIASES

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
    "gem_bid_end_date_display",
    "gem_bid_opening_date_display",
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
    Returns (found, actual_page, actual_doc, page_corrected). The final value is
    never searched or repaired across pages or documents.
    """
    norm_quote = _normalize_for_quote_match(quote)
    if not norm_quote or len(norm_quote) < 3:
        return False, cited_page, cited_doc, False

    # 1. Try exact cited (doc, page)
    if isinstance(cited_page, int) and (cited_doc, cited_page) in page_texts:
        if norm_quote in _normalize_for_quote_match(page_texts[(cited_doc, cited_page)]):
            return True, cited_page, cited_doc, False

    # A citation is valid only at its declared document and page. Never repair
    # provenance by searching another page or document.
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
        return False
    tokens = [t for t in re.findall(r"[a-z0-9]+", raw_norm) if len(t) >= 2]
    if tokens:
        matched = sum(1 for t in tokens if t in norm_quote)
        if matched == len(tokens):
            return True

    return False


def _field_key(field_name: str) -> str:
    return field_name[:-8] if field_name.endswith("_display") else field_name


def _field_aliases(field_name: str) -> List[str]:
    key = _field_key(field_name)
    aliases = list(MAIN_FIELD_ALIASES.get(key, []))
    aliases.extend([key.replace("_", " "), field_name.replace("_display", "").replace("_", " ")])
    return list(dict.fromkeys(a.strip() for a in aliases if isinstance(a, str) and a.strip()))


def _label_spans(text: str) -> List[Tuple[int, int, frozenset]]:
    """Locate labels from the shared GeM alias contract, preferring longest overlaps."""
    candidates: List[Tuple[int, int, str]] = []
    for field_key, aliases in MAIN_FIELD_ALIASES.items():
        all_aliases = list(aliases) + [field_key.replace("_", " ")]
        for alias in all_aliases:
            normalized = _normalize_for_quote_match(str(alias).replace("_", " "))
            if len(re.sub(r"[^a-z]", "", normalized)) < 3:
                continue
            pattern = re.compile(r"(?<!\w)" + re.escape(normalized).replace(r"\ ", r"\s+") + r"(?!\w)")
            for match in pattern.finditer(text):
                candidates.append((match.start(), match.end(), field_key))

    candidates.sort(key=lambda item: (item[0], -(item[1] - item[0])))
    spans: List[Tuple[int, int, set]] = []
    for start, end, key in candidates:
        overlapping = next((s for s in spans if start < s[1] and end > s[0]), None)
        if overlapping is None:
            spans.append((start, end, {key}))
        elif start == overlapping[0] and end == overlapping[1]:
            overlapping[2].add(key)
    return [(start, end, frozenset(keys)) for start, end, keys in sorted(spans, key=lambda s: s[0])]


def _normalize_for_field_association(text: str) -> str:
    """Normalize OCR spacing/currency while retaining clause and table separators."""
    value = re.sub(r"-\s*\n\s*", "", str(text or "")).lower()
    value = re.sub(r"₹\s*", "rs ", value)
    value = re.sub(r"\b(?:rs\.?|inr)\s*", "rs ", value)
    value = re.sub(r"(?<=\d),(?=\d)", "", value)
    value = re.sub(r"[^\w\s.%/|:;–—-]", " ", value)
    return re.sub(r"\s+", " ", value).strip()


def _date_values_in_text(text: str) -> List[Any]:
    date_pattern = re.compile(
        r"\b(?:\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}[-/.]\d{1,2}[-/.]\d{4}|"
        r"\d{1,2}(?:st|nd|rd|th)?\s+[a-z]{3,9},?\s+\d{4})\b",
        re.IGNORECASE,
    )
    values: List[Any] = []
    for match in date_pattern.finditer(text):
        result = normalize_date(match.group(0))
        if result.status == "ok" and result.value is not None:
            values.append(result.value)
    return values


def _field_associated_values(field_name: str, quote: str) -> Tuple[bool, List[Any]]:
    """Read values from spans attached to this field's labels, bounded by peer labels."""
    key = _field_key(field_name)
    spans = _label_spans(quote)
    own = [span for span in spans if key in span[2]]
    if not own:
        return False, []

    observed: List[Any] = []
    field_kind = (
        "percentage" if field_name in PERCENTAGE_FIELDS else
        "currency" if field_name in INR_FIELDS else
        "duration" if field_name in DURATION_FIELDS else
        "date" if field_name in DATE_FIELDS else "number"
    )
    number_pattern = re.compile(r"(?<![\w.])(\d+(?:\.\d+)?)(?:\s*(%|percent\b|pct\b))", re.IGNORECASE)
    currency_pattern = re.compile(r"(?<![\w.])(\d+(?:\.\d+)?)(?:\s*(crores?|cr|lakhs?|lacs?|k))?\b(?!\s*%)", re.IGNORECASE)
    duration_pattern = re.compile(r"(?<!\w)(\d+)\s*(days?|weeks?|months?|years?|yrs?)\b", re.IGNORECASE)

    for start, end, _ in own:
        following = [span[0] for span in spans if span[0] >= end]
        boundary = min(following) if following else len(quote)
        delimiter = re.search(r";|\n|(?<!\d)\.(?!\d)", quote[end:boundary])
        if delimiter:
            boundary = end + delimiter.start()
        segment = quote[end:boundary]
        if field_kind == "percentage":
            observed.extend(float(m.group(1)) for m in number_pattern.finditer(segment))
        elif field_kind == "currency":
            for match in currency_pattern.finditer(segment):
                amount = float(match.group(1))
                scale = (match.group(2) or "").lower()
                if scale in ("crore", "crores", "cr"):
                    amount *= 10_000_000
                elif scale in ("lakh", "lakhs", "lac", "lacs"):
                    amount *= 100_000
                elif scale == "k":
                    amount *= 1_000
                observed.append(amount)
        elif field_kind == "duration":
            for match in duration_pattern.finditer(segment):
                result = normalize_duration(match.group(0))
                if result.status == "ok":
                    observed.append(result.days if result.days is not None else result.display)
        elif field_kind == "date":
            observed.extend(_date_values_in_text(segment))
        else:
            observed.extend(float(m.group(1)) for m in re.finditer(r"(?<![\w.])(\d+(?:\.\d+)?)\b", segment))

        # Also support a value immediately before a label ("5% PBG" or table cells).
        prefix = quote[max(0, start - 24):start]
        if field_kind == "percentage":
            close = list(number_pattern.finditer(prefix))
            if close and re.fullmatch(r"[\s|:–—-]*", prefix[close[-1].end():]):
                observed.append(float(close[-1].group(1)))
        elif field_kind == "currency":
            close = list(currency_pattern.finditer(prefix))
            if close and re.fullmatch(r"[\s|:–—-]*", prefix[close[-1].end():]):
                observed.append(float(close[-1].group(1)))
        elif field_kind == "duration":
            close = list(duration_pattern.finditer(prefix))
            if close and re.fullmatch(r"[\s|:–—-]*", prefix[close[-1].end():]):
                result = normalize_duration(close[-1].group(0))
                if result.status == "ok":
                    observed.append(result.days if result.days is not None else result.display)
        elif field_kind == "date":
            for date_match in re.finditer(
                r"\b(?:\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}[-/.]\d{1,2}[-/.]\d{4}|"
                r"\d{1,2}(?:st|nd|rd|th)?\s+[a-z]{3,9},?\s+\d{4})\b",
                prefix, re.IGNORECASE,
            ):
                if re.fullmatch(r"[\s|:–—-]*", prefix[date_match.end():]):
                    result = normalize_date(date_match.group(0))
                    if result.status == "ok" and result.value is not None:
                        observed.append(result.value)

    return True, observed


def _field_value_supported(
    *, value: Any, norm_res: Optional[NormalizationResult], quote: str, field_name: Optional[str]
) -> Tuple[bool, str, str]:
    """Return (supported, outcome, reason) for typed values using field-label association."""
    if not field_name or not (field_name in INR_FIELDS | PERCENTAGE_FIELDS | DURATION_FIELDS | DATE_FIELDS):
        return _value_appears_in_quote(value, norm_res, quote), "unverified", REASON_VALUE_NOT_IN_QUOTE

    key = _field_key(field_name)
    found_label, observed = _field_associated_values(field_name, _normalize_for_field_association(quote))
    if not found_label:
        return False, "unverified", "field_label_not_found"
    if not observed:
        return False, "ambiguous", "field_label_without_associated_value"

    if field_name in DURATION_FIELDS and norm_res is not None:
        target = norm_res.days if norm_res.days is not None else norm_res.value
    elif field_name in DATE_FIELDS and norm_res is not None:
        target = norm_res.value
    elif norm_res is not None and isinstance(norm_res.value, (int, float)):
        target = float(norm_res.value)
    else:
        target = value

    unique: List[Any] = []
    for item in observed:
        if not any(
            (isinstance(item, (int, float)) and isinstance(prior, (int, float)) and abs(float(item) - float(prior)) < 1e-6)
            or item == prior
            for prior in unique
        ):
            unique.append(item)
    if len(unique) > 1:
        return False, "ambiguous", "multiple_values_associated_with_field"
    matched = unique[0]
    consistent = (
        abs(float(matched) - float(target)) < 1e-6
        if isinstance(matched, (int, float)) and isinstance(target, (int, float))
        else matched == target
    )
    return (True, "verified", "") if consistent else (False, "unverified", "candidate_not_associated_with_field")


def verify_quote_and_value(
    *,
    value: Any,
    quote: Optional[str],
    page: Optional[int],
    page_texts: Dict[Tuple[str, int], str],
    document: str = "main",
    field_name: Optional[str] = None,
    repaired: bool = False,
    document_id: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Execute two-step deterministic verification on `{value, quote, page}`.
    Always returns a structured evidence dict; on failure, `value` is None
    and `rejected_value` + `reason` are populated.
    """
    doc = (document or "main").lower()

    if not page_texts or not any(str(t or "").strip() for t in page_texts.values()):
        return {"value": None, "rejected_value": value, "reason": "ocr_failed", "quote": quote or "",
                "page": page, "document": doc, "verified": False, "repaired": False,
                "status": "ocr_failed", "page_corrected": False}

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

    lookup_doc = document_id or doc
    found, actual_page, actual_doc, page_corrected = _match_quote_in_pages(
        quote=str(quote),
        cited_page=page,
        cited_doc=lookup_doc,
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
            "document_id": document_id,
        }

    # Step (b): Numeric/date/duration values must be attached to this field's
    # recognized label; a matching number elsewhere in the quote is insufficient.
    supported, association_status, association_reason = _field_value_supported(
        value=value, norm_res=norm_res, quote=str(quote), field_name=field_name
    )
    if not supported:
        return {
            "value": None,
            "rejected_value": value,
            "reason": association_reason,
            "quote": str(quote),
            "page": actual_page,
            "document": doc,
            "verified": False,
            "repaired": False,
            "status": association_status,
            "page_corrected": page_corrected,
        }

    final_val = norm_res.value if (norm_res is not None and norm_res.value is not None) else value
    out: Dict[str, Any] = {
        "value": final_val,
        "quote": str(quote).strip(),
        "page": actual_page,
        "document": doc,
        "verified": True,
        "repaired": bool(repaired),
        "status": "repaired" if repaired else "verified",
        "page_corrected": page_corrected,
        "document_id": document_id,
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
