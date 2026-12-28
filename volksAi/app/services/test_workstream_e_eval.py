"""
Workstream E (Evaluation) unit tests for scripts/eval_extraction.py:
  - Per-field scoring: exact, normalized, missing, wrong, unverified
  - Separation of reviewed: true vs reviewed: false labels
  - Non-zero exit code when wrong-value rate on reviewed labels exceeds --max-wrong-rate
  - evidence.status == "unverified" counted explicitly as unverified (never silently dropped)
"""
import json
from pathlib import Path

import pytest

from scripts.eval_extraction import evaluate_dataset, main as eval_main, score_field


def test_score_field_exact_normalized_missing_wrong_unverified():
    # Exact match
    assert score_field(100000.0, {"value": 100000.0, "evidence": {"status": "verified"}}) == "exact"

    # Normalized match (e.g. float vs formatted string / case / whitespace)
    assert score_field("5%", {"value": "5.0%", "evidence": {"status": "verified"}}) == "normalized"
    assert score_field(150000, {"value": "Rs. 1,50,000/-", "evidence": {"status": "verified"}}) == "normalized"

    # Unverified (evidence.status == "unverified" takes precedence when value is nulled)
    assert score_field(
        5.0,
        {"value": None, "evidence": {"status": "unverified", "rejected_value": "50%", "reason": "out_of_bounds"}},
    ) == "unverified"

    # Missing (expected non-null, got null with non-unverified status)
    assert score_field(5.0, {"value": None, "evidence": {"status": "missing"}}) == "missing"

    # Wrong (expected 5.0, got 10.0)
    assert score_field(5.0, {"value": 10.0, "evidence": {"status": "verified"}}) == "wrong"


def test_evaluate_dataset_separates_reviewed_and_unreviewed():
    labels = [
        {
            "tender_id": "t_reviewed",
            "pdf": "reviewed.pdf",
            "reviewed": True,
            "fields": {
                "emdAmount": 100000.0,
                "pbgPercentage": 5.0,
                "ldPercentage": 0.5,
            },
        },
        {
            "tender_id": "t_unreviewed",
            "pdf": "unreviewed.pdf",
            "reviewed": False,
            "fields": {
                "emdAmount": 200000.0,
                "pbgPercentage": 10.0,
            },
        },
    ]

    def _fake_extractor(entry):
        if entry["tender_id"] == "t_reviewed":
            return {
                "fields": {
                    "emdAmount": {"value": 100000.0, "evidence": {"status": "verified"}},
                    "pbgPercentage": {"value": None, "evidence": {"status": "unverified", "reason": "quote_not_found"}},
                    "ldPercentage": {"value": None, "evidence": {"status": "missing"}},
                },
                "processing_time_ms": 120,
                "llm_usage": {"total_input_tokens": 500, "total_output_tokens": 50, "total_cost_usd": 0.001},
            }
        # Unreviewed has a wrong value — must NOT pollute reviewed wrong_rate
        return {
            "fields": {
                "emdAmount": {"value": 999999.0, "evidence": {"status": "verified"}},
                "pbgPercentage": {"value": 10.0, "evidence": {"status": "verified"}},
            },
            "processing_time_ms": 100,
            "llm_usage": {},
        }

    report = evaluate_dataset(labels, extractor=_fake_extractor)

    rev = report["reviewed"]
    unrev = report["unreviewed"]
    assert rev["tenders"] == 1
    assert unrev["tenders"] == 1
    assert rev["totals"]["exact"] == 1
    assert rev["totals"]["unverified"] == 1
    assert rev["totals"]["missing"] == 1
    assert rev["totals"]["wrong"] == 0
    assert rev["wrong_rate"] == 0.0

    assert unrev["totals"]["wrong"] == 1
    assert unrev["totals"]["exact"] == 1
    assert unrev["wrong_rate"] == 0.5


def test_eval_cli_exits_nonzero_when_reviewed_wrong_rate_exceeds_threshold(tmp_path):
    labels_path = tmp_path / "labels.json"
    preds_path = tmp_path / "preds.json"
    labels_path.write_text(
        json.dumps([
            {
                "tender_id": "t1",
                "pdf": "t1.pdf",
                "reviewed": True,
                "fields": {"emdAmount": 100000.0, "pbgPercentage": 5.0},
            }
        ]),
        encoding="utf-8",
    )
    preds_path.write_text(
        json.dumps({
            "t1": {
                "fields": {
                    "emdAmount": {"value": 100000.0, "evidence": {"status": "verified"}},
                    "pbgPercentage": {"value": 99.0, "evidence": {"status": "verified"}},
                },
                "processing_time_ms": 50,
            }
        }),
        encoding="utf-8",
    )

    # wrong_rate = 1/2 = 0.50 > 0.05 -> exit code 1
    rc_fail = eval_main([
        "--labels", str(labels_path),
        "--predictions", str(preds_path),
        "--max-wrong-rate", "0.05",
    ])
    assert rc_fail == 1

    # With higher threshold 0.60 -> exit code 0
    rc_pass = eval_main([
        "--labels", str(labels_path),
        "--predictions", str(preds_path),
        "--max-wrong-rate", "0.60",
    ])
    assert rc_pass == 0
