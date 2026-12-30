"""Verified claim, amendment relationship, and field-policy resolution.

This module never verifies evidence itself. Claim construction requires an
already verified evidence result and a document/page provenance match.
"""
from __future__ import annotations

import hashlib
import json
import re
import copy
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Any, Dict, List, Optional, Sequence, Tuple

from app.services.gem_field_aliases import MAIN_FIELD_ALIASES


@dataclass(frozen=True)
class Claim:
    claim_id: str
    field_name: str
    extracted_value: Any
    normalized_value: Any
    document_id: str
    document_hash: str
    page_number: int
    evidence_id: str
    evidence_quote: str
    confidence: float
    document_role: str
    source_filename: Optional[str] = None
    clause_reference: Optional[str] = None
    section_reference: Optional[str] = None
    amendment_number: Optional[str] = None
    issue_date: Optional[str] = None
    ordering_metadata: Dict[str, Any] = field(default_factory=dict)
    amendment_action: str = "UNKNOWN"
    resolution_status: str = "verified"
    resolution_reason: str = "evidence_verified"


@dataclass(frozen=True)
class Relationship:
    relationship_id: str
    source_claim_id: str
    target_claim_id: str
    action: str
    verified: bool
    evidence_id: str
    document_id: str
    document_hash: str
    page_number: int
    evidence_quote: str
    reason: str


@dataclass(frozen=True)
class ConfidenceAssessment:
    score: float
    assessment_version: str = "raw-confidence-v1"
    reason: str = "source_confidence"


@dataclass(frozen=True)
class EffectivePolicy:
    policy_version: str
    policy_hash: str
    field_name: str
    category: str
    automatic_resolution_allowed: bool
    replacement_allowed: bool
    minimum_confidence: float
    require_verified_claims: bool
    require_verified_relationship_for_replacement: bool
    minimum_evidence_count: int
    ambiguity_behavior: str
    addition_behavior: str
    clarification_behavior: str
    deletion_behavior: str
    immutable: bool
    manual_review_always: bool
    unknown_field: bool = False
    approved_override: Optional[Dict[str, Any]] = None


@dataclass
class RuleNode:
    rule_id: str
    result: str
    code: str
    detail: str
    children: List["RuleNode"] = field(default_factory=list)


@dataclass
class PolicyDecision:
    field_name: str
    outcome: str
    accepted_claim_id: Optional[str]
    claim_ids: List[str]
    relationship_ids: List[str]
    reason: str
    policy_version: str
    policy_hash: str
    confidence_assessment: Dict[str, Any]
    approved_override: Optional[Dict[str, Any]]
    rule_tree: RuleNode

    def to_dict(self) -> Dict[str, Any]:
        value = asdict(self)
        return value


class PolicyProvider:
    """Storage boundary. Providers return an immutable effective snapshot."""

    def resolve(self, field_name: str) -> EffectivePolicy:
        raise NotImplementedError


