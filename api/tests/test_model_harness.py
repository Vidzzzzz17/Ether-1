import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

from api.evals import model_harness as h

SUITE = h.read_json(h.DEFAULT_SUITE)
BASE, CANDIDATE = "base", "round2"


def fixture():
    return [dict(task=task, profile=profile, language=spec["language"], prompt=f"Prompt {task}",
                 answer=f"Model text {task}/{profile}", generated_tokens=30,
                 token_limit=100, seconds=2.5, ended=True)
            for task, spec in SUITE["tasks"].items() for profile in (BASE, CANDIDATE)]


def grades(raw, base_pass=("rotate", "last_index"), candidate_pass=("rotate", "last_index")):
    review = h.prepare(raw, BASE, CANDIDATE, SUITE)
    for task, row in review["tasks"].items():
        for profile, answer in row["grades"].items():
            passes = task in (base_pass if profile == BASE else candidate_pass)
            answer.update(verdict="pass" if passes else "fail",
                          cases_attempted=SUITE["tasks"][task]["cases"],
                          note="Test fixture evidence")
    return review


class HarnessTests(unittest.TestCase):
    def test_tie_blocked_and_static_not_counted(self):
        raw = fixture()
        report = h.score(raw, grades(raw), BASE, CANDIDATE, SUITE)
        self.assertEqual(report["decision"], "blocked")
        self.assertEqual(report["functional_passes"], {"base": 1, "round2": 1})
        self.assertEqual((report["functional_tasks"], report["static_only_tasks"]), (3, 1))

    def test_better_candidate_eligible_for_review_not_auto_promoted(self):
        raw = fixture()
        review = grades(raw, candidate_pass=("rotate", "slice_prefix", "last_index"))
        report = h.score(raw, review, BASE, CANDIDATE, SUITE)
        self.assertEqual(report["decision"], "eligible_for_review")
        self.assertEqual(report["reasons"], [])

    def test_better_total_does_not_excuse_a_regression(self):
        raw = fixture()
        review = grades(raw, candidate_pass=("slice_prefix", "days_since", "last_index"))
        report = h.score(raw, review, BASE, CANDIDATE, SUITE)
        self.assertEqual(report["decision"], "blocked")
        self.assertEqual(report["regressions"], ["rotate"])

    def test_cut_off_candidate_cannot_be_passed_or_promoted(self):
        raw = fixture()
        next(r for r in raw if (r["task"], r["profile"]) == ("days_since", CANDIDATE))["ended"] = False
        review = grades(raw, candidate_pass=("rotate", "slice_prefix", "days_since"))
        with self.assertRaisesRegex(h.InvalidEvidence, "incomplete output cannot pass"):
            h.score(raw, review, BASE, CANDIDATE, SUITE)
        review["tasks"]["days_since"]["grades"][CANDIDATE].update(verdict="fail", cases_attempted=0)
        report = h.score(raw, review, BASE, CANDIDATE, SUITE)
        self.assertEqual(report["decision"], "blocked")
        self.assertEqual(report["candidate_incomplete"], ["days_since"])

    def test_missing_mismatched_and_duplicate_runs_rejected(self):
        raw = fixture()
        with self.assertRaisesRegex(h.InvalidEvidence, "Unmatched"):
            h.prepare(raw[:-1], BASE, CANDIDATE, SUITE)
        with self.assertRaisesRegex(h.InvalidEvidence, "locked suite"):
            h.prepare(raw[:-2], BASE, CANDIDATE, SUITE)
        with self.assertRaisesRegex(h.InvalidEvidence, "Duplicate"):
            h.prepare(raw + [raw[0]], BASE, CANDIDATE, SUITE)
        raw[0]["token_limit"] += 1
        with self.assertRaisesRegex(h.InvalidEvidence, "differs"):
            h.prepare(raw, BASE, CANDIDATE, SUITE)

    def test_manifest_cannot_be_reused_after_answer_change(self):
        raw = fixture()
        review = grades(raw)
        raw[0]["answer"] += " changed"
        with self.assertRaisesRegex(h.InvalidEvidence, "does not match"):
            h.score(raw, review, BASE, CANDIDATE, SUITE)

    def test_no_static_downgrade_or_partial_pass(self):
        raw = fixture()
        review = grades(raw)
        review["tasks"]["days_since"]["grade_kind"] = "static"
        with self.assertRaisesRegex(h.InvalidEvidence, "grade kind differs"):
            h.score(raw, review, BASE, CANDIDATE, SUITE)
        review = grades(raw)
        review["tasks"]["rotate"]["grades"][BASE]["cases_attempted"] = 3
        with self.assertRaisesRegex(h.InvalidEvidence, "all locked test cases"):
            h.score(raw, review, BASE, CANDIDATE, SUITE)

    def test_prompt_experiments_ignored_and_final_json_does_not_contain_answers(self):
        raw = fixture()
        extra = dict(raw[0], profile="round2-code-only", answer="private experiment")
        report = h.score(raw + [extra], grades(raw), BASE, CANDIDATE, SUITE)
        self.assertNotIn("Model text", json.dumps(report))
        self.assertNotIn("private experiment", json.dumps(report))

    def test_cli_exit_codes_for_blocked_invalid_and_eligible(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            rp, gp = root / "results.json", root / "review.json"
            raw = fixture()
            rp.write_text(json.dumps(raw), encoding="utf-8")
            script = Path(h.__file__)
            call = [sys.executable, str(script), "gate", "--raw", str(rp), "--review", str(gp)]
            prep = subprocess.run([sys.executable, str(script), "prepare", "--raw", str(rp)],
                                  text=True, capture_output=True, check=True)
            gp.write_text(prep.stdout, encoding="utf-8")
            self.assertEqual(subprocess.run(call, capture_output=True).returncode, 2)
            gp.write_text(json.dumps(grades(raw)), encoding="utf-8")
            self.assertEqual(subprocess.run(call, capture_output=True).returncode, 3)
            gp.write_text(json.dumps(grades(raw, candidate_pass=("rotate", "slice_prefix", "last_index"))),
                          encoding="utf-8")
            result = subprocess.run(call, text=True, capture_output=True)
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertEqual(json.loads(result.stdout)["decision"], "eligible_for_review")


if __name__ == "__main__":
    unittest.main()
