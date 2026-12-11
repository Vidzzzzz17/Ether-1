# Ether-01 model evaluation harness

This is an offline comparison harness and an opt-in pre-promotion hook. It
does not call a model, execute generated code, or deploy anything. It is separate
from the hosted route smoke tests in `api/evals/quality.py`.

## Check a candidate

1. Freeze the tasks, prompts, tokenizer settings, decoding policy, and output
   budget before generating. Generate baseline and candidate answers on the same
   tasks and record the same benchmark format as the existing local
   `functional-benchmark/results.json`. Each row has `task`, `prompt`,
   `language`, `profile`, `answer`, `token_limit`, `generated_tokens`,
   `seconds`, and the boolean `ended` flag. The harness validates the paired
   task IDs, prompts, language, and limits; the operator must verify matching model
   and decoding configuration independently.
2. Generate a review sheet from the repository root:

   ```sh
   python api/evals/model_harness.py prepare --raw results.json --out review.json
   ```

3. Fill in each profile's `verdict` (`pass` or `fail`), `cases_attempted`,
   and an evidence note. Use the trusted functional test suite after reviewing
   any generated code, in an isolated environment. A functional pass requires
   every locked case. An unfinished generation can be graded as a failure
   without executing it. Java in the included suite is static-only: note what
   was reviewed and set executed cases to zero. Never substitute a syntax or
   static check for a functional pass. Don't edit hashes or grade kinds.
4. Run the gate before approving any model change:

   ```sh
   python api/evals/model_harness.py gate --raw results.json --review review.json
   ```

   Exit `0`: eligible for human review, not deployed. Exit `3`: blocked. Exit
   `2`: invalid or incomplete evidence. The harness requires at least
   three paired functional tasks. The candidate must pass more tasks than baseline,
   regress on none of the baseline's passing tasks, and complete every scored
   functional answer. Static-only passes do not improve the functional score.
   Timing is reported descriptively, not as evidence of a speedup.

The default profiles are `base` and `round2`. Other profiles in the raw file,
such as diagnostic prompt-only runs, are ignored. Choose a different pair with
`--baseline` and `--candidate`. To use a new held-out suite, agree its manifest
before running the models and pass it to both commands with `--suite`. Start
from [the default suite manifest](../api/evals/model_harness_suite.json). The
review is pinned to the declared suite and the paired outputs by hashes, not
signed or independently attested. Never commit private prompts or raw answers.

Run the harness tests:

```sh
python -m unittest discover -s api/tests -p test_model_harness.py
```
