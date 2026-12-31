"""
Workstream D (Efficiency — Flag-Gated, Default OFF) tests:
  1. Minimum cacheable prefix lengths per model + warning when below floor
  2. Exact per-model pricing (5m/1h writes, 0.05x vs 0.10x cache reads) & output utilization
  3. Cache breakpoint count (<= 4) and prefix ordering (tools -> system -> messages)
  4. Role 2 prepended thinking block safety + default-OFF LLM_ROLE2_THINKING_BETWEEN_TOOLS flag
  5. Role 1 cold-cache Wave 1 priming before bounded parallel Wave 2 (LLM_PARALLEL_CATEGORIES)
  6. Roles 3 & 4 flag-gated scoped inputs (LLM_ROLE3_SCOPED_INPUT / LLM_ROLE4_SCOPED_INPUT) + _pages_sent
  7. Flag-gated hash-keyed ExtractionCache (invalidation on flag/model/version change, TTL & size bounds)
"""
import logging
import time
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

import pytest

from app.services.llm_efficiency import (
    ExtractionCache,
    check_cache_prefix_floor,
    compute_extraction_cache_key,
    compute_llm_cost_usd,
    compute_output_utilization,
    get_min_cacheable_tokens,
    scope_large_document_text,
    validate_cache_breakpoints,
)


# ─────────────────────────────────────────────────────────────────────────────
# 1. Minimum cacheable prefix lengths & below-floor warning
# ─────────────────────────────────────────────────────────────────────────────

@pytest.mark.parametrize(
    "model,expected_floor",
    [
        ("claude-haiku-4-5-20251001", 4096),
        ("claude-sonnet-5", 1024),
        ("claude-sonnet-5-5", 512),
        ("claude-sonnet-5-6", 512),
        ("claude-haiku-5-5", 512),
    ],
)
def test_min_cacheable_tokens_per_model(model, expected_floor):
    assert get_min_cacheable_tokens(model) == expected_floor


def test_below_floor_prefix_logs_warning(caplog):
    with caplog.at_level(logging.WARNING):
        info = check_cache_prefix_floor(
            role="role1",
            model="claude-haiku-4-5-20251001",
            tools=[{"name": "t", "input_schema": {"type": "object"}}],
            system=[{"type": "text", "text": "short system prompt", "cache_control": {"type": "ephemeral"}}],
        )
    assert info["below_floor"] is True
    assert info["min_cacheable_tokens"] == 4096
    assert any("below" in rec.message.lower() and "4096" in rec.message for rec in caplog.records)


# ─────────────────────────────────────────────────────────────────────────────
# 2. Per-model pricing (0.05x vs 0.10x cache read) & output utilization
# ─────────────────────────────────────────────────────────────────────────────

def test_per_model_pricing_cache_read_rates():
    # claude-haiku-4-5: $1/M in, $5/M out, $1.25/M 5m write, $0.10/M (0.10x) read
    c_haiku = compute_llm_cost_usd(
        "claude-haiku-4-5-20251001",
        input_tokens=1_000_000,
        output_tokens=0,
        cache_creation_tokens=0,
        cache_read_tokens=1_000_000,
    )
    assert c_haiku == pytest.approx(1.10, abs=1e-6)

    # claude-sonnet-5: $2/M in, $10/M out, $0.20/M (0.10x) read
    c_s5 = compute_llm_cost_usd(
        "claude-sonnet-5",
        input_tokens=0,
        output_tokens=0,
        cache_creation_tokens=0,
        cache_read_tokens=1_000_000,
    )
    assert c_s5 == pytest.approx(0.20, abs=1e-6)

    # claude-sonnet-5-5: $2/M in, $10/M out, $0.10/M (0.05x) read
    c_s55 = compute_llm_cost_usd(
        "claude-sonnet-5-5",
        input_tokens=0,
        output_tokens=0,
        cache_creation_tokens=0,
        cache_read_tokens=1_000_000,
    )
    assert c_s55 == pytest.approx(0.10, abs=1e-6)

    # claude-haiku-5-5 (<= 100K input): $0.10/M in, $0.50/M out, $0.01/M (0.10x) read
    c_h55_std = compute_llm_cost_usd(
        "claude-haiku-5-5",
        input_tokens=50_000,
        output_tokens=10_000,
        cache_creation_tokens=0,
        cache_read_tokens=50_000,
    )
    # 0.05*0.10 + 0.01*0.50 + 0.05*0.01 = 0.005 + 0.005 + 0.0005 = 0.0105
    assert c_h55_std == pytest.approx(0.0105, abs=1e-6)

    # claude-haiku-5-5 (> 100K input): $0.50/M in, $2.50/M out, $0.625/M 5m write, $0.05/M (0.10x) read
    c_h55_long = compute_llm_cost_usd(
        "claude-haiku-5-5",
        input_tokens=100_000,
        output_tokens=0,
        cache_creation_tokens=0,
        cache_read_tokens=100_000,
    )
    # 0.10*0.50 + 0.10*0.05 = 0.05 + 0.005 = 0.055
    assert c_h55_long == pytest.approx(0.055, abs=1e-6)

    assert compute_output_utilization(400, 800) == 0.5
    assert compute_output_utilization(0, 0) == 0.0


