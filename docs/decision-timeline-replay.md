# Decision Timeline and Policy Replay

## Purpose

VolksAI records an auditable decision for each infosheet field. A resolution ID identifies one field decision within one extraction. Claim IDs and document provenance remain unchanged and are referenced by the resolution.

## Flow

```mermaid
flowchart TD
    A[Verified claims and page provenance] --> B[Claim relationships]
    B --> C[Versioned field policy]
    C --> D[Policy decision and rule tree]
    D --> E[Field timeline and resolution history]
    E --> F[PostgreSQL JSONB metadata]
    E --> G[Policy replay]
    G --> H[Decision diff and appended replay event]
    H --> F
```

Replay consumes stored claims and relationships. It does not call OCR, layout processing, field extraction, evidence verification, or an LLM.

## Resolution IDs and history

The resolution ID is UUIDv5 derived from the extraction ID and canonical field name. It is stable for retries of the same extraction and distinct across extractions. Claim IDs and relationship IDs remain independent identifiers.

Each extraction response includes `resolution_history` with a policy snapshot and one field record per DTO field. A field record contains its resolution ID, evaluated claims, relationships, policy evaluation, final decision, chronological timeline, and replay history. Timeline events carry the policy version, value, acceptance status, rule tree, reason, and source document/page evidence when available.

NestJS appends extraction histories under `tender_extractions.fields.metadata.resolution_history.extractions`. Policy snapshots are recorded once per policy version/hash in `metadata.policy_history`. Current policy decisions remain available in `metadata.policy_resolution`; the existing bounded `metadata.policy_audit` remains additive.

## Replay workflow

`POST /extract/replay` accepts a stored `resolution_history` record. Omit `policy_snapshot` to use the currently configured policy. Supply a saved or future policy snapshot to compare another version. Replay evaluates only the claims and relationships already in that record.

The replay response contains the resulting decisions and a machine-readable `decision_diff`: added and removed accepted decisions, accepted value changes, policy reason/version changes, changed rule-tree outcomes, confidence changes, and changes in manual-review status. The response also returns history with replay events appended. The NestJS `POST /tender-info-sheets/:tenderId/extraction/replay` selects the stored extraction, runs the replay, and persists the appended history without replacing field values or user edits.

## Example metadata outline

```json
{
  "resolution_history": {
    "schema_version": 1,
    "latest_extraction_id": "request-id",
    "extractions": [{
      "extraction_id": "request-id",
      "policy_snapshot": {"policy_version": "1.0.0"},
      "fields": {
        "emdAmount": {
          "resolution_id": "uuid-v5",
          "claims": [],
          "relationships": [],
          "policy_evaluation": {},
          "final_decision": {},
          "timeline": [],
          "replay_history": []
        }
      }
    }]
  }
}
```

Historical extraction records are appended and retained. Replays append decisions and timeline entries; they do not overwrite the original final decision.
