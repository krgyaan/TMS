"""
Keyword-Window + BM25 Retrieval Fallback for VolksAI (Workstream B — Flag-Gated, Default OFF).

Controlled by `LLM_RETRIEVAL_FALLBACK_ENABLED` (default: "false").
When primary heading-based section matching (`extract_scoped_context`) returns empty,
this module provides table-preserving, page-tracked keyword-window + BM25 retrieval
for LD/PRS, BEC/turnover, PBG/SD, payment terms, delivery, bid summary, contacts, and
commercial evaluation.
"""
from __future__ import annotations

import math
import os
import re
from collections import Counter
from typing import Dict, List, Optional, Tuple

_PAGE_SPLIT_RE = re.compile(
    r"(?:---\s*\[PAGE\s+(\d+)\]\s*---|\[(?:Main|ATC)\s+Page\s+(\d+)\]:)",
    re.IGNORECASE,
)
_WORD_RE = re.compile(r"[a-z0-9]+(?:[.%/-][a-z0-9]+)*")

_CATEGORY_QUERIES: Dict[str, List[str]] = {
    "prs_ld": [
        "liquidated damages", "price reduction schedule", "prs", "ld",
        "delayed delivery", "delay penalty", "per week", "maximum cap", "10%", "0.5%",
    ],
    "bec_criteria": [
        "bid evaluation criteria", "bec", "turnover", "annual turnover", "net worth",
        "working capital", "solvency", "experience", "order value", "similar work",
        "manufacturer authorization", "maf", "oem authorization", "authorized dealer",
    ],
    "pbg_sd": [
        "performance bank guarantee", "pbg", "epbg", "contract performance security",
        "cps", "security deposit", "performance security", "bank guarantee",
        "surety bond", "fdr", "validity",
    ],
    "payment_terms": [
        "payment terms", "terms of payment", "milestone", "receipt and acceptance",
        "commissioning", "against delivery", "invoice", "within days", "supply payment",
    ],
    "delivery_timeline": [
        "delivery", "delivery period", "completion period", "supply period",
        "installation", "commissioning", "from loa", "from po", "purchase order",
        "sitc", "weeks", "months", "days",
    ],
    "bid_summary": [
        "earnest money", "emd", "tender value", "estimated value", "tender fee",
        "processing fee", "bid validity", "notice inviting tender", "nit",
    ],
    "contacts_bds": [
        "contact", "officer", "email", "phone", "courier", "address",
        "physical documents", "bidding data sheet", "bds",
    ],
    "commercial_ra": [
        "commercial evaluation", "reverse auction", "evaluation method", "bid to ra",
    ],
}


def is_retrieval_fallback_enabled() -> bool:
    """Return True iff LLM_RETRIEVAL_FALLBACK_ENABLED is explicitly enabled."""
    return os.getenv("LLM_RETRIEVAL_FALLBACK_ENABLED", "false").lower() == "true"


def _resolve_query_terms(target: str) -> List[str]:
    t = (target or "").lower()
    if t in _CATEGORY_QUERIES:
        return _CATEGORY_QUERIES[t]
    if any(k in t for k in ("prs", "ld", "liquidated", "delay")):
        return _CATEGORY_QUERIES["prs_ld"]
    if any(k in t for k in ("bec", "turnover", "net_worth", "working_capital", "solvency", "order_value", "maf", "eligibility", "experience", "years")):
        return _CATEGORY_QUERIES["bec_criteria"]
    if any(k in t for k in ("pbg", "epbg", "sd", "security", "cps")):
        return _CATEGORY_QUERIES["pbg_sd"]
    if "payment" in t:
        return _CATEGORY_QUERIES["payment_terms"]
    if any(k in t for k in ("delivery", "timeline", "completion", "period")):
        return _CATEGORY_QUERIES["delivery_timeline"]
    if any(k in t for k in ("emd", "fee", "validity", "tender_value", "bid_summary")):
        return _CATEGORY_QUERIES["bid_summary"]
    if any(k in t for k in ("contact", "client", "courier", "address", "bds")):
        return _CATEGORY_QUERIES["contacts_bds"]
    if any(k in t for k in ("commercial", "reverse_auction", "evaluation")):
        return _CATEGORY_QUERIES["commercial_ra"]
    return [w for w in _WORD_RE.findall(t) if len(w) >= 2]


def _is_table_line(line: str) -> bool:
    s = line.strip()
    if not s:
        return False
    if "|" in s and s.count("|") >= 2:
        return True
    if "\t" in line:
        return True
    if re.match(r"^[-+=]{4,}$", s):
        return True
    # Aligned multi-column row (e.g. "1   Average Annual Turnover   Rs. 4.50 Cr")
    if len(re.split(r"\s{3,}", s)) >= 3:
        return True
    return False


