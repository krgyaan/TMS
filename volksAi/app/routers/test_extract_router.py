import pytest
from unittest.mock import patch
from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_extract_endpoint_response_shape():
    """
    Validates that /extract returns the exact TMS response envelope:
    {
      "extraction_version": "1.4.0",
      "fields": { ... },
      "missing_fields": [ ... ],
      "processing_time_ms": int
    }
    """
    mock_infosheet_data = {
        "tender_value_display": None,
        "emd_amount_display": "100000.0",
        "emd_required_display": "Yes",
        "maf_required_display": "⚠️ MISSING",
        "pbg_required_display": "No",
        "pbg_percentage_display": "N/A",
        "processing_fee_amount_display": "₹0.00",
        "processing_fee_mode_display": "Not Applicable",
        "tender_fee_amount_display": "₹0.00",
        "tender_fee_mode_display": "Not Applicable",
        "avg_annual_turnover_type_display": "Not Applicable",
        "avg_annual_turnover_value_display": "₹0.00",
        "working_capital_type_display": "Not Applicable",
        "working_capital_value_display": "₹0.00",
        "net_worth_type_display": "Not Applicable",
        "net_worth_value_display": "₹0.00",
        "solvency_certificate_type_display": "Not Applicable",
        "solvency_certificate_value_display": "₹0.00",
        "_info_sheet_statuses": {
            "tender_value_display": "MISSING",
            "emd_amount_display": "OK",
            "emd_required_display": "OK",
            "maf_required_display": "MISSING",
            "pbg_required_display": "OK",
            "pbg_percentage_display": "NOT_APPLICABLE",
            "processing_fee_mode_display": "NOT_APPLICABLE",
            "tender_fee_mode_display": "NOT_APPLICABLE",
            "avg_annual_turnover_type_display": "NOT_APPLICABLE",
            "avg_annual_turnover_value_display": "NOT_APPLICABLE",
            "working_capital_type_display": "NOT_APPLICABLE",
            "working_capital_value_display": "NOT_APPLICABLE",
            "net_worth_type_display": "NOT_APPLICABLE",
            "net_worth_value_display": "NOT_APPLICABLE",
            "solvency_certificate_type_display": "NOT_APPLICABLE",
            "solvency_certificate_value_display": "NOT_APPLICABLE",
        },
        "_info_sheet_sources": {
            "emd_amount_display": "regex",
            "emd_required_display": "regex",
            "pbg_required_display": "regex",
        },
        "missing_fields": ["tender_value_display", "maf_required_display"],
        "_dual_sources": {"emdAmount": {"main_tender": {"value": "100000.0", "raw_value": "100000.0", "page": 1, "snippet": "EMD Amount: Rs. 1,00,000"}, "atc": None}},
        "_source_page_texts": {("main", 1): "EMD Amount: Rs. 1,00,000"},
        "_source_hashes": {"main": __import__("hashlib").sha256(b"%PDF-1.4 mock content").hexdigest()},
    }

    with patch("app.routers.extract.ingest_parent_tender_pdf", return_value=mock_infosheet_data):
        response = client.post(
            "/extract",
            files={"pdf_file": ("test_tender.pdf", b"%PDF-1.4 mock content", "application/pdf")},
        )

    assert response.status_code == 200
    data = response.json()

    # 1. Envelope root keys
    assert data["extraction_version"] == "1.4.0"
    assert "fields" in data
    assert "missing_fields" in data
    assert "processing_time_ms" in data
    assert isinstance(data["processing_time_ms"], int)
    assert data["processing_time_ms"] >= 0
    assert data["replay"]["available"] is True
    assert len(data["resolution_history"]["fields"]) == len(data["fields"])
    assert all(entry["resolution_id"] for entry in data["resolution_history"]["fields"].values())

    # 2. Fields structure uses TMS camelCase keys
    fields = data["fields"]
    assert "emdAmount" in fields
    # This mock has no page-level document manifest, so the candidate remains
    # reviewable in policy_resolution but cannot be presented as verified.
    assert fields["emdAmount"]["value"] is None
    assert fields["emdAmount"]["confidence"] == "missing"
    assert fields["emdAmount"]["source"] is None
    assert data["policy_resolution"]["emdAmount"]["reason"] == "insufficient_evidence"

    assert "tenderValue" in fields
    assert fields["tenderValue"]["value"] is None
    assert fields["tenderValue"]["confidence"] == "missing"

    assert "pbgPercentage" in fields
    assert fields["pbgPercentage"]["value"] is None
    assert fields["pbgPercentage"]["confidence"] == "not_applicable"

    # Fee and financial criteria not_applicable fields pair with null
    assert fields["processingFeeAmount"]["value"] is None
    assert fields["processingFeeAmount"]["confidence"] == "not_applicable"
    assert fields["processingFeeModes"]["value"] is None
    assert fields["processingFeeModes"]["confidence"] == "not_applicable"

    assert fields["tenderFeeAmount"]["value"] is None
    assert fields["tenderFeeAmount"]["confidence"] == "not_applicable"
    assert fields["tenderFeeModes"]["value"] is None
    assert fields["tenderFeeModes"]["confidence"] == "not_applicable"

    assert fields["avgAnnualTurnoverValue"]["value"] is None
    assert fields["avgAnnualTurnoverValue"]["confidence"] == "not_applicable"

    assert fields["workingCapitalValue"]["value"] is None
    assert fields["workingCapitalValue"]["confidence"] == "not_applicable"

    assert fields["netWorthValue"]["value"] is None
    assert fields["netWorthValue"]["confidence"] == "not_applicable"

    assert fields["solvencyCertificateValue"]["value"] is None
    assert fields["solvencyCertificateValue"]["confidence"] == "not_applicable"

    # 3. Missing fields contains TMS camelCase names of missing fields
    missing = data["missing_fields"]
    assert "tenderValue" in missing
    assert "mafRequired" in missing
    # NOT_APPLICABLE fields should not be considered missing
    assert "pbgPercentage" not in missing
    assert "avgAnnualTurnoverValue" not in missing
    assert "processingFeeAmount" not in missing


