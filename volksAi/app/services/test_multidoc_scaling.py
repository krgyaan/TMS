"""
Tests for multi-document bounded scaling, per-document time budgets,
per-document status tracking, and never presenting partial results as complete.
"""
import time
from pathlib import Path
from unittest.mock import patch

from app.routers.extract import _build_extract_response_from_infosheet, classify_extraction_outcome


def test_partial_result_never_reports_full_success():
    infosheet = {
        "emd_amount_display": "56000",
        "_info_sheet_statuses": {"emd_amount_display": "auto_filled"},
        "_info_sheet_sources": {"emd_amount_display": "main_tender"},
        "_dual_sources": {},
        "_llm_status": "ok",
        "_failed_categories": [],
        "_last_error": None,
        "_llm_usage": {"stages": {"missing_field_fallback": {"calls_count": 2}}},
        "_partial": True,
        "_skipped_stages": ["document:boq:BOQ5.pdf"],
        "_document_statuses": [
            {"filename": "main.pdf", "role": "main", "status": "done", "pages": 10, "elapsed_ms": 200.0, "reason": None},
            {"filename": "BOQ5.pdf", "role": "boq", "status": "failed", "pages": 0, "elapsed_ms": 180000.0, "reason": "doc_timeout_after_180s"},
        ],
    }
    resp = _build_extract_response_from_infosheet(infosheet, has_atc_default=False, start_time=time.time(), request_id="job_1")
    assert resp["partial"] is True
    assert resp["skipped_stages"] == ["document:boq:BOQ5.pdf"]
    assert len(resp["documents"]) == 2
    assert resp["documents"][1]["status"] == "failed"
    assert resp["documents"][1]["reason"] == "doc_timeout_after_180s"
    assert resp["extraction_outcome"] == "PARTIAL_SUCCESS"


def test_ingest_records_failed_boq_and_marks_partial(tmp_path, monkeypatch):
    monkeypatch.setenv("LLM_FALLBACK_ENABLED", "false")
    monkeypatch.setenv("VOLKSAI_MAX_DOC_WORKERS", "2")
    monkeypatch.setenv("VOLKSAI_DOC_TIMEOUT_SEC", "10")

    main_pdf = tmp_path / "main.pdf"
    boq_pdf = tmp_path / "boq.pdf"
    main_pdf.write_bytes(b"%PDF-1.4 main")
    boq_pdf.write_bytes(b"%PDF-1.4 boq")

    def fake_extract(pdf_path, *_args, **_kwargs):
        if Path(pdf_path).name == "boq.pdf":
            raise RuntimeError("corrupt xref table")
        return [{"page": 1, "text": "Bid Details EMD Amount 50000"}]

    from app.services import pdf_parent_ingest as ppi

    with patch.object(ppi, "extract_pdf_text_hybrid", side_effect=fake_extract), \
         patch.object(ppi, "extract_links_and_mentions", return_value=([], [])), \
         patch.object(ppi, "extract_tender_fields", return_value=[{"id": "s1", "title": "Summary", "fields": []}]):
        out = ppi.ingest_parent_tender_pdf(
            job_id="test_doc_fail",
            pdf_path=main_pdf,
            original_filename="main.pdf",
            explicit_boq_path=boq_pdf,
        )

    assert out.get("_partial") is True
    assert "document:boq:boq.pdf" in out.get("_skipped_stages", [])
    statuses = {d["filename"]: d for d in out.get("_document_statuses", [])}
    assert statuses["main.pdf"]["status"] == "done"
    assert statuses["boq.pdf"]["status"] == "failed"
    assert "corrupt xref table" in (statuses["boq.pdf"]["reason"] or "")


def test_ingest_respects_max_doc_workers_clamp_and_completes_all(tmp_path, monkeypatch):
    monkeypatch.setenv("LLM_FALLBACK_ENABLED", "false")
    monkeypatch.setenv("VOLKSAI_MAX_DOC_WORKERS", "1")
    monkeypatch.setenv("VOLKSAI_DOC_TIMEOUT_SEC", "10")

    main_pdf = tmp_path / "main.pdf"
    boq_pdf = tmp_path / "boq.pdf"
    sup_pdf = tmp_path / "spec.pdf"
    for p in (main_pdf, boq_pdf, sup_pdf):
        p.write_bytes(b"%PDF-1.4 ok")

    def fake_extract(_pdf_path, *_args, **_kwargs):
        return [{"page": 1, "text": "Sample tender content"}]

    from app.services import pdf_parent_ingest as ppi

    with patch.object(ppi, "extract_pdf_text_hybrid", side_effect=fake_extract), \
         patch.object(ppi, "extract_links_and_mentions", return_value=([], [])), \
         patch.object(ppi, "extract_tender_fields", return_value=[{"id": "s1", "title": "Summary", "fields": []}]):
        out = ppi.ingest_parent_tender_pdf(
            job_id="test_doc_ok",
            pdf_path=main_pdf,
            original_filename="main.pdf",
            explicit_boq_path=boq_pdf,
            explicit_supporting_paths=[sup_pdf],
        )

    assert not out.get("_partial")
    statuses = out.get("_document_statuses", [])
    assert len(statuses) == 3
    assert all(d["status"] == "done" for d in statuses)
