"""
Workstream C (Trust & Verification) tests:
  1. Indian-tender normalizers (INR, percentage, duration, date) + sanity bounds
  2. Two-step deterministic evidence verification ({value, quote, page}):
     - (a) quote matches source page text (whitespace/hyphen/Rs.-vs-₹ normalized, digits strict, cross-page PAGE_CORRECTED)
     - (b) normalized value appears inside that verified quote
  3. Safe nulling on rejection (fields[key].value = null AND evidence.value = null, rejected_value + reason recorded)
  4. Single batched repair call per pass (skipped when remaining time budget is insufficient)
  5. Mutually exclusive verification_summary counts (verified, repaired, unverified)
  6. LLM_STRICT_TOOL_SCHEMA flag (default false; sets tools[].strict=True when enabled)
  7. /extract response contract (additive evidence object + top-level llm_diagnostics, backwards-compatible llm_status)
"""
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

import pytest
from fastapi.testclient import TestClient

from app.services.normalizer import (
    normalize_date,
    normalize_duration,
    normalize_inr,
    normalize_percentage,
)
from app.services.evidence_verifier import (
    REASON_OUT_OF_BOUNDS,
    REASON_PARSE_ERROR,
    REASON_QUOTE_NOT_FOUND,
    REASON_VALUE_NOT_IN_QUOTE,
    build_verification_summary,
    verify_quote_and_value,
)


# ─────────────────────────────────────────────────────────────────────────────
# 1. Indian-Tender Normalizers & Sanity Bounds
# ─────────────────────────────────────────────────────────────────────────────

class TestNormalizeInr:
    def test_parses_indian_commas_and_multipliers(self):
        assert normalize_inr("Rs. 1,50,000/-").value == 150000.0
        assert normalize_inr("₹ 25.5 Lakh").value == 2550000.0
        assert normalize_inr("INR 3.2 Crore").value == 32000000.0
        assert normalize_inr("Rs. 50K").value == 50000.0
        assert normalize_inr("50 k").value == 50000.0

    def test_strict_k_boundary_does_not_match_kw_kva_kwh_kg_km(self):
        # 500 kW / 100 kVA / 200 kWh / 50 kg / 10 km must NOT multiply by 1000
        assert normalize_inr("500 kW").value == 500.0
        assert normalize_inr("100 kVA").value == 100.0
        assert normalize_inr("200 kWh").value == 200.0
        assert normalize_inr("50 kg").value == 50.0
        assert normalize_inr("10 km").value == 10.0

    def test_handles_nil_exempt_not_disclosed_without_error(self):
        for exempt_str in ("Nil", "NIL", "Exempt", "Exempted"):
            res = normalize_inr(exempt_str)
            assert res.status == "exempt"
            assert res.value == 0.0
            assert res.reason is None

        for missing_str in ("Not Disclosed", "NA", "N/A", "", None):
            res = normalize_inr(missing_str)
            assert res.status == "missing"
            assert res.value is None
            assert res.reason is None

    def test_warning_above_1000_cr_and_hard_reject_above_1e12(self):
        # > 1e10 (₹1,000 Cr) emits warning but is accepted
        res_warn = normalize_inr("1500 Crore")  # 1.5e10
        assert res_warn.status == "ok"
        assert res_warn.value == 1.5e10
        assert res_warn.warning == "HIGH_VALUE_ABOVE_1000CR"

        # > 1e12 hard-rejected as out_of_bounds
        res_reject = normalize_inr("200000 Crore")  # 2e12
        assert res_reject.status == "rejected"
        assert res_reject.value is None
        assert res_reject.reason == REASON_OUT_OF_BOUNDS

    def test_bare_zero_rejected_when_allow_zero_false(self):
        res = normalize_inr("0", allow_zero=False)
        assert res.status == "rejected"
        assert res.value is None
        assert res.reason == REASON_OUT_OF_BOUNDS