def test_extract_endpoint_returns_document_bound_evidence_for_verified_claim():
    digest = "a" * 64
    document_id = f"main:{digest}"
    quote = "EMD Amount: INR 1,00,000"
    mock_infosheet_data = {
        "emd_amount_display": "100000.0",
        "_info_sheet_statuses": {"emd_amount_display": "OK"},
        "_info_sheet_sources": {"emd_amount_display": "regex"},
        "_dual_sources": {
            "emdAmount": {
                "main_tender": {
                    "value": "100000", "raw_value": "100000", "page": 1,
                    "snippet": quote, "confidence": 0.95,
                    "document_id": document_id, "document_hash": digest,
                    "document_role": "main", "source_filename": "tender.pdf",
                },
                "atc": None,
            }
        },
        "_source_documents": [{
            "document_id": document_id, "document_hash": digest,
            "document_role": "main", "source_filename": "tender.pdf",
        }],
        "_source_hashes": {document_id: digest},
        "_source_page_texts": {(document_id, 1): quote},
        "missing_fields": [],
    }

    with patch("app.routers.extract.ingest_parent_tender_pdf", return_value=mock_infosheet_data):
        response = client.post(
            "/extract",
            files={"pdf_file": ("test_tender.pdf", b"%PDF-1.4 mock content", "application/pdf")},
        )

    assert response.status_code == 200
    evidence = response.json()["fields"]["emdAmount"]["evidence"]
    assert evidence["verified"] is True
    assert evidence["document_id"] == document_id
    assert evidence["document_hash"] == digest
    assert evidence["source_filename"] == "tender.pdf"
    assert evidence["page_number"] == 1
    timeline = response.json()["resolution_history"]["fields"]["emdAmount"]["timeline"]
    assert timeline[-1]["accepted"] is True
    assert timeline[-1]["document_id"] == document_id
    assert response.json()["policy_resolution"]["emdAmount"]["resolution_id"] == timeline[-1]["resolution_id"]


