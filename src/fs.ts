import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

/** Every file under `dir` whose name matches, in sorted order; missing folders yield nothing. */
export function walk(dir: string, match: RegExp, depth = 8): string[] {
  const out: string[] = [];
  const visit = (d: string, n: number): void => {
    let names: string[];
    try {
      names = readdirSync(d).sort();
    } catch {
      return;
    }
    for (const name of names) {
      const p = join(d, name);
      let isDir = false;
      try {
        isDir = statSync(p).isDirectory();
      } catch {
        continue;
      }
      if (isDir) {
        if (n < depth) visit(p, n + 1);
      } else if (match.test(name)) out.push(p);
    }
  };
  visit(dir, 0);
  return out;
}

export function jsonLines(file: string): Record<string, unknown>[] {
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    return [];
  }
  const rows: Record<string, unknown>[] = [];
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    try {
      const v = JSON.parse(line);
      if (v && typeof v === "object") rows.push(v as Record<string, unknown>);
    } catch {
      // a torn or partial line is skipped, never fatal
    }
  }
  return rows;
}
