"""Resolution IDs, field timelines, and policy-only replay helpers.

Replay consumes persisted verified claims and relationships. It deliberately
has no dependency on OCR, PDF, layout, or field extraction modules.
"""
from __future__ import annotations

import copy
import hashlib
import json
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional
from uuid import NAMESPACE_URL, uuid5

from app.services.claim_resolution import (
    Claim,
    ConfidenceAssessment,
    FieldPolicyEngine,
    JsonPolicyProvider,
    PolicyProvider,
    Relationship,
)


def _timestamp(value: Optional[str] = None) -> datetime:
    if value:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
        return parsed if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)
    return datetime.now(timezone.utc)


def resolution_id_for(extraction_id: str, field_name: str) -> str:
    """Return a UUID-shaped ID stable for a field during one extraction."""
    return str(uuid5(NAMESPACE_URL, f"tms:resolution:{extraction_id}:{field_name}"))


def build_resolution_history(
    extraction_id: str,
    fields: Dict[str, Dict[str, Any]],
    policy_resolution: Dict[str, Dict[str, Any]],
    policy_snapshot: Optional[Dict[str, Any]],
    recorded_at: Optional[str] = None,
) -> Dict[str, Any]:
    """Build one appendable JSON-safe history record for every response field."""
    base_time = _timestamp(recorded_at)
    field_history: Dict[str, Any] = {}
    ordinal = 0
    for field_name, field_value in fields.items():
        policy = policy_resolution.get(field_name) or {}
        claims = policy.get("claims") if isinstance(policy.get("claims"), list) else []
        relationships = policy.get("relationships") if isinstance(policy.get("relationships"), list) else []
        resolution_id = resolution_id_for(extraction_id, field_name)
        accepted_claim_id = policy.get("accepted_claim_id")
        timeline: List[Dict[str, Any]] = []

        for claim in claims:
            ordinal += 1
            claim_id = claim.get("claim_id")
            accepted = claim_id == accepted_claim_id
            related = [rel for rel in relationships if claim_id in {rel.get("source_claim_id"), rel.get("target_claim_id")}]
            timeline.append({
                "resolution_id": resolution_id,
                "claim_id": claim_id,
                "field_name": field_name,
                "value": claim.get("normalized_value"),
                "accepted": accepted,
                "status": "accepted" if accepted else "rejected",
                "decision_timestamp": (base_time + timedelta(microseconds=ordinal)).isoformat(),
                "policy_version": policy.get("policy_version"),
                "document_id": claim.get("document_id"),
                "document_hash": claim.get("document_hash"),
                "document_role": claim.get("document_role"),
                "page_reference": claim.get("page_number"),
                "evidence_quote": claim.get("evidence_quote"),
                "relationship_ids": [rel.get("relationship_id") for rel in related],
                "rule_tree": policy.get("rule_tree"),
                "resolution_reason": policy.get("reason", "claim_not_selected" if not accepted else "accepted"),
            })

        ordinal += 1
        evidence = field_value.get("evidence") if isinstance(field_value, dict) else {}
        evidence = evidence if isinstance(evidence, dict) else {}
        decision_outcome = policy.get("outcome")
        accepted_value = field_value.get("value") if isinstance(field_value, dict) else None
        has_accepted_value = accepted_value is not None and evidence.get("verified") is True
        timeline.append({
            "resolution_id": resolution_id,
            "claim_id": accepted_claim_id,
            "field_name": field_name,
            "value": accepted_value if has_accepted_value else evidence.get("rejected_value"),
            "accepted": has_accepted_value,
            "status": "accepted" if has_accepted_value else (decision_outcome or evidence.get("status") or "not_found"),
            "decision_timestamp": (base_time + timedelta(microseconds=ordinal)).isoformat(),
            "policy_version": policy.get("policy_version"),
            "document_id": evidence.get("document_id"),
            "document_hash": evidence.get("document_hash"),
            "document_role": evidence.get("document_role") or evidence.get("document"),
            "page_reference": evidence.get("page_number", evidence.get("page")),
            "evidence_quote": evidence.get("quote"),
            "relationship_ids": policy.get("relationship_ids", []),
            "rule_tree": policy.get("rule_tree"),
            "resolution_reason": policy.get("reason", evidence.get("reason", "not_found")),
            "event": "final_decision",
        })
        field_history[field_name] = {
            "resolution_id": resolution_id,
            "field_name": field_name,
            "policy_version": policy.get("policy_version"),
            "claim_ids": policy.get("claim_ids", [claim.get("claim_id") for claim in claims]),
            "relationship_ids": policy.get("relationship_ids", [rel.get("relationship_id") for rel in relationships]),
            "claims": copy.deepcopy(claims),
            "relationships": copy.deepcopy(relationships),
            "confidence_assessment": copy.deepcopy(policy.get("confidence_assessment", {"score": 0.0, "reason": "no_verified_claim"})),
            "policy_evaluation": copy.deepcopy(policy),
            "final_decision": {
                "outcome": decision_outcome or ("accepted" if has_accepted_value else "not_found"),
                "accepted_claim_id": accepted_claim_id,
                "value": accepted_value if has_accepted_value else None,
                "reason": policy.get("reason", evidence.get("reason", "not_found")),
            },
            "timeline": timeline,
            "replay_history": [],
        }

    return {
        "schema_version": 1,
        "extraction_id": extraction_id,
        "recorded_at": base_time.isoformat(),
        "policy_snapshot": copy.deepcopy(policy_snapshot),
        "fields": field_history,
    }


