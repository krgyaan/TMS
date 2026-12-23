#!/usr/bin/env python3
"""
VolksAI Extraction Evaluation Harness (Workstream E).

Runs extraction against `perf_samples/` using a hand-labeled `labels.json`
(or evaluates precomputed `--predictions` JSON for offline/CI runs).

Reports per-field:
  - exact
  - normalized
  - missing
  - wrong
  - unverified (evidence.status == "unverified")

Separates `reviewed: true` vs. `reviewed: false` labels and exits non-zero
if the `wrong` rate on `reviewed` labels exceeds `--max-wrong-rate`.
"""
from __future__ import annotations

import argparse
import json
import sys
import time
from collections import defaultdict
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Sequence

_VOLKSAI_ROOT = Path(__file__).resolve().parent.parent
if str(_VOLKSAI_ROOT) not in sys.path:
    sys.path.insert(0, str(_VOLKSAI_ROOT))

from app.services.normalizer import (
    normalize_date,
    normalize_duration,
    normalize_inr,
    normalize_percentage,
)


def _normalize_scalar_for_compare(val: Any) -> Any:
    if val is None:
        return None
    if isinstance(val, bool):
        return val
    if isinstance(val, (int, float)):
        return round(float(val), 4)
    s = str(val).strip()
    if not s:
        return None
    # Try percentage / INR / duration / date normalizers
    if "%" in s:
        p = normalize_percentage(s)
        if p.status == "ok" and p.value is not None:
            return round(float(p.value), 4)
    inr = normalize_inr(s, allow_zero=True)
    if inr.status in ("ok", "exempt") and inr.value is not None and any(c.isdigit() for c in s):
        return round(float(inr.value), 4)
    dur = normalize_duration(s)
    if dur.status == "ok" and dur.display:
        return dur.display.lower()
    dt = normalize_date(s)
    if dt.status == "ok" and dt.display:
        return dt.display
    return " ".join(s.lower().split())


def score_field(expected: Any, predicted_obj: Any) -> str:
    """
    Classify one field prediction against ground truth:
      - 'exact'
      - 'normalized'
      - 'unverified' (evidence.status == 'unverified')
      - 'missing'
      - 'wrong'
    """
    if isinstance(predicted_obj, dict):
        pred_val = predicted_obj.get("value")
        evidence = predicted_obj.get("evidence") if isinstance(predicted_obj.get("evidence"), dict) else {}
        ev_status = evidence.get("status")
    else:
        pred_val = predicted_obj
        ev_status = None

    if ev_status == "unverified" and pred_val is None:
        return "unverified"

    if expected is None:
        return "exact" if pred_val is None else "wrong"

    if pred_val is None or pred_val == "" or pred_val == []:
        return "missing"

    if pred_val == expected:
        return "exact"

    if _normalize_scalar_for_compare(pred_val) == _normalize_scalar_for_compare(expected):
        return "normalized"

    return "wrong"


def _empty_bucket() -> Dict[str, int]:
    return {"exact": 0, "normalized": 0, "missing": 0, "wrong": 0, "unverified": 0}


def _summarize_group(entries_results: List[Dict[str, Any]]) -> Dict[str, Any]:
    per_field: Dict[str, Dict[str, int]] = defaultdict(_empty_bucket)
    totals = _empty_bucket()
    total_latency_ms = 0
    total_cost_usd = 0.0
    total_in = 0
    total_out = 0
    total_cache_read = 0
    total_cache_create = 0

    for item in entries_results:
        for fname, outcome in item["field_outcomes"].items():
            per_field[fname][outcome] += 1
            totals[outcome] += 1
        total_latency_ms += int(item.get("latency_ms", 0) or 0)
        usage = item.get("llm_usage") or {}
        total_cost_usd += float(usage.get("total_cost_usd", 0.0) or 0.0)
        total_in += int(usage.get("total_input_tokens", 0) or 0)
        total_out += int(usage.get("total_output_tokens", 0) or 0)
        total_cache_read += int(usage.get("total_cache_read_tokens", 0) or 0)
        total_cache_create += int(usage.get("total_cache_creation_tokens", 0) or 0)

    total_scored = sum(totals.values())
    wrong_rate = round(totals["wrong"] / total_scored, 4) if total_scored > 0 else 0.0
    return {
        "tenders": len(entries_results),
        "totals": totals,
        "total_scored_fields": total_scored,
        "wrong_rate": wrong_rate,
        "per_field": dict(sorted(per_field.items())),
        "metrics": {
            "total_latency_ms": total_latency_ms,
            "avg_latency_ms": round(total_latency_ms / len(entries_results), 1) if entries_results else 0.0,
            "est_total_cost_usd": round(total_cost_usd, 6),
            "tokens_in": total_in,
            "tokens_out": total_out,
            "tokens_cache_read": total_cache_read,
            "tokens_cache_create": total_cache_create,
        },
    }


