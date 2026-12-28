"""
Workstream A (Reliability) tests:
  - Unified LLM gateway (explicit timeout, SDK max_retries=0, per-role config)
  - Stable error codes (401, 403, 404, 413, 429, 5xx, timeout, truncation)
  - Secret redaction & key fingerprinting
  - Circuit breaker on repeated auth/model errors
  - Startup validation via Anthropic Models API & /health "llm" block
  - Graceful degradation in Role 3 (bidding_requirements_resolver) and Role 4 (annexure_resolver)
  - Propagation of non-"ok" llm_status in pdf_parent_ingest (fixing silent masking bug)

All Anthropic API calls are mocked.
"""
import time
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

import anthropic
import httpx
import pytest
from fastapi.testclient import TestClient

from app.services.llm_gateway import (
    CircuitBreaker,
    ErrorCode,
    LLMGateway,
    LLMGatewayError,
    classify_error,
    get_default_gateway,
    key_fingerprint,
    redact_secrets,
)


# ─────────────────────────────────────────────────────────────────────────────
# Helpers to construct realistic Anthropic SDK exceptions
# ─────────────────────────────────────────────────────────────────────────────

def _http_response(status_code: int) -> httpx.Response:
    req = httpx.Request("POST", "https://api.anthropic.com/v1/messages")
    return httpx.Response(status_code, request=req)


def _err_401(msg: str = "invalid x-api-key sk-ant-api03-SECRET1234567890") -> Exception:
    return anthropic.AuthenticationError(
        message=msg,
        response=_http_response(401),
        body={"error": {"type": "authentication_error", "message": msg}},
    )


def _err_403() -> Exception:
    return anthropic.PermissionDeniedError(
        message="forbidden workspace",
        response=_http_response(403),
        body={"error": {"type": "permission_error", "message": "forbidden"}},
    )


def _err_404() -> Exception:
    return anthropic.NotFoundError(
        message="model: claude-sonnet-5 not found",
        response=_http_response(404),
        body={"error": {"type": "not_found_error", "message": "model not found"}},
    )


def _err_413() -> Exception:
    return anthropic.APIStatusError(
        message="request_too_large: payload exceeds limit",
        response=_http_response(413),
        body={"error": {"type": "request_too_large", "message": "too large"}},
    )


def _err_429() -> Exception:
    return anthropic.RateLimitError(
        message="rate limit exceeded",
        response=_http_response(429),
        body={"error": {"type": "rate_limit_error", "message": "rate limit exceeded"}},
    )


def _err_500() -> Exception:
    return anthropic.InternalServerError(
        message="internal server error",
        response=_http_response(500),
        body={"error": {"type": "api_error", "message": "internal server error"}},
    )


def _err_timeout() -> Exception:
    return anthropic.APITimeoutError(
        request=httpx.Request("POST", "https://api.anthropic.com/v1/messages")
    )


def _ok_message(stop_reason: str = "tool_use") -> SimpleNamespace:
    return SimpleNamespace(
        content=[SimpleNamespace(type="tool_use", name="test_tool", input={"ok": True})],
        usage=SimpleNamespace(
            input_tokens=100,
            output_tokens=40,
            cache_creation_input_tokens=0,
            cache_read_input_tokens=0,
        ),
        stop_reason=stop_reason,
        model="claude-haiku-4-5-20251001",
    )


# ─────────────────────────────────────────────────────────────────────────────
# 1. Error classification, stable error codes & secret redaction
# ─────────────────────────────────────────────────────────────────────────────

@pytest.mark.parametrize(
    "exc_factory,expected_code,expected_type,expected_retryable,expected_trips_cb",
    [
        (_err_401, ErrorCode.AUTH_ERROR, "auth_error", False, True),
        (_err_403, ErrorCode.PERMISSION_DENIED, "permission_denied", False, True),
        (_err_404, ErrorCode.MODEL_NOT_FOUND, "model_not_found", False, True),
        (_err_413, ErrorCode.PAYLOAD_TOO_LARGE, "payload_too_large", False, False),
        (_err_429, ErrorCode.RATE_LIMITED, "rate_limited", True, False),
        (_err_500, ErrorCode.SERVER_ERROR, "server_error", True, False),
        (_err_timeout, ErrorCode.TIMEOUT, "timeout", True, False),
    ],
)
def test_classify_error_stable_codes(
    exc_factory, expected_code, expected_type, expected_retryable, expected_trips_cb
):
    err = classify_error(exc_factory())
    assert err.code == expected_code
    assert err.error_type == expected_type
    assert err.retryable is expected_retryable
    assert err.trips_circuit_breaker is expected_trips_cb
    # Secret must never survive into detail or message
    assert "SECRET1234567890" not in err.detail
    assert "SECRET1234567890" not in err.message


