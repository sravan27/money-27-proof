# Agent Receipt

[Run locally in the browser](https://sravan27.github.io/money-27-proof/agent-receipts.html) · [synthetic demo](https://sravan27.github.io/money-27-proof/agent-receipts.html#demo)

This is not a subscription-meter estimator. It answers: what resource use is observed for a single root task, and how does its root work compare with explicitly linked worker turns? A matched experiment must independently evaluate both outputs against the same criteria. The manual outcome gate defaults to unassessed; it never infers correctness from a completion event.

## CLI

Node.js 20+; no external dependencies. Download this repository and run:

```sh
node receipts/cli.cjs ~/.codex/sessions > local-receipt.json
node --test receipts/engine.test.cjs
```

Or pass selected JSONL files. Include all relevant root and worker files. The CLI scans recursively and skips symbolic links. The browser reads up to 100 selected JSONL files. Input stays local; no prompts, project paths, commands, account IDs, session IDs, response IDs, or raw logs in exports. Review redacted aggregate evidence before sharing.

## Evidence rules

- Modern response-ID rows with explicit root/turn/thread attribution only. Conflicting repeated response IDs and ambiguous turn/thread associations excluded. No extrapolation from legacy cumulative records.
- Each root/turn is linked by explicit identifiers. Non-root turns are classified as subagents only when session metadata identifies their thread as a subagent; unknown linked workers stay separate.
- Completion means a unique structured lifecycle completion with compatible observed starts. Copied history and repeated lifecycle rows are deduplicated using payload times, never serialization times. An observed completion plus a replayed or earlier abort is reported in coverage; a conflict is not inferred to be a clean completion.
- Root elapsed uses recorded lifecycle endpoints. Agent-turn seconds sum completed subagent intervals; the union is their covered clock duration, not active compute. It can extend after the root. Incomplete/missing or unattributed activity may be absent.
- Cached and uncached input, output, and reasoning counts are separated; cached input and reasoning are subsets. No subscription usage, credit or dollar claims.
- The optional two-run comparison is descriptive until both outputs are independently marked passing against the same criteria. Even then, an observed difference is not a causal estimate or a guarantee of future savings.

The tool is independent, not affiliated with OpenAI. For teams interested in a controlled workflow comparison and a concrete improvement, see the [private audit scope](https://sravan27.github.io/money-27-proof/agent-cost-leak-audit.html).

## Real paired run

[FS-Bench serial vs delegated example](../proof/agent-receipt-fs-bench/README.md): all six checkers passed; this sample favors serial execution. Includes generated outputs, hashes, and anonymous aggregate.
