export type Tool = "claude" | "codex" | "gemini" | "opencode";

/** One billable model call, normalised across tools. Input excludes cache reads and writes. */
export interface UsageRecord {
  tool: Tool;
  session: string;
  ts: string;
  model: string;
  project: string;
  branch: string;
  input: number;
  output: number;
  cache_read: number;
  cache_write: number;
  /** The part of cache_write billed at the 1-hour rate (Claude only). */
  cache_write_1h: number;
}

export const projectName = (cwd: string | undefined): string =>
  (cwd ?? "")
    .replace(/[\\/]+$/, "")
    .split(/[\\/]/)
    .pop() || "(unknown)";

export const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0);