def test_extract_endpoint_accepts_and_forwards_atc_and_boq_files():
    """
    Regression guard for the accepted-but-silently-dropped bug: /extract
    previously declared only `pdf_file` + `user_id` as parameters, so the
    atc_files/boq_file multipart fields the NestJS worker sends were never
    bound to anything and vanished -- ingest_parent_tender_pdf() always ran
    with no ATC/BOQ content. This asserts the endpoint actually accepts
    them (HTTP 200, no silent drop) AND forwards non-empty paths into
    ingest_parent_tender_pdf() as explicit_atc_paths / explicit_boq_path.

    (The deeper guarantee -- that the forwarded files' CONTENT actually
    changes the extraction result -- is covered without mocking in
    app/services/test_pdf_parent_ingest_atc.py; this test only proves the
    HTTP/API layer no longer drops the files before they get that far.)
    """
    captured = {}

    def _fake_ingest(**kwargs):
        # Snapshot existence + content HERE, while the endpoint's
        # TemporaryDirectory is still alive -- it's cleaned up as soon as
        # this call returns, before the HTTP response reaches the test.
        atc_paths = kwargs.get("explicit_atc_paths") or []
        boq_path = kwargs.get("explicit_boq_path")
        captured["atc_count"] = len(atc_paths)
        captured["atc_exist"] = [p.exists() for p in atc_paths]
        captured["atc_contents"] = [p.read_bytes() for p in atc_paths]
        captured["boq_present"] = boq_path is not None
        captured["boq_exists"] = boq_path.exists() if boq_path else None
        captured["boq_content"] = boq_path.read_bytes() if boq_path else None
        return {"missing_fields": []}

    with patch("app.routers.extract.ingest_parent_tender_pdf", side_effect=_fake_ingest):
        response = client.post(
            "/extract",
            files=[
                ("pdf_file", ("main_tender.pdf", b"%PDF-1.4 mock main content", "application/pdf")),
                ("atc_files", ("atc_1.pdf", b"%PDF-1.4 mock atc content 1", "application/pdf")),
                ("atc_files", ("atc_2.pdf", b"%PDF-1.4 mock atc content 2", "application/pdf")),
                ("boq_file", ("boq.pdf", b"%PDF-1.4 mock boq content", "application/pdf")),
            ],
        )

    assert response.status_code == 200

    assert captured["atc_count"] == 2
    assert all(captured["atc_exist"])
    assert captured["atc_contents"] == [b"%PDF-1.4 mock atc content 1", b"%PDF-1.4 mock atc content 2"]

    assert captured["boq_present"] is True
    assert captured["boq_exists"] is True
    assert captured["boq_content"] == b"%PDF-1.4 mock boq content"


def test_extract_endpoint_works_without_atc_or_boq_files():
    """ATC/BOQ files must remain optional -- a plain main-PDF-only request
    (no atc_files, no boq_file) still succeeds, with empty/None forwarded."""
    captured_kwargs = {}

    def _fake_ingest(**kwargs):
        captured_kwargs.update(kwargs)
        return {"missing_fields": []}

    with patch("app.routers.extract.ingest_parent_tender_pdf", side_effect=_fake_ingest):
        response = client.post(
            "/extract",
            files={"pdf_file": ("main_tender.pdf", b"%PDF-1.4 mock main content", "application/pdf")},
        )

    assert response.status_code == 200
    assert captured_kwargs.get("explicit_atc_paths") == []
    assert captured_kwargs.get("explicit_boq_path") is None


