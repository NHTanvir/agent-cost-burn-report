import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { UsageRecord } from "./records.ts";

export interface Rates {
  input: number;
  output: number;
  cache_read?: number;
  cache_write?: number;
  cache_write_1h?: number;
  /** Rates that replace the above when one request's prompt exceeds 200k tokens. */
  above_200k?: Partial<Pick<Rates, "input" | "output" | "cache_read" | "cache_write">>;
}

export interface Snapshot {
  snapshot: string;
  source: string;
  models: Record<string, Rates>;
}

export class PriceError extends Error {}

function packageRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 6; i++) {
    try {
      if (
        (JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as { name?: string }).name ===
        "agent-cost-burn-report"
      )
        return dir;
    } catch {
      // keep walking up
    }
    dir = dirname(dir);
  }
  throw new PriceError("cannot find the package folder (prices/ would be missing)");
}

export const bundledDir = (): string => join(packageRoot(), "prices");

function validate(data: unknown, where: string): Snapshot {
  const s = data as Snapshot;
  if (!s || typeof s.snapshot !== "string" || typeof s.models !== "object" || s.models === null)
    throw new PriceError(`${where} is not a price snapshot (needs "snapshot" and "models")`);
  return s;
}

/** A price file you name, or the newest dated file in the bundled prices/ folder. Nothing is fetched. */
export function loadSnapshot(file?: string, dir = bundledDir()): Snapshot {
  if (file) {
    try {
      return validate(JSON.parse(readFileSync(file, "utf8")), file);
    } catch (error) {
      if (error instanceof PriceError) throw error;
      throw new PriceError(`cannot read price file ${file}: ${(error as Error).message}`);
    }
  }
  const files = existsSync(dir)
    ? readdirSync(dir)
        .filter((n) => /^\d{4}-\d{2}-\d{2}\.json$/.test(n))
        .sort()
    : [];
  const newest = files.at(-1);
  if (!newest) throw new PriceError(`no price snapshot in ${dir}. Run: agent-cost-burn-report prices update`);
  return validate(JSON.parse(readFileSync(join(dir, newest), "utf8")), join(dir, newest));
}

/** Find a model's rates: exact name, then without a trailing date, then without a provider prefix. */
export function lookup(snapshot: Snapshot, model: string): Rates | undefined {
  const names = [
    model,
    model.replace(/-\d{8}$/, ""),
    model.replace(/@.*$/, ""),
    model.replace(/^[^/]+\//, ""),
    model.replace(/-latest$/, ""),
  ];
  for (const n of names) if (snapshot.models[n]) return snapshot.models[n];
  return undefined;
}

export interface Priced {
  usd: number;
  priced: boolean;
}

/** Cost of one record. A model missing from the snapshot is unpriced, never $0. */
export function price(record: UsageRecord, snapshot: Snapshot): Priced {
  const r = lookup(snapshot, record.model);
  if (!r) return { usd: 0, priced: false };
  const big = record.input + record.cache_read + record.cache_write > 200_000 && r.above_200k;
  const rate = (k: "input" | "output" | "cache_read" | "cache_write"): number =>
    big && r.above_200k?.[k] !== undefined
      ? (r.above_200k[k] as number)
      : (r[k] ?? (k === "cache_read" || k === "cache_write" ? r.input : 0));
  const w1h = Math.min(record.cache_write_1h, record.cache_write);
  const write1h = r.cache_write_1h ?? rate("cache_write");
  const usd =
    record.input * rate("input") +
    record.output * rate("output") +
    record.cache_read * rate("cache_read") +
    (record.cache_write - w1h) * rate("cache_write") +
    w1h * write1h;
  return { usd, priced: true };
}

const WANTED = /^(?:claude-|gpt-|o[134](?:-|$)|gemini-|codex-|grok-|deepseek-|qwen)/;

/** Reduce LiteLLM's public price JSON to the chat models these tools use. */
export function filterLitellm(raw: Record<string, Record<string, unknown>>, date: string): Snapshot {
  const models: Record<string, Rates> = {};
  const n = (v: unknown): number | undefined => (typeof v === "number" ? v : undefined);
  for (const [key, v] of Object.entries(raw)) {
    const name = key.replace(/^(?:gemini|anthropic|openai)\//, "");
    if (!WANTED.test(name) || (key.includes("/") && !/^(?:gemini|anthropic|openai)\//.test(key))) continue;
    if (v.mode !== undefined && v.mode !== "chat" && v.mode !== "responses") continue;
    const input = n(v.input_cost_per_token);
    const output = n(v.output_cost_per_token);
    if (input === undefined || output === undefined) continue;
    const rates: Rates = { input, output };
    const read = n(v.cache_read_input_token_cost);
    const write = n(v.cache_creation_input_token_cost);
    const write1h = n(v.cache_creation_input_token_cost_above_1hr);
    if (read !== undefined) rates.cache_read = read;
    if (write !== undefined) rates.cache_write = write;
    if (write1h !== undefined) rates.cache_write_1h = write1h;
    const above: NonNullable<Rates["above_200k"]> = {};
    for (const [k, f] of [
      ["input", "input_cost_per_token_above_200k_tokens"],
      ["output", "output_cost_per_token_above_200k_tokens"],
      ["cache_read", "cache_read_input_token_cost_above_200k_tokens"],
      ["cache_write", "cache_creation_input_token_cost_above_200k_tokens"],
    ] as const) {
      const x = n(v[f]);
      if (x !== undefined) above[k] = x;
    }
    if (Object.keys(above).length) rates.above_200k = above;
    if (!models[name]) models[name] = rates;
  }
  const sorted = Object.fromEntries(Object.entries(models).sort(([a], [b]) => a.localeCompare(b)));
  return {
    snapshot: date,
    source: "https://github.com/BerriAI/litellm/blob/main/model_prices_and_context_window.json",
    models: sorted,
  };
}

/** Write prices/<date>.json. An existing file is never overwritten. */
export function writeSnapshot(dir: string, snap: Snapshot): string {
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `${snap.snapshot}.json`);
  if (existsSync(file))
    throw new PriceError(
      `${file} already exists; snapshots are never overwritten. Use --prices to pick a file, or try again on another day`,
    );
  writeFileSync(file, `${JSON.stringify(snap, null, 2)}\n`);
  return file;
}
