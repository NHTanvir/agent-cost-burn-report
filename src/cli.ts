import { readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { scan, type Tool } from "./index.ts";
import { PeriodError, resolvePeriod } from "./period.ts";
import { bundledDir, filterLitellm, loadSnapshot, PriceError, writeSnapshot } from "./prices.ts";
import { FORMATS, type Format, render } from "./render/index.ts";
import { makeShare, merge, mergedRows, parseShare, ShareError } from "./share.ts";
import { GROUPS, type Group, summarize } from "./summarize.ts";

export interface Io {
  out(text: string): void;
  err(text: string): void;
  now?: () => Date;
  fetchText?: (url: string) => Promise<string>;
}

export const COMMANDS: [string, string][] = [
  ["[report] [--period P] [--group G] [--format F]", "Cost report from local logs (the default command)"],
  [
    "summary --share --alias NAME [--out FILE]",
    "A share file: totals per day, tool and model, with no prompts, paths or names",
  ],
  ["merge a.json b.json [...]", "Combine share files into a team report"],
  ["prices update [--dir DIR]", "Write a new dated price snapshot from LiteLLM (never overwrites)"],
  ["sources", "Which tools have logs here, and how many records"],
];

const OPTIONS = {
  period: { type: "string" },
  since: { type: "string" },
  until: { type: "string" },
  tz: { type: "string" },
  group: { type: "string" },
  format: { type: "string" },
  out: { type: "string" },
  prices: { type: "string" },
  tool: { type: "string", multiple: true },
  "max-usd": { type: "string" },
  share: { type: "boolean" },
  alias: { type: "string" },
  dir: { type: "string" },
  "claude-dir": { type: "string" },
  "codex-dir": { type: "string" },
  "gemini-dir": { type: "string" },
  "opencode-dir": { type: "string" },
  help: { type: "boolean", short: "h" },
} as const;

class UsageError extends Error {}

export const help = (): string =>
  [
    "Usage: agent-cost-burn-report <command>",
    "",
    ...COMMANDS.map(([u, d]) => `  ${u.padEnd(52)} ${d}`),
    "",
    "Periods: today, this-week, this-month (default), last-month, all, or --since/--until YYYY-MM-DD. Groups: " +
      GROUPS.join(", "),
    "Exit codes: 0 ok, 2 usage, 3 no records found, 4 --max-usd exceeded",
  ].join("\n");

export async function main(argv: string[], io: Io): Promise<number> {
  try {
    return await run(argv, io);
  } catch (error) {
    if (
      error instanceof UsageError ||
      error instanceof PeriodError ||
      error instanceof ShareError ||
      error instanceof PriceError
    ) {
      io.err(`error: ${error.message}`);
      return 2;
    }
    io.err(`error: ${(error as Error).message}`);
    return 1;
  }
}

function emit(io: Io, text: string, out: string | undefined): void {
  if (out) {
    writeFileSync(out, text);
    io.err(`wrote ${out}`);
  } else io.out(text.replace(/\n$/, ""));
}

async function run(argv: string[], io: Io): Promise<number> {
  const first = argv[0] && !argv[0].startsWith("-") ? argv[0] : "report";
  const known = ["report", "summary", "merge", "prices", "sources"];
  if (!known.includes(first))
    throw new UsageError(`unknown command "${first}". Run agent-cost-burn-report --help`);
  const rest = argv[0] === first ? argv.slice(1) : argv;
  const { values, positionals } = parseArgs({
    args: rest,
    options: OPTIONS,
    allowPositionals: true,
    strict: true,
  });
  if (values.help) {
    io.out(help());
    return 0;
  }
  const now = io.now?.() ?? new Date();
  const tools = values.tool as Tool[] | undefined;
  for (const t of tools ?? [])
    if (!["claude", "codex", "gemini", "opencode"].includes(t))
      throw new UsageError(`--tool must be claude, codex, gemini or opencode, got "${t}"`);
  const dirs = {
    claude: values["claude-dir"],
    codex: values["codex-dir"],
    gemini: values["gemini-dir"],
    opencode: values["opencode-dir"],
  };

  if (first === "prices") {
    if (positionals[0] !== "update")
      throw new UsageError("usage: agent-cost-burn-report prices update [--dir DIR]");
    const text = await (io.fetchText ?? (async (u) => (await fetch(u)).text()))(
      "https://raw.githubusercontent.com/BerriAI/litellm/main/model_prices_and_context_window.json",
    );
    const date = new Intl.DateTimeFormat("en-CA", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(now);
    const file = writeSnapshot(values.dir ?? bundledDir(), filterLitellm(JSON.parse(text), date));
    io.out(`wrote ${file}`);
    return 0;
  }
  if (first === "merge") {
    if (positionals.length < 2)
      throw new UsageError("usage: agent-cost-burn-report merge a.json b.json [...]");
    const merged = merge(positionals.map((p) => parseShare(readFileSync(p, "utf8"), p)));
    const format = (values.format ?? "json") as string;
    if (format === "json") emit(io, `${JSON.stringify(merged, null, 2)}\n`, values.out);
    else {
      const rows = mergedRows(merged);
      const total = rows.reduce((a, r) => a + r.usd, 0);
      const snaps = [...new Set(merged.members.map((m) => m.price_snapshot))];
      const lines = [
        "# Team cost report",
        "",
        `- Members: ${merged.members.map((m) => `${m.alias} (${m.period})`).join(", ")}`,
        `- Price snapshot${snaps.length > 1 ? "s (they differ, so compare with care)" : ""}: ${snaps.join(", ")}`,
        "",
        "| Member | Tokens | USD |",
        "|---|---:|---:|",
        ...rows.map((r) => `| ${r.key} | ${r.tokens.toLocaleString("en-US")} | $${r.usd.toFixed(2)} |`),
        `| **Total** | | **$${total.toFixed(2)}** |`,
      ];
      emit(io, `${lines.join("\n")}\n`, values.out);
    }
    return 0;
  }

  const found = scan({ tools, dirs });
  if (first === "sources") {
    for (const t of ["claude", "codex", "gemini", "opencode"] as Tool[])
      io.out(`${t.padEnd(9)} ${found.found[t] ?? 0} records`);
    return found.records.length ? 0 : 3;
  }

  const snapshot = loadSnapshot(values.prices);
  const period = resolvePeriod(values.period, values.since, values.until, now, values.tz);
  if (first === "summary") {
    if (!values.share) throw new UsageError("summary needs --share (the only summary kind)");
    if (!values.alias)
      throw new UsageError("summary --share needs --alias NAME: how you appear in the team report");
    const share = makeShare(found.records, snapshot, { alias: values.alias, period, tz: values.tz });
    if (share.rows.length === 0) {
      io.err("no records in this period");
      return 3;
    }
    emit(io, `${JSON.stringify(share, null, 2)}\n`, values.out);
    return 0;
  }

  const group = (values.group ?? "none") as Group;
  if (!GROUPS.includes(group)) throw new UsageError(`--group must be one of: ${GROUPS.join(", ")}`);
  const format = (values.format ?? "md") as Format;
  if (!FORMATS.includes(format)) throw new UsageError(`--format must be one of: ${FORMATS.join(", ")}`);
  const max = values["max-usd"] === undefined ? undefined : Number(values["max-usd"]);
  if (max !== undefined && (!Number.isFinite(max) || max < 0))
    throw new UsageError("--max-usd must be a number of dollars");
  const report = summarize(found.records, snapshot, { period, group, tz: values.tz, tools });
  if (report.total.records === 0) {
    io.err(
      `no usage records found for ${period.label} (looked for: ${(tools ?? ["claude", "codex", "gemini", "opencode"]).join(", ")}). Try \`agent-cost-burn-report sources\``,
    );
    return 3;
  }
  emit(io, render(report, format), values.out);
  if (max !== undefined && report.total.usd > max) {
    io.err(`over budget: $${report.total.usd.toFixed(2)} > $${max.toFixed(2)}`);
    return 4;
  }
  return 0;
}