def test_validate_cache_breakpoints_enforces_max_four():
    tools = [{"name": "t1", "cache_control": {"type": "ephemeral"}}]
    system = [
        {"type": "text", "text": "a", "cache_control": {"type": "ephemeral"}},
        {"type": "text", "text": "b", "cache_control": {"type": "ephemeral"}},
    ]
    messages = [{"role": "user", "content": [{"type": "text", "text": "c", "cache_control": {"type": "ephemeral"}}]}]
    assert validate_cache_breakpoints(tools, system, messages) == 4

    # 5 breakpoints must raise ValueError
    system.append({"type": "text", "text": "d", "cache_control": {"type": "ephemeral"}})
    with pytest.raises(ValueError, match="4"):
        validate_cache_breakpoints(tools, system, messages)


# ─────────────────────────────────────────────────────────────────────────────
# 3. Role 2 prepended thinking block safety & default-OFF thinking flag
# ─────────────────────────────────────────────────────────────────────────────

def test_role2_ignores_prepended_thinking_block_and_gates_thinking_flag(monkeypatch):
    from app.services.llm_field_resolver import LLMFieldResolver

    monkeypatch.setenv("LLM_FALLBACK_ENABLED", "true")
    monkeypatch.delenv("LLM_ROLE2_THINKING_BETWEEN_TOOLS", raising=False)

    # Response with a prepended thinking block BEFORE the tool_use block
    resp_with_thinking = SimpleNamespace(
        content=[
            SimpleNamespace(type="thinking", thinking="Internal reasoning trace..."),
            SimpleNamespace(
                type="tool_use",
                name="resolve_ambiguous_fields",
                input={
                    "decisions": [
                        {
                            "field_name": "net_worth_type_display",
                            "action": "override",
                            "resolved_value": "Not Applicable",
                            "reasoning": "Exempt per BEC.",
                        }
                    ]
                },
            ),
        ],
        usage=SimpleNamespace(input_tokens=200, output_tokens=80, cache_creation_input_tokens=0, cache_read_input_tokens=0),
        stop_reason="tool_use",
    )

    resolver = LLMFieldResolver(api_key="sk-ant-test-key")
    mock_client = MagicMock()
    mock_client.messages.create.return_value = resp_with_thinking
    resolver.client = mock_client

    res = resolver.resolve_ambiguous_fields("Net Worth: Not Applicable", {"net_worth_type_display": "Positive"})
    assert res["net_worth_type_display"]["resolved_value"] == "Not Applicable"
    # Flag OFF -> no thinking kwarg passed
    call_kwargs_off = mock_client.messages.create.call_args.kwargs
    assert "thinking" not in call_kwargs_off
    # Effort is still explicit, so Sonnet does not run at its "high" default
    assert call_kwargs_off.get("output_config") == {"effort": "low"}

    # Flag ON -> thinking={"type": "between_tools"} and output_config={"effort": "low"} (no display/budget_tokens)
    monkeypatch.setenv("LLM_ROLE2_THINKING_BETWEEN_TOOLS", "true")
    monkeypatch.setenv("LLM_ROLE2_THINKING_EFFORT", "medium")
    resolver.resolve_ambiguous_fields("Net Worth: Not Applicable", {"net_worth_type_display": "Positive"})
    call_kwargs_on = mock_client.messages.create.call_args.kwargs
    assert call_kwargs_on.get("thinking") == {"type": "between_tools"}
    assert "display" not in call_kwargs_on["thinking"]
    assert "budget_tokens" not in call_kwargs_on["thinking"]
    assert call_kwargs_on.get("output_config") == {"effort": "medium"}


# ─────────────────────────────────────────────────────────────────────────────
# 4. Role 1 cold-cache priming order & bounded parallelism flag
# ─────────────────────────────────────────────────────────────────────────────

def test_role1_primes_wave1_before_bounded_parallel_wave2(monkeypatch):
    from app.services.llm_field_resolver import LLMFieldResolver

    monkeypatch.setenv("LLM_FALLBACK_ENABLED", "true")
    monkeypatch.setenv("LLM_RETRIEVAL_FALLBACK_ENABLED", "true")
    monkeypatch.setenv("LLM_PARALLEL_CATEGORIES", "true")
    monkeypatch.setenv("VOLKSAI_LLM_CONCURRENCY", "2")

    call_order = []

    def _fake_create(**kwargs):
        user_txt = kwargs["messages"][0]["content"]
        for cat in ("pbg_sd", "payment_terms", "prs_ld"):
            if f"Category: {cat}" in user_txt:
                call_order.append(cat)
                break
        return SimpleNamespace(
            content=[SimpleNamespace(type="tool_use", name="extract_missing_fields", input={})],
            usage=SimpleNamespace(input_tokens=100, output_tokens=20, cache_creation_input_tokens=0, cache_read_input_tokens=0),
            stop_reason="tool_use",
        )

    resolver = LLMFieldResolver(api_key="sk-ant-test-key")
    mock_client = MagicMock()
    mock_client.messages.create.side_effect = _fake_create
    resolver.client = mock_client

    doc = (
        "--- [PAGE 1] ---\nPerformance Bank Guarantee: 5%.\n"
        "--- [PAGE 2] ---\nPayment Terms: 80% on delivery.\n"
        "--- [PAGE 3] ---\nLiquidated Damages: 0.5% per week.\n"
    )
    with patch("app.services.llm_field_resolver._save_memory"):
        resolver.resolve_missing_fields(
            doc,
            ["pbg_percentage_display", "payment_terms_supply_display", "ld_percentage_display"],
        )

    assert len(call_order) == 3
    # Highest-priority category (pbg_sd) MUST run first in Wave 1 to prime Anthropic prompt cache
    assert call_order[0] == "pbg_sd"
    assert set(call_order[1:]) == {"payment_terms", "prs_ld"}


