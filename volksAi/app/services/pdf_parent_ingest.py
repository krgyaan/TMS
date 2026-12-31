import time
import re
import os
import hashlib
from pathlib import Path
from typing import Dict, Any, List, Optional, cast, Tuple
from app.services.pdf_text_extractor import extract_pdf_text_hybrid
from app.services.pdf_link_extractor import extract_links_and_mentions
from app.services.field_extractor import extract_tender_fields
from app.services.document_classifier import (
    classify_document,
    classify_document_weak_fallback,
    classify_self_as_atc,
    ATC_CONFIDENCE_HIGH_PRIORITY,
    ATC_CONFIDENCE_GENERAL_FALLBACK,
    ATC_CONFIDENCE_SELF_FILENAME_MATCH,
    ATC_HIGH_PRIORITY_KEYWORDS,
)
# Stripped: generate_info_sheet_csv (pure in-memory extraction pipeline, no disk side-effects)
# from app.services.info_sheet_generator import generate_info_sheet_csv
from app.core.logging import get_logger

logger = get_logger(__name__)

MAIN_TENDER_MAX_PAGES = int(os.getenv("MAIN_TENDER_MAX_PAGES", "150"))
CHILD_PDF_MAX_PAGES = int(os.getenv("CHILD_PDF_MAX_PAGES", "400"))


def _document_provenance(path: Path, role: str, pages: List[Dict[str, Any]], *, ordinal: int = 0) -> Dict[str, Any]:
    """Stable per-content document identity and additive upload metadata."""
    digest = hashlib.sha256(path.read_bytes()).hexdigest()
    # Role is part of identity so identical bytes uploaded in different roles stay distinct.
    doc_id = f"{role}:{digest}" + (f":{ordinal}" if ordinal else "")
    name = re.sub(r"^(?:atc_\d+_|boq_)", "", path.name)
    for index, page in enumerate(pages, 1):
        page.update({"document_id": doc_id, "document_hash": digest, "document_role": role,
                     "source_filename": name, "page_number": int(page.get("page", index)),
                     "extraction_method": page.get("source", "unknown"),
                     "page_quality": page.get("quality_status") or ("ok" if str(page.get("text") or "").strip() else "empty")})
    return {"document_id": doc_id, "document_hash": digest, "document_role": role,
            "source_filename": name, "page_count": len(pages), "classification": role,
            "classification_status": "classified"}


def _uploaded_child_role(path: Path) -> str:
    """Use explicit amendment wording when present; otherwise retain child role."""
    name = path.name.lower()
    if "corrigendum" in name or "corrigenda" in name:
        return "corrigendum"
    if "addendum" in name or "addenda" in name or "amendment" in name:
        return "addendum"
    if "clarification" in name or "clarifications" in name:
        return "clarification"
    return "atc"


def _tag_document_pages(path: Path, role: str, pages: List[Dict[str, Any]]) -> Dict[str, Any]:
    """Compatibility wrapper for tests and callers around the canonical provenance helper."""
    return _document_provenance(path, role, pages)


# BUG 3 FIX: Field precedence constants defining field ownership rules
ATC_SOURCED_LABELS = {
    "Processing Fee", "Tender Fee", "EMD Amount", "Payment Terms %", "Payment Terms",
    "Payment Terms Supply", "Payment Terms Installation", "Payment Terms Installation (%)",
    "Commercial Evaluation Type", "Reverse Auction Applicable", "Delivery Time",
    "PBG Mode", "SD Required", "SD Mode", "SD %", "SD Duration",
    "Security Deposit Required", "Security Deposit Mode", "Security Deposit %", "Security Deposit Duration",
    "LD Applicable", "LD Percentage", "LD Max", "Courier Information", "Client Contacts",
    "Processing Fee Amount", "Tender Fee Amount", "EMD Amount / Total", "PBG Percentage",
    "SD Percentage", "LD Percentage per Week", "Max LD Percentage", "Courier Address", "MAF Required",
    "Price Reduction Schedule (PRS)", "Price Reduction Schedule", "PRS",
    "maf_required", "sd_mode", "sd_required", "sd_percentage", "sd_duration", "ld_percentage_per_week",
    "max_ld_percentage", "payment_terms_supply_percent", "payment_terms_installation_percent",
    "Pre-Bid Meeting", "pre_bid_meeting", "Site Visit", "site_visit", "Sample Submission", "sample_submission",
    "MII Purchase Preference", "mii_purchase_preference", "mii_preference"
}

MAIN_SOURCED_LABELS = {
    "PBG Required", "PBG Percentage", "PBG Duration", "PBG Duration (Months)",
    "Bid Validity (Days)", "Bid Validity Period",
    "Tender Name / Title", "Reference ID / NIT No", "Estimated Tender Value",
    "Organisation", "Authority Agency"
}

AMBIGUOUS_LABELS = {
    "Installation Inclusive", "Custom Eligibility Criteria", "Custom Rules",
    "delivery_time_installation_inclusive", "custom_eligibility_criteria", "custom_rules"
}


def _find_atc_anchor_citation(key: str, atc_page_texts: List[Dict[str, Any]]) -> Tuple[Optional[int], str]:
    """
    Finds the page number and a contextual text snippet for an ATC anchor field.
    Returns (None, "") when no anchor phrase is found -- the caller must not be
    handed a guessed page.
    """
    if not atc_page_texts:
        return None, ""
    patterns = {
        "maf_required": [r"oem\s+authorization", r"manufacturer\s+authorization", r"authorization\s+certificate", r"\bmaf\b"],
        "payment_terms_supply_percent": [r"terms\s+of\s+payment", r"payment\s+terms", r"payment.*supply", r"payment"],
        "payment_terms_installation_percent": [r"installation.*commissioning", r"balance.*installation", r"installation", r"commissioning"],
        "ld_percentage_per_week": [r"liquidated\s+damages", r"price\s+reduction\s+schedule", r"\bprs\b", r"\bld\b"],
        "max_ld_percentage": [r"maximum.*(?:ld|penalty|prs)", r"liquidated\s+damages", r"price\s+reduction\s+schedule", r"\bprs\b"],
        "sd_required": [r"security\s+deposit", r"\bsd\b"],
        "sd_mode": [r"security\s+deposit", r"\bsd\b"],
        "sd_percentage": [r"security\s+deposit", r"\bsd\b"],
        "sd_duration": [r"security\s+deposit", r"within\s+\d+\s+days"],
        "pbg_mode": [r"performance\s+bank\s+guarantee", r"performance\s+security", r"\bpbg\b"],
        "commercial_evaluation": [r"commercial\s+evaluation", r"evaluation\s+method"],
        "reverse_auction": [r"reverse\s+auction"],
        "delivery_time_supply": [r"delivery\s+time", r"contract\s+period", r"delivery\s+period", r"delivery"],
        "client_contacts": [r"contact\s+person", r"nodal\s+officer", r"email", r"telephone", r"phone"],
        "courier_address": [r"courier\s+address", r"postal\s+address", r"consignee\s+address", r"address"],
        "pre_bid_meeting": [r"pre[\s\-]?bid\s+meeting", r"pre[\s\-]?bid\s+conference", r"pre[\s\-]?bid"],
        "site_visit": [r"site\s+visit", r"site\s+inspection", r"visit\s+to\s+site", r"site\s+survey"],
        "sample_submission": [r"sample\s+submission", r"submission\s+of\s+samples?", r"sample\s+testing", r"advance\s+sample", r"prototype\s+sample"],
        "mii_preference": [r"make\s+in\s+india", r"mii\s+purchase\s+preference", r"local\s+content"],
    }
    key_patterns = patterns.get(key, [re.escape(key.replace("_", " "))])
    for page in atc_page_texts:
        text = page.get("text", "")
        for pat in key_patterns:
            m = re.search(pat, text, re.IGNORECASE)
            if m:
                p_num = page.get("page", page.get("page_number"))
                start = max(0, m.start() - 30)
                end = min(len(text), m.end() + 70)
                snip = text[start:end].replace("\n", " ").strip()
                if start > 0:
                    snip = "..." + snip
                if end < len(text):
                    snip = snip + "..."
                return p_num, snip
    return None, ""


_GEM_BID_NO_RE = re.compile(r"\bGEM/\d{4}/[A-Z]/\d{5,}\b", re.IGNORECASE)
# "TENDER NO.: GAIL/KL/C&P/P25258/DG/MECH/2025", "Tender Number - XYZ/123", "TENDER NO: GEM/2024/B/..."
_TENDER_NO_RE = re.compile(
    r"\bTENDER\s*(?:NO|NUMBER|REF(?:ERENCE)?\s*NO)\s*\.?\s*[:\-–]?\s*([A-Z0-9][A-Z0-9/&\-_.]{4,}[A-Z0-9])",
    re.IGNORECASE,
)


def extract_document_identity(page_texts: Optional[List[Dict[str, Any]]]) -> Dict[str, Any]:
    """
    Reads a single document's own self-stated identifiers from its text: GeM bid
    numbers ("GEM/2025/B/7021103") and "TENDER NO.: ..." references.

    Documents repeat their own number on most pages and may mention other bids
    once or twice (stale templates, references), so the most frequent value is
    taken as the document's number and every value found is kept for comparison.
    """
    from collections import Counter

    gem_counts: Counter = Counter()
    tender_counts: Counter = Counter()
    for p in page_texts or []:
        if not isinstance(p, dict):
            continue
        text = p.get("text") or ""
        gem_counts.update(m.group(0).upper() for m in _GEM_BID_NO_RE.finditer(text))
        for m in _TENDER_NO_RE.finditer(text):
            value = m.group(1).upper().rstrip(".")
            if not _GEM_BID_NO_RE.fullmatch(value):  # GeM numbers are already counted above
                tender_counts[value] += 1

    return {
        "gem_bid_number": gem_counts.most_common(1)[0][0] if gem_counts else None,
        "tender_number": tender_counts.most_common(1)[0][0] if tender_counts else None,
        "gem_bid_numbers": dict(gem_counts.most_common()),
        "tender_numbers": dict(tender_counts.most_common()),
    }