def test_redact_secrets_and_key_fingerprint():
    raw = "Authorization: Bearer tok_abc123456789 and key sk-ant-api03-SUPERSECRETKEY99"
    redacted = redact_secrets(raw)
    assert "SUPERSECRETKEY99" not in redacted
    assert "tok_abc123456789" not in redacted
    assert "[REDACTED]" in redacted

    fp = key_fingerprint("sk-ant-api03-SUPERSECRETKEY99")
    assert fp is not None
    assert len(fp) == 8
    assert "SUPERSECRET" not in fp
    assert key_fingerprint("") is None


# ─────────────────────────────────────────────────────────────────────────────
# 2. Gateway client construction (SDK max_retries=0), retries, and truncation
# ─────────────────────────────────────────────────────────────────────────────

def test_gateway_builds_sdk_client_with_zero_retries():
    gw = LLMGateway()
    with patch("anthropic.Anthropic") as MockAnthropic:
        gw.build_client(api_key="sk-ant-test-key", timeout=15.0)
        MockAnthropic.assert_called_once_with(
            api_key="sk-ant-test-key",
            timeout=15.0,
            max_retries=0,
        )


def test_gateway_retries_transient_429_and_recovers(monkeypatch):
    gw = LLMGateway()
    sleep_calls = []
    monkeypatch.setattr(time, "sleep", lambda s: sleep_calls.append(s))

    mock_client = MagicMock()
    mock_client.messages.create.side_effect = [_err_429(), _ok_message()]

    resp = gw.call_messages(
        role="role1",
        api_key="sk-ant-test-key",
        client=mock_client,
        max_retries=3,
        backoff_base=0.5,
        model="claude-haiku-4-5-20251001",
        max_tokens=100,
        messages=[{"role": "user", "content": "hi"}],
    )
    assert resp.stop_reason == "tool_use"
    assert mock_client.messages.create.call_count == 2
    assert sleep_calls == [0.5]


def test_gateway_does_not_retry_413_payload_too_large():
    gw = LLMGateway()
    mock_client = MagicMock()
    mock_client.messages.create.side_effect = _err_413()

    with pytest.raises(LLMGatewayError) as exc_info:
        gw.call_messages(
            role="role1",
            api_key="sk-ant-test-key",
            client=mock_client,
            max_retries=3,
            model="claude-haiku-4-5-20251001",
            max_tokens=100,
            messages=[{"role": "user", "content": "huge"}],
        )
    assert exc_info.value.code == ErrorCode.PAYLOAD_TOO_LARGE
    assert mock_client.messages.create.call_count == 1
    # 413 must NOT trip the auth/model circuit breaker
    assert gw.circuit_breaker.state == "closed"


def test_gateway_flags_truncation_stop_reason():
    gw = LLMGateway()
    mock_client = MagicMock()
    mock_client.messages.create.return_value = _ok_message(stop_reason="max_tokens")

    resp = gw.call_messages(
        role="role2",
        api_key="sk-ant-test-key",
        client=mock_client,
        max_retries=1,
        model="claude-sonnet-5-5",
        max_tokens=100,
        messages=[{"role": "user", "content": "hi"}],
    )
    assert resp.stop_reason == "max_tokens"
    assert gw.last_error_code == ErrorCode.TRUNCATED


# ─────────────────────────────────────────────────────────────────────────────
# 3. Circuit breaker on repeated auth / model errors
# ─────────────────────────────────────────────────────────────────────────────