class JsonPolicyProvider(PolicyProvider):
    def __init__(self, path: Optional[Path] = None, config: Optional[Dict[str, Any]] = None):
        self.path = path or Path(__file__).with_name("field_resolution_policy.json")
        if config is None:
            self._raw = json.loads(self.path.read_bytes())
        else:
            self._raw = copy.deepcopy(config)
        canonical_bytes = json.dumps(self._raw, sort_keys=True, separators=(",", ":")).encode()
        self._hash = hashlib.sha256(canonical_bytes).hexdigest()
        self._validate()

    @property
    def policy_hash(self) -> str:
        return self._hash

    def snapshot(self) -> Dict[str, Any]:
        return copy.deepcopy(self._raw)

    def _validate(self) -> None:
        if not isinstance(self._raw.get("policy_version"), str) or not self._raw["policy_version"].strip():
            raise ValueError("policy_version is required")
        global_policy = self._raw.get("global")
        if not isinstance(global_policy, dict):
            raise ValueError("global policy must be an object")
        if not 0 <= float(global_policy.get("minimum_confidence", -1)) <= 1:
            raise ValueError("global minimum_confidence must be between 0 and 1")
        categories = self._raw.get("categories")
        fields = self._raw.get("fields")
        if not isinstance(categories, dict) or not isinstance(fields, dict):
            raise ValueError("categories and fields must be objects")
        for name, policy in fields.items():
            if not isinstance(name, str) or not isinstance(policy, dict):
                raise ValueError("field policy entries must be named objects")
            category = policy.get("category")
            if category is not None and category not in categories:
                raise ValueError(f"unknown policy category for {name}: {category}")
            category_mode = categories.get(category, {}).get("auto_resolution", global_policy.get("auto_resolution"))
            if policy.get("auto_resolution") == "allow" and category_mode in {"deny", "deny_replacement"}:
                approval = policy.get("approved_override")
                if not isinstance(approval, dict) or not all(approval.get(k) for k in ("author", "reason", "override_of")):
                    raise ValueError(f"relaxing policy override for {name} requires author, reason, and override_of")
        valid_behaviors = {"manual_review", "ambiguous", "auto_accept"}
        for scope_name, scope in [("global", global_policy), *categories.items(), *fields.items()]:
            if not isinstance(scope, dict):
                continue
            for behavior_key in ("ambiguity_behavior", "addition_behavior", "clarification_behavior", "deletion_behavior"):
                value = scope.get(behavior_key)
                if value is not None and value not in valid_behaviors:
                    raise ValueError(f"invalid {behavior_key} in {scope_name}: {value}")

    def resolve(self, field_name: str) -> EffectivePolicy:
        global_policy = self._raw["global"]
        field_entry = self._raw["fields"].get(field_name)
        if not field_entry:
            category, category_entry, unknown = "UNKNOWN", {}, True
        else:
            category = str(field_entry.get("category", "UNKNOWN"))
            category_entry = self._raw["categories"].get(category, {})
            unknown = False

        # This is the explicit hierarchy: Global defaults, then category, then field.
        resolved = {**global_policy, **category_entry, **(field_entry or {})}
        auto_mode = resolved.get("auto_resolution", "deny")
        allowed = auto_mode == "allow" and not unknown
        return EffectivePolicy(
            policy_version=self._raw["policy_version"], policy_hash=self._hash,
            field_name=field_name, category=category,
            automatic_resolution_allowed=allowed,
            replacement_allowed=auto_mode == "allow" and not unknown,
            minimum_confidence=float(resolved.get("minimum_confidence", 1.0)),
            require_verified_claims=bool(resolved.get("require_verified_claims", True)),
            require_verified_relationship_for_replacement=bool(resolved.get("require_verified_relationship_for_replacement", True)),
            minimum_evidence_count=int(resolved.get("minimum_evidence_count", 1)),
            ambiguity_behavior=str(resolved.get("ambiguity_behavior", "manual_review")),
            addition_behavior=str(resolved.get("addition_behavior", "manual_review")),
            clarification_behavior=str(resolved.get("clarification_behavior", "manual_review")),
            deletion_behavior=str(resolved.get("deletion_behavior", "manual_review")),
            immutable=bool(resolved.get("immutable", False)),
            manual_review_always=bool(resolved.get("manual_review_always", False)),
            unknown_field=unknown,
            approved_override=resolved.get("approved_override"),
        )


_INTENT_PATTERNS: Sequence[Tuple[str, re.Pattern[str]]] = (
    ("REPLACE", re.compile(r"\b(?:replace[sd]?|substitute[sd]?|in place of|supersede[sd]?)\b", re.I)),
    ("DELETE", re.compile(r"\b(?:is hereby )?deleted|shall be deleted|stands deleted\b", re.I)),
    ("MODIFY", re.compile(r"\b(?:amend(?:ed|ment)?|modified|shall read as|read as follows)\b", re.I)),
    ("ADD", re.compile(r"\b(?:insert(?:ed)?|in addition to|add(?:ed)? as follows|additional requirement)\b", re.I)),
    ("CLARIFY", re.compile(r"\b(?:for clarity|it is clarified|clarification is that|clarify that)\b", re.I)),
)
_CLAUSE_RE = re.compile(r"\b(?:clause|section|para(?:graph)?|item)\s+(\d+(?:\.\d+)*(?:\([a-z0-9]+\))?)", re.I)
_AMENDMENT_RE = re.compile(r"\b(?:corrigendum|addendum|amendment)\s*(?:no\.?|number)?\s*[:#-]?\s*([a-z0-9/-]+)", re.I)
_ISSUE_DATE_RE = re.compile(r"\b(?:issued|dated|date of issue)\s*(?:on|:)?\s*(\d{1,2}[./-]\d{1,2}[./-]\d{2,4}|\d{4}[./-]\d{1,2}[./-]\d{1,2})", re.I)