def test_extract_endpoint_returns_dual_sources_with_conflict():
    """
    Validates that /extract returns the additive 'sources' object per field:
    - contains 'main_tender' with value, page, and snippet
    - contains 'atc' with value, page, and snippet
    - accurately computes 'has_conflict': True when values disagree
    - prevents the conflicted candidate from entering accepted infosheet values.
    """
    mock_infosheet_data = {
        "emd_amount_display": "50000.0",
        "tender_value_display": "1000000.0",
        "_info_sheet_statuses": {
            "emd_amount_display": "OK",
            "tender_value_display": "OK",
        },
        "_info_sheet_sources": {
            "emd_amount_display": "atc",
            "tender_value_display": "main_tender",
        },
        "_dual_sources": {
            "emdAmount": {
                "self_classified_atc": False,
                "has_conflict": True,
                "main_tender": {
                    "value": 100000.0,
                    "raw_value": "Rs. 1,00,000",
                    "page": 3,
                    "snippet": "EMD Amount: Rs. 1,00,000",
                },
                "atc": {
                    "value": 50000.0,
                    "raw_value": "Rs. 50,000",
                    "page": 1,
                    "snippet": "Revised EMD: Rs. 50,000",
                },
            },
            "tenderValue": {
                "self_classified_atc": False,
                "has_conflict": False,
                "main_tender": {
                    "value": 1000000.0,
                    "raw_value": "Rs. 10,00,000",
                    "page": 2,
                    "snippet": "Estimated Tender Value: Rs. 10,00,000",
                },
                "atc": None,
            },
        },
        "_self_classified_atc": False,
        "_has_atc": True,
        "_ambiguous_field_conflicts": {
            "emdAmount": {
                "main_tender": 100000.0,
                "atc": 50000.0,
                "main_tender_page": 3,
                "atc_page": 1,
                "main_tender_snippet": "EMD Amount: Rs. 1,00,000",
                "atc_snippet": "Revised EMD: Rs. 50,000",
            }
        },
        "missing_fields": [],
    }

    with patch("app.routers.extract.ingest_parent_tender_pdf", return_value=mock_infosheet_data):
        response = client.post(
            "/extract",
            files={"pdf_file": ("test_tender.pdf", b"%PDF-1.4 mock content", "application/pdf")},
        )

    assert response.status_code == 200
    data = response.json()

    # Top-level flags
    assert data["self_classified_atc"] is False
    assert data["has_atc"] is True
    assert "ambiguous_field_conflicts" in data
    assert "emdAmount" in data["ambiguous_field_conflicts"]

    fields = data["fields"]

    # A conflict without exact source manifests remains visible for review,
    # and neither field nor evidence is presented as verified.
    assert fields["emdAmount"]["value"] is None
    assert fields["emdAmount"]["confidence"] == "missing"
    assert fields["emdAmount"]["evidence"]["status"] == "conflict"
    assert fields["emdAmount"]["source"] is None
    assert data["policy_resolution"]["emdAmount"]["outcome"] == "manual_review"

    # 2. Additive dual-source block
    emd_sources = fields["emdAmount"]["sources"]
    assert emd_sources["self_classified_atc"] is False
    assert emd_sources["has_conflict"] is True
    assert emd_sources["main_tender"]["value"] == 100000.0
    assert emd_sources["main_tender"]["page"] == 3
    assert "1,00,000" in emd_sources["main_tender"]["snippet"]
    assert emd_sources["atc"]["value"] == 50000.0
    assert emd_sources["atc"]["page"] == 1
    assert "50,000" in emd_sources["atc"]["snippet"]

    # 3. Main-only field has atc: None and has_conflict: False
    tv_sources = fields["tenderValue"]["sources"]
    assert tv_sources["self_classified_atc"] is False
    assert tv_sources["has_conflict"] is False
    assert tv_sources["main_tender"]["value"] == 1000000.0
    assert tv_sources["main_tender"]["page"] == 2
    assert tv_sources["atc"] is None


