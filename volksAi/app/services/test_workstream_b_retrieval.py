"""
Workstream B (Accuracy & Retrieval — Flag-Gated, Default OFF) tests:
  1. Reproduces "NO specific section matched" when headings are absent and flag is OFF.
  2. Keyword-window + BM25 fallback recovers LD, BEC/turnover, PBG/SD, payment terms,
     and delivery clauses when LLM_RETRIEVAL_FALLBACK_ENABLED=true.
  3. Preserves table content (pipe/tab/aligned rows) intact during chunking/retrieval.
  4. Records exact page numbers sent to Role 1 and Role 2 (_pages_sent).
"""
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

import pytest

from app.services.retrieval_fallback import (
    is_retrieval_fallback_enabled,
    retrieve_keyword_bm25_windows,
)
from app.services.llm_field_resolver import (
    LLMFieldResolver,
    extract_scoped_context,
    extract_scoped_context_with_pages,
)


UNHEADED_TENDER_TEXT = """
--- [PAGE 1] ---
INVITATION FOR BIDS
Procurement of Industrial Valves for Pipeline Project.

--- [PAGE 4] ---
Qualification Criteria:
The bidder should have an Average Annual Turnover of at least Rs. 2.50 Crore during the last three financial years.
Bidder must submit Manufacturer Authorization Form (MAF) from the OEM.

--- [PAGE 7] ---
Security & Guarantees:
Performance Bank Guarantee (PBG) of 5% of total contract value valid for 18 months from commissioning.

--- [PAGE 9] ---
Schedule of Payment & Delivery:
Supply Payment: 80% on receipt and acceptance at site, 20% after commissioning.
Delivery Period: 90 Days from the date of Purchase Order.

--- [PAGE 12] ---
Delay Penalty:
Liquidated Damages (LD) shall be levied at 0.5% per week of delay subject to a maximum cap of 10%.
""".strip()


def test_retrieval_fallback_is_default_off(monkeypatch):
    monkeypatch.delenv("LLM_RETRIEVAL_FALLBACK_ENABLED", raising=False)
    assert is_retrieval_fallback_enabled() is False
    # Without standard SECTION-II/V headings, extract_scoped_context returns empty ("NO specific section matched")
    assert extract_scoped_context(UNHEADED_TENDER_TEXT, "prs_ld") == ""
    assert extract_scoped_context(UNHEADED_TENDER_TEXT, "bec_criteria") == ""
    assert extract_scoped_context(UNHEADED_TENDER_TEXT, "pbg_sd") == ""
    assert extract_scoped_context(UNHEADED_TENDER_TEXT, "payment_terms") == ""
    assert extract_scoped_context(UNHEADED_TENDER_TEXT, "delivery_timeline") == ""


@pytest.mark.parametrize(
    "category,expected_substr,expected_page",
    [
        ("prs_ld", "0.5% per week", 12),
        ("bec_criteria", "2.50 Crore", 4),
        ("pbg_sd", "Performance Bank Guarantee", 7),
        ("payment_terms", "80% on receipt", 9),
        ("delivery_timeline", "90 Days", 9),
    ],
)
def test_keyword_bm25_fallback_recovers_all_five_categories_when_enabled(
    monkeypatch, category, expected_substr, expected_page
):
    monkeypatch.setenv("LLM_RETRIEVAL_FALLBACK_ENABLED", "true")
    text, pages = extract_scoped_context_with_pages(UNHEADED_TENDER_TEXT, category)
    assert expected_substr in text
    assert expected_page in pages


def test_table_content_preserved_intact_during_retrieval():
    table_doc = """
--- [PAGE 1] ---
General intro text.

--- [PAGE 5] ---
Financial & Turnover Requirements Table:
| Sr. No. | Parameter | Minimum Requirement | Remarks |
| 1 | Average Annual Turnover | Rs. 4.50 Crore | Last 3 FY |
| 2 | Net Worth | Positive | Audited |
| 3 | Working Capital | Rs. 75 Lakh | Solvency |

--- [PAGE 6] ---
Unrelated boilerplate about site safety and insurance.
""".strip()

    text, pages = retrieve_keyword_bm25_windows(table_doc, "bec_criteria", max_chars=2000)
    assert 5 in pages
    # Entire table must remain intact (all 3 data rows + header)
    assert "| Sr. No. | Parameter | Minimum Requirement | Remarks |" in text
    assert "| 1 | Average Annual Turnover | Rs. 4.50 Crore | Last 3 FY |" in text
    assert "| 2 | Net Worth | Positive | Audited |" in text
    assert "| 3 | Working Capital | Rs. 75 Lakh | Solvency |" in text


def test_role1_and_role2_record_pages_sent(monkeypatch):
    monkeypatch.setenv("LLM_FALLBACK_ENABLED", "true")
    monkeypatch.setenv("LLM_RETRIEVAL_FALLBACK_ENABLED", "true")

    r1_resp = SimpleNamespace(
        content=[
            SimpleNamespace(
                type="tool_use",
                name="extract_missing_fields",
                input={"ld_percentage_per_week": 0.5},
            )
        ],
        usage=SimpleNamespace(input_tokens=50, output_tokens=20, cache_creation_input_tokens=0, cache_read_input_tokens=0),
        stop_reason="tool_use",
    )
    r2_resp = SimpleNamespace(
        content=[
            SimpleNamespace(
                type="tool_use",
                name="resolve_ambiguous_fields",
                input={
                    "decisions": [
                        {
                            "field_name": "net_worth_type_display",
                            "action": "confirm",
                            "resolved_value": "Positive",
                            "reasoning": "Confirmed from page 4.",
                        }
                    ]
                },
            )
        ],
        usage=SimpleNamespace(input_tokens=50, output_tokens=20, cache_creation_input_tokens=0, cache_read_input_tokens=0),
        stop_reason="tool_use",
    )

    resolver = LLMFieldResolver(api_key="sk-ant-test-key")
    mock_client = MagicMock()
    mock_client.messages.create.side_effect = [r1_resp, r2_resp]
    resolver.client = mock_client

    with patch("app.services.llm_field_resolver._save_memory"):
        res1 = resolver.resolve_missing_fields(UNHEADED_TENDER_TEXT, ["ld_percentage_display"])
        res2 = resolver.resolve_ambiguous_fields(UNHEADED_TENDER_TEXT, {"net_worth_type_display": "Positive"})

    assert "_pages_sent" in res1
    assert 12 in res1["_pages_sent"]["prs_ld"]
    assert "_pages_sent" in res2
    assert isinstance(res2["_pages_sent"], list)
    assert len(res2["_pages_sent"]) >= 1
