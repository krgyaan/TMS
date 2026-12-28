import hashlib
import json

import pytest

from app.services.claim_resolution import (
    Claim,
    ConfidenceAssessment,
    FieldPolicyEngine,
    JsonPolicyProvider,
    Relationship,
    build_relationships,
    detect_amendment_intent,
    verify_candidate_claim,
)
from app.services.pdf_parent_ingest import _bind_snapshot_provenance, _tag_document_pages


def _claim(field, value, doc, role="main", confidence=0.9):
    digest = hashlib.sha256(doc.encode()).hexdigest()
    return Claim(
        claim_id=f"{doc}-{field}", field_name=field, extracted_value=value,
        normalized_value=value, document_id=f"{role}:{digest}", document_hash=digest,
        page_number=1, evidence_id=f"evidence-{doc}", evidence_quote=f"{field}: {value}",
        confidence=confidence, document_role=role,
    )


def _relationship(source, target, action="REPLACE"):
    return Relationship(
        relationship_id=f"r-{source.claim_id}-{target.claim_id}",
        source_claim_id=source.claim_id, target_claim_id=target.claim_id,
        action=action, verified=True, evidence_id="relationship-evidence",
        document_id=target.document_id, document_hash=target.document_hash,
        page_number=1, evidence_quote="EMD amount is replaced by the following value",
        reason="explicit_field_scoped_amendment_language",
    )


def test_amendment_intent_detects_actions_and_unknown_conservatively():
    cases = {
        "Clause 4 EMD is replaced by the following": "REPLACE",
        "Clause 4 is deleted": "DELETE",
        "Insert the following EMD requirement": "ADD",
        "The EMD amount is modified as follows": "MODIFY",
        "For clarity, EMD applies to all bidders": "CLARIFY",
        "EMD is Rs 10,000": "UNKNOWN",
    }
    for text, expected in cases.items():
        assert detect_amendment_intent(text)["action"] == expected


def test_single_verified_claim_is_accepted_with_policy_tree():
    claim = _claim("emd_amount_display", 10000, "original")
    decision = FieldPolicyEngine().evaluate(claim.field_name, [claim], [], ConfidenceAssessment(0.9))
    assert decision.outcome == "auto_accept"
    assert decision.accepted_claim_id == claim.claim_id
    assert decision.reason == "single_verified_claim"
    assert decision.rule_tree.children[0].code == "verified_claims_required"


def test_conflicting_claims_without_relationship_remain_conflict():
    old = _claim("emd_amount_display", 10000, "original")
    new = _claim("emd_amount_display", 15000, "amendment", "corrigendum")
    decision = FieldPolicyEngine().evaluate(old.field_name, [old, new], [], ConfidenceAssessment(0.9))
    assert decision.outcome == "conflict"
    assert decision.accepted_claim_id is None
    assert decision.reason == "insufficient_relationship"
    assert set(decision.claim_ids) == {old.claim_id, new.claim_id}


def test_explicit_verified_replacement_selects_unique_terminal_claim():
    old = _claim("emd_amount_display", 10000, "original")
    new = _claim("emd_amount_display", 15000, "amendment", "corrigendum")
    relation = _relationship(old, new)
    decision = FieldPolicyEngine().evaluate(old.field_name, [old, new], [relation], ConfidenceAssessment(0.9))
    assert decision.outcome == "auto_accept"
    assert decision.accepted_claim_id == new.claim_id
    assert decision.reason == "explicit_clause_replacement"


def test_relationship_builder_requires_matching_explicit_clause_reference():
    old = Claim(**{**vars(_claim("emd_amount_display", 10000, "original")), "clause_reference": "4"})
    new = Claim(**{**vars(_claim("emd_amount_display", 15000, "corrigendum", "corrigendum")), "clause_reference": "4"})
    text = "Corrigendum No. 2: Clause 4 EMD Amount is replaced with INR 15,000."
    relationships = build_relationships([old, new], {(new.document_id, 1): text})
    assert len(relationships) == 1
    assert relationships[0].source_claim_id == old.claim_id
    assert relationships[0].target_claim_id == new.claim_id
    assert relationships[0].action == "REPLACE"

    unrelated = Claim(**{**vars(new), "clause_reference": "5"})
    assert build_relationships([old, unrelated], {(unrelated.document_id, 1): text}) == []