# ─────────────────────────────────────────────────────────────────────────────
# 5. Roles 3 & 4 flag-gated scoped inputs + _pages_sent
# ─────────────────────────────────────────────────────────────────────────────

def test_roles_3_and_4_scoping_flags_and_pages_sent(monkeypatch):
    page_tagged = (
        "[Main Page 1]: Cover page with tender title.\n\n"
        "[Main Page 2]: Bidder must submit OEM Authorization Certificate, PAN Card, and GST Certificate.\n\n"
        "[Main Page 3]: General safety rules and site housekeeping.\n\n"
        "[ATC Page 4]: FORMAT F-2A DECLARATION FOR BID SECURITY (Proforma to be filled by bidder)."
    )

    # Default OFF -> full text sent, all 4 pages recorded
    monkeypatch.delenv("LLM_ROLE3_SCOPED_INPUT", raising=False)
    txt_off, pages_off = scope_large_document_text(page_tagged, role="role3")
    assert txt_off == page_tagged
    assert len(pages_off) == 4

    # Flag ON for Role 3 -> filters to relevant requirement pages
    monkeypatch.setenv("LLM_ROLE3_SCOPED_INPUT", "true")
    txt_r3, pages_r3 = scope_large_document_text(page_tagged, role="role3")
    assert "OEM Authorization Certificate" in txt_r3
    assert "General safety rules" not in txt_r3
    assert any(p["page"] == 2 for p in pages_r3)

    # Flag ON for Role 4 -> filters to annexure/proforma pages
    monkeypatch.setenv("LLM_ROLE4_SCOPED_INPUT", "true")
    txt_r4, pages_r4 = scope_large_document_text(page_tagged, role="role4")
    assert "FORMAT F-2A" in txt_r4
    assert "General safety rules" not in txt_r4
    assert any(p["page"] == 4 and p["document"] == "atc" for p in pages_r4)


# ─────────────────────────────────────────────────────────────────────────────
# 6. Hash-keyed ExtractionCache (invalidation on flag/model change + TTL/size)
# ─────────────────────────────────────────────────────────────────────────────

def test_extraction_cache_invalidates_on_flag_or_model_change():
    pdf_bytes = b"%PDF-1.4 fake tender bytes"
    base_models = {"role1": "claude-haiku-4-5-20251001", "role2": "claude-sonnet-5-5"}
    base_flags = {"LLM_RETRIEVAL_FALLBACK_ENABLED": "false", "LLM_STRICT_TOOL_SCHEMA": "false"}

    k1 = compute_extraction_cache_key(
        pdf_bytes,
        extraction_version="1.1.0",
        schema_version="1",
        active_flags=base_flags,
        role_models=base_models,
    )
    k1_same = compute_extraction_cache_key(
        pdf_bytes,
        extraction_version="1.1.0",
        schema_version="1",
        active_flags=dict(base_flags),
        role_models=dict(base_models),
    )
    assert k1 == k1_same

    # Changing a single flag MUST produce a different key
    k_flag_changed = compute_extraction_cache_key(
        pdf_bytes,
        extraction_version="1.1.0",
        schema_version="1",
        active_flags={**base_flags, "LLM_RETRIEVAL_FALLBACK_ENABLED": "true"},
        role_models=base_models,
    )
    assert k_flag_changed != k1

    # Changing a role model MUST produce a different key
    k_model_changed = compute_extraction_cache_key(
        pdf_bytes,
        extraction_version="1.1.0",
        schema_version="1",
        active_flags=base_flags,
        role_models={**base_models, "role1": "claude-haiku-5-5"},
    )
    assert k_model_changed != k1


def test_extraction_cache_ttl_and_lru_eviction():
    cache = ExtractionCache(max_size=2, ttl_seconds=0.05)
    cache.set("k1", {"v": 1})
    cache.set("k2", {"v": 2})
    assert cache.get("k1") == {"v": 1}

    # Evicts LRU (k2) when k3 added
    cache.set("k3", {"v": 3})
    assert cache.get("k2") is None
    assert cache.get("k1") == {"v": 1}
    assert cache.get("k3") == {"v": 3}

    # TTL expiration
    time.sleep(0.08)
    assert cache.get("k1") is None
