"""
Grafana / Loki Structured Request Summary Logging (Workstream F — Observability).

Emits exactly ONE parseable JSON summary log line per extraction request containing:
  request_id, roles, tokens_in, tokens_out, tokens_cache_read, tokens_cache_create,
  est_cost_usd, latency_ms, error_codes, flags, circuit_state, cache_hit

Cost and token numbers in logs are ESTIMATES, not billing data. Token counts
are copied from the API `usage` field; est_cost_usd is computed locally from
the price table in app/services/llm_efficiency.py::get_model_pricing(). That
table is the one to update when prices change. (llm_field_resolver.py also has
*_PRICE_PER_M constants under "MODEL IDENTIFIERS & PRICING CONSTANTS"; keep
them in step.) The Anthropic Console is authoritative for spend.

Strictly redacts secrets and never logs API keys or raw tender text/quotes.
"""
from __future__ import annotations

import json
import logging
from typing import Any, Dict, List, Optional, Sequence

from app.services.llm_efficiency import get_active_feature_flags
from app.services.llm_gateway import get_default_gateway, redact_secrets

logger = logging.getLogger(__name__)


def _extract_roles_from_usage(llm_usage: Optional[Dict[str, Any]], explicit_roles: Optional[Sequence[str]] = None) -> List[str]:
    if explicit_roles is not None:
        return [str(r) for r in explicit_roles]
    roles: List[str] = []
    if not isinstance(llm_usage, dict):
        return roles
    stages = llm_usage.get("stages")
    if isinstance(stages, dict):
        if (stages.get("missing_field_fallback") or {}).get("calls_count", 0) > 0:
            roles.append("role1")
        if (stages.get("ambiguity_resolution") or {}).get("calls_count", 0) > 0:
            roles.append("role2")
    elif llm_usage.get("input_tokens") or llm_usage.get("output_tokens"):
        roles.append(str(llm_usage.get("role", "llm")))
    return roles


def usage_for_log(usage: Any) -> Any:
    """Copy of a usage dict with cost keys renamed to est_cost_usd, for logging only."""
    if not isinstance(usage, dict):
        return usage
    return {
        ("est_cost_usd" if k == "estimated_cost_usd" else k): usage_for_log(v)
        for k, v in usage.items()
    }


def build_request_summary(
    *,
    request_id: str,
    llm_usage: Optional[Dict[str, Any]] = None,
    latency_ms: int = 0,
    error_codes: Optional[Sequence[str]] = None,
    roles: Optional[Sequence[str]] = None,
    flags: Optional[Dict[str, Any]] = None,
    circuit_state: Optional[str] = None,
    cache_hit: bool = False,
    extraction_outcome: Optional[str] = None,
    fields_count: Optional[int] = None,
    failed_categories_count: Optional[int] = None,
) -> Dict[str, Any]:
    usage = llm_usage if isinstance(llm_usage, dict) else {}
    tokens_in = int(usage.get("total_input_tokens", usage.get("input_tokens", 0)) or 0)
    tokens_out = int(usage.get("total_output_tokens", usage.get("output_tokens", 0)) or 0)
    tokens_cache_read = int(usage.get("total_cache_read_tokens", usage.get("cache_read_tokens", 0)) or 0)
    tokens_cache_create = int(usage.get("total_cache_creation_tokens", usage.get("cache_creation_tokens", 0)) or 0)
    cost_usd = round(float(usage.get("total_cost_usd", usage.get("estimated_cost_usd", 0.0)) or 0.0), 6)

    clean_flags = {
        str(k): redact_secrets(str(v))
        for k, v in (flags if flags is not None else get_active_feature_flags()).items()
    }
    clean_errors = [redact_secrets(str(c)) for c in (error_codes or []) if c]
    eff_circuit = circuit_state or get_default_gateway().circuit_breaker.state

    payload: Dict[str, Any] = {
        "request_id": redact_secrets(str(request_id or "none")),
        "roles": _extract_roles_from_usage(usage, roles),
        "tokens_in": tokens_in,
        "tokens_out": tokens_out,
        "tokens_cache_read": tokens_cache_read,
        "tokens_cache_create": tokens_cache_create,
        "est_cost_usd": cost_usd,
        "latency_ms": max(0, int(latency_ms)),
        "error_codes": clean_errors,
        "flags": clean_flags,
        "circuit_state": str(eff_circuit),
        "cache_hit": bool(cache_hit),
    }
    if extraction_outcome is not None:
        payload["extraction_outcome"] = str(extraction_outcome)
    if fields_count is not None:
        payload["fields_count"] = max(0, int(fields_count))
    if failed_categories_count is not None:
        payload["failed_categories_count"] = max(0, int(failed_categories_count))
    return payload


def emit_request_summary_log(
    *,
    request_id: str,
    llm_usage: Optional[Dict[str, Any]] = None,
    latency_ms: int = 0,
    error_codes: Optional[Sequence[str]] = None,
    roles: Optional[Sequence[str]] = None,
    flags: Optional[Dict[str, Any]] = None,
    circuit_state: Optional[str] = None,
    cache_hit: bool = False,
    extraction_outcome: Optional[str] = None,
    fields_count: Optional[int] = None,
    failed_categories_count: Optional[int] = None,
) -> Dict[str, Any]:
    """Emit one Grafana/Loki-friendly JSON summary log line and return the payload."""
    payload = build_request_summary(
        request_id=request_id,
        llm_usage=llm_usage,
        latency_ms=latency_ms,
        error_codes=error_codes,
        roles=roles,
        flags=flags,
        circuit_state=circuit_state,
        cache_hit=cache_hit,
        extraction_outcome=extraction_outcome,
        fields_count=fields_count,
        failed_categories_count=failed_categories_count,
    )
    serialized = json.dumps(payload, sort_keys=True, ensure_ascii=True)
    log_fn = (
        logger.warning
        if extraction_outcome in ("PARTIAL_SUCCESS", "DETERMINISTIC_FALLBACK", "FAILED")
        else logger.info
    )
    log_fn(
        "[REQUEST_SUMMARY] %s",
        serialized,
        extra={"custom_fields": payload},
    )
    return payload
