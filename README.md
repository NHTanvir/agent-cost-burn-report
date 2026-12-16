# agent-cost-burn-report: reproducible Claude Code, Codex and Gemini CLI cost reports from local logs

```
npx agent-cost-burn-report --period last-month --group project --format md
npx agent-cost-burn-report --group branch --since 2026-12-01 --max-usd 50   # exit 4 if over
npx agent-cost-burn-report summary --share --alias tanvir --out me.json     # then: merge a.json b.json
```

Reads the session logs on your machine (Claude Code, Codex CLI, Gemini CLI, OpenCode), prices every token and prints a report. It never edits configs, installs hooks, runs a server or uploads anything; it writes only the file you name with `--out`.

- **Reproducible.** Prices come from a committed, dated snapshot (`prices/<date>.json`, filtered from LiteLLM's public JSON) or `--prices FILE`. Nothing refreshes by itself; `prices update` writes a new dated file and never overwrites one. The snapshot date is printed on every report, and the same inputs give byte-identical output. A model missing from the snapshot is listed as **unpriced**, never counted as $0.
- **Library first.** `scan()`, `price()`, `summarize()`, `render()`, `makeShare()` and `merge()` are exported with types; the CLI is a thin layer.
- **Team roll-up with files.** `summary --share` writes totals per day, tool and model (no prompts, paths, project or branch names). `merge a.json b.json` builds the team table. Aliases must be distinct.
- **Formats:** `md` (PR comment or `$GITHUB_STEP_SUMMARY`), `csv`, `json`, `html` (one file). **Groups:** `project`, `model`, `day`, `branch`, `tool`, `none`. **Periods:** `today`, `this-week`, `this-month`, `last-month`, `all`, `--since/--until`, in your local zone or `--tz`.

Exit codes: 0 ok, 2 usage, 3 no records found, 4 `--max-usd` exceeded.

## How each source is read

| Source | Where | Notes |
|---|---|---|
| Claude Code | `~/.claude/projects/**/*.jsonl` | The same response is logged several times while streaming; each message id + request id is counted once (the copy with most output). 1-hour cache writes use the 1-hour rate when the snapshot has one. |
| Codex CLI | `~/.codex/sessions/**/*.jsonl` | `token_count` events carry cumulative totals; the delta between events is billed once. Cached input is split out of input. |
| Gemini CLI | `~/.gemini/tmp/**/session-*.json` | Thinking and tool tokens are billed as output. |
| OpenCode | `~/.local/share/opencode/storage/message/**/msg_*.json` | Reasoning is billed as output. |

## Limits (read these)

- Claude Code is the source checked against real logs. The Codex, Gemini and OpenCode readers follow those tools' documented formats and were only exercised on test fixtures; check `sources` and a small period before trusting their totals.
- Costs are estimates at list prices: no discounts, batch pricing, priority tiers or subscription plans. Over-200k-token requests use the snapshot's higher rate when it lists one.
- Old logs that a tool has since rotated or deleted cannot be counted.

MIT licensed.
