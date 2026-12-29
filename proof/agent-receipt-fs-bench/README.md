# One matched public benchmark: serial vs delegated Codex

**All six independently checked artifacts passed; the serial run consumed fewer observed tokens and took half as long.** This is one intentionally small, controlled pair, not a universal recommendation about subagents.

Date: December 29, 2026. Codex CLI 0.180.0-alpha.5.1; GPT-6.2 Sol, low reasoning effort. [FS-Bench source at exact revision](https://github.com/forasoft/agentic-engineering/tree/480061f529fdf41b755e8d324f9e2733f2c35996/fs-bench), with three pre-existing public task checkers. Both runs received the exact same three upstream task specs and fresh directories. The serial run happened first. Checkers and reference code were not placed in either agent workspace; the agents were instructed to read only their task specs. No network or external repository changes requested.

| Metric | Serial | 3 delegated workers |
|---|---:|---:|
| Upstream checks passed | 3/3 | 3/3 |
| Root elapsed (seconds, payload endpoints) | 26 | 52 |
| Model responses (root + observed workers) | 6 | 31 |
| Input | 85,542 | 489,457 |
| Cached input | 79,678 | 463,429 |
| Uncached input | 5,864 | 26,028 |
| Output | 723 | 2,575 |
| Root-only input | 85,542 | 241,833 |
| Worker input | 0 | 247,624 |
| Worker uncached input | 0 | 18,439 |
| Completed worker-turn seconds (sum) | 0 | 66 |
| Covered worker clock seconds (union) | 0 | 32 |
| Observed completed wait tool calls | 0 | 7 |

The parallel run processed **4.44× uncached input** and took **2× root elapsed time** while both produced outputs passing these checkers. Its CLI root-turn usage reported 241,833 input tokens; the 247,624 additional input tokens came from separately attributed worker response records, not a bill. All three spawn calls explicitly used no inherited conversation history and the same model/effort. That makes the result interesting even with a reasonably scoped delegation strategy.

## Read the evidence

- [Anonymous aggregate and output SHA-256 hashes](aggregate.json).
- [Serial solutions](serial/) and [delegated solutions](parallel/). No prompts, unrelated user logs, raw account identifiers or local file paths exported.
- [Analysis engine and tests](../../receipts/) · [Browser tool](https://sravan27.github.io/money-27-proof/agent-receipts.html).

## Reproduce the independent checks

Clone the upstream repository at the linked exact revision. From the directory of this report, run each checker against both generated outputs (replace UPSTREAM with the local clone path). The checkers are pre-existing, not generated or changed by our agents.

```sh
for mode in serial parallel; do
  for task in t04_hls_master_playlist t10_rtp_sequence_loss t12_fix_segment_lookup; do
    python3 -B "UPSTREAM/fs-bench/tasks/$task/check.py" "$mode/$task.py"
  done
done
```

For a new model experiment, prepare clean directories using the three task.json prompt fields. Add one instruction per task to write its corresponding Python file. Disable web search and saved memories. Run the same model and low effort, once with subagents disabled and a serial instruction, once with three independent workers, short briefs, fork_turns none and no worker checker access. Collect root/worker JSONL logs into Agent Receipt, run the unchanged upstream checkers, and independently record both verdicts against these criteria.

## Interpretation

No dollar, subscription credit, quota or causal billing inference. One pair only, serial-first ordering and cache/runtime variation can affect the observed totals. The six passes establish these task checkers passed, not that each implementation is production-grade or behaviorally equivalent on all inputs. Larger, independent tasks could favor delegation. Seven wait calls are observed, not an estimate of wasted spend. This is a reproducible starting point for team-specific measurement, not a generalized speedup claim.