class TestNormalizePercentage:
    def test_parses_pct_and_preserves_ld_unit(self):
        res = normalize_percentage("0.5% per week", field_name="ld_percentage_display")
        assert res.status == "ok"
        assert res.value == 0.5
        assert "per week" in res.display

        res_day = normalize_percentage("0.1 percent per day", field_name="ld_percentage_display")
        assert res_day.status == "ok"
        assert res_day.value == 0.1
        assert "per day" in res_day.display

        res_month = normalize_percentage("1% per month", field_name="ld_percentage_display")
        assert res_month.status == "ok"
        assert res_month.value == 1.0
        assert "per month" in res_month.display

    def test_handles_nil_no_ld_not_applicable(self):
        for s in ("Nil", "No LD", "Not Applicable"):
            res = normalize_percentage(s, field_name="ld_percentage_display")
            assert res.status == "not_applicable"
            assert res.value is None
            assert res.reason is None

    def test_context_bounds_and_payment_milestones(self):
        # Payment milestone 0-100%
        assert normalize_percentage("80%", field_name="payment_terms_supply_display").value == 80.0
        assert normalize_percentage("100%", field_name="payment_terms_supply_display").value == 100.0
        assert normalize_percentage("105%", field_name="payment_terms_supply_display").status == "rejected"

        # LD weekly > 5% rejected; max LD > 25% rejected; PBG > 25% rejected
        assert normalize_percentage("10% per week", field_name="ld_percentage_display").status == "rejected"
        assert normalize_percentage("10%", field_name="max_ld_percentage_display").value == 10.0
        assert normalize_percentage("30%", field_name="max_ld_percentage_display").status == "rejected"
        assert normalize_percentage("5%", field_name="pbg_percentage_display").value == 5.0
        assert normalize_percentage("50%", field_name="pbg_percentage_display").status == "rejected"


class TestNormalizeDuration:
    def test_preserves_canonical_display_and_handles_triggers(self):
        res_m = normalize_duration("12 Months from LOA")
        assert res_m.status == "ok"
        assert res_m.display == "12 Months"
        assert res_m.days == 360

        res_d = normalize_duration("90 Days from the date of PO")
        assert res_d.status == "ok"
        assert res_d.display == "90 Days"
        assert res_d.days == 90

        res_w = normalize_duration("4 Weeks after LOA/PO")
        assert res_w.status == "ok"
        assert res_w.display == "4 Weeks"
        assert res_w.days == 28

        res_sitc = normalize_duration("Inclusive (SITC Scope)")
        assert res_sitc.status == "ok"
        assert res_sitc.display == "Inclusive (SITC Scope)"
        assert res_sitc.days is None

    def test_bounds_reject_zero_and_over_10_years(self):
        assert normalize_duration("0 Days").status == "rejected"
        assert normalize_duration("4000 Days").status == "rejected"
        assert normalize_duration("15 Years").status == "rejected"


class TestNormalizeDate:
    def test_enforces_indian_dd_mm_yyyy_dayfirst(self):
        # 04/07/2026 MUST be 4 July 2026 (2026-07-04), never 7 April 2026
        res = normalize_date("04/07/2026")
        assert res.status == "ok"
        assert res.display == "2026-07-04"

        res_mon = normalize_date("15 Aug 2026")
        assert res_mon.status == "ok"
        assert res_mon.display == "2026-08-15"

    def test_rejects_invalid_calendar_date_and_out_of_range_year(self):
        res_bad = normalize_date("31/02/2026")
        assert res_bad.status == "rejected"
        assert res_bad.reason == REASON_PARSE_ERROR

        res_old = normalize_date("01/01/1995")
        assert res_old.status == "rejected"
        assert res_old.reason == REASON_OUT_OF_BOUNDS

        res_future = normalize_date("01/01/2045")
        assert res_future.status == "rejected"
        assert res_future.reason == REASON_OUT_OF_BOUNDS


# ─────────────────────────────────────────────────────────────────────────────
# 2. Two-Step Deterministic Evidence Verification
# ─────────────────────────────────────────────────────────────────────────────

