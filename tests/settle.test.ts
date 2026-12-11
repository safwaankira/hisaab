import { describe, expect, it } from "vitest";
import { balances, isValid, looksLikeVpa, rupees, settle, shares, upiLink, type Expense } from "../src/settle";

const e = (id: string, amount: number, paidBy: string, splitAmong: string[]): Expense => ({ id, what: id, amount, paidBy, splitAmong });

describe("shares", () => {
  it("adds up to the amount exactly, to the paisa", () => {
    const s = shares(e("x", 100, "A", ["A", "B", "C"]));
    expect([...s.values()].reduce((a, b) => a + b, 0)).toBe(10000);
    expect([...s.values()]).toEqual([3334, 3333, 3333]);
  });
  it("ignores a name listed twice", () => {
    expect(shares(e("x", 90, "A", ["A", "A", "B"])).size).toBe(2);
  });
});

describe("balances and settle", () => {
  const trip = [
    e("cab", 2400, "Rahul", ["Rahul", "Priya", "Aman", "You"]),
    e("dinner", 3600, "You", ["Rahul", "Aman", "You"]),
    e("villa", 9000, "Aman", ["Rahul", "Priya", "Aman", "You"]),
    e("scooty", 1600, "Priya", ["Priya", "Aman"]),
  ];
  it("balances always sum to zero", () => {
    expect([...balances(trip).values()].reduce((a, b) => a + b, 0)).toBe(0);
  });
  it("after the plan is paid, everyone is at zero", () => {
    const bal = balances(trip);
    for (const t of settle(trip)) {
      bal.set(t.from, bal.get(t.from)! + t.paise);
      bal.set(t.to, bal.get(t.to)! - t.paise);
    }
    expect([...bal.values()].every((v) => v === 0)).toBe(true);
  });
  it("needs at most people minus one payments", () => {
    expect(settle(trip).length).toBeLessThanOrEqual(3);
  });
  it("known answer: two people, one bill", () => {
    expect(settle([e("x", 500, "A", ["A", "B"])])).toEqual([{ from: "B", to: "A", paise: 25000 }]);
  });
  it("holds for 200 random groups", () => {
    let seed = 7;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
    for (let g = 0; g < 200; g++) {
      const people = ["A", "B", "C", "D", "E", "F"].slice(0, 2 + Math.floor(rnd() * 5));
      const list = Array.from({ length: 1 + Math.floor(rnd() * 8) }, (_, i) => {
        const among = people.filter(() => rnd() > 0.4);
        return e("e" + i, Math.round(rnd() * 500000) / 100 + 0.01, people[Math.floor(rnd() * people.length)], among.length ? among : people);
      });
      const bal = balances(list);
      const plan = settle(list);
      for (const t of plan) {
        expect(t.paise).toBeGreaterThan(0);
        bal.set(t.from, bal.get(t.from)! + t.paise);
        bal.set(t.to, bal.get(t.to)! - t.paise);
      }
      expect([...bal.values()].every((v) => v === 0)).toBe(true);
      expect(plan.length).toBeLessThanOrEqual(Math.max(0, bal.size - 1));
    }
  });
});

describe("bad rows from the model are never counted", () => {
  it("skips zero, negative, NaN, no payer, nobody sharing", () => {
    const bad = [e("a", 0, "A", ["A"]), e("b", -5, "A", ["A", "B"]), e("c", NaN, "A", ["B"]), e("d", 10, "", ["B"]), e("f", 10, "A", [])];
    expect(bad.some(isValid)).toBe(false);
    expect(settle(bad)).toEqual([]);
  });
});

describe("formatting and UPI", () => {
  it("uses Indian digit grouping", () => {
    expect(rupees(12345600)).toBe("₹1,23,456");
    expect(rupees(105050)).toBe("₹1,050.50");
  });
  it("builds a UPI link with the exact amount", () => {
    expect(upiLink("aman@okhdfc", "Aman", 123450, "Goa trip")).toBe("upi://pay?pa=aman%40okhdfc&pn=Aman&am=1234.50&cu=INR&tn=Goa+trip");
  });
  it("only accepts things shaped like a UPI ID", () => {
    expect(looksLikeVpa("aman@okhdfc")).toBe(true);
    expect(looksLikeVpa("aman")).toBe(false);
    expect(looksLikeVpa("a@b.com/x")).toBe(false);
  });
});
