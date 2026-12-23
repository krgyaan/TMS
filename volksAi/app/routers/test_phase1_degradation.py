"""Phase 1: HTTP endpoints stay usable and say so when Claude fails. All mocked."""
from unittest.mock import patch

import anthropic
import fitz
import httpx
from fastapi.testclient import TestClient

from app.main import app
from app.services.llm_gateway import ErrorCode, get_default_gateway

TENDER_LINES = [
    "Bid Number: GEM/2026/B/1234567",
    "Organisation Name: Example Organisation Limited",
    "Item Category: Battery Charger",
    "Bid End Date/Time: 30-12-2026 15:00:00",
    "Performance Security: as per the general conditions.",
]


def _pdf_bytes():
    document = fitz.open()
    page = document.new_page()
    for i, line in enumerate(TENDER_LINES):
        page.insert_text((72, 72 + 18 * i), line)
    data = document.tobytes()
    document.close()
    return data


def _auth_error():
    request = httpx.Request("POST", "https://api.anthropic.com/v1/messages")
    response = httpx.Response(401, request=request)
    return anthropic.AuthenticationError(message="invalid x-api-key", response=response, body=None)


def test_extract_stays_200_and_flags_skip_after_circuit_opens(monkeypatch):
    monkeypatch.setenv("LLM_FALLBACK_ENABLED", "true")
    monkeypatch.setenv("ANTHROPIC_API_KEY", "sk-ant-test-mock-key")
    monkeypatch.setenv("LLM_EXTRACTION_CACHE_ENABLED", "false")
    breaker = get_default_gateway().circuit_breaker
    breaker.reset()
    pdf = _pdf_bytes()
    client = TestClient(app)
    try:
        with patch("anthropic.Anthropic") as mock_anthropic:
            create = mock_anthropic.return_value.messages.create
            create.side_effect = _auth_error()
            responses = [
                client.post("/extract", files={"pdf_file": ("t.pdf", pdf, "application/pdf")})
                for _ in range(breaker.failure_threshold + 1)
            ]
        assert [r.status_code for r in responses] == [200] * len(responses)
        assert create.call_count == breaker.failure_threshold
        first, last = responses[0].json(), responses[-1].json()
        assert first["llm_diagnostics"]["llm_skipped"] is True
        assert first["llm_diagnostics"]["error_code"] == ErrorCode.AUTH_ERROR
        assert last["llm_diagnostics"]["llm_skipped"] is True
        assert last["llm_diagnostics"]["error_code"] == ErrorCode.CIRCUIT_OPEN
        assert last["fields"]
    finally:
        breaker.reset()


def test_bidding_requirements_reports_auth_failure(monkeypatch):
    monkeypatch.setenv("ANTHROPIC_API_KEY", "sk-ant-test-mock-key")
    get_default_gateway().circuit_breaker.reset()
    with patch("anthropic.Anthropic") as mock_anthropic:
        mock_anthropic.return_value.messages.create.side_effect = _auth_error()
        response = TestClient(app).post(
            "/analyze-bidding-requirements",
            files={"pdf_file": ("t.pdf", _pdf_bytes(), "application/pdf")},
        )
    get_default_gateway().circuit_breaker.reset()
    assert response.status_code == 200
    assert response.json()["requirements"] == []
    assert response.json()["error_code"] == ErrorCode.AUTH_ERROR
