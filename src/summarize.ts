import { dayOf, type Period } from "./period.ts";
import { price, type Snapshot } from "./prices.ts";
import type { Tool, UsageRecord } from "./records.ts";

export type Group = "project" | "model" | "day" | "branch" | "tool" | "none";
export const GROUPS: Group[] = ["project", "model", "day", "branch", "tool", "none"];

export interface Row {
  key: string;
  records: number;
  input: number;
  output: number;
  cache_read: number;
  cache_write: number;
  usd: number;
}

export interface Report {
  period: Period;
  group: Group;
  snapshot: string;
  sources: Partial<Record<Tool, number>>;
  rows: Row[];
  total: Row;
  /** Tokens for models the snapshot has no price for, by model. These are not counted in `usd`. */
  unpriced: Record<string, number>;
  unpricedTokens: number;
}

const round = (n: number): number => Math.round(n * 1e6) / 1e6;
const blank = (key: string): Row => ({
  key,
  records: 0,
  input: 0,
  output: 0,
  cache_read: 0,
  cache_write: 0,
  usd: 0,
});

export function keyOf(r: UsageRecord, group: Group, tz?: string): string {
  switch (group) {
    case "project":
      return r.project;
    case "model":
      return r.model;
    case "day":
      return dayOf(r.ts, tz) || "(no date)";
    case "branch":
      return r.branch;
    case "tool":
      return r.tool;
    default:
      return "all";
  }
}

/** Filter by period (calendar days in `tz`), group, price, and sort deterministically. */
export function summarize(
  records: UsageRecord[],
  snapshot: Snapshot,
  opts: { period: Period; group?: Group; tz?: string; tools?: Tool[] },
): Report {
  const group = opts.group ?? "none";
  const rows = new Map<string, Row>();
  const sources: Partial<Record<Tool, number>> = {};
  const unpriced: Record<string, number> = {};
  const total = blank("total");
  for (const r of records) {
    if (opts.tools && !opts.tools.includes(r.tool)) continue;
    const day = dayOf(r.ts, opts.tz);
    if (!day || day < opts.period.since || day > opts.period.until) continue;
    sources[r.tool] = (sources[r.tool] ?? 0) + 1;
    const p = price(r, snapshot);
    const tokens = r.input + r.output + r.cache_read + r.cache_write;
    if (!p.priced) unpriced[r.model] = (unpriced[r.model] ?? 0) + tokens;
    const k = keyOf(r, group, opts.tz);
    const row = rows.get(k) ?? blank(k);
    for (const t of [row, total]) {
      t.records += 1;
      t.input += r.input;
      t.output += r.output;
      t.cache_read += r.cache_read;
      t.cache_write += r.cache_write;
      t.usd += p.usd;
    }
    rows.set(k, row);
  }
  const list = [...rows.values()].map((x) => ({ ...x, usd: round(x.usd) }));
  list.sort(
    group === "day"
      ? (a, b) => a.key.localeCompare(b.key)
      : (a, b) => b.usd - a.usd || a.key.localeCompare(b.key),
  );
  const sortedUnpriced = Object.fromEntries(Object.entries(unpriced).sort(([a], [b]) => a.localeCompare(b)));
  return {
    period: opts.period,
    group,
    snapshot: snapshot.snapshot,
    sources,
    rows: list,
    total: { ...total, usd: round(total.usd) },
    unpriced: sortedUnpriced,
    unpricedTokens: Object.values(unpriced).reduce((a, b) => a + b, 0),
  };
}
