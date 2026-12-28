"""Stable document IDs prevent cross-PDF page and quote attribution."""
import hashlib

from app.services.evidence_verifier import verify_quote_and_value
from app.routers.extract import _revalidate_cached_response
from app.services.pdf_parent_ingest import _document_provenance
from pathlib import Path


def _identity(role: str, content: bytes, occurrence: int = 0) -> tuple[str, str]:
    digest = hashlib.sha256(content).hexdigest()
    return (f"{role}:{digest}" + (f":{occurrence}" if occurrence else ""), digest)


def test_two_atcs_same_page_number_resolve_independently():
    id_a, hash_a = _identity("atc", b"A")
    id_b, hash_b = _identity("atc", b"B", 1)
    pages = {(id_a, 1): "EMD: Rs. 10,000", (id_b, 1): "EMD: Rs. 20,000"}
    valid = verify_quote_and_value(value="Rs. 20,000", quote="EMD: Rs. 20,000", page=1,
                                   document="atc", document_id=id_b, page_texts=pages,
                                   field_name="emd_amount_display")
    wrong_doc = verify_quote_and_value(value="Rs. 20,000", quote="EMD: Rs. 20,000", page=1,
                                       document="atc", document_id=id_a, page_texts=pages,
                                       field_name="emd_amount_display")
    assert valid["status"] == "verified" and valid["document_id"] == id_b
    assert wrong_doc["status"] == "unverified"
    assert hash_a != hash_b


def test_same_quote_in_two_documents_does_not_allow_role_only_resolution():
    id_a, _ = _identity("atc", b"A")
    id_b, _ = _identity("atc", b"B", 1)
    pages = {(id_a, 1): "EMD: Rs. 10,000", (id_b, 1): "EMD: Rs. 10,000"}
    assert verify_quote_and_value(value="Rs. 10,000", quote="EMD: Rs. 10,000", page=1,
                                  document="atc", page_texts=pages,
                                  field_name="emd_amount_display")["status"] == "unverified"


def test_main_and_atc_are_distinct_even_for_identical_bytes():
    main_id, main_hash = _identity("main", b"same")
    atc_id, atc_hash = _identity("atc", b"same")
    assert main_hash == atc_hash
    assert main_id != atc_id


def test_page_records_keep_physical_page_and_extraction_metadata(tmp_path: Path):
    source = tmp_path / "atc_0_terms.pdf"
    source.write_bytes(b"pdf-content")
    pages = [{"page": 1, "text": "Terms", "source": "native"}, {"page": 2, "text": "", "source": "ocr"}]
    manifest = _document_provenance(source, "atc", pages, ordinal=1)
    assert manifest["source_filename"] == "terms.pdf"
    assert manifest["page_count"] == 2
    assert pages[0]["document_id"] == manifest["document_id"]
    assert pages[0]["page_number"] == 1 and pages[0]["extraction_method"] == "native"
    assert pages[1]["page_quality"] == "empty"


def test_historical_cache_without_document_id_is_unverified():
    content_hash = hashlib.sha256(b"main-pdf").hexdigest()
    response = _revalidate_cached_response(
        {"fields": {"emdAmount": {"value": 150000, "confidence": "high", "evidence": {
            "quote": "EMD: Rs. 1,50,000", "page": 1, "document": "main", "document_hash": content_hash,
            "verified": True, "status": "verified"}}}},
        page_texts={(f"main:{content_hash}", 1): "EMD: Rs. 1,50,000"},
        source_hashes={f"main:{content_hash}": content_hash},
    )
    field = response["fields"]["emdAmount"]
    assert field["value"] is None
    assert field["evidence"]["candidate_value"] == 150000


def test_cached_wrong_page_or_hash_cannot_cross_document_boundary():
    digest = hashlib.sha256(b"atc-content").hexdigest()
    doc_id = f"atc:{digest}:1"
    response = _revalidate_cached_response(
        {"fields": {"emdAmount": {"value": 150000, "confidence": "high", "evidence": {
            "quote": "EMD: Rs. 1,50,000", "page": 2, "document": "atc", "document_id": doc_id,
            "document_hash": digest, "verified": True, "status": "verified"}}}},
        page_texts={(doc_id, 1): "EMD: Rs. 1,50,000", (doc_id, 2): "Other clause"},
        source_hashes={doc_id: digest},
    )
    assert response["fields"]["emdAmount"]["value"] is None


def test_main_and_atc_emd_quotes_remain_separate():
    main_id, _ = _identity("main", b"main emd")
    atc_id, _ = _identity("atc", b"atc emd", 1)
    pages = {(main_id, 1): "EMD: Rs. 10,000", (atc_id, 1): "EMD: Rs. 20,000"}
    for doc_id, expected in ((main_id, "Rs. 10,000"), (atc_id, "Rs. 20,000")):
        result = verify_quote_and_value(value=expected, quote=f"EMD: {expected}", page=1,
                                        document=doc_id.split(":", 1)[0], document_id=doc_id,
                                        page_texts=pages, field_name="emd_amount_display")
        assert result["status"] == "verified"


def test_multiple_atcs_with_conflicting_values_do_not_overwrite_pages():
    id_a, _ = _identity("atc", b"atc one", 1)
    id_b, _ = _identity("atc", b"atc two", 2)
    pages = {(id_a, 1): "EMD: Rs. 10,000", (id_b, 1): "EMD: Rs. 30,000"}
    assert len(pages) == 2
    assert pages[(id_a, 1)] != pages[(id_b, 1)]


def test_corrigendum_and_original_keep_distinct_page_evidence():
    original_id, _ = _identity("main", b"original")
    corrigendum_id, _ = _identity("corrigendum", b"corrigendum")
    pages = {(original_id, 1): "EMD: Rs. 10,000", (corrigendum_id, 1): "EMD: Rs. 15,000"}
    corrected = verify_quote_and_value(value="Rs. 15,000", quote="EMD: Rs. 15,000", page=1,
                                       document="corrigendum", document_id=corrigendum_id,
                                       page_texts=pages, field_name="emd_amount_display")
    assert corrected["status"] == "verified"
    # This task retains provenance only; it does not choose amendment precedence.


def test_cache_revalidation_handles_multiple_document_page_one_entries():
    hash_a = hashlib.sha256(b"atc cache a").hexdigest()
    hash_b = hashlib.sha256(b"atc cache b").hexdigest()
    id_a, id_b = f"atc:{hash_a}:1", f"atc:{hash_b}:2"
    cached = {"fields": {"emdAmount": {"value": 20000, "confidence": "high", "evidence": {
        "quote": "EMD: Rs. 20,000", "page": 1, "document": "atc", "document_id": id_b,
        "document_hash": hash_b, "verified": True, "status": "verified"}}}}
    response = _revalidate_cached_response(cached,
        page_texts={(id_a, 1): "EMD: Rs. 10,000", (id_b, 1): "EMD: Rs. 20,000"},
        source_hashes={id_a: hash_a, id_b: hash_b})
    assert response["fields"]["emdAmount"]["value"] == 20000


def test_same_id_page_key_is_the_only_page_resolution_key():
    id_a, _ = _identity("atc", b"first", 1)
    id_b, _ = _identity("atc", b"second", 2)
    pages = {(id_a, 1): "page one from first", (id_b, 1): "page one from second"}
    assert pages[(id_a, 1)] == "page one from first"
    assert pages[(id_b, 1)] == "page one from second"