def test_low_confidence_routes_to_manual_review():
    claim = _claim("emd_amount_display", 10000, "original", confidence=0.3)
    decision = FieldPolicyEngine().evaluate(claim.field_name, [claim], [], ConfidenceAssessment(0.3))
    assert decision.outcome == "manual_review"
    assert decision.reason == "confidence_below_threshold"


def test_manual_review_category_denies_automatic_replacement():
    old = _claim("custom_eligibility_criteria_display", "three years", "original")
    new = _claim("custom_eligibility_criteria_display", "five years", "amendment", "corrigendum")
    decision = FieldPolicyEngine().evaluate(old.field_name, [old, new], [_relationship(old, new)], ConfidenceAssessment(0.9))
    assert decision.outcome == "manual_review"
    assert decision.reason == "policy_denied"


def test_manual_review_always_category_cannot_accept_a_single_or_concordant_claim():
    claim = _claim("installation_inclusive_display", "included", "original")
    single = FieldPolicyEngine().evaluate(claim.field_name, [claim], [], ConfidenceAssessment(0.9))
    assert single.outcome == "manual_review"
    assert single.reason == "manual_review_required"


def test_identity_field_cannot_be_automatically_replaced():
    old = _claim("tender_id_display", "NIT-1", "original")
    new = _claim("tender_id_display", "NIT-2", "amendment", "corrigendum")
    decision = FieldPolicyEngine().evaluate(old.field_name, [old, new], [_relationship(old, new)], ConfidenceAssessment(0.9))
    assert decision.outcome == "manual_review"
    assert decision.reason == "immutable_field"


def test_unknown_field_fails_closed():
    claim = _claim("future_field_display", "some value", "original")
    decision = FieldPolicyEngine().evaluate(claim.field_name, [claim], [], ConfidenceAssessment(0.9))
    assert decision.outcome == "manual_review"
    assert decision.reason == "unknown_field"


def test_addition_and_clarification_do_not_replace_scalar_claims():
    old = _claim("emd_amount_display", 10000, "original")
    new = _claim("emd_amount_display", 15000, "amendment", "addendum")
    for action in ("ADD", "CLARIFY"):
        decision = FieldPolicyEngine().evaluate(old.field_name, [old, new], [_relationship(old, new, action)], ConfidenceAssessment(0.9))
        assert decision.outcome == "manual_review"


def test_policy_configuration_rejects_unapproved_relaxation(tmp_path):
    policy = {
        "policy_version": "test", "global": {"auto_resolution": "allow", "minimum_confidence": 0.5},
        "categories": {"C": {"auto_resolution": "deny_replacement"}},
        "fields": {"custom_eligibility_criteria_display": {"category": "C", "auto_resolution": "allow"}},
    }
    path = tmp_path / "policy.json"
    path.write_text(json.dumps(policy), encoding="utf-8")
    with pytest.raises(ValueError, match="requires author"):
        JsonPolicyProvider(path)


def test_approved_field_policy_override_is_versioned_and_explainable(tmp_path):
    policy = {
        "policy_version": "test-2", "global": {"auto_resolution": "allow", "minimum_confidence": 0.5},
        "categories": {"C": {"auto_resolution": "deny_replacement"}},
        "fields": {"custom_eligibility_criteria_display": {
            "category": "C", "auto_resolution": "allow",
            "approved_override": {"author": "reviewer", "reason": "approved test case", "override_of": "test-1"},
        }},
    }
    path = tmp_path / "policy.json"
    path.write_text(json.dumps(policy), encoding="utf-8")
    provider = JsonPolicyProvider(path)
    old = _claim("custom_eligibility_criteria_display", "three years", "original")
    new = _claim("custom_eligibility_criteria_display", "five years", "amendment", "corrigendum")
    decision = FieldPolicyEngine(provider).evaluate(old.field_name, [old, new], [_relationship(old, new)], ConfidenceAssessment(0.9))
    assert decision.outcome == "auto_accept"
    assert decision.policy_version == "test-2"
    assert decision.policy_hash
    assert decision.rule_tree.code == "explicit_clause_replacement"