def _default_pipeline_extractor(samples_dir: Path) -> Callable[[Dict[str, Any]], Dict[str, Any]]:
    from app.routers.extract import _build_extract_response_from_infosheet
    from app.services.pdf_parent_ingest import ingest_parent_tender_pdf

    def _run(entry: Dict[str, Any]) -> Dict[str, Any]:
        pdf_path = samples_dir / entry["pdf"]
        atc_paths = [samples_dir / p for p in (entry.get("atc_pdfs") or [])]
        t0 = time.time()
        infosheet = ingest_parent_tender_pdf(
            job_id=f"eval_{entry['tender_id']}",
            pdf_path=pdf_path,
            original_filename=pdf_path.name,
            explicit_atc_paths=atc_paths,
        )
        return _build_extract_response_from_infosheet(
            infosheet_data=infosheet,
            has_atc_default=bool(atc_paths),
            start_time=t0,
        )

    return _run


def evaluate_dataset(
    labels: List[Dict[str, Any]],
    *,
    extractor: Callable[[Dict[str, Any]], Dict[str, Any]],
) -> Dict[str, Any]:
    reviewed_items: List[Dict[str, Any]] = []
    unreviewed_items: List[Dict[str, Any]] = []

    for entry in labels:
        response = extractor(entry)
        pred_fields = response.get("fields", {}) if isinstance(response, dict) else {}
        outcomes: Dict[str, str] = {}
        for fname, expected in (entry.get("fields") or {}).items():
            outcomes[fname] = score_field(expected, pred_fields.get(fname))
        record = {
            "tender_id": entry.get("tender_id"),
            "reviewed": bool(entry.get("reviewed", False)),
            "field_outcomes": outcomes,
            "latency_ms": response.get("processing_time_ms", 0) if isinstance(response, dict) else 0,
            "llm_usage": response.get("llm_usage") if isinstance(response, dict) else {},
        }
        if record["reviewed"]:
            reviewed_items.append(record)
        else:
            unreviewed_items.append(record)

    return {
        "reviewed": _summarize_group(reviewed_items),
        "unreviewed": _summarize_group(unreviewed_items),
    }


def _print_table(title: str, group: Dict[str, Any]) -> None:
    print(f"\n=== {title} (tenders={group['tenders']}, wrong_rate={group['wrong_rate']:.2%}) ===")
    print(f"{'Field':<32} | {'Exact':>5} | {'Norm':>5} | {'Miss':>5} | {'Wrong':>5} | {'Unver':>5}")
    print("-" * 74)
    for fname, counts in group["per_field"].items():
        print(
            f"{fname:<32} | {counts['exact']:>5} | {counts['normalized']:>5} | "
            f"{counts['missing']:>5} | {counts['wrong']:>5} | {counts['unverified']:>5}"
        )
    t = group["totals"]
    print("-" * 74)
    print(
        f"{'TOTAL':<32} | {t['exact']:>5} | {t['normalized']:>5} | "
        f"{t['missing']:>5} | {t['wrong']:>5} | {t['unverified']:>5}"
    )
    m = group["metrics"]
    print(
        f"Metrics: avg_latency_ms={m['avg_latency_ms']} est_cost_usd=${m['est_total_cost_usd']:.5f} "
        f"tokens_in={m['tokens_in']} out={m['tokens_out']} cache_read={m['tokens_cache_read']} cache_create={m['tokens_cache_create']}"
    )


def main(argv: Optional[Sequence[str]] = None) -> int:
    parser = argparse.ArgumentParser(description="Evaluate VolksAI extraction against hand-labeled perf_samples.")
    parser.add_argument("--labels", default=str(_VOLKSAI_ROOT / "perf_samples" / "labels.json"))
    parser.add_argument("--samples-dir", default=str(_VOLKSAI_ROOT / "perf_samples"))
    parser.add_argument("--predictions", default=None, help="Optional precomputed predictions JSON keyed by tender_id.")
    parser.add_argument("--max-wrong-rate", type=float, default=0.05, help="Fail if reviewed wrong_rate exceeds this threshold.")
    parser.add_argument("--output-json", default=None, help="Optional path to write full JSON report.")
    args = parser.parse_args(argv)

    labels_path = Path(args.labels)
    if not labels_path.is_file():
        print(f"ERROR: Labels file not found: {labels_path}", file=sys.stderr)
        return 2

    labels = json.loads(labels_path.read_text(encoding="utf-8"))
    if args.predictions:
        preds = json.loads(Path(args.predictions).read_text(encoding="utf-8"))
        extractor: Callable[[Dict[str, Any]], Dict[str, Any]] = lambda e: preds.get(e["tender_id"], {})
    else:
        extractor = _default_pipeline_extractor(Path(args.samples_dir))

    report = evaluate_dataset(labels, extractor=extractor)
    _print_table("REVIEWED LABELS", report["reviewed"])
    _print_table("UNREVIEWED LABELS", report["unreviewed"])

    if args.output_json:
        Path(args.output_json).write_text(json.dumps(report, indent=2), encoding="utf-8")

    reviewed_wrong_rate = report["reviewed"]["wrong_rate"]
    if report["reviewed"]["total_scored_fields"] > 0 and reviewed_wrong_rate > args.max_wrong_rate:
        print(
            f"\nFAIL: Reviewed wrong_rate ({reviewed_wrong_rate:.2%}) exceeded threshold ({args.max_wrong_rate:.2%}).",
            file=sys.stderr,
        )
        return 1

    print("\nPASS: Reviewed wrong_rate within threshold.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