def build_document_identity_check(
    main_identity: Optional[Dict[str, Any]],
    atc_identity: Optional[Dict[str, Any]],
    *,
    has_atc: bool,
    same_document: bool = False,
) -> Dict[str, Any]:
    """
    Compares the main tender's and ATC's own stated numbers. Always returns a
    populated result so the check's reliability is visible, not only failures.

    match: True  -> the main tender's number appears in the ATC
           False -> both documents state numbers of the same kind and none are shared
           None  -> unverifiable (no ATC, same file, or a number missing on either side)
    Never blocks extraction.
    """
    main_identity = main_identity or {}
    atc_identity = atc_identity or {}
    main_number = main_identity.get("gem_bid_number") or main_identity.get("tender_number")
    atc_number = atc_identity.get("gem_bid_number") or atc_identity.get("tender_number")

    result: Dict[str, Any] = {
        "mainDocumentNumber": main_number,
        "atcDocumentNumber": atc_number if has_atc and not same_document else None,
        "match": None,
        "status": "unverifiable",
        "basis": None,
        "mainNumbersFound": {**main_identity.get("gem_bid_numbers", {}), **main_identity.get("tender_numbers", {})},
        "atcNumbersFound": {**atc_identity.get("gem_bid_numbers", {}), **atc_identity.get("tender_numbers", {})}
        if has_atc and not same_document else {},
    }

    if not has_atc:
        result["status"] = "no_atc"
        return result
    if same_document:
        result["status"] = "same_document"
        return result

    # Compare like with like: GeM bid numbers first, then tender reference numbers.
    for basis, primary_key, all_key in (
        ("gem_bid_number", "gem_bid_number", "gem_bid_numbers"),
        ("tender_number", "tender_number", "tender_numbers"),
    ):
        main_primary = main_identity.get(primary_key)
        atc_all = set(atc_identity.get(all_key) or {})
        if main_primary and atc_all:
            result["basis"] = basis
            result["mainDocumentNumber"] = main_primary
            if main_primary in atc_all:
                result["match"] = True
                result["status"] = "match"
                result["atcDocumentNumber"] = main_primary
            else:
                result["match"] = False
                result["status"] = "mismatch"
                result["atcDocumentNumber"] = atc_identity.get(primary_key)
            return result

    return result


def _field_decisions(ambig_decisions: Dict[str, Any]) -> List[Any]:
    """Role 2 (field, decision) pairs, without internal "_" keys such as _pages_sent."""
    return [(k, v) for k, v in ambig_decisions.items() if not k.startswith("_")]


def _resolve_effective_llm_status(
    resolver_status: Optional[str],
    llm_result: Optional[Dict[str, Any]],
) -> str:
    """
    Propagate any non-'ok' LLM failure status (e.g. auth_error, timeout,
    rate_limited, model_not_found, circuit_open, llm_unavailable) without
    silently masking it as 'ok'.
    """
    if resolver_status and resolver_status != "ok":
        return str(resolver_status)
    if isinstance(llm_result, dict):
        res_status = llm_result.get("_llm_status")
        if isinstance(res_status, dict):
            reason = res_status.get("reasoning") or res_status.get("action")
            if reason and reason != "ok":
                return str(reason)
        elif isinstance(res_status, str) and res_status and res_status != "ok":
            return res_status
    return "ok"


def build_page_tagged_text(
    page_texts: List[Dict[str, Any]],
    atc_page_texts: Optional[List[Dict[str, Any]]] = None,
) -> str:
    """
    Read-only consumer of already-computed page_texts / atc_page_texts (the same
    per-page dicts produced by extract_pdf_text_hybrid(), each carrying at least
    "page" and "text"): assembles a single string with each page's text labeled
    by document and page number, e.g. "[Main Page 1]: ...", "[ATC Page 3]: ...",
    for feeding into a page-aware LLM call that needs to cite its source page.

    Does NOT mutate page_texts, atc_page_texts, or any caller state -- this is a
    new, standalone utility alongside the existing ingestion pipeline, not a
    change to it. Works with main-document-only input when atc_page_texts is
    empty or None (no ATC document for the tender).
    """
    parts: List[str] = []

    for p in (page_texts or []):
        if not isinstance(p, dict):
            continue
        page_num = p.get("page", p.get("page_number", 1))
        text = (p.get("text") or "").strip()
        if text:
            parts.append(f"[Main Page {page_num}]: {text}")

    for p in (atc_page_texts or []):
        if not isinstance(p, dict):
            continue
        page_num = p.get("page", p.get("page_number", 1))
        text = (p.get("text") or "").strip()
        if text:
            parts.append(f"[ATC Page {page_num}]: {text}")

    return "\n\n".join(parts)


def _collect_field_snapshots(sections_list: List[Dict[str, Any]]) -> Dict[str, Dict[str, Any]]:
    """
    Builds a lookup map from field labels, field_names, and IDs to
    {value, raw_value, page, snippet, confidence, status}.
    """
    snapshot: Dict[str, Dict[str, Any]] = {}
    for sec in sections_list:
        if not isinstance(sec, dict):
            continue
        for f in sec.get("fields", []):
            if not isinstance(f, dict):
                continue
            lbl = f.get("label", "").strip()
            fn = f.get("field_name", "").strip()
            fid = f.get("id", "").strip()
            val = f.get("value")
            st = f.get("status")
            # No page recorded -> None. Never default to page 1: a guessed page renders
            # as a verified citation downstream.
            page = f.get("sourcePage")
            snip = f.get("sourceSnippet") or ""
            conf = f.get("confidence", 85.0)

            if val in (None, "", "None", "Not Found", "Out of Scope (Stage 1)"):
                continue

            entry = {
                "value": val,
                "raw_value": str(val),
                "page": page,
                "snippet": snip,
                "confidence": conf,
                "status": st,
                "field_name": fn or lbl or fid,
            }
            if lbl:
                snapshot[lbl] = entry
                snapshot[lbl.lower()] = entry
            if fn:
                snapshot[fn] = entry
                snapshot[fn.lower()] = entry
            if fid:
                snapshot[fid] = entry
                snapshot[fid.lower()] = entry
    return snapshot


def _bind_snapshot_provenance(snapshot: Dict[str, Dict[str, Any]], pages: List[Dict[str, Any]]) -> None:
    """Attach an exact document/page identity when a snapshot citation is unique."""
    for entry in snapshot.values():
        page_number = entry.get("page")
        quote = str(entry.get("snippet") or "").strip()
        if not isinstance(page_number, int) or not quote:
            continue
        matches = []
        for page in pages:
            physical_page = page.get("page_number", page.get("page"))
            page_text = str(page.get("text") or "")
            if physical_page == page_number and quote.casefold() in page_text.casefold() and page.get("document_id"):
                matches.append(page)
        unique = {(str(page.get("document_id")), str(page.get("document_hash"))) for page in matches}
        if len(unique) == 1:
            document_id, document_hash = next(iter(unique))
            matching_page = next(page for page in matches if str(page.get("document_id")) == document_id)
            entry.update({
                "document_id": document_id,
                "document_hash": document_hash,
                "document_role": matching_page.get("document_role"),
                "source_filename": matching_page.get("source_filename"),
                "page_number": page_number,
            })


def _resolve_top_level_fields(sections: List[Dict[str, Any]]) -> Dict[str, str]:
    """
    Walks info-sheet sections and maps field labels to top-level tender values.
    Uses exact labels as emitted by field_extractor.py.
    Falls back to empty string if a field is not found or has 'missing' status.
    """
    # Map: field_extractor label -> top-level key name
    label_map = {
        "Tender Name / Title": "title",
        "Reference ID / NIT No": "reference_id",
        "Authority Agency": "authorityName",
        "Department": "department",
        "Estimated Tender Value": "tenderValue",
        "EMD Amount": "emdAmount",
        "Tender Fee": "tenderFee",
        "Bid Submission Deadline": "deadline",
        "Technical Bid Opening Date": "bidOpeningDate",
        "Location of Site": "location",
        "Contact Officer": "contactOfficer",
    }

    resolved: Dict[str, str] = {}
    for sec in sections:
        for f in sec.get("fields", []):
            label = f.get("label", "")
            status = f.get("status", "")
            value = f.get("value", "")
            if label in label_map and status != "missing" and value:
                resolved[label_map[label]] = value

    return resolved


def _compute_parse_confidence(page_texts: List[Dict[str, Any]], sections: List[Dict[str, Any]]) -> float:
    """
    Calculates overall parse confidence from two signals:
    1. Average page-level OCR confidence (weight 0.6)
    2. Field extraction hit rate (weight 0.4)
    """
    # Page confidence
    page_confs = [p.get("confidence", 0.0) for p in page_texts if p.get("confidence") is not None]
    avg_page_conf = sum(page_confs) / len(page_confs) if page_confs else 50.0

    # Field hit rate
    total_fields = 0
    extracted_fields = 0
    for sec in sections:
        for f in sec.get("fields", []):
            total_fields += 1
            if f.get("status") == "extracted" and f.get("value"):
                extracted_fields += 1
    field_hit_rate = (extracted_fields / total_fields * 100) if total_fields > 0 else 0.0

    confidence = (avg_page_conf * 0.6) + (field_hit_rate * 0.4)
    return round(min(confidence, 100.0), 1)


