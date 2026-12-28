"""
Regression tests for explicit extraction outcomes, X-Request-ID correlation,
and non-secret structured summary logging in volksAi.
"""
import json
import logging
import time

import pytest

from app.routers.extract import (
    _build_extract_response_from_infosheet,
    classify_extraction_outcome,
)
from app.services.llm_observability import emit_request_summary_log


def _base_infosheet(**overrides):
    source_text = "EMD Amount: INR 56,000"
    source_id = "main:test-hash"
    source_hash = "a" * 64
    data = {
        "emd_amount_display": "56000",
        "_info_sheet_statuses": {"emd_amount_display": "auto_filled"},
        "_info_sheet_sources": {"emd_amount_display": "main_tender"},
        "_dual_sources": {
            "emdAmount": {
                "main_tender": {
                    "value": "56000", "raw_value": "56000", "page": 1,
                    "snippet": source_text, "confidence": 0.9,
                    "document_id": source_id, "document_hash": source_hash,
                    "document_role": "main", "source_filename": "tender.pdf",
                },
                "atc": None,
            }
        },
        "_source_documents": [{
            "document_id": source_id, "document_hash": source_hash,
            "document_role": "main", "source_filename": "tender.pdf",
        }],
        "_source_hashes": {source_id: source_hash},
        "_source_page_texts": {(source_id, 1): source_text},
        "_llm_status": "ok",
        "_failed_categories": [],
        "_last_error": None,
        "_llm_usage": {
            "stages": {
                "missing_field_fallback": {"calls_count": 0},
                "ambiguity_resolution": {"calls_count": 0},
            }
        },
    }
    data.update(overrides)
    return data


def test_outcome_full_success_when_llm_invoked_cleanly():
    info = _base_infosheet(
        _llm_usage={
            "stages": {
                "missing_field_fallback": {"calls_count": 2},
                "ambiguity_resolution": {"calls_count": 1},
            }
        }
    )
    resp = _build_extract_response_from_infosheet(
        info, has_atc_default=False, start_time=time.time(), request_id="extract-tender-5351"
    )
    assert resp["extraction_outcome"] == "FULL_SUCCESS"
    assert resp["extraction_outcome_reason"] == "llm_completed"
    assert resp["request_id"] == "extract-tender-5351"
    assert resp["llm_status"] == "ok"


def test_outcome_partial_success_when_some_categories_fail():
    info = _base_infosheet(
        _llm_usage={"stages": {"missing_field_fallback": {"calls_count": 2}}},
        _failed_categories=["pbg_sd", "prs_ld"],
        _llm_status="ok",
    )
    outcome, reason = classify_extraction_outcome(info, usable_fields_count=10, last_error=None)
    assert outcome == "PARTIAL_SUCCESS"
    assert reason == "llm_failed_categories"


def test_outcome_partial_success_when_pipeline_partial_flag_set():
    info = _base_infosheet(_partial=True)
    outcome, reason = classify_extraction_outcome(info, usable_fields_count=5, last_error=None)
    assert outcome == "PARTIAL_SUCCESS"
    assert reason == "pipeline_partial"


@pytest.mark.parametrize(
    "status,err_code",
    [
        ("auth_error", "LLM_AUTH_ERROR"),
        ("insufficient_credits", "LLM_INSUFFICIENT_CREDITS"),
        ("rate_limited", "LLM_RATE_LIMITED"),
        ("timeout", "LLM_TIMEOUT"),
        ("circuit_open", "LLM_CIRCUIT_OPEN"),
        ("not_configured", "LLM_NOT_CONFIGURED"),
    ],
)
def test_outcome_deterministic_fallback_preserves_fields_on_provider_errors(status, err_code):
    info = _base_infosheet(
        _llm_status=status,
        _failed_categories=["pbg_sd"],
        _last_error={"code": err_code, "type": status, "message": "provider failed"},
    )
    resp = _build_extract_response_from_infosheet(
        info, has_atc_default=False, start_time=time.time(), request_id="extract-tender-5351"
    )
    assert resp["extraction_outcome"] == "DETERMINISTIC_FALLBACK"
    assert resp["llm_status"] == status
    assert resp["llm_diagnostics"]["error_code"] == err_code
    assert resp["llm_diagnostics"]["llm_skipped"] is True
    assert resp["fields"]["emdAmount"]["value"] == 56000.0


def test_outcome_deterministic_fallback_when_no_llm_calls_needed():
    info = _base_infosheet()
    outcome, reason = classify_extraction_outcome(info, usable_fields_count=4, last_error=None)
    assert outcome == "DETERMINISTIC_FALLBACK"
    assert reason == "no_llm_calls_needed"


def test_outcome_failed_when_zero_usable_fields_and_error():
    info = _base_infosheet(
        _llm_status="insufficient_credits",
        _last_error={"code": "LLM_INSUFFICIENT_CREDITS"},
    )
    outcome, reason = classify_extraction_outcome(info, usable_fields_count=0, last_error=info["_last_error"])
    assert outcome == "FAILED"
    assert reason == "LLM_INSUFFICIENT_CREDITS"


def test_request_summary_logs_warning_for_degraded_outcome_and_includes_fields(caplog):
    with caplog.at_level(logging.INFO, logger="app.services.llm_observability"):
        payload = emit_request_summary_log(
            request_id="extract-tender-5351",
            latency_ms=1234,
            error_codes=["LLM_INSUFFICIENT_CREDITS"],
            extraction_outcome="DETERMINISTIC_FALLBACK",
            fields_count=42,
            failed_categories_count=5,
            circuit_state="open",
        )
    assert payload["request_id"] == "extract-tender-5351"
    assert payload["extraction_outcome"] == "DETERMINISTIC_FALLBACK"
    assert payload["fields_count"] == 42
    assert payload["failed_categories_count"] == 5
    summary_records = [r for r in caplog.records if "[REQUEST_SUMMARY]" in r.getMessage()]
    assert len(summary_records) == 1
    assert summary_records[0].levelno == logging.WARNING
    parsed = json.loads(summary_records[0].getMessage().split("[REQUEST_SUMMARY] ", 1)[1])
    assert parsed["extraction_outcome"] == "DETERMINISTIC_FALLBACK"
    assert parsed["error_codes"] == ["LLM_INSUFFICIENT_CREDITS"]
