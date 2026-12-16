import { dayOf, type Period } from "./period.ts";
import { price, type Snapshot } from "./prices.ts";
import type { Tool, UsageRecord } from "./records.ts";

export const SCHEMA = 1;

export interface ShareRow {
  day: string;
  tool: Tool;
  model: string;
  input: number;
  output: number;
  cache_read: number;
  cache_write: number;
  usd: number;
  unpriced?: true;
}

export interface Share {
  schema: number;
  alias: string;
  period: string;
  price_snapshot: string;
  rows: ShareRow[];
}

export interface Merged {
  schema: number;
  merged: true;
  members: { alias: string; period: string; price_snapshot: string }[];
  rows: (ShareRow & { alias: string })[];
}

export class ShareError extends Error {}

const round = (n: number): number => Math.round(n * 1e6) / 1e6;

/** Totals per day, tool and model only: no prompts, paths, project or branch names ever enter the file. */
export function makeShare(
  records: UsageRecord[],
  snapshot: Snapshot,
  opts: { alias: string; period: Period; tz?: string },
): Share {
  const map = new Map<string, ShareRow>();
  for (const r of records) {
    const day = dayOf(r.ts, opts.tz);
    if (!day || day < opts.period.since || day > opts.period.until) continue;
    const key = `${day}\0${r.tool}\0${r.model}`;
    const row = map.get(key) ?? {
      day,
      tool: r.tool,
      model: r.model,
      input: 0,
      output: 0,
      cache_read: 0,
      cache_write: 0,
      usd: 0,
    };
    const p = price(r, snapshot);
    row.input += r.input;
    row.output += r.output;
    row.cache_read += r.cache_read;
    row.cache_write += r.cache_write;
    row.usd += p.usd;
    if (!p.priced) row.unpriced = true;
    map.set(key, row);
  }
  const rows = [...map.values()]
    .map((x) => ({ ...x, usd: round(x.usd) }))
    .sort(
      (a, b) => a.day.localeCompare(b.day) || a.tool.localeCompare(b.tool) || a.model.localeCompare(b.model),
    );
  return {
    schema: SCHEMA,
    alias: opts.alias,
    period: opts.period.label,
    price_snapshot: snapshot.snapshot,
    rows,
  };
}

export function parseShare(text: string, where: string): Share {
  let data: Share;
  try {
    data = JSON.parse(text) as Share;
  } catch {
    throw new ShareError(`${where} is not valid JSON`);
  }
  if (data.schema !== SCHEMA)
    throw new ShareError(`${where} has schema ${String(data.schema)}; this version reads schema ${SCHEMA}`);
  if (typeof data.alias !== "string" || !Array.isArray(data.rows))
    throw new ShareError(`${where} is not a share file (needs alias and rows)`);
  return data;
}

/** Combine share files from several people. Aliases must be distinct so nobody is counted twice. */
export function merge(shares: Share[]): Merged {
  const seen = new Set<string>();
  for (const s of shares) {
    if (seen.has(s.alias))
      throw new ShareError(
        `two share files use the alias "${s.alias}"; rename one with --alias so nobody is counted twice`,
      );
    seen.add(s.alias);
  }
  const rows = shares
    .flatMap((s) => s.rows.map((r) => ({ ...r, alias: s.alias })))
    .sort(
      (a, b) =>
        a.alias.localeCompare(b.alias) ||
        a.day.localeCompare(b.day) ||
        a.tool.localeCompare(b.tool) ||
        a.model.localeCompare(b.model),
    );
  return {
    schema: SCHEMA,
    merged: true,
    members: shares.map((s) => ({ alias: s.alias, period: s.period, price_snapshot: s.price_snapshot })),
    rows,
  };
}

export function mergedRows(m: Merged): { key: string; usd: number; tokens: number }[] {
  const by = new Map<string, { key: string; usd: number; tokens: number }>();
  for (const r of m.rows) {
    const x = by.get(r.alias) ?? { key: r.alias, usd: 0, tokens: 0 };
    x.usd += r.usd;
    x.tokens += r.input + r.output + r.cache_read + r.cache_write;
    by.set(r.alias, x);
  }
  return [...by.values()]
    .map((x) => ({ ...x, usd: round(x.usd) }))
    .sort((a, b) => b.usd - a.usd || a.key.localeCompare(b.key));
}
