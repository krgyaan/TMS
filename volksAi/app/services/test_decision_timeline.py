import copy
import hashlib
import json
import time
from datetime import datetime, timezone
from unittest.mock import patch
from uuid import UUID

from app.services.claim_resolution import (
    Claim,
    ConfidenceAssessment,
    FieldPolicyEngine,
    JsonPolicyProvider,
    Relationship,
)
from app.services.decision_timeline import (
    attach_replay_result,
    build_resolution_history,
    replay_resolution_history,
    resolution_id_for,
)


def _claim(field_name: str, value: int, doc: str, clause: str = "4", role: str = "main") -> Claim:
    digest = hashlib.sha256(doc.encode()).hexdigest()
    return Claim(
        claim_id=f"claim-{doc}-{value}", field_name=field_name,
        extracted_value=value, normalized_value=value,
        document_id=f"{role}:{digest}", document_hash=digest,
        page_number=1, evidence_id=f"evidence-{doc}", evidence_quote=f"Clause {clause}: EMD Amount {value}",
        confidence=0.95, document_role=role, source_filename=f"{doc}.pdf",
        clause_reference=clause,
    )


def _relationship(source: Claim, target: Claim, action: str = "REPLACE") -> Relationship:
    return Relationship(
        relationship_id=f"relationship-{source.claim_id}-{target.claim_id}",
        source_claim_id=source.claim_id, target_claim_id=target.claim_id,
        action=action, verified=True, evidence_id=f"relation-evidence-{target.claim_id}",
        document_id=target.document_id, document_hash=target.document_hash,
        page_number=target.page_number,
        evidence_quote=f"Clause {target.clause_reference} EMD Amount is replaced",
        reason="explicit_field_scoped_amendment_language",
    )


def _policy_record(claims, relationships, provider=None):
    engine = FieldPolicyEngine(provider)
    decision = engine.evaluate(
        claims[0].field_name, claims, relationships,
        ConfidenceAssessment(min((claim.confidence for claim in claims), default=0.0), reason="test_source_confidence"),
    ).to_dict()
    return {**decision, "claims": [vars(claim) for claim in claims], "relationships": [vars(rel) for rel in relationships]}


def _history(claims, relationships, provider=None):
    provider = provider or JsonPolicyProvider()
    record = _policy_record(claims, relationships, provider)
    accepted = next((claim for claim in claims if claim.claim_id == record["accepted_claim_id"]), None)
    field_value = {
        "value": accepted.normalized_value if accepted else None,
        "confidence": "high" if accepted else "missing",
        "evidence": {
            "verified": bool(accepted), "status": "verified" if accepted else "unverified",
            "value": accepted.normalized_value if accepted else None,
            "quote": accepted.evidence_quote if accepted else None,
        },
    }
    return build_resolution_history(
        "extract-test-1", {claims[0].field_name: field_value},
        {claims[0].field_name: record}, provider.snapshot(),
        recorded_at="2026-01-01T00:00:00+00:00",
    )


def test_resolution_id_is_uuid_and_stable_within_extraction():
    first = resolution_id_for("extract-1", "emd_amount_display")
    assert UUID(first).version == 5
    assert first == resolution_id_for("extract-1", "emd_amount_display")
    assert first != resolution_id_for("extract-2", "emd_amount_display")


def test_timeline_has_claim_and_final_events_in_chronological_order():
    old = _claim("emd_amount_display", 10000, "original")
    new = _claim("emd_amount_display", 15000, "corrigendum", role="corrigendum")
    history = _history([old, new], [_relationship(old, new)])
    field = history["fields"]["emd_amount_display"]
    assert field["resolution_id"] == resolution_id_for("extract-test-1", "emd_amount_display")
    assert [entry["claim_id"] for entry in field["timeline"][:2]] == [old.claim_id, new.claim_id]
    assert field["timeline"][1]["accepted"] is True
    stamps = [datetime.fromisoformat(entry["decision_timestamp"]) for entry in field["timeline"]]
    assert stamps == sorted(stamps)
    assert field["timeline"][-1]["event"] == "final_decision"


def test_resolution_history_retains_all_corrigendum_and_addendum_claims():
    original = _claim("emd_amount_display", 10000, "original")
    corrigendum = _claim("emd_amount_display", 12000, "corrigendum-1", role="corrigendum")
    corrigendum_2 = _claim("emd_amount_display", 13500, "corrigendum-2", role="corrigendum")
    addendum = _claim("emd_amount_display", 14500, "addendum-1", role="addendum")
    addendum_2 = _claim("emd_amount_display", 15000, "addendum-2", role="addendum")
    claims = [original, corrigendum, corrigendum_2, addendum, addendum_2]
    relationships = [_relationship(source, target) for source, target in zip(claims, claims[1:])]
    history = _history(claims, relationships)
    field = history["fields"]["emd_amount_display"]
    assert [claim["claim_id"] for claim in field["claims"]] == [claim.claim_id for claim in claims]
    assert len(field["relationships"]) == 4
    assert field["final_decision"]["accepted_claim_id"] == addendum_2.claim_id


