import type { Tool, UsageRecord } from "./records.ts";
import { readClaude } from "./sources/claude.ts";
import { readCodex } from "./sources/codex.ts";
import { readGemini } from "./sources/gemini.ts";
import { readOpencode } from "./sources/opencode.ts";

export { dayOf, type Period, resolvePeriod } from "./period.ts";
export {
  filterLitellm,
  loadSnapshot,
  lookup,
  price,
  type Rates,
  type Snapshot,
  writeSnapshot,
} from "./prices.ts";
export type { Tool, UsageRecord } from "./records.ts";
export { type Format, render } from "./render/index.ts";
export { type Merged, makeShare, merge, parseShare, type Share } from "./share.ts";
export { type Group, type Report, type Row, summarize } from "./summarize.ts";

export interface ScanOptions {
  tools?: Tool[];
  dirs?: Partial<Record<Tool, string>>;
}

/** Read usage from every source that has logs on this machine. */
export function scan(opts: ScanOptions = {}): {
  records: UsageRecord[];
  found: Partial<Record<Tool, number>>;
} {
  const readers: Record<Tool, (dir?: string) => UsageRecord[]> = {
    claude: readClaude,
    codex: readCodex,
    gemini: readGemini,
    opencode: readOpencode,
  };
  const records: UsageRecord[] = [];
  const found: Partial<Record<Tool, number>> = {};
  for (const tool of opts.tools ?? (Object.keys(readers) as Tool[])) {
    const rows = readers[tool](opts.dirs?.[tool]);
    if (rows.length) found[tool] = rows.length;
    records.push(...rows);
  }
  return { records, found };
}
