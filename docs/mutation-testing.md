# Mutation testing: scrape stop rule (FR-AGT-3, PRD bonus)

Stryker is JS-only, so the Python agent uses [mutmut](https://github.com/boxed/mutmut).
Scope: `scrape()` and `posted_date()` in `agent/src/nuworks_agent/scrape.py` (the stop rule).

Run on demand (about 2 s, so it stays out of `scripts/test.sh`):

```bash
bash scripts/mutate.sh
```

| Run                       | Mutants | Killed | Survived | Score |
| ------------------------- | ------- | ------ | -------- | ----- |
| Baseline (commit feba237) | 136     | 123    | 13       | 90.4% |
| After killer tests        | 136     | 136    | 0        | 100%  |

The 13 survivors were the `window_start` boundary (`>=`), the default delay bounds,
the `qualifications=""` argument and three error-message strings. Each now has a test
in `agent/tests/test_scrape.py`.
