// Measures how often the live model reads a messy chat correctly.
//   npx tsx scripts/eval.ts https://your-site.netlify.app
// A case passes only if, for every payer and group of people sharing, the
// amount matches the hand-labelled answer exactly. Results go to evals/results.json.
import { createParser } from "@openuidev/react-lang";
import { readFileSync, writeFileSync } from "node:fs";
import { library } from "../src/library";

type Row = { amount: number; paidBy: string; splitAmong: string[] };
type Case = { id: string; chat: string; people: string[]; expenses: Row[] };

const site = process.argv[2];
if (!site) throw new Error("usage: npx tsx scripts/eval.ts <site url>");
const cases: Case[] = JSON.parse(readFileSync(new URL("../evals/cases.json", import.meta.url), "utf8"));
const norm = (s: string) => (/^(me|i|myself)$/i.test(s.trim()) ? "you" : s.trim().toLowerCase());
// Totals per (payer, people sharing). Two rows for the same payer and sharers
// count the same as one row with their sum, since the money owed is identical.
const totals = (rows: Row[]) => {
  const m = new Map<string, number>();
  for (const r of rows) {
    const k = norm(r.paidBy) + "|" + [...new Set(r.splitAmong.map(norm))].sort().join("+");
    m.set(k, (m.get(k) ?? 0) + Math.round(r.amount * 100));
  }
  return JSON.stringify([...m].sort());
};

function collect(node: unknown, out: Row[], seen = new Set<unknown>()) {
  if (!node || typeof node !== "object" || seen.has(node)) return;
  seen.add(node);
  if (Array.isArray(node)) return node.forEach((n) => collect(n, out, seen));
  const n = node as { typeName?: string; statementId?: string; props?: Record<string, unknown> };
  if (n.typeName === "Expense" && n.props) out.push(n.props as unknown as Row);
  else if (n.props) Object.values(n.props).forEach((v) => collect(v, out, seen));
}

const results = [];
for (const c of cases) {
  const res = await fetch(site.replace(/\/$/, "") + "/api/chat", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ messages: [{ role: "user", content: c.chat }] }),
  });
  const raw = (await res.text()).split("\n").filter((l) => !l.trim().startsWith("```")).join("\n");
  const parsed = createParser(library.toJSONSchema(), library.root).parse(raw);
  const got: Row[] = [];
  collect(parsed.root, got);
  const unique = [...new Map(got.map((g) => [JSON.stringify(g), g])).values()];
  const usable = unique.filter((g) => typeof g.amount === "number" && typeof g.paidBy === "string" && Array.isArray(g.splitAmong));
  const exact = res.ok && usable.length === unique.length && totals(usable) === totals(c.expenses);
  results.push({ id: c.id, exact, parseErrors: parsed.meta.errors?.length ?? 0, output: raw });
  console.log((exact ? "PASS " : "FAIL ") + c.id);
}
const summary = {
  site,
  model: "deepseek-chat",
  date: new Date().toISOString().slice(0, 10),
  cases: results.length,
  casesExact: results.filter((r) => r.exact).length,
  validOpenUILang: results.filter((r) => r.parseErrors === 0).length,
};
writeFileSync(new URL("../evals/results.json", import.meta.url), JSON.stringify({ summary, results }, null, 2) + "\n");
console.log(JSON.stringify(summary, null, 2));
