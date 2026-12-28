"""Phase 1: circuit breaker, 429 retry-after, truncated/malformed output. All mocked."""
import time
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

import anthropic
import httpx
import pytest

from app.services import llm_field_resolver as lfr
from app.services.llm_gateway import (
    CircuitBreaker,
    ErrorCode,
    LLMGateway,
    LLMGatewayError,
    get_default_gateway,
)
from app.services.pdf_parent_ingest import _field_decisions

PBG = "pbg_percentage_display"


def _error(cls, status, headers=None):
    request = httpx.Request("POST", "https://api.anthropic.com/v1/messages")
    response = httpx.Response(status, request=request, headers=headers)
    return cls(message=f"HTTP {status}", response=response, body=None)


def _reply(tool_input, stop_reason="tool_use", name="extract_missing_fields"):
    usage = SimpleNamespace(input_tokens=10, output_tokens=5,
                            cache_creation_input_tokens=0, cache_read_input_tokens=0)
    content = [] if tool_input is None else [SimpleNamespace(type="tool_use", name=name, input=tool_input)]
    return SimpleNamespace(content=content, usage=usage, stop_reason=stop_reason)


def _call(gateway, client, **extra):
    return gateway.call_messages(role="role1", client=client, model="m", max_tokens=10,
                                 messages=[{"role": "user", "content": "x"}], **extra)


def _client(*outcomes):
    client = MagicMock()
    client.messages.create.side_effect = list(outcomes)
    return client


def test_breaker_closes_after_cooldown_when_probe_succeeds(monkeypatch):
    now = [1000.0]
    monkeypatch.setattr(time, "monotonic", lambda: now[0])
    breaker = CircuitBreaker(failure_threshold=1, cooldown_seconds=60.0)
    gateway = LLMGateway(circuit_breaker=breaker)
    client = _client(_error(anthropic.AuthenticationError, 401), _reply({}))

    with pytest.raises(LLMGatewayError):
        _call(gateway, client, max_retries=1)
    with pytest.raises(LLMGatewayError) as blocked:
        _call(gateway, client, max_retries=1)
    assert blocked.value.code == ErrorCode.CIRCUIT_OPEN
    assert client.messages.create.call_count == 1

    now[0] += 61.0
    _call(gateway, client, max_retries=1)
    assert breaker.state == "closed"
    assert client.messages.create.call_count == 2


def test_single_403_does_not_open_the_breaker():
    breaker = CircuitBreaker(failure_threshold=3, cooldown_seconds=60.0)
    gateway = LLMGateway(circuit_breaker=breaker)
    client = _client(_error(anthropic.PermissionDeniedError, 403), _reply({}))

    with pytest.raises(LLMGatewayError):
        _call(gateway, client, max_retries=1)
    assert breaker.state == "closed"
    _call(gateway, client, max_retries=1)
    assert client.messages.create.call_count == 2


def test_400_credit_balance_error_maps_to_insufficient_credits_and_trips_breaker():
    breaker = CircuitBreaker(failure_threshold=1, cooldown_seconds=60.0)
    gateway = LLMGateway(circuit_breaker=breaker)
    request = httpx.Request("POST", "https://api.anthropic.com/v1/messages")
    response = httpx.Response(400, request=request)
    billing_err = anthropic.BadRequestError(
        message="Error code: 400 - {'type': 'error', 'error': {'type': 'invalid_request_error', 'message': 'Your credit balance is too low to access the Anthropic API.'}}",
        response=response,
        body=None,
    )
    client = _client(billing_err)

    with pytest.raises(LLMGatewayError) as raised:
        _call(gateway, client, max_retries=2)
    assert raised.value.code == ErrorCode.INSUFFICIENT_CREDITS
    assert raised.value.error_type == "insufficient_credits"
    assert "credit balance is too low" in raised.value.message.lower()
    assert raised.value.retryable is False
    assert breaker.state == "open"
    assert client.messages.create.call_count == 1


def _sleeps_for_429(monkeypatch, flag, retry_after, budget=None):
    monkeypatch.setenv("LLM_HONOR_RETRY_AFTER", flag)
    slept = []
    monkeypatch.setattr(time, "sleep", lambda s: slept.append(s))
    error = _error(anthropic.RateLimitError, 429, {"retry-after": retry_after})
    client = _client(error, _reply({}))
    extra = {} if budget is None else {"time_budget_remaining_fn": lambda: budget}
    _call(LLMGateway(), client, max_retries=2, backoff_base=0.5, **extra)
    return slept


def test_429_waits_for_retry_after_when_flag_on(monkeypatch):
    assert _sleeps_for_429(monkeypatch, "true", "7") == [7.0]


def test_429_uses_backoff_when_flag_off(monkeypatch):
    assert _sleeps_for_429(monkeypatch, "false", "7") == [0.5]


