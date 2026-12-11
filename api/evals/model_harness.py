"""Evidence-only promotion gate for paired Ether-01 model evaluations.

Consumes the local benchmark's results.json and reviewed functional grades.
Never runs generated answers, calls a provider, or deploys a model.
"""
import argparse
import hashlib
import json
import math
import re
import statistics
import sys
from pathlib import Path

SCHEMA = "ether-model-review-v1"
MIN_FUNCTIONAL_TASKS = 3
DEFAULT_SUITE = Path(__file__).with_name("model_harness_suite.json")
MAX_BYTES = 8 * 1024 * 1024
IDENT = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$")


class InvalidEvidence(ValueError):
    pass


def require(condition, detail):
    if not condition:
        raise InvalidEvidence(detail)


def sha(value):
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


def is_int(value, low, high):
    return type(value) is int and low <= value <= high


def read_json(path):
    with Path(path).open("rb") as stream:
        raw = stream.read(MAX_BYTES + 1)
    require(len(raw) <= MAX_BYTES, "Evidence file exceeds 8 MiB.")
    def unique(pairs):
        result = {}
        for key, value in pairs:
            require(key not in result, "Duplicate JSON object field.")
            result[key] = value
        return result
    return json.loads(raw, object_pairs_hook=unique)


def identifier(raw, name):
    require(isinstance(raw, str) and bool(IDENT.fullmatch(raw)), f"Invalid {name}.")
    return raw


def pairs(raw, base, candidate):
    identifier(base, "baseline profile")
    identifier(candidate, "candidate profile")
    require(base != candidate, "Baseline and candidate must differ.")
    require(isinstance(raw, list) and 0 < len(raw) <= 1000, "Expected a benchmark results array.")
    groups = {base: {}, candidate: {}}
    for row in raw:
        require(isinstance(row, dict), "Invalid generation row.")
        profile = identifier(row.get("profile"), "profile")
        if profile not in groups:
            continue  # Prompt experiments are not paired model evidence.
        task = identifier(row.get("task"), "task ID")
        prompt, answer = row.get("prompt"), row.get("answer")
        require(isinstance(prompt, str) and 0 < len(prompt) <= 30000, f"{task}: invalid prompt.")
        require(isinstance(answer, str) and len(answer) <= 100000, f"{task}: invalid answer.")
        language = identifier(row.get("language"), "language")
        cap, tokens = row.get("token_limit"), row.get("generated_tokens")
        require(is_int(cap, 1, 65536) and is_int(tokens, 0, cap), f"{task}: invalid token counts.")
        seconds = row.get("seconds")
        require(type(seconds) in (int, float) and 0 <= seconds <= 86400 and math.isfinite(seconds),
                f"{task}: invalid duration.")
        require(type(row.get("ended")) is bool, f"{task}: missing completion indicator.")
        require(task not in groups[profile], f"Duplicate generation for {task}/{profile}.")
        groups[profile][task] = {
            "language": language, "prompt_sha256": sha(prompt), "answer_sha256": sha(answer),
            "token_limit": cap, "generated_tokens": tokens, "ended": row["ended"], "seconds": seconds,
            "nonempty": bool(answer.strip()),
        }
    left, right = groups[base], groups[candidate]
    require(bool(left) and left.keys() == right.keys(), "Unmatched tasks; compare exactly the same task IDs.")
    for task in left:
        require(all(left[task][k] == right[task][k] for k in ("language", "prompt_sha256", "token_limit")),
                f"{task}: prompt, language, or token limit differs.")
    return {task: (left[task], right[task]) for task in sorted(left)}


def fingerprint(value):
    # Include completion flags and settings, not just answer content.
    return sha(json.dumps(value, ensure_ascii=True, separators=(",", ":"), sort_keys=True))


def validated(raw, base, candidate, suite):
    aligned = pairs(raw, base, candidate)
    require(isinstance(suite, dict), "Invalid suite manifest.")
    identifier(suite.get("suite_id"), "suite ID")
    tasks = suite.get("tasks")
    require(isinstance(tasks, dict) and tasks.keys() == aligned.keys(),
            "Benchmark does not match the locked suite task list.")
    for task, (left, _) in aligned.items():
        spec = tasks[task]
        require(isinstance(spec, dict) and spec.get("language") == left["language"] and
                spec.get("kind") in ("functional", "static") and
                is_int(spec.get("cases"), 1 if spec.get("kind") == "functional" else 0,
                       100000 if spec.get("kind") == "functional" else 0),
                f"{task}: invalid suite entry.")
    return aligned, tasks


def prepare(raw, base, candidate, suite):
    aligned, tasks = validated(raw, base, candidate, suite)
    return {
        "schema": SCHEMA, "baseline": base, "candidate": candidate,
        "paired_evidence_sha256": fingerprint(aligned), "suite_sha256": fingerprint(suite), "suite_id": suite["suite_id"],
        "tasks": {
            task: {
                "language": left["language"], "prompt_sha256": left["prompt_sha256"],
                "token_limit": left["token_limit"], "grade_kind": tasks[task]["kind"],
                "grades": {
                    profile: {
                        "answer_sha256": row["answer_sha256"], "verdict": "pending",
                        "cases_attempted": 0, "note": "",
                    }
                    for profile, row in ((base, left), (candidate, right))
                },
            }
            for task, (left, right) in aligned.items()
        },
    }