def detect_amendment_intent(text: str) -> Dict[str, Any]:
    """Detect explicit action wording; UNKNOWN is the conservative default."""
    for action, pattern in _INTENT_PATTERNS:
        match = pattern.search(text or "")
        if match:
            clause = _CLAUSE_RE.search(text or "")
            amendment = _AMENDMENT_RE.search(text or "")
            issue_date = _ISSUE_DATE_RE.search(text or "")
            return {"action": action, "quote": (text or "")[max(0, match.start() - 100): min(len(text or ""), match.end() + 180)].strip(),
                    "clause_reference": clause.group(1) if clause else None,
                    "amendment_number": amendment.group(1) if amendment else None,
                    "issue_date": issue_date.group(1) if issue_date else None}
    return {"action": "UNKNOWN", "quote": "", "clause_reference": None, "amendment_number": None, "issue_date": None}


def build_relationships(claims: Sequence[Claim], page_records: Dict[Tuple[str, int], str]) -> List[Relationship]:
    """Build only explicit, field-scoped replacement/modification relationships."""
    by_field: Dict[str, List[Claim]] = {}
    for claim in claims:
        by_field.setdefault(claim.field_name, []).append(claim)
    relationships: List[Relationship] = []
    for field_name, field_claims in by_field.items():
        if len(field_claims) < 2:
            continue
        for target in field_claims:
            page_text = page_records.get((target.document_id, target.page_number), "")
            intent = detect_amendment_intent(page_text)
            if intent["action"] not in {"REPLACE", "MODIFY", "DELETE", "ADD", "CLARIFY"}:
                continue
            # A field name plus amendment verb identifies intent, but does not
            # establish which earlier clause is affected. Require the target's
            # explicit clause reference to match the source claim's reference.
            target_clause = intent.get("clause_reference")
            if not target_clause or target.clause_reference != target_clause:
                continue
            field_aliases = MAIN_FIELD_ALIASES.get(field_name.removesuffix("_display"), [])
            field_tokens = [field_name.removesuffix("_display").replace("_", " ")] + list(field_aliases)
            if not any(alias and alias.casefold() in intent["quote"].casefold() for alias in field_tokens):
                continue
            for source in field_claims:
                if source.claim_id == target.claim_id or source.document_id == target.document_id:
                    continue
                if source.clause_reference != target_clause:
                    continue
                rel_key = f"{source.claim_id}|{target.claim_id}|{intent['action']}|{target.document_id}|{target.page_number}"
                relationships.append(Relationship(
                    relationship_id=hashlib.sha256(rel_key.encode()).hexdigest()[:24],
                    source_claim_id=source.claim_id, target_claim_id=target.claim_id,
                    action=intent["action"], verified=True,
                    evidence_id=hashlib.sha256(f"{target.document_id}:{target.page_number}:{intent['quote']}".encode()).hexdigest()[:24],
                    document_id=target.document_id, document_hash=target.document_hash,
                    page_number=target.page_number, evidence_quote=intent["quote"],
                    reason="explicit_field_scoped_amendment_language",
                ))
    return relationships


