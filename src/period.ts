export class PeriodError extends Error {}

export interface Period {
  label: string;
  since: string;
  until: string;
}

/** The calendar day of a timestamp in a time zone, as YYYY-MM-DD (so periods compare as plain strings). */
export function dayOf(ts: string, tz?: string): string {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}

const iso = (d: Date): string =>
  `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
const parts = (s: string): [number, number, number] => s.split("-").map(Number) as [number, number, number];

export function resolvePeriod(
  name: string | undefined,
  since: string | undefined,
  until: string | undefined,
  now: Date,
  tz?: string,
): Period {
  for (const [k, v] of [
    ["--since", since],
    ["--until", until],
  ] as const)
    if (v && !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new PeriodError(`${k} must be a date like 2026-12-01`);
  if (since || until) {
    if (since && until && since > until) throw new PeriodError("--since is after --until");
    return {
      label: `${since ?? "start"} to ${until ?? "now"}`,
      since: since ?? "0000-00-00",
      until: until ?? "9999-99-99",
    };
  }
  const today = dayOf(now.toISOString(), tz);
  const [y, m, d] = parts(today);
  const base = new Date(Date.UTC(y, m - 1, d));
  switch (name ?? "this-month") {
    case "today":
      return { label: `today (${today})`, since: today, until: today };
    case "this-week": {
      const monday = new Date(base);
      monday.setUTCDate(base.getUTCDate() - ((base.getUTCDay() + 6) % 7));
      return { label: `this week (from ${iso(monday)})`, since: iso(monday), until: today };
    }
    case "this-month":
      return { label: `this month (${today.slice(0, 7)})`, since: `${today.slice(0, 7)}-01`, until: today };
    case "last-month": {
      const first = new Date(Date.UTC(y, m - 2, 1));
      const last = new Date(Date.UTC(y, m - 1, 0));
      return { label: `last month (${iso(first).slice(0, 7)})`, since: iso(first), until: iso(last) };
    }
    case "all":
      return { label: "all time", since: "0000-00-00", until: "9999-99-99" };
    default:
      throw new PeriodError(
        `unknown period "${name}" (use today, this-week, this-month, last-month, all, or --since/--until)`,
      );
  }
}
