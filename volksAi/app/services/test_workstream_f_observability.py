"""
Workstream F (Observability) unit tests:
  - One Grafana/Loki-friendly structured summary log line per request with all required fields:
    request_id, roles, tokens_in, tokens_out, tokens_cache_read, tokens_cache_create,
    est_cost_usd, latency_ms, error_codes, flags, circuit_state, cache_hit
  - JSON-parseable format with zero secrets, API keys, or raw tender text/quotes leaked
  - LLM failures emit at level=ERROR with stable LLM_* error codes
"""
import json
import logging
from unittest.mock import MagicMock

import anthropic
import httpx
import pytest

from app.services.llm_gateway import ErrorCode, LLMGateway, LLMGatewayError
from app.services.llm_observability import build_request_summary, emit_request_summary_log


def test_request_summary_log_has_all_required_fields_and_is_json_parseable(caplog):
    usage = {
        "total_input_tokens": 1200,
        "total_output_tokens": 150,
        "total_cache_read_tokens": 800,
        "total_cache_creation_tokens": 400,
        "total_cost_usd": 0.00234,
        "stages": {
            "missing_field_fallback": {"calls_count": 2},
            "ambiguity_resolution": {"calls_count": 1},
        },
    }
    with caplog.at_level(logging.INFO, logger="app.services.llm_observability"):
        payload = emit_request_summary_log(
            request_id="req_abc123",
            llm_usage=usage,
            latency_ms=432,
            error_codes=["LLM_TRUNCATED"],
            circuit_state="closed",
            cache_hit=False,
        )

    assert len(caplog.records) == 1
    rec = caplog.records[0]
    assert rec.levelno == logging.INFO

    # Extract JSON payload from log message and verify parseability
    prefix = "[REQUEST_SUMMARY] "
    assert rec.message.startswith(prefix)
    parsed = json.loads(rec.message[len(prefix):])

    required_keys = {
        "request_id",
        "roles",
        "tokens_in",
        "tokens_out",
        "tokens_cache_read",
        "tokens_cache_create",
        "est_cost_usd",
        "latency_ms",
        "error_codes",
        "flags",
        "circuit_state",
        "cache_hit",
    }
    assert required_keys.issubset(parsed.keys())
    assert parsed["request_id"] == "req_abc123"
    assert parsed["roles"] == ["role1", "role2"]
    assert parsed["tokens_in"] == 1200
    assert parsed["tokens_out"] == 150
    assert parsed["tokens_cache_read"] == 800
    assert parsed["tokens_cache_create"] == 400
    assert parsed["est_cost_usd"] == pytest.approx(0.00234, abs=1e-6)
    assert parsed["latency_ms"] == 432
    assert parsed["error_codes"] == ["LLM_TRUNCATED"]
    assert parsed["circuit_state"] == "closed"
    assert parsed["cache_hit"] is False
    assert payload == parsed


def test_request_summary_redacts_secrets_and_never_includes_tender_text(caplog):
    with caplog.at_level(logging.INFO, logger="app.services.llm_observability"):
        emit_request_summary_log(
            request_id="req_sk-ant-api03-SECRETLEAK999",
            llm_usage={"raw_quote": "Confidential Tender Clause Rs. 99 Crore"},
            latency_ms=10,
            error_codes=["LLM_AUTH_ERROR"],
            circuit_state="open",
            cache_hit=False,
        )

    msg = caplog.records[0].message
    assert "SECRETLEAK999" not in msg
    assert "Confidential Tender Clause" not in msg
    assert "raw_quote" not in msg


def test_llm_errors_log_at_error_level_with_stable_code(caplog):
    gw = LLMGateway()
    mock_client = MagicMock()
    req = httpx.Request("POST", "https://api.anthropic.com/v1/messages")
    mock_client.messages.create.side_effect = anthropic.AuthenticationError(
        message="invalid x-api-key sk-ant-api03-SHOULDNOTLOG",
        response=httpx.Response(401, request=req),
        body={"error": {"type": "authentication_error", "message": "invalid"}},
    )

    with caplog.at_level(logging.ERROR, logger="app.services.llm_gateway"):
        with pytest.raises(LLMGatewayError):
            gw.call_messages(
                role="role1",
                api_key="sk-ant-test-key",
                client=mock_client,
                max_retries=1,
                model="claude-haiku-4-5-20251001",
                max_tokens=10,
                messages=[{"role": "user", "content": "hi"}],
            )

    err_records = [r for r in caplog.records if r.levelno == logging.ERROR]
    assert len(err_records) >= 1
    assert any(ErrorCode.AUTH_ERROR in r.message for r in err_records)
    assert all("SHOULDNOTLOG" not in r.message for r in err_records)