class TestEvidenceVerifier:
    def test_two_step_verification_passes_with_normalization(self):
        pages = {
            ("main", 3): "Clause 4.1: Earnest Money Deposit\n(EMD): ₹ 1,50,000/- via BG or\nDD.",
            ("atc", 1): "Performance Security: 5% of contract value for 12 Months.",
        }
        res = verify_quote_and_value(
            value="150000",
            quote="Earnest Money Deposit (EMD): Rs. 1,50,000/- via BG or DD.",
            page=3,
            document="main",
            page_texts=pages,
            field_name="emd_amount_display",
        )
        assert res["verified"] is True
        assert res["status"] == "verified"
        assert res["value"] == 150000.0
        assert res["page"] == 3
        assert res["page_corrected"] is False

    def test_wrong_page_is_rejected_without_repairing_provenance(self):
        pages = {
            ("main", 1): "Cover page.",
            ("main", 4): "Liquidated Damages: 0.5% per week subject to max 10%.",
        }
        res = verify_quote_and_value(
            value="0.5% per week",
            quote="Liquidated Damages: 0.5% per week subject to max 10%.",
            page=2,  # Wrong page cited
            document="main",
            page_texts=pages,
            field_name="ld_percentage_display",
        )
        assert res["verified"] is False
        assert res["value"] is None
        assert res["status"] == "unverified"

    def test_rejects_fabricated_quote_and_strict_digits(self):
        pages = {("main", 1): "EMD Amount: Rs. 1,50,000/-."}
        # Digit mismatch (1,60,000 vs 1,50,000) MUST fail
        res = verify_quote_and_value(
            value="160000",
            quote="EMD Amount: Rs. 1,60,000/-.",
            page=1,
            document="main",
            page_texts=pages,
            field_name="emd_amount_display",
        )
        assert res["verified"] is False
        assert res["value"] is None
        assert res["rejected_value"] == "160000"
        assert res["reason"] == REASON_QUOTE_NOT_FOUND

    def test_rejects_when_value_not_in_verified_quote(self):
        pages = {("main", 2): "Performance Bank Guarantee shall be submitted by the successful bidder."}
        res = verify_quote_and_value(
            value="10%",
            quote="Performance Bank Guarantee shall be submitted by the successful bidder.",
            page=2,
            document="main",
            page_texts=pages,
            field_name="pbg_percentage_display",
        )
        assert res["verified"] is False
        assert res["value"] is None
        assert res["rejected_value"] == "10%"
        assert res["reason"] == "field_label_without_associated_value"
        assert res["status"] == "ambiguous"

    def test_mutually_exclusive_verification_summary(self):
        evidences = {
            "a": {"status": "verified"},
            "b": {"status": "repaired"},
            "c": {"status": "unverified"},
            "d": {"status": "not_applicable"},
        }
        summary = build_verification_summary(evidences)
        assert summary == {"verified": 1, "repaired": 1, "unverified": 1}

    def test_wrong_document_is_rejected(self):
        res = verify_quote_and_value(value="5%", quote="Security deposit: 5%", page=1,
                                     document="main", page_texts={("atc", 1): "Security deposit: 5%"},
                                     field_name="sd_percentage_display")
        assert res["status"] == "unverified" and res["value"] is None

    def test_empty_ocr_has_explicit_outcome(self):
        res = verify_quote_and_value(value="5%", quote="Security deposit: 5%", page=1,
                                     document="main", page_texts={("main", 1): ""})
        assert res["status"] == "ocr_failed" and res["value"] is None

    def test_ambiguous_text_candidate_requires_full_support(self):
        res = verify_quote_and_value(value="true", quote="Bid security may be required", page=1,
                                     document="main", page_texts={("main", 1): "Bid security may be required"})
        assert res["value"] is None

    def test_max_ld_candidate_cannot_borrow_pbg_percentage(self):
        quote = "PBG: 5%; maximum liquidated damages: 10%"
        res = verify_quote_and_value(value=5, quote=quote, page=1, document="main",
                                     page_texts={("main", 1): quote}, field_name="max_ld_percentage_display")
        assert res["status"] == "unverified"
        assert res["value"] is None and res["rejected_value"] == 5
        assert res["quote"] == quote and res["page"] == 1 and res["document"] == "main"

    def test_max_ld_value_bound_to_its_own_label_is_verified(self):
        quote = "PBG: 5%; maximum liquidated damages: 10%"
        res = verify_quote_and_value(value=10, quote=quote, page=1, document="main",
                                     page_texts={("main", 1): quote}, field_name="max_ld_percentage_display")
        assert res["verified"] is True and res["value"] == 10.0

    def test_multiple_ld_clauses_with_different_values_are_ambiguous(self):
        quote = "LD Rate: 0.5% per week; revised LD Rate: 1% per week"
        res = verify_quote_and_value(value=0.5, quote=quote, page=1, document="main",
                                     page_texts={("main", 1): quote}, field_name="ld_percentage_display")
        assert res["status"] == "ambiguous" and res["value"] is None
        assert res["rejected_value"] == 0.5 and res["reason"] == "multiple_values_associated_with_field"

    def test_multiple_dates_are_bound_to_the_physical_document_deadline_label(self):
        quote = "Physical Documents Deadline: 20-12-2026; Bid End Date: 15-12-2026"
        pages = {("main", 1): quote}
        wrong = verify_quote_and_value(value="15-12-2026", quote=quote, page=1, document="main",
                                       page_texts=pages, field_name="physical_docs_deadline_display")
        right = verify_quote_and_value(value="20-12-2026", quote=quote, page=1, document="main",
                                       page_texts=pages, field_name="physical_docs_deadline_display")
        assert wrong["value"] is None and wrong["status"] == "unverified"
        assert right["verified"] is True

    def test_multiple_delivery_periods_are_bound_to_supply_label(self):
        quote = "Delivery Time Supply: 90 days; Delivery Time Installation: 30 Days"
        pages = {("main", 1): quote}
        wrong = verify_quote_and_value(value="30 Days", quote=quote, page=1, document="main",
                                       page_texts=pages, field_name="delivery_time_supply_display")
        right = verify_quote_and_value(value="90 Days", quote=quote, page=1, document="main",
                                       page_texts=pages, field_name="delivery_time_supply_display")
        assert wrong["value"] is None and wrong["status"] == "unverified"
        assert right["verified"] is True

    def test_currency_normalization_stays_attached_to_emd_label(self):
        quote = "Tender Fee Amount: ₹1,25,000; EMD Amount: INR 125000"
        res = verify_quote_and_value(value="₹1,25,000", quote=quote, page=1, document="main",
                                     page_texts={("main", 1): quote}, field_name="emd_amount_display")
        assert res["verified"] is True and res["value"] == 125000.0

    def test_numeric_value_without_requested_field_label_is_rejected(self):
        quote = "PBG: 5%; another charge: 10%"
        res = verify_quote_and_value(value=5, quote=quote, page=1, document="main",
                                     page_texts={("main", 1): quote}, field_name="max_ld_percentage_display")
        assert res["value"] is None and res["reason"] == "field_label_not_found"

    def test_field_label_without_associated_value_is_ambiguous(self):
        quote = "Maximum LD Percentage: as stated in the contract; PBG: 5%"
        res = verify_quote_and_value(value=10, quote=quote, page=1, document="main",
                                     page_texts={("main", 1): quote}, field_name="max_ld_percentage_display")
        assert res["status"] == "ambiguous" and res["value"] is None
        assert res["rejected_value"] == 10

    def test_correct_number_in_unrelated_clause_does_not_support_field(self):
        quote = "PBG: 10%; maximum liquidated damages: 5%"
        res = verify_quote_and_value(value=10, quote=quote, page=1, document="main",
                                     page_texts={("main", 1): quote}, field_name="max_ld_percentage_display")
        assert res["status"] == "unverified" and res["value"] is None

    def test_clearly_labelled_table_row_value_is_verified(self):
        quote = "Maximum LD Percentage | 10%"
        res = verify_quote_and_value(value="10%", quote=quote, page=1, document="main",
                                     page_texts={("main", 1): quote}, field_name="max_ld_percentage_display")
        assert res["verified"] is True and res["value"] == 10.0

    def test_fractional_percent_does_not_match_whole_percentage_without_contract(self):
        quote = "PBG Percentage: 5%"
        res = verify_quote_and_value(value=0.05, quote=quote, page=1, document="main",
                                     page_texts={("main", 1): quote}, field_name="pbg_percentage_display")
        assert res["value"] is None and res["status"] == "unverified"


