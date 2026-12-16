import { join } from "node:path";
import { jsonLines, walk } from "../fs.ts";
import { num, projectName, type UsageRecord } from "../records.ts";

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" ? (v as Obj) : {});

export const codexDir = (override?: string): string =>
  override ?? join(process.env.CODEX_HOME ?? join(process.env.HOME ?? "", ".codex"), "sessions");

/**
 * Codex rollouts carry `token_count` events with cumulative `total_token_usage`. Each event is billed as the
 * delta from the previous total, so repeated identical events count once. `input_tokens` includes cached input.
 */
export function readCodex(dir?: string): UsageRecord[] {
  const out: UsageRecord[] = [];
  for (const file of walk(codexDir(dir), /\.jsonl$/)) {
    let session = file;
    let project = "(unknown)";
    let model = "";
    let last = { input: 0, cached: 0, output: 0 };
    for (const row of jsonLines(file)) {
      const payload = obj(row.payload);
      if (row.type === "session_meta") {
        session = String(payload.id ?? file);
        project = projectName(typeof payload.cwd === "string" ? payload.cwd : undefined);
      } else if (row.type === "turn_context" && typeof payload.model === "string") model = payload.model;
      else if (row.type === "event_msg" && payload.type === "token_count") {
        const total = obj(obj(payload.info).total_token_usage);
        if (Object.keys(total).length === 0) continue;
        const now = {
          input: num(total.input_tokens),
          cached: num(total.cached_input_tokens),
          output: num(total.output_tokens),
        };
        const d = {
          input: now.input - last.input,
          cached: now.cached - last.cached,
          output: now.output - last.output,
        };
        if (d.input < 0 || d.output < 0) {
          last = now; // the counter restarted; do not bill a negative delta
          continue;
        }
        if (d.input === 0 && d.output === 0 && d.cached === 0) continue;
        last = now;
        out.push({
          tool: "codex",
          session,
          ts: String(row.timestamp ?? ""),
          model: model || "unknown",
          project,
          branch: "(none)",
          input: Math.max(d.input - d.cached, 0),
          output: d.output,
          cache_read: Math.max(d.cached, 0),
          cache_write: 0,
          cache_write_1h: 0,
        });
      }
    }
  }
  return out;
}