class FieldPolicyEngine:
    def __init__(self, provider: Optional[PolicyProvider] = None):
        self.provider = provider or JsonPolicyProvider()

    def evaluate(self, field_name: str, claims: Sequence[Claim], relationships: Sequence[Relationship],
                 confidence: ConfidenceAssessment) -> PolicyDecision:
        policy = self.provider.resolve(field_name)
        nodes: List[RuleNode] = []
        def add(rule: str, result: str, code: str, detail: str) -> None:
            nodes.append(RuleNode(rule, result, code, detail))

        verified = [claim for claim in claims if claim.resolution_status == "verified"]
        add("claim_verification", "pass" if len(verified) == len(claims) else "fail",
            "verified_claims_required", f"{len(verified)} of {len(claims)} claims are verified")
        if policy.unknown_field:
            outcome, accepted, reason = "manual_review", None, "unknown_field"
            add("field_policy", "fail", "unknown_field", "No policy exists for this field")
        elif not verified:
            outcome, accepted, reason = "manual_review", None, "insufficient_evidence"
            add("verified_claim_required", "fail", "insufficient_evidence", "No verified claims are available")
        elif policy.require_verified_claims and len(verified) < policy.minimum_evidence_count:
            outcome, accepted, reason = "manual_review", None, "insufficient_evidence"
            add("minimum_evidence", "fail", "insufficient_evidence", f"{len(verified)} verified claims; {policy.minimum_evidence_count} required")
        elif confidence.score < policy.minimum_confidence:
            outcome, accepted, reason = "manual_review", None, "confidence_below_threshold"
            add("confidence_threshold", "fail", "confidence_below_threshold", f"{confidence.score} < {policy.minimum_confidence}")
        elif policy.manual_review_always:
            outcome, accepted, reason = "manual_review", None, "manual_review_required"
            add("manual_review", "fail", "manual_review_required", f"Category {policy.category} requires review")
        elif len(verified) == 1:
            outcome, accepted, reason = "auto_accept", verified[0].claim_id, "single_verified_claim"
            add("single_claim", "pass", "policy_allowed", "One verified claim; no replacement decision is needed")
        elif len(verified) > 1 and len({json.dumps(claim.normalized_value, sort_keys=True, default=str) for claim in verified}) == 1:
            outcome, accepted, reason = "auto_accept", verified[0].claim_id, "concordant_claims"
            add("claim_concordance", "pass", "policy_allowed", "All verified claims agree on the normalized value")
        elif policy.immutable and len(verified) > 1:
            outcome, accepted, reason = "manual_review", None, "immutable_field"
            add("identity_immutability", "fail", "immutable_field", "Identity field changes require a dedicated correction workflow")
        else:
            relevant = [r for r in relationships if r.verified and r.source_claim_id in {c.claim_id for c in verified}
                        and r.target_claim_id in {c.claim_id for c in verified}]
            allowed_actions = {"REPLACE", "MODIFY", "DELETE", "ADD", "CLARIFY"}
            related_claims = {claim_id for rel in relevant for claim_id in (rel.source_claim_id, rel.target_claim_id)}
            if not policy.automatic_resolution_allowed or not policy.replacement_allowed:
                outcome, accepted, reason = "manual_review", None, "policy_denied"
                add("automatic_resolution", "fail", "policy_denied", "Policy denies automatic replacement")
            elif policy.require_verified_relationship_for_replacement and (not relevant or related_claims != {claim.claim_id for claim in verified}):
                outcome, accepted, reason = "conflict", None, "insufficient_relationship"
                add("relationship_required", "fail", "insufficient_relationship", "Conflicting claims have no verified replacement relationship")
            elif not relevant or related_claims != {claim.claim_id for claim in verified}:
                outcome, accepted, reason = ("ambiguous", None, "ambiguous_relationship") if policy.ambiguity_behavior == "ambiguous" else ("manual_review", None, "manual_review_required")
                add("relationship_required", "fail", reason, "Policy does not provide a deterministic winner without a complete relationship")
            else:
                terminals = {r.target_claim_id for r in relevant if r.action in allowed_actions}
                sources = {r.source_claim_id for r in relevant if r.action in allowed_actions}
                winners = terminals - sources
                if len(winners) == 1:
                    winner = next(iter(winners))
                    winner_relation = next((rel for rel in relevant if rel.target_claim_id == winner), None)
                    if winner_relation and winner_relation.action == "DELETE":
                        if policy.deletion_behavior == "auto_accept":
                            outcome, accepted, reason = "auto_accept", winner, "explicit_clause_deletion"
                        elif policy.deletion_behavior == "ambiguous":
                            outcome, accepted, reason = "ambiguous", None, "ambiguous_deletion_policy"
                        else:
                            outcome, accepted, reason = "manual_review", None, "deletion_requires_review"
                    elif winner_relation and winner_relation.action == "ADD":
                        if policy.addition_behavior == "auto_accept":
                            outcome, accepted, reason = "auto_accept", winner, "explicit_addition"
                        elif policy.addition_behavior == "ambiguous":
                            outcome, accepted, reason = "ambiguous", None, "ambiguous_addition_policy"
                        else:
                            outcome, accepted, reason = "manual_review", None, "addition_requires_review"
                    elif winner_relation and winner_relation.action == "CLARIFY":
                        if policy.clarification_behavior == "auto_accept":
                            outcome, accepted, reason = "auto_accept", winner, "explicit_clarification"
                        elif policy.clarification_behavior == "ambiguous":
                            outcome, accepted, reason = "ambiguous", None, "ambiguous_clarification_policy"
                        else:
                            outcome, accepted, reason = "manual_review", None, "clarification_requires_review"
                    else:
                        outcome, accepted, reason = "auto_accept", winner, "explicit_clause_replacement"
                    add("replacement_relationship", "pass", "policy_allowed", "One terminal claim is supported by an explicit verified relationship")
                else:
                    outcome, accepted, reason = "ambiguous", None, "ambiguous_relationship"
                    add("replacement_relationship", "fail", "ambiguous_relationship", "Relationships do not identify exactly one terminal claim")

        root = RuleNode("field_policy_evaluation", "pass" if accepted else "review", reason,
                        f"Policy {policy.policy_version}; outcome={outcome}", nodes)
        return PolicyDecision(field_name, outcome, accepted, [c.claim_id for c in claims],
                              [r.relationship_id for r in relationships], reason,
                              policy.policy_version, policy.policy_hash,
                              asdict(confidence), policy.approved_override, root)