# ─────────────────────────────────────────────────────────────────────────────
# 3. Role 1/2 Single Batch Repair, Strict Schema Flag & Budget Guard
# ─────────────────────────────────────────────────────────────────────────────

class TestRole1VerificationAndRepair:
    def test_strict_tool_schema_flag_gated_default_off(self, monkeypatch):
        from app.services.llm_field_resolver import (
            _build_ambiguity_tool_schema,
            _build_static_full_missing_fields_tool_schema,
        )

        monkeypatch.delenv("LLM_STRICT_TOOL_SCHEMA", raising=False)
        schema1_off = _build_static_full_missing_fields_tool_schema()
        schema2_off = _build_ambiguity_tool_schema()
        assert "strict" not in schema1_off
        assert "strict" not in schema2_off

        monkeypatch.setenv("LLM_STRICT_TOOL_SCHEMA", "true")
        # Role 1 static schema has 52 optional/union params (> 24 / > 16 limit), so strict=True is safely skipped
        schema1_on = _build_static_full_missing_fields_tool_schema()
        assert "strict" not in schema1_on

        # Role 2 schema has 2 optional / 3 union params (within Anthropic limits), so strict=True is applied
        schema2_on = _build_ambiguity_tool_schema()
        assert schema2_on.get("strict") is True
        assert schema2_on["input_schema"].get("additionalProperties") is False
        assert schema2_on["input_schema"]["properties"]["decisions"]["items"].get("additionalProperties") is False

    def test_single_batch_repair_recovers_valid_field_and_nulls_unverified(self, monkeypatch):
        from app.services.llm_field_resolver import LLMFieldResolver

        monkeypatch.setenv("LLM_FALLBACK_ENABLED", "true")
        resolver = LLMFieldResolver(api_key="sk-ant-test-key", time_budget_sec=60.0)

        # Pass 1 returns 2 fields in pbg_sd: one with fabricated quote (fails), one with wrong value (fails)
        pass1_resp = SimpleNamespace(
            content=[
                SimpleNamespace(
                    type="tool_use",
                    name="extract_missing_fields",
                    input={
                        "pbg_percentage": {
                            "value": "99%",
                            "quote": "Performance Bank Guarantee: 5% of order value.",
                            "page": 1,
                        },
                        "pbg_duration_months": {
                            "value": "24 Months",
                            "quote": "Fabricated quote not in document",
                            "page": 1,
                        },
                    },
                )
            ],
            usage=SimpleNamespace(input_tokens=100, output_tokens=50, cache_creation_input_tokens=0, cache_read_input_tokens=0),
            stop_reason="tool_use",
        )
        # Single batched repair call fixes pbg_percentage, still fails pbg_duration
        repair_resp = SimpleNamespace(
            content=[
                SimpleNamespace(
                    type="tool_use",
                    name="extract_missing_fields",
                    input={
                        "pbg_percentage": {
                            "value": "5%",
                            "quote": "Performance Bank Guarantee: 5% of order value.",
                            "page": 1,
                        },
                        "pbg_duration_months": {
                            "value": "24 Months",
                            "quote": "Still not in source",
                            "page": 1,
                        },
                    },
                )
            ],
            usage=SimpleNamespace(input_tokens=80, output_tokens=40, cache_creation_input_tokens=0, cache_read_input_tokens=0),
            stop_reason="tool_use",
        )

        mock_client = MagicMock()
        mock_client.messages.create.side_effect = [pass1_resp, repair_resp]
        resolver.client = mock_client

        doc_text = "[Main Page 1]: Performance Bank Guarantee: 5% of order value. Valid for 18 Months."
        with patch("app.services.llm_field_resolver._save_memory"), patch(
            "app.services.llm_field_resolver.extract_scoped_context_with_pages",
            return_value=(doc_text, [1]),
        ):
            res = resolver.resolve_missing_fields(
                doc_text,
                ["pbg_percentage_display", "pbg_duration_display"],
                require_evidence=True,
            )

        # Exactly 1 initial call + 1 batched repair call = 2 calls
        assert mock_client.messages.create.call_count == 2
        assert res["pbg_percentage_display"]["value"] == "5%"
        assert res["_evidence"]["pbg_percentage_display"]["status"] == "repaired"
        assert res["_evidence"]["pbg_percentage_display"]["verified"] is True

        # Unverified field nulled safely
        assert "pbg_duration_display" not in res or res.get("pbg_duration_display", {}).get("value") is None
        assert res["_evidence"]["pbg_duration_display"]["value"] is None
        assert res["_evidence"]["pbg_duration_display"]["rejected_value"] == "24 Months"
        assert res["_evidence"]["pbg_duration_display"]["status"] == "unverified"
        assert res["_verification_summary"] == {"verified": 0, "repaired": 1, "unverified": 1}

    def test_skips_repair_when_time_budget_insufficient(self, monkeypatch):
        from app.services.llm_field_resolver import LLMFieldResolver

        monkeypatch.setenv("LLM_FALLBACK_ENABLED", "true")
        # Tight budget so remaining_time_budget() is below repair threshold
        resolver = LLMFieldResolver(api_key="sk-ant-test-key", time_budget_sec=2.0)

        pass1_resp = SimpleNamespace(
            content=[
                SimpleNamespace(
                    type="tool_use",
                    name="extract_missing_fields",
                    input={
                        "pbg_percentage": {
                            "value": "5%",
                            "quote": "Nonexistent quote",
                            "page": 1,
                        },
                    },
                )
            ],
            usage=SimpleNamespace(input_tokens=50, output_tokens=20, cache_creation_input_tokens=0, cache_read_input_tokens=0),
            stop_reason="tool_use",
        )
        mock_client = MagicMock()
        mock_client.messages.create.return_value = pass1_resp
        resolver.client = mock_client

        doc_text = "[Main Page 1]: Performance Bank Guarantee: 5% of order value."
        with patch("app.services.llm_field_resolver._save_memory"), patch(
            "app.services.llm_field_resolver.extract_scoped_context_with_pages",
            return_value=(doc_text, [1]),
        ):
            res = resolver.resolve_missing_fields(
                doc_text,
                ["pbg_percentage_display"],
                require_evidence=True,
            )

        # No repair call attempted due to low remaining budget
        assert mock_client.messages.create.call_count == 1
        assert res["_evidence"]["pbg_percentage_display"]["value"] is None
        assert res["_evidence"]["pbg_percentage_display"]["status"] == "unverified"


