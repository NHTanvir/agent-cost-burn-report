import type { Report, Row } from "../summarize.ts";

export type Format = "md" | "csv" | "json" | "html";
export const FORMATS: Format[] = ["md", "csv", "json", "html"];

const n = (x: number): string => x.toLocaleString("en-US");
const usd = (x: number): string => `$${x.toFixed(2)}`;

const header = (r: Report): string[] => [
  `Period: ${r.period.label}`,
  `Sources: ${
    Object.entries(r.sources)
      .map(([t, c]) => `${t} (${n(c as number)} records)`)
      .join(", ") || "none"
  }`,
  `Price snapshot: ${r.snapshot}`,
  `Unpriced tokens: ${n(r.unpricedTokens)}${
    r.unpricedTokens
      ? ` (${Object.entries(r.unpriced)
          .map(([m, t]) => `${m}: ${n(t)}`)
          .join(", ")}; not counted in the totals)`
      : ""
  }`,
];

const cells = (x: Row): string[] => [
  x.key,
  n(x.records),
  n(x.input),
  n(x.output),
  n(x.cache_read),
  n(x.cache_write),
  usd(x.usd),
];
const COLS = ["Key", "Records", "Input", "Output", "Cache read", "Cache write", "USD"];

export function markdown(r: Report): string {
  const lines = [
    `# Cost report`,
    "",
    ...header(r).map((l) => `- ${l}`),
    "",
    `Grouped by: ${r.group}`,
    "",
    `| ${COLS.join(" | ")} |`,
    `|${COLS.map((_, i) => (i === 0 ? "---" : "---:")).join("|")}|`,
  ];
  for (const row of [...r.rows, { ...r.total, key: "**Total**" }])
    lines.push(
      `| ${cells(row)
        .map((c) => c.replace(/\|/g, "\\|"))
        .join(" | ")} |`,
    );
  return `${lines.join("\n")}\n`;
}

const csvCell = (s: string): string => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);

export function csv(r: Report): string {
  const rows = [
    ["key", "records", "input", "output", "cache_read", "cache_write", "usd"],
    ...[...r.rows, r.total].map((x) =>
      [x.key, x.records, x.input, x.output, x.cache_read, x.cache_write, x.usd.toFixed(6)].map(String),
    ),
  ];
  return `${rows.map((x) => x.map(csvCell).join(",")).join("\n")}\n`;
}

export const json = (r: Report): string =>
  `${JSON.stringify({ period: r.period, group: r.group, price_snapshot: r.snapshot, sources: r.sources, rows: r.rows, total: r.total, unpriced: r.unpriced, unpriced_tokens: r.unpricedTokens }, null, 2)}\n`;

const esc = (s: string): string =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function html(r: Report): string {
  const body = [...r.rows, { ...r.total, key: "Total" }]
    .map(
      (x) =>
        `<tr>${cells(x)
          .map(
            (c, i) =>
              `<${i === 0 ? 'th scope="row"' : 'td class="num"'}>${esc(c)}</${i === 0 ? "th" : "td"}>`,
          )
          .join("")}</tr>`,
    )
    .join("\n");
  return `<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Cost report</title>\n<style>body{font:15px/1.5 system-ui,sans-serif;margin:2rem auto;max-width:60rem;padding:0 1rem;color:#1b1b1b;background:#fff}table{border-collapse:collapse;width:100%}th,td{padding:.35rem .6rem;border-bottom:1px solid #ddd;text-align:left}.num{text-align:right;font-variant-numeric:tabular-nums}@media(prefers-color-scheme:dark){body{background:#151515;color:#eee}th,td{border-color:#333}}</style></head>\n<body><h1>Cost report</h1><ul>${header(
    r,
  )
    .map((l) => `<li>${esc(l)}</li>`)
    .join(
      "",
    )}</ul><p>Grouped by ${esc(r.group)}</p>\n<table><thead><tr>${COLS.map((c, i) => `<th${i ? ' class="num"' : ""}>${esc(c)}</th>`).join("")}</tr></thead><tbody>\n${body}\n</tbody></table></body></html>\n`;
}

export function render(r: Report, format: Format): string {
  return { md: markdown, csv, json, html }[format](r);
}