def ingest_parent_tender_pdf(
    job_id: str,
    pdf_path: Path,
    original_filename: str,
    explicit_atc_paths: Optional[List[Path]] = None,
    explicit_boq_path: Optional[Path] = None,
    explicit_supporting_paths: Optional[List[Path]] = None,
    deadline_sec: Optional[float] = None,
) -> Dict[str, Any]:
    """
    Coordinates the full OCR, hyperlink extraction, and info-sheet generation pipeline.
    Saves outputs in the job directory and returns structured conforming tender details.

    explicit_atc_paths / explicit_boq_path: files the user explicitly uploaded and
    tagged as ATC / BOQ (see document_classifier.py). These are a strictly stronger
    signal than the heuristic hyperlink/filename-based ATC discovery below, so when
    present they take priority over it rather than being silently ignored.
    """
    import os
    import time as _time
    start_monotonic = _time.monotonic()
    effective_deadline_sec = (
        float(deadline_sec)
        if deadline_sec is not None
        else float(os.getenv("VOLKSAI_EXTRACT_DEADLINE_SEC", "200.0"))
    )
    skipped_stages: List[str] = []

    def _is_deadline_exceeded(stage_name: str) -> bool:
        elapsed = _time.monotonic() - start_monotonic
        if elapsed >= effective_deadline_sec:
            if stage_name not in skipped_stages:
                skipped_stages.append(stage_name)
            logger.warning(
                f"[DEADLINE_GUARD][Job {job_id}] Request deadline ({effective_deadline_sec:.1f}s) exceeded "
                f"before stage '{stage_name}' (elapsed={elapsed:.2f}s). Skipping stage."
            )
            return True
        return False

    logger.info(f"[INGEST_PIPELINE][Job {job_id}] Starting ingestion pipeline for '{original_filename}'")
    job_dir = pdf_path.parent
    pages_dir = job_dir / "pages" / job_id
    pages_dir.mkdir(parents=True, exist_ok=True)

    from app.core.timing import stage_timer
    from app.core.logging import request_id_ctx_var
    if not request_id_ctx_var.get():
        request_id_ctx_var.set(job_id)

    logger.info(f"[INGEST_PIPELINE][Job {job_id}] Step 1: Extracting text & page structures from PDF...")
    _main_t0 = time.perf_counter()
    page_texts = extract_pdf_text_hybrid(str(pdf_path), pages_dir, max_pages=MAIN_TENDER_MAX_PAGES)
    document_statuses: List[Dict[str, Any]] = [{
        "filename": original_filename,
        "role": "main",
        "status": "done",
        "pages": len(page_texts),
        "elapsed_ms": round((time.perf_counter() - _main_t0) * 1000.0, 2),
        "reason": None,
    }]
    max_doc_workers = max(1, min(4, int(os.getenv("VOLKSAI_MAX_DOC_WORKERS", "2"))))
    doc_timeout_sec = float(os.getenv("VOLKSAI_DOC_TIMEOUT_SEC", "180.0"))
    document_manifest: List[Dict[str, Any]] = [_document_provenance(Path(pdf_path), "main", page_texts)]
    atc_page_texts: List[Dict[str, Any]] = []
    boq_page_texts: List[Dict[str, Any]] = []
    supporting_page_texts: List[Dict[str, Any]] = []
    document_manifest[0]["classification"] = "main_tender"
    all_pages = list(page_texts)
    # Read before anything is appended to page_texts (self-classified ATC aliases it).
    main_identity = extract_document_identity(page_texts)
    atc_identity: Optional[Dict[str, Any]] = None
    logger.info(f"[INGEST_PIPELINE][Job {job_id}] Step 1 complete: Extracted {len(all_pages)} text pages")

    # 2. Extract clickable hyperlinks and document mentions
    # If explicit ATC files were uploaded, external child downloads are unnecessary and bypassed.
    download_external = not bool(explicit_atc_paths)
    logger.info(f"[INGEST_PIPELINE][Job {job_id}] Step 2: Extracting hyperlinks & ATC document mentions (download_external={download_external})...")
    with stage_timer("pdf_links_and_mentions", request_id=job_id):
        links, mentions = extract_links_and_mentions(str(pdf_path), download_external=download_external)
    logger.info(f"[INGEST_PIPELINE][Job {job_id}] Step 2 complete: Found {len(links)} links, {len(mentions)} mentions")

    # 3. Deterministic Field Extraction
    title_raw = original_filename.replace(".pdf", "").replace("_", " ").replace("-", " ")
    
    # Classify document type using page 1 text
    page1_text = page_texts[0].get("text", "") if page_texts else ""
    from app.ocr.pipeline import classify_document_type
    with stage_timer("page_and_doc_classification", request_id=job_id):
        doc_type = classify_document_type(page1_text)
    document_manifest[0]["classification_status"] = "classified" if doc_type else "unclassified"
    document_manifest[0]["classification"] = doc_type
    
    logger.info(f"[INGEST_PIPELINE][Job {job_id}] Step 3: Running Layer 1 spatial field extraction (doc_type='{doc_type}')...")
    with stage_timer("field_extractor:main_tender", request_id=job_id):
        sections = extract_tender_fields(page_texts, title_raw, document_type=doc_type)
    main_tender_snapshot = _collect_field_snapshots(sections)
    _bind_snapshot_provenance(main_tender_snapshot, page_texts)

    # 3a. Bridge resolved ATC link URL to sections atc_document_link_present field
    matched_atc_link = None
    # First pass: verified is_atc_anchor links (fulfilment.gem.gov.in / Buyer ATC)
    for l in links:
        if l.get("is_atc_anchor"):
            matched_atc_link = l
            break

    # Second pass: links containing explicit ATC keywords, excluding non-ATC endpoints
    if not matched_atc_link:
        non_atc_excl = ["specificationdocument", "boqdocument", "boqlineitemsdocument", "excel/bid-", ".xlsx", ".csv", "downloadomppdfile", "list-of-categories", "/gtc/", "pdfbydate"]
        for l in links:
            url_str = l.get("url", "").lower()
            name_str = l.get("name", "").lower()
            anchor_str = l.get("anchorText", "").lower()
            if any(ex in url_str for ex in non_atc_excl):
                continue
            if any(k in s for s in (url_str, name_str, anchor_str) for k in ["buyer-atc", "buyer uploaded atc", "bid specific atc", "atc"]):
                matched_atc_link = l
                break

    if matched_atc_link and matched_atc_link.get("url"):
        target_url = matched_atc_link["url"]
        anchor_snippet = matched_atc_link.get("anchorText") or "ATC Hyperlink Annotation"
        for sec in sections:
            for f in sec.get("fields", []):
                if f.get("label") == "atc_document_link_present":
                    f["value"] = target_url
                    f["status"] = "extracted"
                    f["sourceSnippet"] = anchor_snippet

    atc_path = None
    explicit_atc_paths = [p for p in (explicit_atc_paths or []) if p and Path(p).exists()]

    if explicit_atc_paths:
        # Explicit user-tagged ATC upload is a strictly stronger signal than the
        # heuristic hyperlink/filename discovery below -- use it directly and skip
        # the heuristic search entirely.
        atc_path = explicit_atc_paths[0]
        logger.info(
            f"[ATC_RESOLVER] Using explicitly uploaded ATC file: '{atc_path}' "
            f"({len(explicit_atc_paths)} ATC file(s) provided; bypassing heuristic discovery)"
        )
    else:
        # 1. High-priority search: explicit ATC or TENDOC markers (excluding MSE, MII, GTC, rules, catalogs, specs, drawings)
        for l in links:
            if l.get("local_path") and Path(l["local_path"]).exists() and str(l["local_path"]).lower().endswith(".pdf"):
                confidence = classify_document(
                    name=l.get("name", ""),
                    url=l.get("url", ""),
                    anchor_text=l.get("anchorText", ""),
                    is_atc_anchor=bool(l.get("is_atc_anchor")),
                )
                if confidence >= ATC_CONFIDENCE_HIGH_PRIORITY:
                    atc_path = Path(l["local_path"])
                    logger.info(f"[ATC_RESOLVER] Selected high-priority ATC child PDF: '{atc_path}'")
                    break

        # 2. General fallback search if no high-priority match found
        if not atc_path:
            for l in links:
                if l.get("local_path") and Path(l["local_path"]).exists() and str(l["local_path"]).lower().endswith(".pdf"):
                    confidence = classify_document(
                        name=l.get("name", ""),
                        url=l.get("url", ""),
                        anchor_text=l.get("anchorText", ""),
                        is_atc_anchor=bool(l.get("is_atc_anchor")),
                    )
                    if confidence >= ATC_CONFIDENCE_GENERAL_FALLBACK:
                        atc_path = Path(l["local_path"])
                        logger.info(f"[ATC_RESOLVER] Selected downloaded ATC child PDF: '{atc_path}'")
                        break

        if not atc_path:
            for l in links:
                if l.get("local_path") and Path(l["local_path"]).exists() and str(l["local_path"]).lower().endswith(".pdf"):
                    atc_path = Path(l["local_path"])
                    logger.info(f"[ATC_RESOLVER] Fallback selected downloaded PDF link: '{atc_path}' (confidence={classify_document_weak_fallback()})")
                    break

        if not atc_path:
            ext_children_dir = job_dir / "extracted_children"
            # Only scan if job_dir is an isolated per-job folder, never the shared tender-documents root
            if ext_children_dir.exists() and job_dir.name != "tender-documents":
                child_pdfs = [p for p in ext_children_dir.glob("*.pdf") if p.is_file() and p.stat().st_size > 0]
                if child_pdfs:
                    # Also sort to prioritize explicit atc/tendoc filenames
                    atc_candidates = [p for p in child_pdfs if any(k in p.name.lower() for k in ATC_HIGH_PRIORITY_KEYWORDS)]
                    if atc_candidates:
                        atc_candidates.sort(key=lambda p: p.stat().st_size, reverse=True)
                        atc_path = atc_candidates[0]
                    else:
                        child_pdfs.sort(key=lambda p: p.stat().st_size, reverse=True)
                        atc_path = child_pdfs[0]
                    logger.info(f"[ATC_RESOLVER] Discovered largest extracted child PDF in job directory: '{atc_path}' (size: {atc_path.stat().st_size} bytes, confidence={classify_document_weak_fallback()})")

    page_texts_combined = " ".join([p.get("text", "") for p in page_texts[:30]]).lower()
    is_direct_atc = classify_self_as_atc(original_filename, page_texts_combined) >= ATC_CONFIDENCE_SELF_FILENAME_MATCH

    if not atc_path and is_direct_atc:
        atc_path = pdf_path
        logger.info(f"[ATC_RESOLVER] Selected primary PDF itself as ATC document: '{atc_path}'")

    is_self_classified_atc = bool(not explicit_atc_paths and is_direct_atc and str(atc_path) == str(pdf_path))
    if is_self_classified_atc:
        # The uploaded primary PDF is the ATC in this case. Keep the same content
        # identity while correcting its role before the source manifest is emitted.
        digest = document_manifest[0]["document_hash"]
        document_id = f"atc:{digest}"
        document_manifest[0].update({"document_id": document_id, "document_role": "atc", "classification": "atc"})
        for page_record in page_texts:
            page_record.update({"document_id": document_id, "document_role": "atc"})
        for entry in main_tender_snapshot.values():
            if entry.get("document_hash") == digest:
                entry.update({"document_id": document_id, "document_role": "atc"})

    # --- ATC PRECONDITION GUARD ---
    # If the main tender PDF contained an ATC hyperlink but the downloaded file is
    # unavailable (None path or non-existent file), surface a structured warning so
    # the infosheet clearly signals that ATC-sourced fields may be incomplete.
    atc_link_was_detected = matched_atc_link is not None
    atc_pdf_was_ingested = atc_path is not None
    if atc_link_was_detected and not atc_pdf_was_ingested:
        logger.warning(
            "[ATC_RESOLVER] ATC_NOT_FETCHED: ATC hyperlink detected in tender "
            f"'{original_filename}' but no local ATC PDF is available. "
            "ATC-sourced fields (Payment Terms, LD/PRS, Contacts, Courier) "
            "will remain at main-document values."
        )
        # Inject a visible warning field into the first section
        warning_field = {
            "id": "atc-not-fetched-warning",
            "label": "ATC Not Fetched Warning",
            "value": (
                f"ATC hyperlink detected (URL: {matched_atc_link.get('url', 'unknown')}) "
                "but ATC PDF was not downloaded or supplied. "
                "Payment Terms %, LD/PRS, Client Contacts and Courier Address "
                "may be incomplete — reprocess with ATC PDF attached."
            ),
            "status": "warning",
            "confidence": 0.0,
            "critical": True,
            "source": "derived",
            "sourceSnippet": "ATC_NOT_FETCHED guard: atc_link_detected=True, atc_pdf_ingested=False",
        }
        if sections:
            sections[0].setdefault("fields", []).insert(0, warning_field)
        else:
            sections.append({"id": "sec-warnings", "title": "Pipeline Warnings", "fields": [warning_field]})

    atc_full_text = ""  # Outer-scope ATC text — used by LLM fallback post-pass
    merged_atc_field_count = 0
    atc_snapshot: Dict[str, Dict[str, Any]] = {}
    if atc_path and not _is_deadline_exceeded("atc_ingest"):
        try:
            logger.info(f"[ATC_RESOLVER] Ingest pipeline parsing downloaded ATC child PDF: '{atc_path}'...")
            # Collect all other downloaded child PDFs (e.g. Schedule Specs sch1-sch4)
            valid_child_pdfs = []
            for l in links:
                if l.get("local_path") and Path(l["local_path"]).exists() and str(l["local_path"]).lower().endswith(".pdf"):
                    p = Path(l["local_path"])
                    if p not in valid_child_pdfs and p != pdf_path and p != atc_path:
                        valid_child_pdfs.append(p)
            if not explicit_atc_paths:
                c_dir = job_dir / "extracted_children"
                if c_dir.exists():
                    for p in c_dir.glob("*.pdf"):
                        if p not in valid_child_pdfs and p != pdf_path and p != atc_path and p.stat().st_size > 0:
                            valid_child_pdfs.append(p)

            # Explicit uploads beyond the first ATC file (multiple ATC docs): merge
            # their text the same way so the content actually participates in
            # extraction instead of being accepted by the API and then silently
            # dropped. (Explicit BOQ handling lives outside this `if atc_path:`
            # block below, since a tender can have a BOQ with no ATC at all.)
            for extra_atc in (explicit_atc_paths or [])[1:]:
                extra_atc = Path(extra_atc)
                if extra_atc.exists() and extra_atc not in valid_child_pdfs and extra_atc != pdf_path and extra_atc != atc_path:
                    valid_child_pdfs.append(extra_atc)

            if str(atc_path) == str(pdf_path):
                atc_page_texts = list(page_texts)
                atc_sections = [{"id": "sec-atc", "title": "ATC-Sourced Fields", "fields": []}]
                extra_pdfs_to_extract = list(valid_child_pdfs)
                extracted_child_map: Dict[Path, List[Dict[str, Any]]] = {}
                if extra_pdfs_to_extract:
                    import concurrent.futures
                    import contextvars
                    max_doc_workers = max(1, int(os.getenv("VOLKSAI_MAX_DOC_WORKERS", "2")))
                    with concurrent.futures.ThreadPoolExecutor(max_workers=min(max_doc_workers, len(extra_pdfs_to_extract))) as doc_pool:
                        fut_map = {
                            doc_pool.submit(
                                contextvars.copy_context().run,
                                extract_pdf_text_hybrid,
                                str(c_pdf),
                                job_dir / f"atc_pages_{idx}",
                                CHILD_PDF_MAX_PAGES,
                            ): c_pdf
                            for idx, c_pdf in enumerate(extra_pdfs_to_extract)
                        }
                        for fut, c_pdf in fut_map.items():
                            try:
                                extracted_child_map[c_pdf] = fut.result()
                            except Exception as c_err:
                                logger.debug(f"Could not parse extra child PDF {c_pdf}: {c_err}")

            else:
                all_atc_pdfs = [Path(atc_path)] + list(valid_child_pdfs)
                extracted_child_map = {}
                if len(all_atc_pdfs) == 1:
                    atc_pages_dir = job_dir / "atc_pages"
                    extracted_child_map[Path(atc_path)] = extract_pdf_text_hybrid(
                        str(atc_path), atc_pages_dir, max_pages=CHILD_PDF_MAX_PAGES
                    )
                else:
                    import concurrent.futures
                    import contextvars
                    doc_pool = concurrent.futures.ThreadPoolExecutor(max_workers=min(max_doc_workers, len(all_atc_pdfs)))
                    try:
                        fut_map = {
                            doc_pool.submit(
                                contextvars.copy_context().run,
                                extract_pdf_text_hybrid,
                                str(doc_p),
                                job_dir / ("atc_pages" if idx == 0 else f"atc_pages_{idx}"),
                                CHILD_PDF_MAX_PAGES,
                            ): (doc_p, time.perf_counter())
                            for idx, doc_p in enumerate(all_atc_pdfs)
                        }
                        for fut, (doc_p, doc_t0) in fut_map.items():
                            role_label = _uploaded_child_role(Path(doc_p))
                            try:
                                timeout_arg = doc_timeout_sec if doc_timeout_sec > 0 else None
                                pages_out = fut.result(timeout=timeout_arg)
                                extracted_child_map[doc_p] = pages_out
                                document_statuses.append({
                                    "filename": Path(doc_p).name,
                                    "role": role_label,
                                    "status": "done",
                                    "pages": len(pages_out),
                                    "elapsed_ms": round((time.perf_counter() - doc_t0) * 1000.0, 2),
                                    "reason": None,
                                })
                            except concurrent.futures.TimeoutError:
                                fut.cancel()
                                reason = f"doc_timeout_after_{doc_timeout_sec:.0f}s"
                                logger.warning(f"[DOC_TIMEOUT] Timed out extracting '{doc_p}' ({reason})")
                                document_statuses.append({
                                    "filename": Path(doc_p).name,
                                    "role": role_label,
                                    "status": "failed",
                                    "pages": 0,
                                    "elapsed_ms": round((time.perf_counter() - doc_t0) * 1000.0, 2),
                                    "reason": reason,
                                })
                                skipped_stages.append(f"document:{role_label}:{Path(doc_p).name}")
                                if doc_p == Path(atc_path):
                                    raise TimeoutError(reason)
                            except Exception as c_err:
                                document_statuses.append({
                                    "filename": Path(doc_p).name,
                                    "role": role_label,
                                    "status": "failed",
                                    "pages": 0,
                                    "elapsed_ms": round((time.perf_counter() - doc_t0) * 1000.0, 2),
                                    "reason": str(c_err)[:200],
                                })
                                skipped_stages.append(f"document:{role_label}:{Path(doc_p).name}")
                                if doc_p == Path(atc_path):
                                    raise
                                logger.debug(f"Could not parse extra child PDF {doc_p}: {c_err}")
                    finally:
                        doc_pool.shutdown(wait=False, cancel_futures=True)

                atc_page_texts = list(extracted_child_map.get(Path(atc_path), []))
                # The primary ATC's own number, before spec/schedule child PDFs are merged in.
                atc_identity = extract_document_identity(atc_page_texts)
                all_pages.extend(atc_page_texts)
                with stage_timer("field_extractor:atc", request_id=job_id):
                    atc_sections = extract_tender_fields(atc_page_texts, f"{title_raw} ATC", document_type="generic_nit")

            # Tag each child independently before pages are merged into the ATC working set.
            for child_index, (child_path, child_pages) in enumerate(extracted_child_map.items()):
                if child_pages:
                    child_role = _uploaded_child_role(Path(child_path))
                    child_manifest = _document_provenance(Path(child_path), child_role, child_pages)
                    duplicate_count = sum(1 for old in document_manifest if old.get("document_role") == child_role and old.get("document_hash") == child_manifest["document_hash"])
                    if duplicate_count:
                        child_manifest["document_id"] = f"{child_manifest['document_id']}:{duplicate_count + 1}"
                        for page in child_pages:
                            page["document_id"] = child_manifest["document_id"]
                    document_manifest.append(child_manifest)

            for c_pdf in valid_child_pdfs:
                c_texts = extracted_child_map.get(c_pdf)
                if c_texts is not None:
                    all_pages.extend(c_texts)
                    atc_page_texts.extend(c_texts)
                    logger.info(f"[ATC_RESOLVER] Appended child PDF text: '{c_pdf.name}' ({len(c_texts)} pages)")

            # Upsert standalone resolve_atc_anchor_fields output into atc_sections (Task 2)
            atc_full_text = "\n".join([f"\n--- [PAGE {p.get('page', i+1)}] ---\n" + p.get("text", "") for i, p in enumerate(atc_page_texts)])
            atc_checkboxes = [cb for p in atc_page_texts for cb in p.get("checkboxes", [])]
            from app.services.tender_mapper import resolve_atc_anchor_fields
            resolved_atc = resolve_atc_anchor_fields(atc_full_text, checkboxes=atc_checkboxes, page_texts=atc_page_texts)
            
            schema_label_map = {
                "ld_percentage_per_week": "LD Percentage Per Week",
                "max_ld_percentage": "Max LD Percentage",
                "maf_required": "MAF Required",
                "payment_terms_supply_percent": "Payment Terms Supply",
                "payment_terms_installation_percent": "Payment Terms Installation",
                "sd_mode": "Security Deposit Mode",
                "sd_required": "SD Required",
                "sd_percentage": "Security Deposit %",
                "sd_duration": "SD Duration (Months)",
                "client_contacts": "Client Contacts",
                "courier_address": "Courier Address",
                "delivery_time_supply": "Delivery Time Supply (Days)",
                "pbg_mode": "PBG Mode",
                "commercial_evaluation": "Commercial Evaluation Type",
                "reverse_auction": "Reverse Auction Applicable",
            }
            if atc_sections:
                sec_to_update = atc_sections[0]
                for key, val in resolved_atc.items():
                    if val is None:
                        continue
                    lbl = schema_label_map.get(key, key.replace("_", " ").title())
                    anc_page, anc_snip = _find_atc_anchor_citation(key, atc_page_texts)
                    sec_to_update.setdefault("fields", []).append({
                        "id": f"f-{key}",
                        "label": lbl,
                        "field_name": key,
                        "value": val,
                        "status": "extracted",
                        "confidence": 85.0,
                        "source": "atc",
                        "sourcePage": anc_page,
                        "sourceSnippet": anc_snip,
                    })

            atc_snapshot = _collect_field_snapshots(atc_sections)
            _bind_snapshot_provenance(atc_snapshot, atc_page_texts)
            
            # BUG 4 FIX: Build label -> (section_index, field_index) map to preserve section layout
            label_to_loc = {}
            for sec_idx, sec in enumerate(sections):
                for f_idx, field in enumerate(sec.get("fields", [])):
                    lbl = field.get("label")
                    if lbl and lbl not in label_to_loc:
                        label_to_loc[lbl] = (sec_idx, f_idx)

            atc_new_fields = []
            for atc_sec in atc_sections:
                for f in atc_sec.get("fields", []):
                    lbl = f.get("label")
                    val = f.get("value")
                    # Check if ATC value is valid (non-empty, non-zero, non-stub)
                    if isinstance(val, bool):
                        is_val_valid = True
                    else:
                        is_val_valid = val not in (None, "", "None", "Not Found", "Out of Scope (Stage 1)", 0, 0.0, "0", "0.0", "0.00")
                    if is_val_valid:
                        # BUG 3 FIX: MAIN_SOURCED_LABELS and Requirements are never overridden by ATC
                        if lbl in MAIN_SOURCED_LABELS or (lbl and lbl.startswith("Requirement")):
                            continue

                        f_copy = dict(f)
                        f_copy["source"] = "atc"

                        if lbl in label_to_loc:
                            sec_idx, field_idx = label_to_loc[lbl]
                            existing_field = sections[sec_idx]["fields"][field_idx]
                            old_val = existing_field.get("value")

                            if lbl in AMBIGUOUS_LABELS:
                                old_valid = old_val not in (None, "", "Not Found", "Out of Scope (Stage 1)", 0, 0.0, "0", "0.0", "0.00")
                                if old_valid:
                                    amb_copy = dict(existing_field)
                                    amb_copy["value"] = {"main_tender": old_val, "atc": val}
                                    amb_copy["source"] = "ambiguous_preserved"
                                    amb_copy["status"] = "extracted"
                                    sections[sec_idx]["fields"][field_idx] = amb_copy
                                    merged_atc_field_count += 1
                                    logger.info(
                                        f"[FIELD_MERGE] Field: {lbl} | Old value: {old_val!r} | "
                                        f"New value (atc): {val!r} | Reason: ambiguous-preserved"
                                    )
                                    continue

                            if lbl in ATC_SOURCED_LABELS or atc_path == pdf_path or is_direct_atc:
                                # BUG 3 FIX: ATC_SOURCED_LABELS (or direct ATC uploads) override main doc
                                sections[sec_idx]["fields"][field_idx] = f_copy
                                merged_atc_field_count += 1
                                logger.info(
                                    f"[FIELD_MERGE] Field: {lbl} | Old value: {old_val!r} | "
                                    f"New value (atc): {val!r} | Reason: atc-authoritative-override"
                                )
                            else:
                                # Unlisted labels use fill-if-missing
                                if existing_field.get("status") == "missing" or not old_val or old_val in ("Not Found", "Out of Scope (Stage 1)"):
                                    sections[sec_idx]["fields"][field_idx] = f_copy
                                    merged_atc_field_count += 1
                                    logger.info(
                                        f"[FIELD_MERGE] Field: {lbl} | Old value: {old_val!r} | "
                                        f"New value (atc): {val!r} | Reason: atc-fill-if-missing"
                                    )
                        else:
                            # BUG 4 FIX: Genuinely new field from ATC -> add to ATC-Sourced Fields section
                            f_atc = dict(f_copy)
                            orig_id = f_atc.get("id", f"field-{merged_atc_field_count}")
                            f_atc["id"] = f"atc-{orig_id}" if not str(orig_id).startswith("atc-") else orig_id
                            atc_new_fields.append(f_atc)
                            merged_atc_field_count += 1
                            logger.info(
                                f"[FIELD_MERGE] Field: {lbl} | Old value: None | "
                                f"New value (atc): {val!r} | Reason: atc-new-field"
                            )

            # BUG 4 FIX: Append genuinely new ATC fields into a dedicated section instead of flattening
            if atc_new_fields:
                atc_sec_idx = None
                for idx, sec in enumerate(sections):
                    if sec.get("title") == "ATC-Sourced Fields":
                        atc_sec_idx = idx
                        break

                if atc_sec_idx is not None:
                    sections[atc_sec_idx]["fields"].extend(atc_new_fields)
                else:
                    sections.append({
                        "id": "sec-atc-sourced",
                        "title": "ATC-Sourced Fields",
                        "fields": atc_new_fields
                    })

            if merged_atc_field_count > 0:
                logger.info(f"[ATC_RESOLVER] ATC_PARSE_SUCCESS: Merged {merged_atc_field_count} fields from ATC PDF '{atc_path}'.")
            else:
                logger.warning(f"[ATC_RESOLVER] ATC_PARSE_NO_FIELDS: ATC PDF '{atc_path}' parsed successfully but yielded 0 mergeable fields.")
        except Exception as atc_err:
            logger.warning(f"[ATC_RESOLVER] ATC_PARSE_FAILED: Error processing ATC PDF '{atc_path}': {atc_err}. Continuing with main tender parsing only.")

    # 3a3. Build dual source extraction records
    has_atc = bool(atc_path is not None)
    dual_sources: Dict[str, Dict[str, Any]] = {}
    all_keys = set(main_tender_snapshot.keys()) | set(atc_snapshot.keys())
    for k in all_keys:
        if is_self_classified_atc:
            dual_sources[k] = {
                "self_classified_atc": True,
                "has_conflict": False,
                "main_tender": None,
                "atc": atc_snapshot.get(k) or main_tender_snapshot.get(k),
            }
        elif has_atc:
            m = main_tender_snapshot.get(k)
            a = atc_snapshot.get(k)
            has_conflict = False
            if m and a and m.get("value") is not None and a.get("value") is not None:
                m_v = str(m["value"]).strip().lower()
                a_v = str(a["value"]).strip().lower()
                if m_v and a_v and m_v != a_v:
                    has_conflict = True
            dual_sources[k] = {
                "self_classified_atc": False,
                "has_conflict": has_conflict,
                "main_tender": m,
                "atc": a,
            }
        else:
            dual_sources[k] = {
                "self_classified_atc": False,
                "has_conflict": False,
                "main_tender": main_tender_snapshot.get(k),
                "atc": None,
            }

    # 3a2. Explicit BOQ upload: merge its text into the extraction context so it
    # actually participates in extraction instead of being accepted by the API
    # and then silently dropped. Runs independently of ATC (a tender can have a
    # BOQ with no ATC at all). There is no BOQ-specific field-precedence system
    # yet (analogous to ATC_SOURCED_LABELS) -- this only makes the BOQ's content
    # available to Layer 1 regex/field extraction and the Layer 2 LLM fallback,
    # it does not add BOQ-specific line-item parsing.
    boq_full_text = ""
    _extra_doc_tasks: List[Tuple[str, Path, Path]] = []
    if explicit_boq_path:
        boq_p = Path(explicit_boq_path)
        if boq_p.exists() and boq_p != pdf_path and boq_p != atc_path:
            _extra_doc_tasks.append(("boq", boq_p, job_dir / "boq_pages"))
    for support_index, supporting_path in enumerate(explicit_supporting_paths or []):
        support_path = Path(supporting_path)
        if support_path.is_file() and support_path != pdf_path and support_path != explicit_boq_path:
            _extra_doc_tasks.append((_uploaded_child_role(support_path), support_path, job_dir / f"support_pages_{support_index}"))

    if _extra_doc_tasks:
        import concurrent.futures
        import contextvars
        extra_pool = concurrent.futures.ThreadPoolExecutor(max_workers=min(max_doc_workers, len(_extra_doc_tasks)))
        try:
            extra_futs = [
                (
                    role_lbl,
                    doc_p,
                    time.perf_counter(),
                    extra_pool.submit(
                        contextvars.copy_context().run,
                        extract_pdf_text_hybrid,
                        str(doc_p),
                        out_dir,
                        CHILD_PDF_MAX_PAGES,
                    ),
                )
                for role_lbl, doc_p, out_dir in _extra_doc_tasks
            ]
            for role_lbl, doc_p, doc_t0, fut in extra_futs:
                try:
                    timeout_arg = doc_timeout_sec if doc_timeout_sec > 0 else None
                    extracted_pages = fut.result(timeout=timeout_arg)
                    doc_manifest = _document_provenance(doc_p, role_lbl, extracted_pages)
                    duplicate_count = sum(1 for old in document_manifest if old.get("document_role") == role_lbl and old.get("document_hash") == doc_manifest["document_hash"])
                    if duplicate_count:
                        doc_manifest["document_id"] = f"{doc_manifest['document_id']}:{duplicate_count + 1}"
                        for page in extracted_pages:
                            page["document_id"] = doc_manifest["document_id"]
                    document_manifest.append(doc_manifest)
                    if role_lbl == "boq":
                        all_pages.extend(extracted_pages)
                        boq_full_text = "\n".join([p.get("text", "") for p in extracted_pages])
                        logger.info(f"[BOQ] Merged explicit BOQ file text: '{doc_p}' ({len(extracted_pages)} pages)")
                    else:
                        supporting_page_texts.extend(extracted_pages)
                    document_statuses.append({
                        "filename": doc_p.name,
                        "role": role_lbl,
                        "status": "done",
                        "pages": len(extracted_pages),
                        "elapsed_ms": round((time.perf_counter() - doc_t0) * 1000.0, 2),
                        "reason": None,
                    })
                except concurrent.futures.TimeoutError:
                    fut.cancel()
                    reason = f"doc_timeout_after_{doc_timeout_sec:.0f}s"
                    logger.warning(f"[DOC_TIMEOUT] Timed out extracting '{doc_p.name}' ({reason}). Continuing without it.")
                    document_statuses.append({
                        "filename": doc_p.name,
                        "role": role_lbl,
                        "status": "failed",
                        "pages": 0,
                        "elapsed_ms": round((time.perf_counter() - doc_t0) * 1000.0, 2),
                        "reason": reason,
                    })
                    skipped_stages.append(f"document:{role_lbl}:{doc_p.name}")
                except Exception as doc_err:
                    logger.warning(f"[DOC_EXTRACT] Failed to parse '{doc_p.name}': {doc_err}. Continuing without it.")
                    document_statuses.append({
                        "filename": doc_p.name,
                        "role": role_lbl,
                        "status": "failed",
                        "pages": 0,
                        "elapsed_ms": round((time.perf_counter() - doc_t0) * 1000.0, 2),
                        "reason": str(doc_err)[:200],
                    })
                    skipped_stages.append(f"document:{role_lbl}:{doc_p.name}")
        finally:
            extra_pool.shutdown(wait=False, cancel_futures=True)

    # 3b. Normalize Financial Exemption status if Financial Criteria is NOT APPLICABLE
    from app.services.tender_mapper import is_unconditional_financial_exemption
    all_text_combined = " ".join([p.get("text", "") for p in page_texts])
    if atc_full_text:
        all_text_combined += f" {atc_full_text}"
    if is_unconditional_financial_exemption(all_text_combined):
        fin_keywords = {"turnover", "solvency", "net worth", "working capital", "financial"}
        for sec in sections:
            is_fin_sec = any(kw in sec.get("title", "").lower() for kw in fin_keywords)
            for f in sec.get("fields", []):
                lbl = (f.get("label") or f.get("id") or "").lower()
                if is_fin_sec or any(kw in lbl for kw in fin_keywords):
                    f["value"] = "Exempt / Not Applicable"
                    f["status"] = "exempt"
                    f["confidence"] = 99.0
                    f["sourceSnippet"] = "Financial Criteria explicitly declared unconditionally NOT APPLICABLE in Tender BEC (Section-II)"

    # 4. Generate XLSX Spreadsheet Info Sheet
    csv_filename = f"{original_filename.replace('.pdf', '')}_InfoSheet.xlsx"
    csv_path = job_dir / csv_filename
    infosheet_data = {}
    try:
        from app.services.tender_mapper import build_infosheet_data
        with stage_timer("tender_mapper:MAIN_ALIAS", request_id=job_id):
            infosheet_data = build_infosheet_data(
                sections,
                all_pages,
                job_id=job_id,
                atc_full_text=atc_full_text,
                dual_sources=dual_sources,
                is_self_classified_atc=is_self_classified_atc,
                has_atc=has_atc,
            )

        # 4a. LLM Fallback Post-Pass — resolve remaining NA fields via LLM (Gemini / OpenAI-compatible)
        import os
        if os.getenv("LLM_FALLBACK_ENABLED", "true").lower() == "true":
            try:
                from app.services.llm_field_resolver import (
                    LLMFieldResolver,
                    FIELD_PROMPT_MAP,
                    AMBIGUITY_PRONE_FIELDS,
                    AMBIGUITY_FIELD_PRIORITY,
                    LLM_TOKEN_BUDGET_PER_TENDER,
                    is_unambiguous_layer1,
                )
                from app.services.tender_mapper import (
                    FIELD_STATUS_OK_FALLBACK,
                    FIELD_STATUS_MISSING,
                    CONTACT_SLOT_KEYS,
                    contact_integrity_violations,
                    is_pointer_value,
                )
                _CONTACT_KEYS = tuple(k for slot in CONTACT_SLOT_KEYS for k in slot)
                _DISPLAY_KEY_TO_LABEL = {
                    "tender_value_display": "Tender Value",
                    "emd_amount_display": "EMD Amount",
                    "emd_required_display": "EMD Required",
                    "emd_mode_display": "EMD Modes",
                    "tender_fee_amount_display": "Tender Fee Amount",
                    "tender_fee_mode_display": "Tender Fee Modes",
                    "processing_fee_amount_display": "Processing Fee Amount",
                    "processing_fee_mode_display": "Processing Fee Modes",
                    "bid_validity_days_display": "Bid Validity (Days)",
                    "delivery_time_installation_display": "Delivery Time Installation (Days)",
                    "installation_inclusive_display": "Installation Inclusive",
                    "physical_docs_required_display": "Physical Docs Required",
                    "physical_docs_deadline_display": "Physical Docs Deadline",
                    "payment_terms_supply_display": "Payment Terms Supply",
                    "payment_terms_installation_display": "Payment Terms Installation",
                    "ld_percentage_display": "LD Percentage Per Week",
                    "max_ld_percentage_display": "Max LD Percentage",
                    "pbg_required_display": "PBG Required",
                    "pbg_percentage_display": "PBG Percentage",
                    "pbg_duration_display": "PBG Duration (Months)",
                    "pbg_mode_display": "PBG Mode",
                    "sd_required_display": "Security Deposit Required",
                    "sd_mode_display": "Security Deposit Mode",
                    "sd_percentage_display": "Security Deposit %",
                    "sd_duration_display": "SD Duration (Months)",
                    "maf_required_display": "MAF Required",
                    "client_name_1_display": "Client Contacts",
                    "client_email_1_display": "Client Email",
                    "client_phone_1_display": "Client Phone",
                    "client_name_2_display": "Client Contacts 2",
                    "client_email_2_display": "Client Email 2",
                    "client_phone_2_display": "Client Phone 2",
                    "client_name_3_display": "Client Contacts 3",
                    "client_email_3_display": "Client Email 3",
                    "client_phone_3_display": "Client Phone 3",
                    "custom_eligibility_criteria_display": "Custom Eligibility Criteria",
                    "courier_address_display": "Courier Address",
                    "delivery_time_supply_display": "Delivery Time Supply (Days)",
                    "commercial_evaluation_display": "Commercial Evaluation Type",
                    "reverse_auction_applicable_display": "Reverse Auction Applicable",
                    "order_value_1_display": "Order Value 1",
                    "order_value_2_display": "Order Value 2",
                    "order_value_3_display": "Order Value 3",
                    "avg_annual_turnover_type_display": "Average Annual Turnover Type",
                    "avg_annual_turnover_value_display": "Average Annual Turnover Value",
                    "working_capital_type_display": "Working Capital Type",
                    "working_capital_value_display": "Working Capital Value",
                    "solvency_certificate_type_display": "Solvency Certificate Type",
                    "solvency_certificate_value_display": "Solvency Certificate Value",
                    "net_worth_value_display": "Net Worth Value",
                    "net_worth_type_display": "Net Worth Requirement",
                    "experience_years_display": "Eligibility Criterion Years",
                }
                COMPLEX_BEC_KEYS = [
                    "custom_eligibility_criteria_display",
                    "order_value_1_display",
                    "order_value_2_display",
                    "order_value_3_display",
                    "avg_annual_turnover_value_display",
                    "working_capital_value_display",
                    "solvency_certificate_value_display",
                    "net_worth_value_display",
                    "experience_years_display",
                ]
                _stub_vals = ("NA", "N/A", None, "", "Not Found", "NOT_APPLICABLE", "Not Applicable", "0", "0.0", "0.00", "₹0.00", 0, 0.0, "⚠️ MISSING")
                # Dynamically collect ALL infosheet fields that are still NA / missing after Layer 1 regex pass
                missing_keys = [
                    k for k in FIELD_PROMPT_MAP.keys()
                    if k not in infosheet_data
                    or infosheet_data.get(k) in _stub_vals
                    or (isinstance(infosheet_data.get(k), str) and not str(infosheet_data.get(k)).strip())
                    or is_pointer_value(infosheet_data.get(k))
                ]
                # Also include any remaining non-display keys from infosheet_data that are stub or pointer
                for k, v in infosheet_data.items():
                    if not k.startswith("_") and k not in missing_keys and (v in _stub_vals or (isinstance(v, str) and not v.strip()) or is_pointer_value(v)):
                        if k in FIELD_PROMPT_MAP:
                            missing_keys.append(k)
                # Combine parent and ATC child texts to ensure LLM has full context
                parent_text = "\n".join([f"\n--- [PAGE {p.get('page', i+1)}] ---\n" + p.get("text", "") for i, p in enumerate(all_pages)])
                target_text = f"{parent_text}\n\n{atc_full_text}".strip() if atc_full_text else parent_text.strip()
                
                # Check for BEC / Section-II content in target text
                has_bec_content = bool(
                    re.search(r"SECTION-II|BID EVALUATION CRITERIA|\bBEC\b|TECHNICAL CRITERIA|ELIGIBILITY CRITERIA", target_text, re.IGNORECASE)
                )

                keys_to_resolve = list(missing_keys)
                if has_bec_content:
                    for bec_key in COMPLEX_BEC_KEYS:
                        if bec_key not in keys_to_resolve and bec_key in FIELD_PROMPT_MAP:
                            curr_val = str(infosheet_data.get(bec_key, "")).strip()
                            is_suspicious = (
                                curr_val in _stub_vals
                                or any(kw in curr_val.lower() for kw in ["make in india", "local content", "purchase preference", "etc."])
                                or (bec_key in ("order_value_1_display", "order_value_2_display", "avg_annual_turnover_value_display")
                                    and ("₹" in curr_val or "rs" in curr_val.lower())
                                    and not any(u in curr_val.lower() for u in ["lakh", "lac", "cr", "crore", ",00", "000"]))
                            )
                            if is_suspicious or bec_key == "custom_eligibility_criteria_display":
                                keys_to_resolve.append(bec_key)

                # Payment terms milestone check: if either field is missing, pointer, or a bare percentage without milestone description, resolve via LLM
                for pay_k in ("payment_terms_supply_display", "payment_terms_installation_display"):
                    p_val = str(infosheet_data.get(pay_k, "")).strip()
                    if pay_k not in keys_to_resolve and (
                        p_val in _stub_vals
                        or is_pointer_value(p_val)
                        or re.fullmatch(r"\d+%", p_val)
                        or not any(kw in p_val.lower() for kw in ["receipt", "acceptance", "commissioning", "installation", "completion"])
                    ):
                        keys_to_resolve.append(pay_k)

                if "payment_terms_supply_display" in keys_to_resolve or "payment_terms_installation_display" in keys_to_resolve:
                    if "payment_terms_supply_display" not in keys_to_resolve:
                        keys_to_resolve.append("payment_terms_supply_display")
                    if "payment_terms_installation_display" not in keys_to_resolve:
                        keys_to_resolve.append("payment_terms_installation_display")

                resolver = LLMFieldResolver()
                if target_text and resolver.enabled:
                    import concurrent.futures

                    # ─── ROLE 1: Missing-Field Fallback ─────────────────────────
                    if keys_to_resolve and not _is_deadline_exceeded("llm_role1"):
                        logger.info("[LLM_FALLBACK][Role 1] %d fields queued for LLM resolution (has_bec=%s): %s", len(keys_to_resolve), has_bec_content, keys_to_resolve)
                        executor = concurrent.futures.ThreadPoolExecutor(max_workers=1)
                        try:
                            future = executor.submit(resolver.resolve_missing_fields, target_text, keys_to_resolve)
                            llm_resolved = future.result(timeout=60.0)
                        except concurrent.futures.TimeoutError:
                            logger.warning("[LLM_FALLBACK][Role 1] LLM resolution exceeded 60s timeout guard; aborting missing-field pass.")
                            llm_resolved = {}
                        except Exception as llm_exc:
                            logger.warning("[LLM_FALLBACK][Role 1] Resolution failed: %s", llm_exc)
                            llm_resolved = {}
                        finally:
                            executor.shutdown(wait=False, cancel_futures=True)
                        
                        effective_r1_status = _resolve_effective_llm_status(
                            getattr(resolver, "llm_status", "ok"), llm_resolved
                        )
                        if effective_r1_status != "ok":
                            infosheet_data["_llm_status"] = effective_r1_status
                        if getattr(resolver, "failed_categories", None):
                            infosheet_data["_failed_categories"] = list(resolver.failed_categories)
                        elif llm_resolved.get("_failed_categories"):
                            infosheet_data["_failed_categories"] = list(llm_resolved["_failed_categories"])
                        if "_last_error" in llm_resolved:
                            infosheet_data["_last_error"] = llm_resolved["_last_error"]
                        elif getattr(resolver, "last_error", None):
                            infosheet_data["_last_error"] = resolver.last_error

                        for k, v in llm_resolved.items():
                            if k.startswith("_raw_tool_call_") or k.startswith("_scoped_text_"):
                                infosheet_data[k] = v
                        if isinstance(llm_resolved.get("_evidence"), dict):
                            infosheet_data.setdefault("_llm_evidence", {}).update(llm_resolved["_evidence"])

                        field_statuses = cast(Dict[str, str], infosheet_data.get("_info_sheet_statuses", {}))
                        missing_fields = cast(List[str], infosheet_data.get("missing_fields", []))
                        status_summary = cast(Dict[str, int], infosheet_data.get("status_summary", {}))
                        
                        for key, item in llm_resolved.items():
                            if key.startswith("_") or not isinstance(item, dict):
                                continue
                            val = item.get("value")
                            if not val or val in _stub_vals:
                                continue

                            current_val = infosheet_data.get(key)
                            is_stub = current_val in _stub_vals or (isinstance(current_val, str) and not current_val.strip()) or is_pointer_value(current_val)

                            # Contact integrity: never merge an LLM contact value that is not literally
                            # in the tender text (invented name/phone) or that makes one person occupy
                            # two contact slots (e.g. Buyer + HOD collapsed into one repeated identity).
                            if key in _CONTACT_KEYS:
                                from app.services.tender_mapper import clean_phone, _clean_cname
                                if "phone" in key:
                                    val = clean_phone(val)
                                elif "name" in key:
                                    val = _clean_cname(val)
                                _before = {k: infosheet_data.get(k) for k in _CONTACT_KEYS}
                                _after = dict(_before, **{key: val})
                                _new_violations = (
                                    contact_integrity_violations(_after, target_text)
                                    - contact_integrity_violations(_before, target_text)
                                )
                                if _new_violations:
                                    logger.info(
                                        "[LLM_FALLBACK][Role 1] Rejected contact value %s=%r (violates: %s)",
                                        key, val, sorted(_new_violations),
                                    )
                                    continue

                            is_bec_override = False
                            if key in COMPLEX_BEC_KEYS:
                                # Rule: If experience_years_display is already a clean integer from main_tender, preserve it (MAIN_SOURCED_LABELS)
                                if key == "experience_years_display":
                                    if is_stub or not str(current_val).strip().isdigit():
                                        is_bec_override = True
                                elif is_stub:
                                    is_bec_override = True
                                elif any(kw in str(current_val).lower() for kw in ["make in india", "local content", "purchase preference", "etc."]):
                                    is_bec_override = True
                                elif key == "custom_eligibility_criteria_display":
                                    # LLM technical BEC overrides regex which often picks up MII or boilerplate
                                    is_bec_override = True
                                elif key in ("order_value_1_display", "order_value_2_display", "avg_annual_turnover_value_display"):
                                    # If existing value lacked units (e.g. bare "₹32.00") and LLM has unit multiplier, override
                                    curr_has_unit = any(u in str(current_val).lower() for u in ["lakh", "lac", "cr", "crore", ",00", "000"])
                                    val_has_unit = any(u in str(val).lower() for u in ["lakh", "lac", "cr", "crore", ",00", "000"])
                                    if not curr_has_unit and val_has_unit:
                                        is_bec_override = True

                            is_payment_override = False
                            if key in ("payment_terms_supply_display", "payment_terms_installation_display"):
                                curr_s = str(current_val).strip()
                                if is_stub or is_pointer_value(current_val) or re.fullmatch(r"\d+%", curr_s):
                                    is_payment_override = True

                            if is_stub or is_bec_override or is_payment_override:
                                infosheet_data[key] = val
                                logger.info("[LLM_FALLBACK][Role 1] Merged '%s' = %r into infosheet_data (override=%s, prev=%r)", key, val, is_bec_override, current_val)
                                
                                # If PBG percentage or duration resolved, derive pbg_required_display = 'Yes' if unknown
                                if key in ("pbg_percentage_display", "pbg_duration_display") and val not in _stub_vals:
                                    if infosheet_data.get("pbg_required_display") in ("NA", "Not Found", None, ""):
                                        infosheet_data["pbg_required_display"] = "Yes"
                                        field_statuses["pbg_required_display"] = FIELD_STATUS_OK_FALLBACK

                                # 1. Update status tracking dicts
                                field_statuses[key] = FIELD_STATUS_OK_FALLBACK
                                infosheet_data.setdefault("_info_sheet_sources", {})[key] = "llm"
                                if key in missing_fields:
                                    missing_fields.remove(key)
                                if FIELD_STATUS_MISSING in status_summary and status_summary[FIELD_STATUS_MISSING] > 0:
                                    status_summary[FIELD_STATUS_MISSING] -= 1
                                status_summary[FIELD_STATUS_OK_FALLBACK] = status_summary.get(FIELD_STATUS_OK_FALLBACK, 0) + 1
                                
                                # 2. Sync to infoSheetSections for UI preview
                                target_label = _DISPLAY_KEY_TO_LABEL.get(key, key.replace("_display", "").replace("_", " ").title())
                                if sections:
                                    field_found = False
                                    raw_key_name = key.replace("_display", "")
                                    for sec in sections:
                                        for f in sec.get("fields", []):
                                            f_name = f.get("field_name", "")
                                            f_lbl = f.get("label", "")
                                            if f_lbl == target_label or f_name == key or f_name == raw_key_name or f.get("id") == f"f-{key}":
                                                f["value"] = val
                                                f["status"] = "extracted"
                                                f["confidence"] = 90.0
                                                f["source"] = "atc_llm"
                                                f["resolution_source"] = item.get("source", "claude_tool_use")
                                                f["resolution_layer"] = "layer_2"
                                                field_found = True
                                                break
                                        if field_found:
                                            break
                                    if not field_found and sections:
                                        sections[0].setdefault("fields", []).append({
                                            "id": f"f-{key}",
                                            "label": target_label,
                                            "field_name": key,
                                            "value": val,
                                            "status": "extracted",
                                            "confidence": 90.0,
                                            "source": "atc_llm",
                                            "resolution_source": item.get("source", "claude_tool_use"),
                                            "resolution_layer": "layer_2"
                                        })

                    # ─── ROLE 2: Ambiguity Resolution ───────────────────────────
                    raw_candidates = {
                        k: infosheet_data.get(k)
                        for k in AMBIGUITY_PRONE_FIELDS
                        if k in infosheet_data and infosheet_data.get(k) not in _stub_vals
                    }

                    # Pre-Role-2 Checkpoint: Budget Guard & Unambiguity Filtering
                    current_raw_tokens = resolver.total_raw_processing_tokens
                    remaining_budget = LLM_TOKEN_BUDGET_PER_TENDER - current_raw_tokens
                    logger.info(
                        "[LLM_BUDGET] Pre-Role-2 check: %d raw tokens consumed, %d remaining of %d budget",
                        current_raw_tokens, remaining_budget, LLM_TOKEN_BUDGET_PER_TENDER
                    )

                    ambig_dispositions: Dict[str, str] = {}
                    ambig_candidates: Dict[str, Any] = {}

                    for f_name, c_val in raw_candidates.items():
                        # Exempt payment terms from unambiguous Layer 1 skip to force Role 2 verification
                        if f_name not in ("payment_terms_supply_display", "payment_terms_installation_display"):
                            if is_unambiguous_layer1(f_name, c_val, target_text):
                                ambig_dispositions[f_name] = "skipped_unambiguous_layer1"
                                logger.info(
                                    "[LLM_AMBIGUITY][Role 2] Skipping '%s': exactly one unambiguous candidate in Layer 1 (%r)",
                                    f_name, c_val
                                )
                                continue

                        # Change 5: Actionable budget guard (integer raw_processing_tokens)
                        f_prio = AMBIGUITY_FIELD_PRIORITY.get(f_name, 3)
                        if remaining_budget < 4000 and f_prio > 1:
                            ambig_dispositions[f_name] = "skipped_budget_exhaustion"
                            logger.warning(
                                "[LLM_BUDGET][Role 2] Deferring '%s' (priority %d) due to budget exhaustion (consumed: %d, remaining: %d < 4000)",
                                f_name, f_prio, current_raw_tokens, remaining_budget
                            )
                            continue
                        elif remaining_budget <= 0:
                            ambig_dispositions[f_name] = "skipped_budget_exhaustion"
                            logger.warning(
                                "[LLM_BUDGET][Role 2] Deferring '%s' due to total budget exhaustion (consumed: %d >= %d)",
                                f_name, current_raw_tokens, LLM_TOKEN_BUDGET_PER_TENDER
                            )
                            continue

                        # Eligible for Role 2 evaluation
                        ambig_candidates[f_name] = c_val
                        ambig_dispositions[f_name] = "evaluated_role2"

                    if ambig_candidates and not _is_deadline_exceeded("llm_role2"):
                        logger.info("[LLM_AMBIGUITY][Role 2] Reviewing %d ambiguity-prone fields: %s", len(ambig_candidates), list(ambig_candidates.keys()))
                        ambig_executor = concurrent.futures.ThreadPoolExecutor(max_workers=1)
                        try:
                            ambig_future = ambig_executor.submit(resolver.resolve_ambiguous_fields, target_text, ambig_candidates)
                            ambig_decisions = ambig_future.result(timeout=60.0)
                        except concurrent.futures.TimeoutError:
                            logger.warning("[LLM_AMBIGUITY][Role 2] Ambiguity resolution exceeded 60s timeout guard; skipping.")
                            ambig_decisions = {}
                        except Exception as ambig_exc:
                            logger.warning("[LLM_AMBIGUITY][Role 2] Ambiguity resolution failed: %s", ambig_exc)
                            ambig_decisions = {}
                        finally:
                            ambig_executor.shutdown(wait=False, cancel_futures=True)

                        effective_r2_status = _resolve_effective_llm_status(
                            getattr(resolver, "llm_status", "ok"), ambig_decisions
                        )
                        if effective_r2_status != "ok":
                            infosheet_data["_llm_status"] = effective_r2_status
                        if getattr(resolver, "failed_categories", None):
                            infosheet_data["_failed_categories"] = list(resolver.failed_categories)
                        if "_last_error" in ambig_decisions:
                            infosheet_data["_last_error"] = ambig_decisions["_last_error"]
                        elif getattr(resolver, "last_error", None):
                            infosheet_data["_last_error"] = resolver.last_error
                        if "_raw_tool_call_role2" in ambig_decisions:
                            infosheet_data["_raw_tool_call_role2"] = ambig_decisions["_raw_tool_call_role2"]
                        if isinstance(ambig_decisions.get("_evidence"), dict):
                            infosheet_data.setdefault("_llm_evidence", {}).update(ambig_decisions["_evidence"])
                        if infosheet_data.get("_llm_evidence"):
                            from app.services.evidence_verifier import build_verification_summary
                            infosheet_data["_llm_verification_summary"] = build_verification_summary(infosheet_data["_llm_evidence"])

                        field_statuses = cast(Dict[str, str], infosheet_data.get("_info_sheet_statuses", {}))

                        for f_name, decision in _field_decisions(ambig_decisions):
                            action = decision.get("action", "confirm")
                            resolved_val = decision.get("resolved_value")
                            reasoning = decision.get("reasoning", "")

                            # Always record sibling reasoning for auditability
                            if reasoning:
                                infosheet_data[f"{f_name}_reasoning"] = reasoning
                                logger.info("[LLM_AMBIGUITY][Role 2] Field '%s' reasoning: %s", f_name, reasoning)
                                # Crucial: Claude reviewed this field, mark provenance as llm_override
                                infosheet_data.setdefault("_info_sheet_sources", {})[f_name] = "llm_override"

                            if action == "override" and resolved_val and resolved_val not in _stub_vals:
                                prev_val = infosheet_data.get(f_name)
                                infosheet_data[f_name] = resolved_val
                                logger.info("[LLM_AMBIGUITY][Role 2] Overriding '%s': %r -> %r (Reason: %s)", f_name, prev_val, resolved_val, reasoning)

                                # Update status and source tracking
                                field_statuses[f_name] = FIELD_STATUS_OK_FALLBACK
                                infosheet_data.setdefault("_info_sheet_sources", {})[f_name] = "llm_override"

                            # Sync to infoSheetSections for UI preview
                            target_label = _DISPLAY_KEY_TO_LABEL.get(f_name, f_name.replace("_display", "").replace("_", " ").title())
                            if sections:
                                field_found = False
                                raw_key_name = f_name.replace("_display", "")
                                for sec in sections:
                                    for f in sec.get("fields", []):
                                        f_name_sec = f.get("field_name", "")
                                        f_lbl = f.get("label", "")
                                        if f_lbl == target_label or f_name_sec == f_name or f_name_sec == raw_key_name or f.get("id") == f"f-{f_name}":
                                            if action == "override" and resolved_val and resolved_val not in _stub_vals:
                                                f["value"] = resolved_val
                                            f["status"] = "extracted"
                                            if "(total completion)" in str(resolved_val):
                                                f["confidence"] = "fallback"
                                                field_statuses[f_name] = FIELD_STATUS_OK_FALLBACK
                                            else:
                                                f["confidence"] = 90.0
                                            f["source"] = "atc_llm_override"
                                            f["resolution_source"] = "claude_ambiguity_override" if action == "override" else "claude_ambiguity_confirm"
                                            f["resolution_layer"] = "layer_2"
                                            if reasoning:
                                                f["reasoning"] = reasoning
                                            field_found = True
                                            break
                                    if field_found:
                                        break

                    # Record token usage & cost summary including ambiguity dispositions
                    usage_summary = resolver.get_usage_summary()
                    usage_summary["ambiguity_dispositions"] = ambig_dispositions
                    infosheet_data["_llm_usage"] = usage_summary
                    from app.services.llm_observability import usage_for_log
                    logger.info("[LLM_USAGE] Estimated usage for tender %s: %s", job_id, usage_for_log(usage_summary))

                elif missing_keys and not atc_full_text:
                    logger.info("[LLM_FALLBACK] Skipping LLM — no ATC text available (ATC not downloaded)")
            except Exception as llm_err:
                logger.warning("[LLM_FALLBACK] Non-fatal LLM resolution error: %s", llm_err)
                infosheet_data["_llm_status"] = "llm_unavailable"

        # Stripped: RegulatoryComplianceService / compliance evaluation logic (PQC/PQR recommendation engine is out of scope for pure extraction)
        # Stripped: generate_info_sheet_csv disk write (pure in-memory extraction pipeline, no disk writes outside temp-file cleanup)
    except Exception as e:
        logger.error(f"Failed during infosheet generation for job {job_id}: {e}", exc_info=True)

    # 5. Resolve top-level fields from extracted sections (NO hardcoded fallbacks)
    resolved = _resolve_top_level_fields(sections)

    tender_title = resolved.get("title", title_raw)
    authority = resolved.get("authorityName", "")
    tender_value = resolved.get("tenderValue", "")
    emd_amount = resolved.get("emdAmount", "")
    tender_fee = resolved.get("tenderFee", "")
    deadline_val = resolved.get("deadline", "")
    location = resolved.get("location", "")

    # 6. Compute confidence from actual OCR data
    parse_confidence = _compute_parse_confidence(page_texts, sections)

    # 7. Build document groups
    source_docs = [
        {
            "id": f"src-{job_id}",
            "name": original_filename,
            "kind": "pdf",
            "origin": "source",
            "url": f"/storage/jobs/{job_id}/{original_filename}",
            "downloadable": True,
            "openable": True,
            "isPrimary": True,
            "uploadedBy": "System"
        }
    ]

    gen_outputs = [
        {
            "id": f"out-{job_id}",
            "name": csv_filename,
            "kind": "xlsx",
            "origin": "generated",
            "url": f"/storage/jobs/{job_id}/{csv_filename}",
            "downloadable": True,
            "openable": True,
            "generator": "ocr",
            "outputKind": "info_sheet"
        }
    ]

    extracted_pdfs = []
    for idx, l in enumerate(links):
        extracted_pdfs.append({
            "id": f"link-{job_id}-{idx+1}",
            "name": l["name"],
            "kind": "pdf",
            "origin": "linked",
            "url": l["url"],
            "downloadable": True,
            "openable": True,
            "extractedFromDocumentId": f"src-{job_id}",
            "sourcePage": l["sourcePage"],
            "anchorText": l["anchorText"],
            "extractionConfidence": l["extractionConfidence"],
            "local_path": l.get("local_path")
        })

    mentioned_docs = []
    for idx, m in enumerate(mentions):
        mentioned_docs.append({
            "id": f"ment-{job_id}-{idx+1}",
            "name": m["name"],
            "kind": "xlsx" if "boq" in m["name"].lower() else "pdf",
            "origin": "mentioned",
            "mentionText": m["mentionText"],
            "sourcePage": m["sourcePage"],
            "resolved": False
        })

    # 8. Count issues: missing critical fields + unresolved mentions + ATC warnings
    issues = 0
    for sec in sections:
        for f in sec.get("fields", []):
            if f.get("critical") and f.get("status") == "missing":
                issues += 1
            elif f.get("critical") and f.get("status") == "warning":
                # ATC_NOT_FETCHED and other pipeline warnings count as actionable issues
                issues += 1
            elif f.get("critical") and f.get("confidence", 100) < 70:
                issues += 1
    issues += len(mentioned_docs)

    # Stripped: Neo4j Graph Synchronization (ENABLE_NEO4J / sync_tender_graph / clause_segmenter out of scope)
    # Stripped: Disk write of tender_detail.json and PostgreSQL job-status updates

    # Drop consignee_address_display per specification (no TMS destination field)
    if isinstance(infosheet_data, dict):
        infosheet_data.pop("consignee_address_display", None)
        infosheet_data["_dual_sources"] = dual_sources
        infosheet_data["_source_page_texts"] = {
            (str(p.get("document_id")), int(p.get("page_number", p.get("page", i + 1)))): str(p.get("text") or "")
            for i, p in enumerate([*page_texts, *atc_page_texts, *boq_page_texts, *supporting_page_texts]) if p.get("document_id")
        }
        source_hashes = {str(doc["document_id"]): str(doc["document_hash"]) for doc in document_manifest}
        infosheet_data["_source_documents"] = document_manifest
        infosheet_data["_source_hashes"] = source_hashes
        infosheet_data["_self_classified_atc"] = is_self_classified_atc
        infosheet_data["_has_atc"] = has_atc
        identity_check = build_document_identity_check(
            main_identity,
            atc_identity,
            has_atc=has_atc,
            same_document=bool(atc_path is not None and str(atc_path) == str(pdf_path)),
        )
        infosheet_data["_document_identity_check"] = identity_check
        if identity_check["match"] is False:
            logger.warning(
                "[IDENTITY_CHECK][Job %s] Main tender states %s but ATC states %s -- documents may belong to different tenders.",
                job_id, identity_check["mainDocumentNumber"], identity_check["atcDocumentNumber"],
            )
        else:
            logger.info("[IDENTITY_CHECK][Job %s] status=%s main=%s atc=%s", job_id,
                        identity_check["status"], identity_check["mainDocumentNumber"], identity_check["atcDocumentNumber"])
        infosheet_data["_document_statuses"] = document_statuses
        if skipped_stages or any(d.get("status") != "done" for d in document_statuses):
            infosheet_data["_partial"] = True
            infosheet_data["_skipped_stages"] = list(skipped_stages)

    # Return built infosheet dict directly with zero side effects
    return infosheet_data