def _claim_from_dict(value: Dict[str, Any]) -> Claim:
    allowed = Claim.__dataclass_fields__.keys()
    return Claim(**{key: item for key, item in value.items() if key in allowed})


def _relationship_from_dict(value: Dict[str, Any]) -> Relationship:
    allowed = Relationship.__dataclass_fields__.keys()
    return Relationship(**{key: item for key, item in value.items() if key in allowed})


def _decision_value(record: Dict[str, Any], claims_by_id: Dict[str, Claim]) -> Any:
    accepted_id = record.get("accepted_claim_id")
    claim = claims_by_id.get(accepted_id) if accepted_id else None
    return claim.normalized_value if claim else record.get("value")


def replay_resolution_history(
    history: Dict[str, Any],
    policy_provider: Optional[PolicyProvider] = None,
    replayed_at: Optional[str] = None,
) -> Dict[str, Any]:
    """Re-evaluate stored claims and relationships using policy only.

    Pass a provider built from a previous or future policy snapshot to compare
    versions. This function does not read PDFs or call extraction services.
    """
    provider = policy_provider or JsonPolicyProvider()
    engine = FieldPolicyEngine(provider)
    fields = history.get("fields") if isinstance(history.get("fields"), dict) else {}
    decisions: Dict[str, Any] = {}
    diff = {
        "added_decisions": [],
        "removed_decisions": [],
        "changed_accepted_values": [],
        "changed_policy_reasons": [],
        "changed_policy_versions": [],
        "changed_rules": [],
        "changed_confidence": [],
        "changed_manual_review_status": [],
    }

    for field_name in sorted(fields):
        stored = fields[field_name]
        claims = [_claim_from_dict(claim) for claim in stored.get("claims", []) if isinstance(claim, dict)]
        relationships = [_relationship_from_dict(rel) for rel in stored.get("relationships", []) if isinstance(rel, dict)]
        confidence_data = stored.get("confidence_assessment") or {}
        confidence = ConfidenceAssessment(
            score=float(confidence_data.get("score", 0.0)),
            assessment_version=str(confidence_data.get("assessment_version", "raw-confidence-v1")),
            reason=str(confidence_data.get("reason", "stored_confidence")),
        )
        new_decision = engine.evaluate(field_name, claims, relationships, confidence).to_dict()
        new_decision["resolution_id"] = stored.get("resolution_id")
        old_decision = stored.get("final_decision") or {}
        old_policy_evaluation = stored.get("policy_evaluation") or {}
        claims_by_id = {claim.claim_id: claim for claim in claims}
        old_value = _decision_value(old_decision, claims_by_id)
        new_value = _decision_value(new_decision, claims_by_id)
        old_outcome = str(old_decision.get("outcome", "not_found"))
        new_outcome = str(new_decision.get("outcome", "not_found"))
        old_manual = old_outcome in {"manual_review", "conflict", "ambiguous"}
        new_manual = new_outcome in {"manual_review", "conflict", "ambiguous"}

        if old_value != new_value:
            diff["changed_accepted_values"].append({"field_name": field_name, "from": old_value, "to": new_value})
        if old_decision.get("reason") != new_decision.get("reason"):
            diff["changed_policy_reasons"].append({"field_name": field_name, "from": old_decision.get("reason"), "to": new_decision.get("reason")})
        old_policy_version = old_policy_evaluation.get("policy_version") or stored.get("policy_version")
        if old_policy_version != new_decision.get("policy_version"):
            diff["changed_policy_versions"].append({"field_name": field_name, "from": old_policy_version, "to": new_decision.get("policy_version")})
        old_tree = old_policy_evaluation.get("rule_tree") or {}
        new_tree = new_decision.get("rule_tree") or {}
        def rule_summary(node: Dict[str, Any]) -> List[Dict[str, Any]]:
            if not isinstance(node, dict):
                return []
            current = [{key: node.get(key) for key in ("rule_id", "code", "result")}]
            for child in node.get("children", []):
                current.extend(rule_summary(child))
            return current
        old_rules, new_rules = rule_summary(old_tree), rule_summary(new_tree)
        if old_rules != new_rules:
            diff["changed_rules"].append({"field_name": field_name, "from": old_rules, "to": new_rules})
        old_conf = (old_policy_evaluation.get("confidence_assessment") or stored.get("confidence_assessment") or {}).get("score")
        new_conf = new_decision.get("confidence_assessment", {}).get("score")
        if old_conf != new_conf:
            diff["changed_confidence"].append({"field_name": field_name, "from": old_conf, "to": new_conf})
        if old_manual != new_manual:
            diff["changed_manual_review_status"].append({"field_name": field_name, "from": old_manual, "to": new_manual})
        if old_decision.get("accepted_claim_id") is None and new_decision.get("accepted_claim_id") is not None:
            diff["added_decisions"].append({"field_name": field_name, "claim_id": new_decision["accepted_claim_id"]})
        elif old_decision.get("accepted_claim_id") is not None and new_decision.get("accepted_claim_id") is None:
            diff["removed_decisions"].append({"field_name": field_name, "claim_id": old_decision["accepted_claim_id"]})
        decisions[field_name] = new_decision

    provider_snapshot = provider.snapshot() if hasattr(provider, "snapshot") else None
    provider_hash = getattr(provider, "policy_hash", None) or (
        hashlib.sha256(json.dumps(provider_snapshot, sort_keys=True, default=str).encode()).hexdigest()
        if provider_snapshot else "unknown"
    )
    replay_id = str(uuid5(NAMESPACE_URL, f"tms:replay:{history.get('extraction_id', '')}:{provider_hash}"))
    return {
        "replay_id": replay_id,
        "extraction_id": history.get("extraction_id"),
        "replayed_at": _timestamp(replayed_at).isoformat(),
        "replay_mode": "verified_claims_only",
        "policy_version": provider_snapshot.get("policy_version") if provider_snapshot else None,
        "policy_hash": provider_hash,
        "decisions": decisions,
        "decision_diff": diff,
    }