def test_delete_has_explicit_policy_reason():
    old = _claim("emd_amount_display", 10000, "original")
    deletion = _claim("emd_amount_display", None, "corrigendum", "corrigendum")
    relation = _relationship(old, deletion, "DELETE")
    decision = FieldPolicyEngine().evaluate(old.field_name, [old, deletion], [relation], ConfidenceAssessment(0.9))
    assert decision.reason == "explicit_clause_deletion"


def test_claim_verification_binds_to_the_identified_atc_document_and_hash():
    text = "EMD Amount: INR 1,00,000"
    digest = hashlib.sha256(b"atc-one").hexdigest()
    documents = [{"document_id": "atc:one", "document_hash": digest, "document_role": "atc"}]
    candidate = {
        "value": "100000", "raw_value": "100000", "page": 1,
        "quote": text, "document_role": "atc", "document_id": "atc:one",
        "document_hash": digest, "confidence": 0.95,
    }
    claim = verify_candidate_claim("emd_amount_display", candidate, documents, {("atc:one", 1): text})
    assert claim is not None
    assert claim.document_id == "atc:one"
    assert claim.document_hash == digest


def test_claim_verification_rejects_same_quote_in_multiple_atcs_without_identity():
    text = "EMD Amount: INR 1,00,000"
    documents = [
        {"document_id": "atc:one", "document_hash": hashlib.sha256(b"1").hexdigest(), "document_role": "atc"},
        {"document_id": "atc:two", "document_hash": hashlib.sha256(b"2").hexdigest(), "document_role": "atc"},
    ]
    candidate = {"value": "100000", "raw_value": "100000", "page": 1, "quote": text, "document_role": "atc"}
    pages = {("atc:one", 1): text, ("atc:two", 1): text}
    assert verify_candidate_claim("emd_amount_display", candidate, documents, pages) is None


def test_claim_verification_rejects_wrong_document_id_or_hash():
    text = "EMD Amount: INR 1,00,000"
    digest = hashlib.sha256(b"right").hexdigest()
    documents = [{"document_id": "atc:right", "document_hash": digest, "document_role": "atc"}]
    pages = {("atc:right", 1): text}
    base = {"value": "100000", "raw_value": "100000", "page": 1, "quote": text, "document_role": "atc"}
    assert verify_candidate_claim("emd_amount_display", {**base, "document_id": "atc:wrong", "document_hash": digest}, documents, pages) is None
    assert verify_candidate_claim("emd_amount_display", {**base, "document_id": "atc:right", "document_hash": "0" * 64}, documents, pages) is None


def test_pdf_page_identity_is_stable_and_snapshot_binding_is_exact(tmp_path):
    source = tmp_path / "corrigendum.pdf"
    source.write_bytes(b"sample pdf bytes")
    page = {"page": 1, "text": "EMD Amount revised to INR 15,000", "source": "native_text"}
    manifest = _tag_document_pages(source, "corrigendum", [page])
    digest = hashlib.sha256(source.read_bytes()).hexdigest()
    assert manifest["document_id"] == f"corrigendum:{digest}"
    assert page["document_hash"] == digest
    assert page["page_number"] == 1
    assert page["source_filename"] == "corrigendum.pdf"
    assert page["extraction_method"] == "native_text"

    snapshot = {"emd": {"page": 1, "snippet": "EMD Amount revised to INR 15,000"}}
    _bind_snapshot_provenance(snapshot, [page])
    assert snapshot["emd"]["document_id"] == manifest["document_id"]

    other_page = {**page, "document_id": "atc:other", "document_hash": "b" * 64, "document_role": "atc"}
    ambiguous = {"emd": {"page": 1, "snippet": "EMD Amount revised to INR 15,000"}}
    _bind_snapshot_provenance(ambiguous, [page, other_page])
    assert "document_id" not in ambiguous["emd"]