def test_circuit_breaker_opens_after_repeated_auth_errors_global():
    """401/403 errors trip the process-wide circuit breaker across all models."""
    cb = CircuitBreaker(failure_threshold=3, cooldown_seconds=60.0)
    gw = LLMGateway(circuit_breaker=cb)

    mock_client = MagicMock()
    mock_client.messages.create.side_effect = [_err_401(), _err_403(), _err_401()]

    for expected_code in (ErrorCode.AUTH_ERROR, ErrorCode.PERMISSION_DENIED, ErrorCode.AUTH_ERROR):
        with pytest.raises(LLMGatewayError) as exc_info:
            gw.call_messages(
                role="role2",
                api_key="sk-ant-test-key",
                client=mock_client,
                max_retries=1,
                model="claude-sonnet-5-5",
                max_tokens=10,
                messages=[{"role": "user", "content": "x"}],
            )
        assert exc_info.value.code == expected_code

    assert cb.state == "open"
    assert mock_client.messages.create.call_count == 3

    # A different model (Role 1 Haiku) is also blocked because auth is global
    with pytest.raises(LLMGatewayError) as exc_info:
        gw.call_messages(
            role="role1",
            api_key="sk-ant-test-key",
            client=mock_client,
            max_retries=1,
            model="claude-haiku-4-5-20251001",
            max_tokens=10,
            messages=[{"role": "user", "content": "x"}],
        )
    assert exc_info.value.code == ErrorCode.CIRCUIT_OPEN
    assert mock_client.messages.create.call_count == 3


def test_circuit_breaker_404_is_scoped_per_model():
    """404 LLM_MODEL_NOT_FOUND on Role 2/3/4 must NOT trip Role 1's model."""
    cb = CircuitBreaker(failure_threshold=2, cooldown_seconds=60.0)
    gw = LLMGateway(circuit_breaker=cb)

    mock_client = MagicMock()
    mock_client.messages.create.side_effect = [_err_404(), _err_404(), _ok_message()]

    for _ in range(2):
        with pytest.raises(LLMGatewayError) as exc_info:
            gw.call_messages(
                role="role2",
                api_key="sk-ant-test-key",
                client=mock_client,
                max_retries=1,
                model="claude-sonnet-5-5",
                max_tokens=10,
                messages=[{"role": "user", "content": "x"}],
            )
        assert exc_info.value.code == ErrorCode.MODEL_NOT_FOUND

    assert cb.state == "closed"
    assert cb.state_for_model("claude-sonnet-5-5") == "open"
    assert cb.state_for_model("claude-haiku-4-5-20251001") == "closed"

    # claude-sonnet-5-5 fails fast with CIRCUIT_OPEN
    with pytest.raises(LLMGatewayError) as exc_info:
        gw.call_messages(
            role="role2",
            api_key="sk-ant-test-key",
            client=mock_client,
            max_retries=1,
            model="claude-sonnet-5-5",
            max_tokens=10,
            messages=[{"role": "user", "content": "x"}],
        )
    assert exc_info.value.code == ErrorCode.CIRCUIT_OPEN
    assert mock_client.messages.create.call_count == 2

    # Role 1 (claude-haiku-4-5-20251001) still succeeds normally!
    resp = gw.call_messages(
        role="role1",
        api_key="sk-ant-test-key",
        client=mock_client,
        max_retries=1,
        model="claude-haiku-4-5-20251001",
        max_tokens=10,
        messages=[{"role": "user", "content": "x"}],
    )
    assert resp.stop_reason == "tool_use"
    assert mock_client.messages.create.call_count == 3