def test_429_gives_up_when_retry_after_exceeds_budget(monkeypatch):
    with pytest.raises(LLMGatewayError) as raised:
        _sleeps_for_429(monkeypatch, "true", "30", budget=5.0)
    assert raised.value.code == ErrorCode.RATE_LIMITED


def _role1(monkeypatch, reply, strict="true"):
    monkeypatch.setenv("LLM_FALLBACK_ENABLED", "true")
    monkeypatch.setenv("LLM_RETRIEVAL_FALLBACK_ENABLED", "true")
    monkeypatch.setenv("LLM_STRICT_OUTPUT_CHECKS", strict)
    get_default_gateway().circuit_breaker.reset()
    resolver = lfr.LLMFieldResolver(api_key="sk-ant-test-mock-key")
    resolver.client = SimpleNamespace(messages=SimpleNamespace(create=lambda **kw: reply))
    with patch.object(lfr, "_save_memory"):
        results = resolver.resolve_missing_fields("Performance Security: 10% of contract value.", [PBG])
    return resolver, results


def test_truncated_output_is_discarded_with_code(monkeypatch):
    resolver, results = _role1(monkeypatch, _reply({"pbg_percentage": 1}, stop_reason="max_tokens"))
    assert PBG not in results
    assert results["_last_error"]["code"] == ErrorCode.TRUNCATED
    assert "pbg_sd" in results["_failed_categories"]
    assert resolver.llm_status == "ok"  # llm_status contract unchanged


def test_missing_tool_output_is_reported_as_malformed(monkeypatch):
    _, results = _role1(monkeypatch, _reply(None, stop_reason="end_turn"))
    assert PBG not in results
    assert results["_last_error"]["code"] == ErrorCode.MALFORMED_OUTPUT


def test_non_object_tool_input_is_reported_as_malformed(monkeypatch):
    _, results = _role1(monkeypatch, _reply("not json"))
    assert results["_last_error"]["code"] == ErrorCode.MALFORMED_OUTPUT


def test_nested_object_value_is_not_formatted_into_a_field(monkeypatch):
    _, results = _role1(monkeypatch, _reply({"pbg_percentage": {"unexpected": 1}}))
    assert PBG not in results
    assert results["_last_error"]["code"] == ErrorCode.MALFORMED_OUTPUT


def test_flag_off_adds_no_output_error(monkeypatch):
    _, results = _role1(monkeypatch, _reply(None, stop_reason="end_turn"), strict="false")
    assert "_last_error" not in results


def test_role2_truncated_output_gives_no_decisions(monkeypatch):
    monkeypatch.setenv("LLM_FALLBACK_ENABLED", "true")
    monkeypatch.setenv("LLM_STRICT_OUTPUT_CHECKS", "true")
    get_default_gateway().circuit_breaker.reset()
    resolver = lfr.LLMFieldResolver(api_key="sk-ant-test-mock-key")
    field = lfr.AMBIGUITY_PRONE_FIELDS[0]
    reply = _reply({"decisions": [{"field_name": field, "action": "override", "resolved_value": "x"}]},
                   stop_reason="max_tokens", name="resolve_ambiguous_fields")
    resolver.client = SimpleNamespace(messages=SimpleNamespace(create=lambda **kw: reply))
    out = resolver.resolve_ambiguous_fields("Net worth must be positive.", {field: "Positive"})
    assert _field_decisions(out) == []
    assert out["_last_error"]["code"] == ErrorCode.TRUNCATED


def test_role2_internal_keys_are_not_treated_as_decisions():
    out = {"_pages_sent": [1, 2], "_evidence": {}, "net_worth_type_display": {"action": "confirm"}}
    assert _field_decisions(out) == [("net_worth_type_display", {"action": "confirm"})]


def _role3_and_4(monkeypatch, reply, strict):
    from app.services.annexure_resolver import identify_annexures
    from app.services.bidding_requirements_resolver import analyze_bidding_requirements

    monkeypatch.setenv("LLM_STRICT_OUTPUT_CHECKS", strict)
    get_default_gateway().circuit_breaker.reset()
    text = "[Main Page 1]: Bidder must submit GST Certificate."
    with patch("anthropic.Anthropic") as client:
        client.return_value.messages.create.return_value = reply
        return (
            analyze_bidding_requirements(text, library_documents=[], api_key="sk-ant-test-key"),
            identify_annexures(text, api_key="sk-ant-test-key"),
        )


def test_roles_3_and_4_truncated_output_returns_empty_with_code(monkeypatch):
    for result in _role3_and_4(monkeypatch, _reply(None, stop_reason="max_tokens"), "true"):
        assert result["annexures"] == []
        assert result["error_code"] == ErrorCode.TRUNCATED


def test_roles_3_and_4_flag_off_add_no_error_code(monkeypatch):
    for result in _role3_and_4(monkeypatch, _reply(None, stop_reason="max_tokens"), "false"):
        assert "error_code" not in result