def _split_page_into_table_preserving_blocks(page_num: int, page_text: str) -> List[Tuple[int, str, bool]]:
    """
    Split a single page's text into blocks `(page_num, text, is_table)`,
    keeping consecutive table lines together so tables are never torn mid-row.
    """
    lines = page_text.splitlines()
    blocks: List[Tuple[int, str, bool]] = []
    buf: List[str] = []
    in_table = False

    def _flush() -> None:
        if buf:
            txt = "\n".join(buf).strip()
            if txt:
                blocks.append((page_num, txt, in_table))
            buf.clear()

    for line in lines:
        line_is_tbl = _is_table_line(line)
        if line_is_tbl != in_table:
            if buf:
                # Keep a preceding table caption/header line attached if entering table
                _flush()
            in_table = line_is_tbl
        if not line.strip() and not in_table:
            _flush()
            continue
        buf.append(line)
        # Split large non-table paragraphs around ~900 chars
        if not in_table and sum(len(x) + 1 for x in buf) >= 900:
            _flush()

    _flush()
    return blocks


def split_into_page_blocks(full_text: str) -> List[Tuple[int, str, bool]]:
    """Split document text into `(page_num, block_text, is_table)` tuples."""
    if not full_text or not full_text.strip():
        return []
    matches = list(_PAGE_SPLIT_RE.finditer(full_text))
    if not matches:
        return _split_page_into_table_preserving_blocks(1, full_text)

    blocks: List[Tuple[int, str, bool]] = []
    # Capture any preamble before first page marker as page 1
    if matches[0].start() > 0:
        pre = full_text[:matches[0].start()].strip()
        if pre:
            blocks.extend(_split_page_into_table_preserving_blocks(1, pre))

    for i, m in enumerate(matches):
        pnum = int(m.group(1) or m.group(2))
        end = matches[i + 1].start() if i + 1 < len(matches) else len(full_text)
        body = full_text[m.end():end].strip()
        if body:
            blocks.extend(_split_page_into_table_preserving_blocks(pnum, body))
    return blocks


def _tokenize(text: str) -> List[str]:
    return _WORD_RE.findall((text or "").lower())


def retrieve_keyword_bm25_windows(
    full_text: str,
    target: str,
    *,
    max_chars: int = 6000,
    top_k: int = 6,
) -> Tuple[str, List[int]]:
    """
    Score table-preserving page blocks using BM25 + exact-phrase keyword boost
    and return `(scoped_text, sorted_page_numbers)`.
    """
    blocks = split_into_page_blocks(full_text)
    if not blocks:
        return "", []

    phrases = _resolve_query_terms(target)
    query_tokens = []
    for p in phrases:
        query_tokens.extend(_tokenize(p))
    query_set = list(dict.fromkeys(query_tokens))
    if not query_set:
        return "", []

    doc_tokens = [_tokenize(b_txt) for _, b_txt, _ in blocks]
    n_docs = len(doc_tokens)
    avgdl = sum(len(t) for t in doc_tokens) / max(1, n_docs)

    df: Dict[str, int] = Counter()
    for toks in doc_tokens:
        for t in set(toks):
            if t in query_set:
                df[t] += 1

    k1 = 1.5
    b = 0.75
    scored: List[Tuple[float, int, int, str]] = []
    for idx, ((pnum, b_txt, is_tbl), toks) in enumerate(zip(blocks, doc_tokens)):
        if not toks:
            continue
        tf = Counter(toks)
        dl = len(toks)
        bm25 = 0.0
        for q in query_set:
            if q not in tf:
                continue
            idf = math.log(1.0 + (n_docs - df[q] + 0.5) / (df[q] + 0.5))
            freq = tf[q]
            bm25 += idf * ((freq * (k1 + 1.0)) / (freq + k1 * (1.0 - b + b * (dl / max(1.0, avgdl)))))

        # Exact phrase boost
        b_lower = b_txt.lower()
        phrase_hits = sum(1 for p in phrases if p in b_lower)
        score = bm25 + (2.0 * phrase_hits)
        if is_tbl and phrase_hits > 0:
            score += 1.0

        if score > 0.0:
            scored.append((score, idx, pnum, b_txt))

    if not scored:
        return "", []

    # Select top_k blocks by score, then re-order by document position for readability
    scored.sort(key=lambda x: (-x[0], x[1]))
    chosen = scored[:top_k]
    chosen.sort(key=lambda x: x[1])

    out_parts: List[str] = []
    pages_sent: List[int] = []
    total_len = 0
    for _, _, pnum, b_txt in chosen:
        header = f"--- [PAGE {pnum}] ---\n"
        chunk = f"{header}{b_txt}"
        if total_len + len(chunk) + 2 > max_chars and out_parts:
            break
        out_parts.append(chunk)
        total_len += len(chunk) + 2
        if pnum not in pages_sent:
            pages_sent.append(pnum)

    pages_sent.sort()
    return "\n\n".join(out_parts).strip(), pages_sent