def attach_replay_result(history: Dict[str, Any], replay: Dict[str, Any]) -> Dict[str, Any]:
    """Return an updated history with replay decisions appended chronologically."""
    updated = copy.deepcopy(history)
    updated.setdefault("replay_history", []).append(copy.deepcopy(replay))
    replay_time = replay.get("replayed_at") or datetime.now(timezone.utc).isoformat()
    decisions = replay.get("decisions") if isinstance(replay.get("decisions"), dict) else {}
    for field_name, decision in decisions.items():
        field_history = (updated.get("fields") or {}).get(field_name)
        if not isinstance(field_history, dict):
            continue
        claims = {claim.get("claim_id"): claim for claim in field_history.get("claims", []) if isinstance(claim, dict)}
        accepted_id = decision.get("accepted_claim_id")
        claim = claims.get(accepted_id) if accepted_id else None
        field_history.setdefault("replay_history", []).append({
            "replay_id": replay.get("replay_id"),
            "policy_version": replay.get("policy_version"),
            "decision": copy.deepcopy(decision),
        })
        field_history.setdefault("timeline", []).append({
            "resolution_id": field_history.get("resolution_id"),
            "claim_id": accepted_id,
            "field_name": field_name,
            "value": claim.get("normalized_value") if claim else None,
            "accepted": bool(accepted_id),
            "status": decision.get("outcome", "manual_review"),
            "decision_timestamp": replay_time,
            "policy_version": replay.get("policy_version"),
            "document_id": claim.get("document_id") if claim else None,
            "document_hash": claim.get("document_hash") if claim else None,
            "document_role": claim.get("document_role") if claim else None,
            "page_reference": claim.get("page_number") if claim else None,
            "evidence_quote": claim.get("evidence_quote") if claim else None,
            "relationship_ids": decision.get("relationship_ids", []),
            "rule_tree": decision.get("rule_tree"),
            "resolution_reason": decision.get("reason"),
            "event": "policy_replay",
        })
        field_history["timeline"].sort(key=lambda entry: entry.get("decision_timestamp") or "")
    return updated