def claim_id_for(field_name: str, document_id: str, page_number: int, normalized_value: Any, quote: str) -> str:
    material = json.dumps([field_name, document_id, page_number, normalized_value, quote], sort_keys=True, default=str)
    return hashlib.sha256(material.encode()).hexdigest()[:32]


def label_is_supported(field_name: str, quote: str) -> bool:
    """Conservative field-to-label check for numeric/contractual claims."""
    base = field_name.removesuffix("_display")
    aliases = [base.replace("_", " ")] + list(MAIN_FIELD_ALIASES.get(base, []))
    folded = (quote or "").casefold()
    return any(alias and alias.casefold() in folded for alias in aliases)


def verify_candidate_claim(field_name: str, candidate: Dict[str, Any], documents: Sequence[Dict[str, Any]],
                           page_records: Dict[Tuple[str, int], str]) -> Optional[Claim]:
    """Verify one candidate against exactly one document and one physical page."""
    from app.services.evidence_verifier import (
        DATE_FIELDS, DURATION_FIELDS, INR_FIELDS, PERCENTAGE_FIELDS,
        verify_quote_and_value,
    )
    page = candidate.get("page")
    quote = str(candidate.get("quote") or candidate.get("snippet") or "").strip()
    raw_value = candidate.get("raw_value", candidate.get("value"))
    if not isinstance(page, int) or page < 1 or not quote or raw_value in (None, ""):
        return None
    role = str(candidate.get("document_role") or candidate.get("document") or "").lower()
    role_aliases = {"main_tender": {"main"}, "atc": {"atc", "corrigendum", "addendum", "clarification"}}
    acceptable_roles = role_aliases.get(role, {role})
    matches: List[Tuple[Dict[str, Any], Dict[str, Any]]] = []
    for document in documents:
        if document.get("document_role") not in acceptable_roles:
            continue
        document_id = str(document.get("document_id") or "")
        document_hash = str(document.get("document_hash") or "")
        if candidate.get("document_id") and str(candidate.get("document_id")) != document_id:
            continue
        if candidate.get("document_hash") and str(candidate.get("document_hash")) != document_hash:
            continue
        page_text = page_records.get((document_id, page))
        if not document_id or not document_hash or page_text is None:
            continue
        # Isolate the verifier to exactly one identified document/page. This prevents
        # its legacy cross-page repair behavior from binding the quote elsewhere.
        result = verify_quote_and_value(
            value=raw_value, quote=quote, page=page,
            page_texts={(role if role in {"main", "atc"} else str(document.get("document_role")), page): page_text},
            document=role if role in {"main", "atc"} else str(document.get("document_role")),
            field_name=field_name,
        )
        if result.get("verified"):
            typed_numeric = field_name in INR_FIELDS | PERCENTAGE_FIELDS | DURATION_FIELDS | DATE_FIELDS
            if typed_numeric and not label_is_supported(field_name, quote):
                continue
            matches.append((document, result))
    if len(matches) != 1:
        return None
    document, result = matches[0]
    normalized = result.get("value")
    evidence_quote = str(result.get("quote") or quote)
    evidence_id = hashlib.sha256(
        f"{document['document_id']}:{page}:{field_name}:{evidence_quote}".encode()
    ).hexdigest()[:24]
    claim_id = claim_id_for(field_name, str(document["document_id"]), page, normalized, evidence_quote)
    try:
        confidence = float(candidate.get("confidence", 0.0))
        confidence = confidence / 100.0 if confidence > 1 else confidence
    except (TypeError, ValueError):
        confidence = 0.0
    intent = detect_amendment_intent(str(page_records.get((str(document["document_id"]), page), "")))
    return Claim(
        claim_id=claim_id, field_name=field_name, extracted_value=raw_value,
        normalized_value=normalized, document_id=str(document["document_id"]),
        document_hash=str(document["document_hash"]), page_number=page,
        evidence_id=evidence_id, evidence_quote=evidence_quote,
        confidence=confidence, document_role=str(document.get("document_role")),
        source_filename=str(document.get("source_filename") or candidate.get("source_filename") or "") or None,
        clause_reference=intent.get("clause_reference"),
        amendment_number=intent.get("amendment_number"), issue_date=intent.get("issue_date"),
        amendment_action=intent.get("action", "UNKNOWN"),
    )


