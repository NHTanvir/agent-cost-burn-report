import { readFileSync } from "node:fs";
import { join } from "node:path";
import { walk } from "../fs.ts";
import { num, projectName, type UsageRecord } from "../records.ts";

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" ? (v as Obj) : {});

export const opencodeDir = (override?: string): string =>
  override ??
  join(
    process.env.XDG_DATA_HOME ?? join(process.env.HOME ?? "", ".local", "share"),
    "opencode",
    "storage",
    "message",
  );

/**
 * OpenCode stores one JSON file per message: assistant messages have `modelID`, `tokens: {input, output, reasoning,
 * cache: {read, write}}` and `time.created` in ms. Reasoning is billed as output. (Format from OpenCode's storage
 * layout, not yet checked against a real install on this machine.)
 */
export function readOpencode(dir?: string): UsageRecord[] {
  const out: UsageRecord[] = [];
  for (const file of walk(opencodeDir(dir), /^msg_.*\.json$/)) {
    let m: Obj;
    try {
      m = JSON.parse(readFileSync(file, "utf8")) as Obj;
    } catch {
      continue;
    }
    const t = obj(m.tokens);
    if (m.role !== "assistant" || Object.keys(t).length === 0 || typeof m.modelID !== "string") continue;
    const cache = obj(t.cache);
    const created = num(obj(m.time).created);
    out.push({
      tool: "opencode",
      session: String(m.sessionID ?? ""),
      ts: created ? new Date(created).toISOString() : "",
      model: m.modelID,
      project: projectName(typeof obj(m.path).cwd === "string" ? (obj(m.path).cwd as string) : undefined),
      branch: "(none)",
      input: num(t.input),
      output: num(t.output) + num(t.reasoning),
      cache_read: num(cache.read),
      cache_write: num(cache.write),
      cache_write_1h: 0,
    });
  }
  return out;
}