def test_startup_validation_handles_pagination_and_retrieve_fallback(monkeypatch):
    monkeypatch.setenv("LLM_FALLBACK_ENABLED", "true")
    monkeypatch.setenv("ANTHROPIC_API_KEY", "sk-ant-valid-test-key-123456")
    monkeypatch.setenv("ANTHROPIC_ROLE1_MODEL", "claude-haiku-4-5-20251001")
    monkeypatch.setenv("ANTHROPIC_ROLE2_MODEL", "claude-sonnet-5-5")
    monkeypatch.setenv("ANTHROPIC_ROLE3_MODEL", "claude-sonnet-5")
    monkeypatch.setenv("ANTHROPIC_ROLE4_MODEL", "claude-sonnet-5")

    page1 = SimpleNamespace(
        data=[SimpleNamespace(id="claude-haiku-4-5-20251001")],
        has_more=True,
        last_id="claude-haiku-4-5-20251001",
    )
    page2 = SimpleNamespace(
        data=[SimpleNamespace(id="claude-sonnet-5-5")],
        has_more=False,
        last_id="claude-sonnet-5-5",
    )

    gw = LLMGateway()
    with patch("anthropic.Anthropic") as MockAnthropic:
        MockAnthropic.return_value.models.list.side_effect = [page1, page2]
        # claude-sonnet-5 wasn't in page1/page2, so retrieve() fallback resolves it
        MockAnthropic.return_value.models.retrieve.return_value = SimpleNamespace(id="claude-sonnet-5")
        report = gw.validate_startup()

    assert report["status"] == "ok"
    assert report["models_validated"] is True
    assert all(r["valid"] is True for r in report["roles"].values())
    assert MockAnthropic.return_value.models.list.call_count == 2
    # Role 3 retrieves claude-sonnet-5 once; Role 4 reuses available_ids without duplicate call
    assert MockAnthropic.return_value.models.retrieve.call_count == 1


# ─────────────────────────────────────────────────────────────────────────────
# 4. Startup validation via Models API & /health "llm" block
# ─────────────────────────────────────────────────────────────────────────────

def test_startup_validation_via_models_api_all_valid(monkeypatch):
    monkeypatch.setenv("LLM_FALLBACK_ENABLED", "true")
    monkeypatch.setenv("ANTHROPIC_API_KEY", "sk-ant-valid-test-key-123456")
    monkeypatch.setenv("ANTHROPIC_ROLE1_MODEL", "claude-haiku-4-5-20251001")
    monkeypatch.setenv("ANTHROPIC_ROLE2_MODEL", "claude-sonnet-5-5")
    monkeypatch.setenv("ANTHROPIC_ROLE3_MODEL", "claude-sonnet-5")
    monkeypatch.setenv("ANTHROPIC_ROLE4_MODEL", "claude-sonnet-5")

    fake_models = SimpleNamespace(
        data=[
            SimpleNamespace(id="claude-haiku-4-5-20251001"),
            SimpleNamespace(id="claude-sonnet-5-5"),
            SimpleNamespace(id="claude-sonnet-5"),
        ]
    )
    gw = LLMGateway()
    with patch("anthropic.Anthropic") as MockAnthropic:
        MockAnthropic.return_value.models.list.return_value = fake_models
        report = gw.validate_startup()

    assert report["status"] == "ok"
    assert report["error_code"] is None
    assert report["key_configured"] is True
    assert len(report["key_fingerprint"]) == 8
    assert report["models_validated"] is True
    assert all(r["valid"] is True for r in report["roles"].values())
    assert report["circuit_state"] == "closed"
    MockAnthropic.assert_called_once()
    assert MockAnthropic.call_args.kwargs.get("max_retries") == 0


def test_startup_validation_reports_missing_model_in_health(monkeypatch):
    monkeypatch.setenv("LLM_FALLBACK_ENABLED", "true")
    monkeypatch.setenv("ANTHROPIC_API_KEY", "sk-ant-valid-test-key-123456")
    monkeypatch.setenv("ANTHROPIC_ROLE1_MODEL", "claude-haiku-4-5-20251001")
    monkeypatch.setenv("ANTHROPIC_ROLE2_MODEL", "claude-sonnet-5-5")
    monkeypatch.setenv("ANTHROPIC_ROLE3_MODEL", "claude-sonnet-5")
    monkeypatch.setenv("ANTHROPIC_ROLE4_MODEL", "claude-sonnet-5")

    # Only Haiku exists; Sonnet 5 / 5.5 missing
    fake_models = SimpleNamespace(data=[SimpleNamespace(id="claude-haiku-4-5-20251001")])

    from app.main import app, verify_anthropic_api_key
    get_default_gateway().circuit_breaker.reset()

    with patch("anthropic.Anthropic") as MockAnthropic:
        MockAnthropic.return_value.models.list.return_value = fake_models
        verify_anthropic_api_key()

    test_client = TestClient(app)
    resp = test_client.get("/health")
    assert resp.status_code == 200
    body = resp.json()
    assert body["status"] == "degraded"
    assert body["llm"]["status"] == "model_not_found"
    assert body["llm"]["error_code"] == ErrorCode.MODEL_NOT_FOUND
    assert body["llm"]["roles"]["role1"]["valid"] is True
    assert body["llm"]["roles"]["role2"]["valid"] is False
    assert body["llm"]["roles"]["role3"]["valid"] is False
    assert body["llm"]["roles"]["role4"]["valid"] is False
    assert "sk-ant-valid" not in str(body)


