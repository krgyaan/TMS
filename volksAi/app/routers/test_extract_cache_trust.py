"""Regression tests for the response cache evidence boundary."""
import hashlib
from fastapi.testclient import TestClient

from app.main import app
from app.routers.extract import (
    EXTRACTION_SCHEMA_VERSION,
    EXTRACTION_VERSION,
    _revalidate_cached_response,
)
from app.services.llm_efficiency import compute_extraction_cache_key

client = TestClient(app)


def _cached(value=150000, quote="EMD: Rs. 1,50,000", *, with_evidence=True):
    doc_hash = hashlib.sha256(b"main-pdf").hexdigest()
    doc_id = f"main:{doc_hash}"
    evidence = ({
        "value": value,
        "quote": quote,
        "page": 2,
        "document": "main",
        "document_hash": doc_hash,
        "document_id": doc_id,
        "verified": True,
        "status": "verified",
    } if with_evidence else None)
    field = {"value": value, "confidence": "high", "evidence": evidence}
    return {"extraction_version": EXTRACTION_VERSION, "fields": {"emdAmount": field}, "missing_fields": []}


def test_old_cache_version_gets_a_distinct_key():
    common = dict(content=b"main-pdf", active_flags={}, role_models={})
    old = compute_extraction_cache_key(**common, schema_version="1", extraction_version="1.1.0")
    current = compute_extraction_cache_key(**common, schema_version=EXTRACTION_SCHEMA_VERSION, extraction_version=EXTRACTION_VERSION)
    assert old != current
    assert EXTRACTION_VERSION == "1.4.0"
    assert EXTRACTION_SCHEMA_VERSION == "3"


def test_current_version_cache_hit_with_valid_evidence_stays_accepted():
    response = _revalidate_cached_response(
        _cached(),
        page_texts={(f"main:{hashlib.sha256(b'main-pdf').hexdigest()}", 2): "EMD: Rs. 1,50,000"},
        source_hashes={f"main:{hashlib.sha256(b'main-pdf').hexdigest()}": hashlib.sha256(b"main-pdf").hexdigest()},
    )
    assert response["fields"]["emdAmount"]["value"] == 150000
    assert response["fields"]["emdAmount"]["evidence"]["status"] == "verified"
    assert response["extraction_version"] == EXTRACTION_VERSION


def test_cache_hit_with_invalid_evidence_is_nulled_and_preserved():
    response = _revalidate_cached_response(
        _cached(160000, "EMD: Rs. 1,60,000"),
        page_texts={(f"main:{hashlib.sha256(b'main-pdf').hexdigest()}", 2): "EMD: Rs. 1,50,000"},
        source_hashes={f"main:{hashlib.sha256(b'main-pdf').hexdigest()}": hashlib.sha256(b"main-pdf").hexdigest()},
    )
    field = response["fields"]["emdAmount"]
    assert field["value"] is None
    assert field["evidence"]["candidate_value"] == 160000
    assert field["evidence"]["verified"] is False


def test_cache_entry_without_evidence_is_unverified_not_accepted():
    response = _revalidate_cached_response(
        _cached(with_evidence=False),
        page_texts={("main", 2): "EMD: Rs. 1,50,000"},
        source_hashes={"main": hashlib.sha256(b"main-pdf").hexdigest()},
    )
    field = response["fields"]["emdAmount"]
    assert field["value"] is None
    assert field["evidence"]["status"] == "unverified"
    assert field["evidence"]["candidate_value"] == 150000


def test_cache_hit_with_wrong_document_hash_is_unverified():
    cached = _cached()
    cached["fields"]["emdAmount"]["evidence"]["document_hash"] = "old-document-hash"
    response = _revalidate_cached_response(
        cached,
        page_texts={("main", 2): "EMD: Rs. 1,50,000"},
        source_hashes={"main": hashlib.sha256(b"main-pdf").hexdigest()},
    )
    assert response["fields"]["emdAmount"]["value"] is None
    assert response["fields"]["emdAmount"]["evidence"]["reason"] == "document_hash_mismatch"


def _post_cached(monkeypatch, cached, page_text):
    from app.services import llm_efficiency

    cache = llm_efficiency.ExtractionCache()
    cache.set("test-current-key", cached)
    monkeypatch.setenv("LLM_EXTRACTION_CACHE_ENABLED", "true")
    monkeypatch.setattr(llm_efficiency, "compute_extraction_cache_key", lambda *args, **kwargs: "test-current-key")
    monkeypatch.setattr(llm_efficiency, "get_default_extraction_cache", lambda: cache)
    monkeypatch.setattr("app.services.pdf_text_extractor.extract_pdf_text_hybrid", lambda *args, **kwargs: [{"page": 2, "text": page_text}])
    monkeypatch.setattr("app.routers.extract.ingest_parent_tender_pdf", lambda **kwargs: (_ for _ in ()).throw(AssertionError("cache hit should not extract again")))
    return client.post("/extract", files={"pdf_file": ("cache.pdf", b"cache-upload", "application/pdf")})


def test_route_cache_hit_revalidates_valid_evidence(monkeypatch):
    cached = _cached()
    cache_hash = hashlib.sha256(b"cache-upload").hexdigest()
    cached["fields"]["emdAmount"]["evidence"].update(document_hash=cache_hash, document_id=f"main:{cache_hash}")
    response = _post_cached(monkeypatch, cached, "EMD: Rs. 1,50,000")
    assert response.status_code == 200
    body = response.json()
    assert body["fields"]["emdAmount"]["value"] == 150000
    assert body["llm_diagnostics"]["cache_hit"] is True


def test_route_cache_hit_nuls_invalid_evidence(monkeypatch):
    cached = _cached()
    cache_hash = hashlib.sha256(b"cache-upload").hexdigest()
    cached["fields"]["emdAmount"]["evidence"].update(document_hash=cache_hash, document_id=f"main:{cache_hash}")
    response = _post_cached(monkeypatch, cached, "EMD: Rs. 1,60,000")
    assert response.status_code == 200
    field = response.json()["fields"]["emdAmount"]
    assert field["value"] is None
    assert field["evidence"]["candidate_value"] == 150000
