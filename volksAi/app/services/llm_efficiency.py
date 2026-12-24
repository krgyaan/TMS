"""
LLM Efficiency Utilities for VolksAI (Workstream D — Flag-Gated, Default OFF).

Provides:
  - Minimum cacheable prefix lengths per Anthropic model & below-floor warning
  - Cache breakpoint validator (max 4 breakpoints, cumulative tools -> system -> messages)
  - Exact per-model pricing (5m=1.25x, 1h=2.0x writes; 0.05x vs 0.10x cache reads)
  - Output token utilization telemetry (output_tokens / max_tokens)
  - Flag-gated scoped input filtering for Roles 3 & 4 (LLM_ROLE3_SCOPED_INPUT, LLM_ROLE4_SCOPED_INPUT)
  - Flag-gated hash-keyed ExtractionCache (LLM_EXTRACTION_CACHE_ENABLED, bounded LRU + TTL)
"""
from __future__ import annotations

import copy
import hashlib
import json
import logging
import os
import re
import threading
import time
from collections import OrderedDict
from typing import Any, Dict, List, Optional, Tuple, Union

logger = logging.getLogger(__name__)


# ─────────────────────────────────────────────────────────────────────────────
# 1. Minimum Cacheable Prefix Lengths & Pricing Per Model
# ─────────────────────────────────────────────────────────────────────────────

def get_min_cacheable_tokens(model: str) -> int:
    """
    Return the minimum cacheable prefix token floor for a Claude model.
      - claude-haiku-4-5*: 4096
      - claude-sonnet-5-5* / claude-sonnet-5-6* / claude-haiku-5-5*: 512
      - claude-sonnet-5 (base): 1024
    """
    m = (model or "").lower().strip()
    if "haiku-4-5" in m or "haiku-4.5" in m:
        return 4096
    if any(tag in m for tag in ("sonnet-5-5", "sonnet-5.5", "sonnet-5-6", "sonnet-5.6", "haiku-5-5", "haiku-5.5")):
        return 512
    if "sonnet-5" in m:
        return 1024
    return 1024


def get_model_pricing(model: str, *, total_input_tokens: int = 0) -> Dict[str, float]:
    """
    Return per-million-token USD pricing for `model`:
      - 5m cache write = 1.25x base input
      - 1h cache write = 2.00x base input
      - cache read = 0.05x for sonnet-5-5/5-6; 0.10x for haiku-4-5, haiku-5-5, and sonnet-5
      - claude-haiku-5-5 steps up above 100K input tokens ($0.10/$0.50 -> $0.50/$2.50,
        5m/1h writes $0.125/$0.20 -> $0.625/$1.00, read 0.10x: $0.01 -> $0.05).

    NOTE: 4.7+ tokenizers (Sonnet 5, Sonnet 5.5, Haiku 5.5) produce ~30% more tokens
    than Haiku 4.5, so live A/B runs should verify prefix sizes via `client.messages.count_tokens()`.
    """
    m = (model or "").lower().strip()
    if "haiku-5-5" in m or "haiku-5.5" in m:
        if total_input_tokens > 100_000:
            base_in, base_out, read_mult = 0.50, 2.50, 0.10
        else:
            base_in, base_out, read_mult = 0.10, 0.50, 0.10
    elif "haiku" in m:
        base_in, base_out, read_mult = 1.00, 5.00, 0.10
    elif any(tag in m for tag in ("sonnet-5-5", "sonnet-5.5", "sonnet-5-6", "sonnet-5.6")):
        base_in, base_out, read_mult = 2.00, 10.00, 0.05
    else:
        # claude-sonnet-5 default
        base_in, base_out, read_mult = 2.00, 10.00, 0.10

    return {
        "input_per_m": base_in,
        "output_per_m": base_out,
        "cache_write_5m_per_m": base_in * 1.25,
        "cache_write_1h_per_m": base_in * 2.00,
        "cache_read_per_m": base_in * read_mult,
    }


def compute_llm_cost_usd(
    model: str,
    *,
    input_tokens: int,
    output_tokens: int,
    cache_creation_tokens: int = 0,
    cache_read_tokens: int = 0,
    cache_write_ttl: str = "5m",
) -> float:
    """Compute exact estimated USD cost for a Claude call."""
    total_in = max(0, int(input_tokens)) + max(0, int(cache_creation_tokens)) + max(0, int(cache_read_tokens))
    p = get_model_pricing(model, total_input_tokens=total_in)
    write_rate = p["cache_write_1h_per_m"] if cache_write_ttl == "1h" else p["cache_write_5m_per_m"]
    return (
        (max(0, int(input_tokens)) / 1_000_000.0) * p["input_per_m"]
        + (max(0, int(output_tokens)) / 1_000_000.0) * p["output_per_m"]
        + (max(0, int(cache_creation_tokens)) / 1_000_000.0) * write_rate
        + (max(0, int(cache_read_tokens)) / 1_000_000.0) * p["cache_read_per_m"]
    )