def test_startup_validation_missing_key_sets_degraded_health(monkeypatch):
    monkeypatch.setenv("LLM_FALLBACK_ENABLED", "true")
    monkeypatch.setenv("ANTHROPIC_API_KEY", "your_anthropic_api_key_here")

    from app.main import app, verify_anthropic_api_key
    verify_anthropic_api_key()

    test_client = TestClient(app)
    resp = test_client.get("/health")
    assert resp.status_code == 200
    body = resp.json()
    assert body["status"] == "degraded"
    assert body["llm"]["status"] == "not_configured"
    assert body["llm"]["error_code"] == ErrorCode.NOT_CONFIGURED
    assert body["llm"]["key_configured"] is False


# ─────────────────────────────────────────────────────────────────────────────
# 5. Graceful degradation for Role 3 and Role 4 on Anthropic failures
# ─────────────────────────────────────────────────────────────────────────────

def test_role3_bidding_requirements_graceful_degradation_on_401():
    from app.services.bidding_requirements_resolver import analyze_bidding_requirements

    get_default_gateway().circuit_breaker.reset()
    with patch("anthropic.Anthropic") as MockAnthropic:
        MockAnthropic.return_value.messages.create.side_effect = _err_401()
        result = analyze_bidding_requirements(
            "[Main Page 1]: Bidder must submit GST Certificate.",
            library_documents=[],
            api_key="sk-ant-bad-key",
        )

    assert result["requirements"] == []
    assert result["annexures"] == []
    assert result["llm_status"] == "auth_error"
    assert result["error_code"] == ErrorCode.AUTH_ERROR
    assert result["last_error"]["code"] == ErrorCode.AUTH_ERROR
    assert "SECRET1234567890" not in str(result["last_error"])


def test_role4_annexures_graceful_degradation_on_500(monkeypatch):
    from app.services.annexure_resolver import identify_annexures

    monkeypatch.setattr(time, "sleep", lambda _: None)
    get_default_gateway().circuit_breaker.reset()
    with patch("anthropic.Anthropic") as MockAnthropic:
        MockAnthropic.return_value.messages.create.side_effect = _err_500()
        result = identify_annexures(
            "[Main Page 1]: FORMAT F-2A DECLARATION FOR BID SECURITY",
            api_key="sk-ant-test-key",
        )

    assert result["annexures"] == []
    assert result["rejected"] == []
    assert result["llm_status"] == "server_error"
    assert result["error_code"] == ErrorCode.SERVER_ERROR
    assert result["last_error"]["code"] == ErrorCode.SERVER_ERROR


# ─────────────────────────────────────────────────────────────────────────────
# 6. pdf_parent_ingest llm_status masking bug fix
# ─────────────────────────────────────────────────────────────────────────────

def test_pdf_parent_ingest_propagates_non_ok_llm_status():
    """
    Verify that helper _resolve_effective_llm_status (used by pdf_parent_ingest)
    never silently masks auth_error / timeout / rate_limited / model_not_found as 'ok'.
    """
    from app.services.pdf_parent_ingest import _resolve_effective_llm_status

    assert _resolve_effective_llm_status("ok", {}) == "ok"
    assert _resolve_effective_llm_status("auth_error", {}) == "auth_error"
    assert _resolve_effective_llm_status("timeout", {}) == "timeout"
    assert _resolve_effective_llm_status("rate_limited", {}) == "rate_limited"
    assert _resolve_effective_llm_status("model_not_found", {}) == "model_not_found"
    assert _resolve_effective_llm_status("ok", {"_llm_status": "circuit_open"}) == "circuit_open"
    assert _resolve_effective_llm_status("ok", {"_llm_status": {"action": "error", "reasoning": "auth_error"}}) == "auth_error"