def score(raw, review, base, candidate, suite):
    aligned, tasks = validated(raw, base, candidate, suite)
    require(isinstance(review, dict) and review.get("schema") == SCHEMA and
            review.get("baseline") == base and review.get("candidate") == candidate,
            "Review schema or profiles do not match.")
    require(review.get("paired_evidence_sha256") == fingerprint(aligned),
            "Review does not match these benchmark outputs. Prepare a fresh review.")
    require(review.get("suite_sha256") == fingerprint(suite) and review.get("suite_id") == suite["suite_id"],
            "Review suite does not match the locked suite.")
    reviewed = review.get("tasks")
    require(isinstance(reviewed, dict) and reviewed.keys() == aligned.keys(),
            "Review must include each paired task exactly once.")
    details = {}
    regressions, candidate_incomplete = [], []
    totals = {base: 0, candidate: 0}
    counts = {"functional": 0, "static": 0}
    for task, (left, right) in aligned.items():
        entry = reviewed[task]
        require(isinstance(entry, dict), f"{task}: invalid review.")
        require(all(entry.get(k) == left[k] for k in ("language", "prompt_sha256", "token_limit")),
                f"{task}: reviewed inputs differ.")
        kind = entry.get("grade_kind")
        require(kind == tasks[task]["kind"], f"{task}: review grade kind differs from the locked suite.")
        grades = entry.get("grades")
        require(isinstance(grades, dict) and set(grades) == {base, candidate}, f"{task}: need both grades.")
        outcomes = {}
        counts[kind] += 1
        for profile, row in ((base, left), (candidate, right)):
            grade = grades[profile]
            require(isinstance(grade, dict) and grade.get("answer_sha256") == row["answer_sha256"],
                    f"{task}/{profile}: answer changed.")
            verdict, note, cases = grade.get("verdict"), grade.get("note"), grade.get("cases_attempted")
            require(verdict in ("pass", "fail") and isinstance(note, str) and 0 < len(note.strip()) <= 500,
                    f"{task}/{profile}: need a pass/fail grade and a short evidence note.")
            require(is_int(cases, 0, 100000), f"{task}/{profile}: invalid count of cases attempted.")
            incomplete = not row["ended"] or not row["nonempty"]
            require(verdict != "pass" or not incomplete, f"{task}/{profile}: incomplete output cannot pass.")
            require(kind != "functional" or cases > 0 or (verdict == "fail" and incomplete),
                    f"{task}/{profile}: functional grade requires executed cases unless generation failed.")
            require(cases <= tasks[task]["cases"], f"{task}/{profile}: more cases than the locked suite.")
            require(kind != "functional" or verdict != "pass" or cases == tasks[task]["cases"],
                    f"{task}/{profile}: a pass requires all locked test cases.")
            if kind == "functional" and verdict == "pass":
                totals[profile] += 1
            if kind == "functional" and profile == candidate and incomplete:
                candidate_incomplete.append(task)
            outcomes[profile] = {
                "verdict": verdict, "cases_attempted": cases, "ended": row["ended"],
                "generated_tokens": row["generated_tokens"], "seconds": row["seconds"],
            }
        if outcomes[base]["verdict"] == "pass" and outcomes[candidate]["verdict"] == "fail":
            regressions.append(task)
        details[task] = {"grade_kind": kind, "profiles": outcomes}
    reasons = []
    if counts["functional"] < MIN_FUNCTIONAL_TASKS:
        reasons.append(f"Need at least {MIN_FUNCTIONAL_TASKS} paired functional tasks.")
    if totals[candidate] <= totals[base]:
        reasons.append("Candidate did not pass more functional tasks than baseline.")
    if regressions:
        reasons.append("Previously passing tasks regressed.")
    if candidate_incomplete:
        reasons.append("Candidate left functional answers unfinished.")
    return {
        "decision": "blocked" if reasons else "eligible_for_review", "suite_id": suite["suite_id"],
        "baseline": base, "candidate": candidate, "functional_passes": totals,
        "functional_tasks": counts["functional"], "static_only_tasks": counts["static"],
        "regressions": regressions, "candidate_incomplete": candidate_incomplete, "reasons": reasons,
        "median_observed_seconds": {
            profile: round(statistics.median(row["profiles"][profile]["seconds"] for row in details.values()), 3)
            for profile in (base, candidate)
        },
        "timing_note": "Single observed runs only; medians do not establish a speedup.",
        "tasks": details,
    }


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["prepare", "gate"])
    parser.add_argument("--raw", required=True, help="Local benchmark results.json")
    parser.add_argument("--baseline", default="base")
    parser.add_argument("--candidate", default="round2")
    parser.add_argument("--suite", default=str(DEFAULT_SUITE), help="Locked evaluation suite JSON")
    parser.add_argument("--review", help="Filled review JSON; required for gate")
    parser.add_argument("--out", help="Write JSON to a new file instead of stdout")
    args = parser.parse_args(argv)
    try:
        raw = read_json(args.raw)
        suite = read_json(args.suite)
        if args.action == "prepare":
            result = prepare(raw, args.baseline, args.candidate, suite)
            exit_code = 0
        else:
            require(bool(args.review), "Provide --review for gate.")
            result = score(raw, read_json(args.review), args.baseline, args.candidate, suite)
            exit_code = 0 if result["decision"] == "eligible_for_review" else 3
        body = json.dumps(result, indent=2, ensure_ascii=True, allow_nan=False) + "\n"
        if args.out:
            with Path(args.out).open("x", encoding="utf-8") as stream:
                stream.write(body)
        else:
            sys.stdout.write(body)
        return exit_code
    except (OSError, ValueError) as error:
        print(f"Model harness: {error}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
