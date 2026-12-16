import { readFileSync } from "node:fs";
import { join } from "node:path";
import { walk } from "../fs.ts";
import { num, type UsageRecord } from "../records.ts";

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" ? (v as Obj) : {});

export const geminiDir = (override?: string): string =>
  override ?? join(process.env.GEMINI_HOME ?? join(process.env.HOME ?? "", ".gemini"), "tmp");

/**
 * Gemini CLI session files hold `messages[]`; model replies carry `tokens: {input, output, cached, thoughts, tool}`.
 * `input` includes cached tokens; thinking and tool tokens are billed as output. (Format from the Gemini CLI source,
 * not yet checked against a real session on this machine.)
 */
export function readGemini(dir?: string): UsageRecord[] {
  const out: UsageRecord[] = [];
  for (const file of walk(geminiDir(dir), /^(?:session-.*|checkpoint-.*)?\.json$|^session-.*\.json$/)) {
    let data: Obj;
    try {
      data = JSON.parse(readFileSync(file, "utf8")) as Obj;
    } catch {
      continue;
    }
    if (!Array.isArray(data.messages)) continue;
    const project = file.split(/[\\/]/).slice(-3, -2)[0]?.slice(0, 8) ?? "(unknown)";
    for (const m of data.messages as Obj[]) {
      const t = obj(m.tokens);
      if (Object.keys(t).length === 0 || typeof m.model !== "string") continue;
      const cached = num(t.cached);
      out.push({
        tool: "gemini",
        session: String(data.sessionId ?? file),
        ts: String(m.timestamp ?? data.startTime ?? ""),
        model: m.model,
        project,
        branch: "(none)",
        input: Math.max(num(t.input) - cached, 0),
        output: num(t.output) + num(t.thoughts) + num(t.tool),
        cache_read: cached,
        cache_write: 0,
        cache_write_1h: 0,
      });
    }
  }
  return out;
}