def test_replay_under_identical_policy_is_deterministic_and_has_no_diff():
    old = _claim("emd_amount_display", 10000, "original")
    new = _claim("emd_amount_display", 15000, "corrigendum", role="corrigendum")
    provider = JsonPolicyProvider()
    history = _history([old, new], [_relationship(old, new)], provider)
    first = replay_resolution_history(history, provider, replayed_at="2026-01-02T00:00:00+00:00")
    second = replay_resolution_history(history, provider, replayed_at="2026-01-03T00:00:00+00:00")
    assert first["replay_id"] == second["replay_id"]
    assert first["decisions"] == second["decisions"]
    assert first["decision_diff"] == second["decision_diff"]
    assert not any(first["decision_diff"].values())


def test_policy_replay_reports_changed_acceptance_reason_and_review_status():
    old = _claim("emd_amount_display", 10000, "original")
    new = _claim("emd_amount_display", 15000, "corrigendum", role="corrigendum")
    current = JsonPolicyProvider()
    history = _history([old, new], [_relationship(old, new)], current)
    changed_config = copy.deepcopy(current.snapshot())
    changed_config["policy_version"] = "2.0.0"
    changed_config["categories"]["A"]["auto_resolution"] = "deny_replacement"
    replay = replay_resolution_history(history, JsonPolicyProvider(config=changed_config))
    assert replay["policy_version"] == "2.0.0"
    assert replay["decisions"]["emd_amount_display"]["outcome"] == "manual_review"
    assert replay["decision_diff"]["removed_decisions"]
    assert replay["decision_diff"]["changed_policy_reasons"]
    assert replay["decision_diff"]["changed_rules"]
    assert replay["decision_diff"]["changed_policy_versions"]
    assert replay["decision_diff"]["changed_manual_review_status"]


def test_replay_diff_reports_changed_confidence_assessment():
    claim = _claim("emd_amount_display", 10000, "original")
    history = _history([claim], [])
    field = history["fields"]["emd_amount_display"]
    field["confidence_assessment"]["score"] = 0.4
    replay = replay_resolution_history(history)
    assert replay["decision_diff"]["changed_confidence"] == [
        {"field_name": "emd_amount_display", "from": 0.95, "to": 0.4}
    ]


def test_replay_without_relationship_keeps_conflict_and_manual_review():
    old = _claim("emd_amount_display", 10000, "original")
    new = _claim("emd_amount_display", 15000, "other-atc", role="atc")
    history = _history([old, new], [])
    replay = replay_resolution_history(history)
    assert replay["decisions"]["emd_amount_display"]["outcome"] == "conflict"


def test_immutable_field_replay_remains_manual_review():
    old = _claim("tender_id_display", 1, "original")
    new = _claim("tender_id_display", 2, "correction", role="corrigendum")
    history = _history([old, new], [_relationship(old, new)])
    replay = replay_resolution_history(history)
    assert replay["decisions"]["tender_id_display"]["reason"] == "immutable_field"


def test_replay_without_saved_policy_version_uses_current_policy():
    old = _claim("emd_amount_display", 10000, "original")
    history = _history([old], [])
    history["policy_snapshot"] = None
    replay = replay_resolution_history(history)
    assert replay["policy_version"] == JsonPolicyProvider().snapshot()["policy_version"]


def test_replay_result_appends_timeline_without_replacing_original_decision():
    old = _claim("emd_amount_display", 10000, "original")
    history = _history([old], [])
    original = copy.deepcopy(history["fields"]["emd_amount_display"]["final_decision"])
    replay = replay_resolution_history(history)
    updated = attach_replay_result(history, replay)
    field = updated["fields"]["emd_amount_display"]
    assert field["final_decision"] == original
    assert field["timeline"][-1]["event"] == "policy_replay"
    assert len(field["replay_history"]) == 1
    assert len(updated["replay_history"]) == 1


def test_replay_api_is_additive_and_does_not_invoke_pdf_extraction():
    from fastapi.testclient import TestClient
    from app.main import app

    claim = _claim("emd_amount_display", 10000, "original")
    history = _history([claim], [])
    client = TestClient(app)
    with patch("app.services.pdf_text_extractor.extract_pdf_text_hybrid", side_effect=AssertionError("replay must not invoke OCR")):
        response = client.post("/extract/replay", json={"resolution_history": history})
    assert response.status_code == 200
    body = response.json()
    assert body["replay"]["replay_mode"] == "verified_claims_only"
    assert body["resolution_history"]["replay_history"]


def test_resolution_history_is_json_serializable_and_keeps_policy_rule_tree():
    claim = _claim("emd_amount_display", 10000, "original")
    history = _history([claim], [])
    encoded = json.dumps(history)
    decoded = json.loads(encoded)
    assert decoded["policy_snapshot"]["policy_version"]
    assert decoded["fields"]["emd_amount_display"]["policy_evaluation"]["rule_tree"]


def test_replay_performance_is_policy_only_for_many_fields():
    provider = JsonPolicyProvider()
    field_values = {}
    policy_records = {}
    for index in range(100):
        field_name = "emd_amount_display" if index == 0 else f"future_field_{index}_display"
        claim = _claim(field_name, index + 1, f"doc-{index}")
        field_values[field_name] = {
            "value": claim.normalized_value, "confidence": "high",
            "evidence": {"verified": True, "status": "verified", "value": claim.normalized_value},
        }
        policy_records[field_name] = _policy_record([claim], [], provider)
    history = build_resolution_history("performance", field_values, policy_records, provider.snapshot())
    started = time.perf_counter()
    replay = replay_resolution_history(history, provider)
    elapsed = time.perf_counter() - started
    assert replay["replay_mode"] == "verified_claims_only"
    assert elapsed < 1.0
