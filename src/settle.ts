// The money rules. The model never does arithmetic: it only lists expenses.
// Everything a person could be charged comes from the functions in this file.

export type Expense = {
  id: string;
  what: string;
  amount: number; // in rupees, may have paise
  paidBy: string;
  splitAmong: string[];
  tag?: string;
};

export type Transfer = { from: string; to: string; paise: number };

const toPaise = (rupees: number) => Math.round(rupees * 100);

/** Is this expense usable for maths? Bad rows are shown but never counted. */
export function isValid(e: Expense): boolean {
  return (
    typeof e.amount === "number" &&
    Number.isFinite(e.amount) &&
    e.amount > 0 &&
    typeof e.paidBy === "string" &&
    e.paidBy.trim() !== "" &&
    Array.isArray(e.splitAmong) &&
    e.splitAmong.length > 0
  );
}

/** Split an amount so the shares add up to it exactly, to the paisa. */
export function shares(e: Expense): Map<string, number> {
  const out = new Map<string, number>();
  const people = [...new Set(e.splitAmong)].sort(); // sorted, so the spare paise never depend on listing order
  const total = toPaise(e.amount);
  const base = Math.floor(total / people.length);
  let extra = total - base * people.length;
  for (const p of people) {
    out.set(p, base + (extra > 0 ? 1 : 0));
    if (extra > 0) extra--;
  }
  return out;
}

/** Net position per person in paise: positive = gets money back. */
export function balances(expenses: Expense[]): Map<string, number> {
  const bal = new Map<string, number>();
  const add = (p: string, v: number) => bal.set(p, (bal.get(p) ?? 0) + v);
  for (const e of expenses) {
    if (!isValid(e)) continue;
    add(e.paidBy, toPaise(e.amount));
    for (const [p, s] of shares(e)) add(p, -s);
  }
  return bal;
}

/** Fewest-ish payments: biggest debtor pays biggest creditor until all are zero. */
export function settle(expenses: Expense[]): Transfer[] {
  const bal = [...balances(expenses)].map(([name, paise]) => ({ name, paise }));
  const transfers: Transfer[] = [];
  for (let guard = 0; guard < 1000; guard++) {
    bal.sort((a, b) => a.paise - b.paise || a.name.localeCompare(b.name));
    const debtor = bal[0];
    const creditor = bal[bal.length - 1];
    if (!debtor || !creditor || debtor.paise >= 0 || creditor.paise <= 0) break;
    const pay = Math.min(-debtor.paise, creditor.paise);
    transfers.push({ from: debtor.name, to: creditor.name, paise: pay });
    debtor.paise += pay;
    creditor.paise -= pay;
  }
  return transfers;
}

export function paidTotal(expenses: Expense[], person: string): number {
  return expenses.filter((e) => isValid(e) && e.paidBy === person).reduce((s, e) => s + toPaise(e.amount), 0);
}

export function shareTotal(expenses: Expense[], person: string): number {
  return expenses.filter(isValid).reduce((s, e) => s + (shares(e).get(person) ?? 0), 0);
}

export function total(expenses: Expense[]): number {
  return expenses.filter(isValid).reduce((s, e) => s + toPaise(e.amount), 0);
}

export function byTag(expenses: Expense[]): [string, number][] {
  const m = new Map<string, number>();
  for (const e of expenses.filter(isValid)) m.set(e.tag || "other", (m.get(e.tag || "other") ?? 0) + toPaise(e.amount));
  return [...m].sort((a, b) => b[1] - a[1]);
}

export function byPayer(expenses: Expense[]): [string, number][] {
  const m = new Map<string, number>();
  for (const e of expenses.filter(isValid)) m.set(e.paidBy, (m.get(e.paidBy) ?? 0) + toPaise(e.amount));
  return [...m].sort((a, b) => b[1] - a[1]);
}

/** ₹1,23,456 in Indian grouping; paise shown only when present. */
export function rupees(paise: number, symbol = "₹"): string {
  const neg = paise < 0;
  const abs = Math.abs(paise);
  const whole = Math.floor(abs / 100);
  const frac = abs % 100;
  const s = whole.toLocaleString("en-IN") + (frac ? "." + String(frac).padStart(2, "0") : "");
  return (neg ? "-" : "") + symbol + s;
}

/** A UPI payment link any Indian UPI app can open or scan. */
export function upiLink(vpa: string, payee: string, paise: number, note: string): string {
  const q = new URLSearchParams({ pa: vpa.trim(), pn: payee, am: (paise / 100).toFixed(2), cu: "INR", tn: note.slice(0, 40) });
  return "upi://pay?" + q.toString();
}

export function looksLikeVpa(v: string): boolean {
  return /^[a-zA-Z0-9._-]{2,256}@[a-zA-Z]{2,64}$/.test(v.trim());
}
