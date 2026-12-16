import { join } from "node:path";
import { jsonLines, walk } from "../fs.ts";
import { num, projectName, type UsageRecord } from "../records.ts";

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" ? (v as Obj) : {});

export const claudeDir = (override?: string): string =>
  override ?? join(process.env.CLAUDE_CONFIG_DIR ?? join(process.env.HOME ?? "", ".claude"), "projects");

/**
 * Claude Code writes the same API response several times while streaming (and again when a session is
 * resumed). Each response is keyed by message id + request id; the copy with the most output tokens wins.
 */
export function readClaude(dir?: string): UsageRecord[] {
  const best = new Map<string, UsageRecord>();
  for (const file of walk(claudeDir(dir), /\.jsonl$/)) {
    for (const row of jsonLines(file)) {
      if (row.type !== "assistant") continue;
      const message = obj(row.message);
      const usage = obj(message.usage);
      if (!message.model || Object.keys(usage).length === 0 || message.model === "<synthetic>") continue;
      const creation = obj(usage.cache_creation);
      const write = num(usage.cache_creation_input_tokens);
      const record: UsageRecord = {
        tool: "claude",
        session: String(row.sessionId ?? ""),
        ts: String(row.timestamp ?? ""),
        model: String(message.model),
        project: projectName(typeof row.cwd === "string" ? row.cwd : undefined),
        branch: String(row.gitBranch ?? "") || "(none)",
        input: num(usage.input_tokens),
        output: num(usage.output_tokens),
        cache_read: num(usage.cache_read_input_tokens),
        cache_write: write,
        cache_write_1h: Math.min(write, num(creation.ephemeral_1h_input_tokens)),
      };
      const id = message.id ? `${message.id}:${row.requestId ?? ""}` : `${row.uuid ?? file}:${row.timestamp}`;
      const before = best.get(id);
      if (!before || record.output >= before.output) best.set(id, record);
    }
  }
  return [...best.values()];
}
