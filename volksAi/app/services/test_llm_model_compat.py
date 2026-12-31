"""Gateway behaviour that depends on the target model or on HTTP 200 non-answers."""
from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest

from app.services.llm_gateway import (
    ErrorCode,
    LLMGateway,
    LLMGatewayError,
    adapt_request_for_model,
    supports_effort,
)

FORCED = {"type": "tool", "name": "report"}


def _resp(stop_reason, **extra):
    return SimpleNamespace(content=[], stop_reason=stop_reason, usage=None, **extra)


def _call(client, model="claude-sonnet-5", **kwargs):
    return LLMGateway().call_messages(
        role="role3", client=client, model=model, max_tokens=100, backoff_base=0.0,
        messages=[{"role": "user", "content": "x"}], tool_choice=dict(FORCED), **kwargs,
    )


@pytest.mark.parametrize("model", ["claude-sonnet-5", "claude-haiku-4-5-20251001", "claude-haiku-5-5"])
def test_forced_tool_choice_is_kept_where_supported(model):
    request = {"model": model, "tool_choice": FORCED, "system": "s"}
    assert adapt_request_for_model(request) == request


@pytest.mark.parametrize("model", ["claude-sonnet-5-5", "claude-sonnet-5-6", "claude-opus-5-6"])
def test_forced_tool_choice_becomes_auto_where_rejected(model):
    cached = {"type": "text", "text": "s", "cache_control": {"type": "ephemeral"}}
    request = {"model": model, "tool_choice": dict(FORCED), "system": [cached]}
    out = adapt_request_for_model(request)
    assert out["tool_choice"] == {"type": "auto"}
    assert out["system"][0] == cached  # cached prefix unchanged
    assert "`report`" in out["system"][-1]["text"]
    assert request["tool_choice"] == FORCED and request["system"] == [cached]


def test_between_tools_only_reaches_sonnet_5_5():
    thinking = {"type": "between_tools"}
    assert adapt_request_for_model({"model": "claude-sonnet-5-5", "thinking": thinking})["thinking"] == thinking
    assert "thinking" not in adapt_request_for_model({"model": "claude-sonnet-5-6", "thinking": thinking})


def test_supports_effort():
    assert supports_effort("claude-sonnet-5-5") and supports_effort("claude-haiku-5-5")
    assert not supports_effort("claude-haiku-4-5-20251001") and not supports_effort("claude-sonnet-4-5")


def test_refusal_raises_without_retry():
    client = MagicMock()
    client.messages.create.return_value = _resp("refusal", stop_details=SimpleNamespace(category="cyber"))
    with pytest.raises(LLMGatewayError) as exc:
        _call(client)
    assert exc.value.code == ErrorCode.REFUSED and "cyber" in exc.value.detail
    assert client.messages.create.call_count == 1


def test_schema_failure_is_retried():
    client = MagicMock()
    good = _resp("tool_use")
    client.messages.create.side_effect = [_resp("schema_enforcement_failed"), good]
    assert _call(client) is good


def test_missing_tool_call_after_adaptation_is_retried_then_raised():
    client = MagicMock()
    client.messages.create.return_value = _resp("end_turn")
    with pytest.raises(LLMGatewayError) as exc:
        _call(client, model="claude-sonnet-5-6", max_retries=2)
    assert exc.value.code == ErrorCode.MALFORMED_OUTPUT
    assert client.messages.create.call_count == 2