def resolve_field_candidates(field_name: str, sources: Dict[str, Any], llm_evidence: Optional[Dict[str, Any]],
                             documents: Sequence[Dict[str, Any]], page_records: Dict[Tuple[str, int], str],
                             engine: Optional[FieldPolicyEngine] = None) -> Tuple[PolicyDecision, List[Claim], List[Relationship]]:
    """Build verified claims from existing citations and resolve one canonical field."""
    candidate_records: List[Dict[str, Any]] = []
    for slot in ("main_tender", "atc"):
        item = sources.get(slot) if isinstance(sources, dict) else None
        if isinstance(item, dict):
            candidate_records.append({
                **item,
                "document_role": item.get("document_role") or ("main" if slot == "main_tender" else "atc"),
            })
    if isinstance(llm_evidence, dict):
        llm_value = llm_evidence.get("normalized_display", llm_evidence.get("value"))
        if llm_value is not None and llm_evidence.get("quote"):
            candidate_records.append({
                "value": llm_value, "raw_value": llm_evidence.get("candidate_value", llm_value),
                "page": llm_evidence.get("page"), "quote": llm_evidence.get("quote"),
                "document_role": llm_evidence.get("document"), "confidence": llm_evidence.get("confidence", 0.0),
            })

    claims: List[Claim] = []
    for candidate in candidate_records:
        claim = verify_candidate_claim(field_name, candidate, documents, page_records)
        if claim and all(existing.claim_id != claim.claim_id for existing in claims):
            claims.append(claim)
    relationships = build_relationships(claims, page_records)
    if claims:
        confidence = ConfidenceAssessment(min(claim.confidence for claim in claims), reason="minimum_candidate_confidence")
    else:
        confidence = ConfidenceAssessment(0.0, reason="no_verified_claim")
    decision = (engine or FieldPolicyEngine()).evaluate(field_name, claims, relationships, confidence)
    return decision, claims, relationships