def compute_output_utilization(output_tokens: int, max_tokens: int) -> float:
    """Return output token utilization ratio (output_tokens / max_tokens)."""
    if not max_tokens or max_tokens <= 0:
        return 0.0
    return round(max(0, int(output_tokens)) / float(max_tokens), 4)


# ─────────────────────────────────────────────────────────────────────────────
# 2. Prefix Estimation, Floor Check & Breakpoint Validation
# ─────────────────────────────────────────────────────────────────────────────

def estimate_prefix_tokens(tools: Any, system: Any) -> int:
    """Conservative ~4 chars/token estimate for the static tools + system prefix."""
    serialized = json.dumps({"tools": tools or [], "system": system or []}, ensure_ascii=True, default=str)
    return max(1, len(serialized) // 4)


def check_cache_prefix_floor(
    *,
    role: str,
    model: str,
    tools: Any,
    system: Any,
) -> Dict[str, Any]:
    """
    Check whether the static prefix (`tools` + `system`) meets the model's
    minimum cacheable token floor. Logs a warning when below floor because
    Anthropic silently skips caching with no error.
    """
    est = estimate_prefix_tokens(tools, system)
    floor = get_min_cacheable_tokens(model)
    below = est < floor
    if below:
        logger.warning(
            "[LLM_CACHE_FLOOR] role=%s model=%s estimated_prefix_tokens=%d is below min_cacheable_tokens=%d; Anthropic will silently skip prompt caching.",
            role, model, est, floor,
        )
    return {
        "role": role,
        "model": model,
        "estimated_prefix_tokens": est,
        "min_cacheable_tokens": floor,
        "below_floor": below,
    }


def validate_cache_breakpoints(
    tools: Any = None,
    system: Any = None,
    messages: Any = None,
) -> int:
    """
    Count `cache_control` breakpoints across `tools` -> `system` -> `messages`.
    Raises ValueError if > 4 breakpoints are configured (Anthropic API limit).
    """
    count = 0
    for item in (tools or []):
        if isinstance(item, dict) and item.get("cache_control"):
            count += 1
    if isinstance(system, list):
        for blk in system:
            if isinstance(blk, dict) and blk.get("cache_control"):
                count += 1
    for msg in (messages or []):
        if not isinstance(msg, dict):
            continue
        content = msg.get("content")
        if isinstance(content, list):
            for blk in content:
                if isinstance(blk, dict) and blk.get("cache_control"):
                    count += 1
    if count > 4:
        raise ValueError(f"Anthropic allows at most 4 cache_control breakpoints per request; got {count}")
    return count


# ─────────────────────────────────────────────────────────────────────────────
# 3. Flag-Gated Scoped Inputs for Large-Document Roles (Roles 3 & 4)
# ─────────────────────────────────────────────────────────────────────────────

_PAGE_TAG_RE = re.compile(r"\[(Main|ATC)\s+Page\s+(\d+)\]:", re.IGNORECASE)

_ROLE3_KEYWORDS = (
    "document", "certificate", "submit", "submission", "enclose", "upload",
    "oem", "maf", "manufacturer", "authorization", "pan", "gst", "msme", "iso",
    "bec", "eligibility", "qualification", "checklist", "bid security", "emd",
    "affidavit", "undertaking", "declaration", "power of attorney", "turnover",
)

_ROLE4_KEYWORDS = (
    "annexure", "format", "proforma", "form f-", "form-", "appendix",
    "declaration", "undertaking", "schedule", "gtp", "guaranteed technical",
    "bank guarantee", "letterhead", "to be filled", "signature of authorized",
)


def is_role3_scoped_input_enabled() -> bool:
    return os.getenv("LLM_ROLE3_SCOPED_INPUT", "false").lower() == "true"


def is_role4_scoped_input_enabled() -> bool:
    return os.getenv("LLM_ROLE4_SCOPED_INPUT", "false").lower() == "true"


def scope_large_document_text(
    page_tagged_text: str,
    *,
    role: str,
    max_chars: Optional[int] = None,
) -> Tuple[str, List[Dict[str, Any]]]:
    """
    Parse `[Main Page N]:` / `[ATC Page N]:` blocks and, when the corresponding
    role scoping flag is enabled, filter to pages containing relevant keywords.
    Always returns `(text_to_send, pages_sent)`.
    """
    if not page_tagged_text or not page_tagged_text.strip():
        return "", []

    matches = list(_PAGE_TAG_RE.finditer(page_tagged_text))
    if not matches:
        return page_tagged_text, [{"document": "main", "page": 1}]

    blocks: List[Tuple[str, int, str]] = []
    for i, m in enumerate(matches):
        doc = m.group(1).lower()
        pnum = int(m.group(2))
        end = matches[i + 1].start() if i + 1 < len(matches) else len(page_tagged_text)
        raw_block = page_tagged_text[m.start():end].strip()
        blocks.append((doc, pnum, raw_block))

    scoping_on = (
        is_role3_scoped_input_enabled() if role == "role3"
        else is_role4_scoped_input_enabled() if role == "role4"
        else False
    )

    if not scoping_on:
        all_pages = [{"document": d, "page": p} for d, p, _ in blocks]
        return page_tagged_text, all_pages

    keywords = _ROLE3_KEYWORDS if role == "role3" else _ROLE4_KEYWORDS
    selected = [(d, p, txt) for d, p, txt in blocks if any(kw in txt.lower() for kw in keywords)]
    if not selected:
        # Safe fallback: if no keyword matched, keep all pages rather than sending empty text
        selected = blocks

    out_parts: List[str] = []
    pages_sent: List[Dict[str, Any]] = []
    total_len = 0
    for d, p, txt in selected:
        if max_chars and total_len + len(txt) + 2 > max_chars and out_parts:
            break
        out_parts.append(txt)
        pages_sent.append({"document": d, "page": p})
        total_len += len(txt) + 2

    return "\n\n".join(out_parts), pages_sent


# ─────────────────────────────────────────────────────────────────────────────
# 4. Flag-Gated Hash-Keyed Extraction Cache (Bounded LRU + TTL)
# ─────────────────────────────────────────────────────────────────────────────

def is_extraction_cache_enabled() -> bool:
    return os.getenv("LLM_EXTRACTION_CACHE_ENABLED", "false").lower() == "true"


def get_active_feature_flags() -> Dict[str, str]:
    """Snapshot all extraction/LLM feature flags for cache-key & observability."""
    flag_names = (
        "LLM_FALLBACK_ENABLED",
        "LLM_STRICT_TOOL_SCHEMA",
        "LLM_RETRIEVAL_FALLBACK_ENABLED",
        "LLM_PARALLEL_CATEGORIES",
        "LLM_ROLE2_THINKING_BETWEEN_TOOLS",
        "LLM_ROLE2_THINKING_EFFORT",
        "LLM_ROLE3_SCOPED_INPUT",
        "LLM_ROLE4_SCOPED_INPUT",
        "LLM_EXTRACTION_CACHE_ENABLED",
        "LLM_HONOR_RETRY_AFTER",
        "LLM_STRICT_OUTPUT_CHECKS",
    )
    return {name: os.getenv(name, "") for name in flag_names}


def compute_extraction_cache_key(
    content: Union[bytes, str],
    *,
    extraction_version: str,
    schema_version: str,
    active_flags: Dict[str, Any],
    role_models: Dict[str, str],
) -> str:
    """
    Compute a deterministic SHA-256 cache key incorporating PDF/text content,
    extraction version, schema version, active feature flags, and role models.
    """
    raw_bytes = content if isinstance(content, bytes) else content.encode("utf-8")
    content_sha = hashlib.sha256(raw_bytes).hexdigest()
    payload = {
        "content_sha256": content_sha,
        "extraction_version": str(extraction_version),
        "schema_version": str(schema_version),
        "active_flags": dict(sorted((str(k), str(v)) for k, v in (active_flags or {}).items())),
        "role_models": dict(sorted((str(k), str(v)) for k, v in (role_models or {}).items())),
    }
    canonical = json.dumps(payload, sort_keys=True, ensure_ascii=True)
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


class ExtractionCache:
    """Thread-safe bounded LRU + TTL in-memory extraction cache."""

    def __init__(
        self,
        max_size: Optional[int] = None,
        ttl_seconds: Optional[float] = None,
    ) -> None:
        self.max_size = (
            max_size
            if max_size is not None
            else max(1, int(os.getenv("LLM_EXTRACTION_CACHE_MAX_SIZE", "128")))
        )
        self.ttl_seconds = (
            ttl_seconds
            if ttl_seconds is not None
            else float(os.getenv("LLM_EXTRACTION_CACHE_TTL_SEC", "3600"))
        )
        self._lock = threading.Lock()
        self._store: "OrderedDict[str, Tuple[float, Any]]" = OrderedDict()

    def get(self, key: str) -> Optional[Any]:
        now = time.monotonic()
        with self._lock:
            entry = self._store.get(key)
            if entry is None:
                return None
            expires_at, val = entry
            if now >= expires_at:
                self._store.pop(key, None)
                return None
            self._store.move_to_end(key)
            return copy.deepcopy(val)

    def set(self, key: str, value: Any) -> None:
        expires_at = time.monotonic() + self.ttl_seconds
        with self._lock:
            if key in self._store:
                self._store.move_to_end(key)
            self._store[key] = (expires_at, copy.deepcopy(value))
            while len(self._store) > self.max_size:
                self._store.popitem(last=False)

    def clear(self) -> None:
        with self._lock:
            self._store.clear()


_DEFAULT_EXTRACTION_CACHE = ExtractionCache()


def get_default_extraction_cache() -> ExtractionCache:
    return _DEFAULT_EXTRACTION_CACHE