# ─────────────────────────────────────────────────────────────────────────────
# 4. /extract Response Contract (Additive evidence + llm_diagnostics)
# ─────────────────────────────────────────────────────────────────────────────

def test_extract_response_includes_additive_evidence_and_llm_diagnostics():
    from app.main import app

    client = TestClient(app)
    mock_infosheet_data = {
        "emd_amount_display": "100000.0",
        "pbg_percentage_display": "⚠️ MISSING",
        "_info_sheet_statuses": {
            "emd_amount_display": "OK",
            "pbg_percentage_display": "MISSING",
        },
        "_info_sheet_sources": {
            "emd_amount_display": "regex",
        },
        "_dual_sources": {
            "emdAmount": {
                "main_tender": {"page": 3, "snippet": "EMD: Rs. 1,00,000/-", "value": "100000.0", "raw_value": "1,00,000"},
                "atc": None,
            }
        },
        "_llm_evidence": {
            "pbg_percentage_display": {
                "value": None,
                "rejected_value": "50%",
                "reason": "out_of_bounds",
                "quote": "PBG 50%",
                "page": 4,
                "document": "atc",
                "verified": False,
                "repaired": False,
                "status": "unverified",
            }
        },
        "_llm_status": "ok",
        "_llm_verification_summary": {"verified": 0, "repaired": 0, "unverified": 1},
        "missing_fields": ["pbg_percentage_display"],
        "_source_page_texts": {("main:mockhash", 3): "EMD: Rs. 1,00,000/-", ("atc:mockhash:1", 4): "PBG 50%"},
        "_source_hashes": {"main:mockhash": "mockhash", "atc:mockhash:1": "mockhash"},
        "_source_documents": [
            {"document_id": "main:mockhash", "document_hash": "mockhash", "document_role": "main", "source_filename": "tender.pdf"},
            {"document_id": "atc:mockhash:1", "document_hash": "mockhash", "document_role": "atc", "source_filename": "atc.pdf"},
        ],
    }

    with patch("app.routers.extract.ingest_parent_tender_pdf", return_value=mock_infosheet_data):
        resp = client.post(
            "/extract",
            files={"pdf_file": ("tender.pdf", b"%PDF-1.4 mock", "application/pdf")},
        )

    assert resp.status_code == 200
    body = resp.json()

    # Backwards-compatible llm_status remains a string
    assert body["llm_status"] == "ok"

    # Additive llm_diagnostics block
    diag = body["llm_diagnostics"]
    assert diag["status"] == "ok"
    assert "pbgPercentage" in diag["unverified_fields"]
    assert "emdAmount" in diag["unverified_fields"]
    assert diag["repaired_fields"] == []
    assert diag["verification_summary"]["verified"] == 0

    # Deterministic candidates without document identity/page text cannot pass
    # the current policy gate; candidate provenance remains available for review.
    emd_field = body["fields"]["emdAmount"]
    assert emd_field["value"] is None
    assert emd_field["evidence"]["value"] is None
    assert emd_field["evidence"]["quote"] == "EMD: Rs. 1,00,000/-"
    assert emd_field["evidence"]["page"] == 3
    assert emd_field["evidence"]["verified"] is False
    assert emd_field["evidence"]["status"] == "unverified"
    assert emd_field["evidence"]["rejected_value"] == 100000.0

    # Unverified LLM field is safely nulled on BOTH field.value and evidence.value
    pbg_field = body["fields"]["pbgPercentage"]
    assert pbg_field["value"] is None
    assert pbg_field["confidence"] == "missing"
    assert pbg_field["evidence"]["value"] is None
    assert pbg_field["evidence"]["rejected_value"] == "50%"
    assert pbg_field["evidence"]["reason"] == "out_of_bounds"
    assert pbg_field["evidence"]["status"] == "unverified"
    assert any(f["code"] == "UNVERIFIED_LLM_VALUE" for f in pbg_field["flags"])