def test_extract_endpoint_handles_self_classified_atc():
    """
    When a single PDF is self-classified as ATC:
    - top-level self_classified_atc is True
    - field sources.self_classified_atc is True
    - main_tender is None (no fabricated duplicate data)
    - atc contains the extracted value
    - has_conflict is False
    """
    mock_infosheet_data = {
        "emd_amount_display": "75000.0",
        "_info_sheet_statuses": {
            "emd_amount_display": "OK",
        },
        "_info_sheet_sources": {
            "emd_amount_display": "atc",
        },
        "_dual_sources": {
            "emdAmount": {
                "self_classified_atc": True,
                "has_conflict": False,
                "main_tender": None,
                "atc": {
                    "value": 75000.0,
                    "raw_value": "Rs. 75,000",
                    "page": 1,
                    "snippet": "EMD: Rs. 75,000",
                },
            },
        },
        "_self_classified_atc": True,
        "_has_atc": True,
        "_ambiguous_field_conflicts": {},
        "missing_fields": [],
    }

    with patch("app.routers.extract.ingest_parent_tender_pdf", return_value=mock_infosheet_data):
        response = client.post(
            "/extract",
            files={"pdf_file": ("Buyer_ATC_Document.pdf", b"%PDF-1.4 mock content", "application/pdf")},
        )

    assert response.status_code == 200
    data = response.json()

    assert data["self_classified_atc"] is True

    emd_sources = data["fields"]["emdAmount"]["sources"]
    assert emd_sources["self_classified_atc"] is True
    assert emd_sources["main_tender"] is None
    assert emd_sources["atc"]["value"] == 75000.0
    assert emd_sources["atc"]["page"] == 1
    assert emd_sources["has_conflict"] is False


def test_commercial_evaluation_unmapped_option_b():
    mock_infosheet_data = {
        "commercial_evaluation_display": "Group wise evaluation",
        "_info_sheet_statuses": {
            "commercial_evaluation_display": "extracted",
        },
        "_info_sheet_sources": {
            "commercial_evaluation_display": "main",
        },
        "_dual_sources": {
            "Commercial Evaluation Type": {
                "self_classified_atc": False,
                "has_conflict": False,
                "main_tender": {
                    "value": "Group Wise Evaluation Method )",
                    "raw_value": "Group Wise Evaluation Method )",
                    "page": 7,
                    "snippet": "Evaluation Method ( Group Wise Evaluation Method )",
                    "confidence": 0.95,
                    "status": "extracted",
                },
                "atc": None,
            },
        },
        "_self_classified_atc": False,
        "_has_atc": False,
        "_ambiguous_field_conflicts": {},
        "missing_fields": [],
    }

    with patch("app.routers.extract.ingest_parent_tender_pdf", return_value=mock_infosheet_data):
        response = client.post(
            "/extract",
            files={"pdf_file": ("test_tender.pdf", b"%PDF-1.4 mock content", "application/pdf")},
        )

    assert response.status_code == 200
    data = response.json()
    field = data["fields"]["commercialEvaluation"]

    # Option B requirements:
    # 1. value: null
    assert field["value"] is None
    # 2. confidence: "missing"
    assert field["confidence"] == "missing"
    # 3. UNMAPPED_VALUE flag with rawValue "Group wise evaluation"
    assert "flags" in field
    assert len(field["flags"]) == 1
    flag = field["flags"][0]
    assert flag["code"] == "UNMAPPED_VALUE"
    assert flag["rawValue"] == "Group wise evaluation"
    assert "Group wise evaluation" in flag["message"]
    # 4. Sources: page and snippet come ONLY from pipeline's own located record
    sources = field["sources"]
    assert sources["located"] is True
    assert sources["unlocated"] is None
    assert sources["main_tender"]["page"] == 7
    assert sources["main_tender"]["snippet"] == "Evaluation Method ( Group Wise Evaluation Method )"

