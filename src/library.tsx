import {
  createLibrary,
  defineComponent,
  useIsStreaming,
  useRenderNode,
  useTriggerAction,
} from "@openuidev/react-lang";
import qrcode from "qrcode-generator";
import { createContext, useContext, useMemo, useState } from "react";
import { z } from "zod/v4";
import {
  balances,
  byPayer,
  byTag,
  isValid,
  looksLikeVpa,
  paidTotal,
  rupees,
  settle,
  shareTotal,
  total,
  upiLink,
  type Expense,
} from "./settle";

/* ---------- what the person has changed by tapping (kept outside the model) ---------- */

export type Taps = {
  split: Record<string, string[]>; // expense id -> who shares it now
  paid: Record<string, number>; // "from>to" -> paise it was marked paid at
  vpa: Record<string, string>; // person -> UPI id typed in
};
export const emptyTaps: Taps = { split: {}, paid: {}, vpa: {} };

type Board = { taps: Taps; setTaps: (fn: (t: Taps) => Taps) => void; changed: Record<string, "new" | "changed"> };
export const BoardContext = createContext<Board>({ taps: emptyTaps, setTaps: () => {}, changed: {} });
const TripContext = createContext<{ people: string[]; symbol: string; title: string }>({
  people: [],
  symbol: "₹",
  title: "",
});

type Node = { statementId?: string; props?: Record<string, unknown> } | null | undefined;

function useExpenses(nodes: unknown): Expense[] {
  const { taps } = useContext(BoardContext);
  return useMemo(() => {
    const list = Array.isArray(nodes) ? (nodes as Node[]) : [];
    return list
      .filter((n): n is NonNullable<Node> => !!n && typeof n === "object" && !!n.props)
      .map((n, i) => {
        const p = n.props as Record<string, unknown>;
        const id = n.statementId ?? "row" + i;
        const fromModel = Array.isArray(p.splitAmong) ? (p.splitAmong as unknown[]).filter((x): x is string => typeof x === "string") : [];
        return {
          id,
          what: typeof p.what === "string" ? p.what : "",
          amount: typeof p.amount === "number" ? p.amount : NaN,
          paidBy: typeof p.paidBy === "string" ? p.paidBy : "",
          splitAmong: taps.split[id] ?? fromModel,
          tag: typeof p.tag === "string" ? p.tag : "other",
        };
      });
  }, [nodes, taps.split]);
}

/** The model sometimes sends a currency code where a symbol belongs. */
const CODES: Record<string, string> = { INR: "₹", RS: "₹", "RS.": "₹", RUPEES: "₹", USD: "$", EUR: "€", GBP: "£", AED: "AED " };
function symbolFor(currency: unknown): string {
  if (typeof currency !== "string" || !currency.trim()) return "₹";
  const c = currency.trim();
  return CODES[c.toUpperCase()] ?? (c.length <= 3 ? c : "₹");
}

const TAGS = ["food", "travel", "stay", "fun", "shopping", "other"] as const;
const TAG_MARK: Record<string, string> = { food: "खाना", travel: "सफ़र", stay: "ठहरना", fun: "मस्ती", shopping: "ख़रीद", other: "बाक़ी" };

/* ---------- Expense: one line of the ledger. Data only; blocks decide how to show it ---------- */

const ExpenseC = defineComponent({
  name: "Expense",
  description:
    "One shared expense, exactly as the person stated it. Never compute shares, balances or totals yourself: the app does all arithmetic.",
  props: z.object({
    what: z.string().describe("Short label, 2 to 4 words, e.g. 'Dinner at Britto's'"),
    amount: z.number().describe("Total amount paid, as a plain number. No currency symbol, no maths."),
    paidBy: z.string().describe("Name of the one person who paid. Must be one of the Screen's people."),
    splitAmong: z.array(z.string()).describe("Names of everyone who shares this cost, including the payer if they share it."),
    tag: z.enum(TAGS).optional().describe("Category"),
  }),
  component: () => null,
});

/* ---------- Ledger ---------- */

const Ledger = defineComponent({
  name: "Ledger",
  description: "The list of expenses as ledger rows. People can tap a name on a row to add or remove that person from the split.",
  props: z.object({ expenses: z.array(ExpenseC.ref).describe("The expense statements to list") }),
  component: ({ props }) => {
    const rows = useExpenses(props.expenses);
    const { people, symbol } = useContext(TripContext);
    const { setTaps, changed } = useContext(BoardContext);
    const streaming = useIsStreaming();
    const toggle = (e: Expense, person: string) =>
      setTaps((t) => {
        const now = e.splitAmong.includes(person) ? e.splitAmong.filter((p) => p !== person) : [...e.splitAmong, person];
        if (now.length === 0) return t; // someone has to pay for it
        return { ...t, split: { ...t.split, [e.id]: now } };
      });
    return (
      <section className="block ledger" aria-label="Expenses">
        <h2>
          <span>खर्चा</span> Expenses
        </h2>
        <ol>
          {rows.map((e) => (
            <li key={e.id} className={(isValid(e) ? "" : "pending") + (changed[e.id] ? " fresh" : "")}>
              <div className="row-top">
                <span className="tag" title={e.tag}>{TAG_MARK[e.tag ?? "other"] ?? TAG_MARK.other}</span>
                <span className="what">
                  {e.what || "…"}
                  {changed[e.id] && <em className="flag">{changed[e.id]}</em>}
                </span>
                <span className="amt">{Number.isFinite(e.amount) ? rupees(Math.round(e.amount * 100), symbol) : "…"}</span>
              </div>
              <div className="row-sub">
                <span className="payer">{e.paidBy ? e.paidBy + " paid" : ""}</span>
                <span className="chips" role="group" aria-label={"Who shares " + e.what}>
                  {people.map((p) => {
                    const on = e.splitAmong.includes(p);
                    return (
                      <button key={p} type="button" className={"chip" + (on ? " on" : "")} aria-pressed={on} disabled={streaming} onClick={() => toggle(e, p)}>
                        {p}
                      </button>
                    );
                  })}
                </span>
              </div>
            </li>
          ))}
        </ol>
        <p className="sum">
          <span>Total</span>
          <span className="amt">{rupees(total(rows), symbol)}</span>
        </p>
        <p className="hint">Tap a name to add or drop someone from that row. The payments below update at once.</p>
      </section>
    );
  },
});

/* ---------- Settle ---------- */

function Qr({ text }: { text: string }) {
  const svg = useMemo(() => {
    const q = qrcode(0, "M");
    q.addData(text);
    q.make();
    return q.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
  }, [text]);
  return <div className="qr" role="img" aria-label="UPI payment QR code" dangerouslySetInnerHTML={{ __html: svg }} />;
}

const Settle = defineComponent({
  name: "Settle",
  description:
    "The settle-up plan: who pays whom and how much, computed by the app from the expenses. Each payment can be marked paid and can show a UPI QR code. Use this whenever the person wants to settle, split or know who owes whom.",
  props: z.object({ expenses: z.array(ExpenseC.ref).describe("The expense statements to settle") }),
  component: ({ props }) => {
    const rows = useExpenses(props.expenses);
    const { symbol, title } = useContext(TripContext);
    const { taps, setTaps } = useContext(BoardContext);
    const streaming = useIsStreaming();
    const [open, setOpen] = useState<string | null>(null);
    const plan = settle(rows);
    const allPaid = plan.length > 0 && plan.every((t) => taps.paid[t.from + ">" + t.to] === t.paise);
    return (
      <section className="block settle" aria-label="Settle up">
        <h2>
          <span>हिसाब</span> Settle up
        </h2>
        {plan.length === 0 && <p className="square">{streaming ? "Adding it up…" : "Nobody owes anybody. All square."}</p>}
        <ul>
          {plan.map((t) => {
            const key = t.from + ">" + t.to;
            const paidAt = taps.paid[key];
            const paid = paidAt === t.paise;
            const stale = paidAt !== undefined && !paid;
            const vpa = taps.vpa[t.to] ?? "";
            return (
              <li key={key} className={paid ? "paid" : ""}>
                <div className="pay-line">
                  <span className="who">
                    <b>{t.from}</b> {t.from === "You" ? "pay" : "pays"} <b>{t.to}</b>
                  </span>
                  <span className="amt big">{rupees(t.paise, symbol)}</span>
                </div>
                <div className="pay-actions">
                  <button type="button" className="btn" disabled={streaming} aria-pressed={paid} onClick={() =>
                      setTaps((x) => {
                        const next = { ...x.paid };
                        if (paid) delete next[key];
                        else next[key] = t.paise;
                        return { ...x, paid: next };
                      })
                    }>
                    {paid ? "Undo" : "Mark paid"}
                  </button>
                  {!paid && (
                    <button type="button" className="btn ghost" disabled={streaming} aria-expanded={open === key} onClick={() => setOpen(open === key ? null : key)}>
                      UPI QR
                    </button>
                  )}
                </div>
                {stale && (
                  <p className="hint">
                    Marked paid when it was {rupees(paidAt, symbol)}. The split changed, so it is now {rupees(t.paise, symbol)}.
                  </p>
                )}
                {paid && (
                  <span className="stamp" aria-hidden="true">
                    चुकता<small>PAID</small>
                  </span>
                )}
                {open === key && !paid && (
                  <div className="upi">
                    <label>
                      {t.to}'s UPI ID
                      <input
                        value={vpa}
                        placeholder="name@bank"
                        inputMode="email"
                        autoCapitalize="none"
                        spellCheck={false}
                        onChange={(ev) => setTaps((x) => ({ ...x, vpa: { ...x.vpa, [t.to]: ev.target.value } }))}
                      />
                    </label>
                    {looksLikeVpa(vpa) ? (
                      <>
                        <Qr text={upiLink(vpa, t.to, t.paise, title || "Hisaab")} />
                        <p className="hint">
                          {t.from === "You" ? "Scan" : t.from + " scans"} this in any UPI app. It opens a {rupees(t.paise, symbol)} payment to {vpa.trim()}. Check the name before paying.
                        </p>
                      </>
                    ) : (
                      <p className="hint">Type the UPI ID to get a QR code. It stays in this browser and is never sent anywhere.</p>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        {allPaid && <p className="square">सब बराबर. Everyone is square.</p>}
      </section>
    );
  },
});

/* ---------- PersonView ---------- */

const PersonView = defineComponent({
  name: "PersonView",
  description: "One person's position: what they paid, what their share is, and what they owe or get back. Use when the person asks about one named person ('what do I owe', 'how much did Aman spend').",
  props: z.object({
    person: z.string().describe("The name, exactly as in the Screen's people"),
    expenses: z.array(ExpenseC.ref).describe("The expense statements to count"),
  }),
  component: ({ props }) => {
    const rows = useExpenses(props.expenses);
    const { symbol } = useContext(TripContext);
    const name = props.person;
    const net = balances(rows).get(name) ?? 0;
    const mine = settle(rows).filter((t) => t.from === name || t.to === name);
    return (
      <section className="block person" aria-label={name}>
        <h2>
          <span>खाता</span> {name}
        </h2>
        <dl>
          <div>
            <dt>Paid</dt>
            <dd className="amt">{rupees(paidTotal(rows, name), symbol)}</dd>
          </div>
          <div>
            <dt>Own share</dt>
            <dd className="amt">{rupees(shareTotal(rows, name), symbol)}</dd>
          </div>
          <div className={net < 0 ? "owes" : "gets"}>
            <dt>{net < 0 ? "Owes" : net > 0 ? "Gets back" : "Square"}</dt>
            <dd className="amt big">{rupees(Math.abs(net), symbol)}</dd>
          </div>
        </dl>
        {mine.length > 0 && (
          <ul className="mini">
            {mine.map((t) => (
              <li key={t.from + t.to}>
                {t.from === name ? "Pay " + t.to : "Collect from " + t.from} <span className="amt">{rupees(t.paise, symbol)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    );
  },
});

/* ---------- Breakdown ---------- */

const Breakdown = defineComponent({
  name: "Breakdown",
  description: "Bars showing where the money went, by category or by who paid. Use when the person asks where the money went, what cost the most, or who spent the most.",
  props: z.object({
    expenses: z.array(ExpenseC.ref).describe("The expense statements to chart"),
    by: z.enum(["category", "payer"]).describe("Group by expense category or by the person who paid"),
  }),
  component: ({ props }) => {
    const rows = useExpenses(props.expenses);
    const { symbol } = useContext(TripContext);
    const data = props.by === "payer" ? byPayer(rows) : byTag(rows).map(([k, v]) => [k[0].toUpperCase() + k.slice(1), v] as [string, number]);
    const max = Math.max(1, ...data.map((d) => d[1]));
    return (
      <section className="block breakdown" aria-label="Breakdown">
        <h2>
          <span>कहाँ गया</span> {props.by === "payer" ? "Who paid" : "Where it went"}
        </h2>
        <ul>
          {data.map(([k, v]) => (
            <li key={k}>
              <span className="k">{k}</span>
              <span className="bar" aria-hidden="true">
                <i style={{ width: (v / max) * 100 + "%" }} />
              </span>
              <span className="amt">{rupees(v, symbol)}</span>
            </li>
          ))}
        </ul>
      </section>
    );
  },
});

/* ---------- Note, Ask, FollowUps ---------- */

const Note = defineComponent({
  name: "Note",
  description: "One short plain sentence: an assumption you made, or something the person should check. Never put amounts you calculated here.",
  props: z.object({ text: z.string().describe("At most 25 words") }),
  component: ({ props }) => (
    <p className="block note">
      <span aria-hidden="true">✎</span> {props.text}
    </p>
  ),
});

const Ask = defineComponent({
  name: "Ask",
  description: "A question with tap answers, for when the text is unclear about something that changes who pays (who shared a cost, who paid). Tapping an answer sends it back to you.",
  props: z.object({
    question: z.string().describe("The one thing you need to know"),
    options: z.array(z.string()).describe("2 to 4 short answers the person can tap"),
  }),
  component: ({ props }) => {
    const trigger = useTriggerAction();
    const streaming = useIsStreaming();
    return (
      <section className="block ask" aria-label="Question">
        <h2>
          <span>पूछना था</span> Quick question
        </h2>
        <p>{props.question}</p>
        <div className="opts">
          {(props.options ?? []).map((o) => (
            <button key={o} type="button" className="btn" disabled={streaming} onClick={() => trigger(props.question + " " + o)}>
              {o}
            </button>
          ))}
        </div>
      </section>
    );
  },
});

const FollowUps = defineComponent({
  name: "FollowUps",
  description: "2 or 3 next things the person might want, as tap buttons, written as the person would say them. Always the last block.",
  props: z.object({ options: z.array(z.string()).describe("Short requests, e.g. 'What does Priya owe?'") }),
  component: ({ props }) => {
    const trigger = useTriggerAction();
    const streaming = useIsStreaming();
    return (
      <nav className="block follow" aria-label="Next">
        {(props.options ?? []).map((o) => (
          <button key={o} type="button" className="btn ghost" disabled={streaming} onClick={() => trigger(o)}>
            {o}
          </button>
        ))}
      </nav>
    );
  },
});

/* ---------- Screen (root) ---------- */

const Screen = defineComponent({
  name: "Screen",
  description: "The whole answer. Pick only the blocks that answer what the person asked.",
  props: z.object({
    title: z.string().describe("Name of the trip or occasion, 2 to 4 words"),
    people: z.array(z.string()).describe("Everyone involved, first names, each once"),
    blocks: z
      .array(z.union([Ledger.ref, Settle.ref, PersonView.ref, Breakdown.ref, Note.ref, Ask.ref, FollowUps.ref]))
      .describe("The blocks to show, top to bottom"),
    currency: z.string().optional().describe("Currency symbol if not rupees. Default ₹"),
  }),
  component: ({ props }) => {
    const render = useRenderNode();
    const people = (props.people ?? []).filter((p) => typeof p === "string");
    return (
      <TripContext.Provider value={{ people, symbol: symbolFor(props.currency), title: props.title ?? "" }}>
        <article className="khata">
          <header>
            <p className="shubh" aria-hidden="true">॥ शुभ लाभ ॥</p>
            <h1>{props.title}</h1>
            <p className="people">{people.join(" · ")}</p>
          </header>
          {(props.blocks ?? []).map((b, i) => (
            <div key={i}>{render(b)}</div>
          ))}
        </article>
      </TripContext.Provider>
    );
  },
});

export const library = createLibrary({
  root: "Screen",
  components: [Screen, ExpenseC, Ledger, Settle, PersonView, Breakdown, Note, Ask, FollowUps],
});

export const promptOptions = {
  editMode: true,
  preamble:
    "You are Hisaab, a settle-up assistant for friends, flatmates and trip groups in India. People paste a messy chat about who paid for what. You answer only with an interface, never with prose.",
  additionalRules: [
    "Write one Expense statement per cost the person mentioned. Copy amounts exactly. Never add, divide, round or total anything: the app computes every share and payment from your Expense statements.",
    "If the text does not say who shared a cost, split it among everyone in people.",
    "If something that changes who pays is unclear (for example who was at a dinner), still make your best guess in the Expense, and add one Ask block about it.",
    "Choose blocks for the question asked. Settling or splitting: Ledger, then Settle. A question about one person: PersonView first, then Settle so they can pay from the same screen. Where the money went: Breakdown. Do not show blocks nobody asked for.",
    "If someone paid for their own food or items themselves, they did not share the main bill: leave their name out of the main bill's splitAmong, even if they sat at the same table. Likewise leave out anyone who did not take part in a cost.",
    "A Note must agree with the Expense lines. If a Note says someone is left out of a bill, that person's name must not be in that Expense's splitAmong. Check this before you finish.",
    "Titles are plain words with no dashes. Leave currency out for rupees; for anything else pass the symbol, such as $.",
    "'I' and 'me' mean the person writing. If their name is unknown, call them 'You'.",
    "End blocks with FollowUps. Keep Note to real assumptions only.",
    "If the message has no expenses in it at all, return a Screen with one Note saying what to paste, and FollowUps with examples.",
    "When the person asks for a change, return only the statements that change.",
    "To add an expense, write a new Expense statement under a new name (the next free one, such as e6) and add that name to every Ledger, Settle and other list. Never reuse an existing expense name for a different cost, even if the label is similar. Only rewrite an existing Expense when the person asks to change or correct that same cost.",
  ],
  examples: [
    `root = Screen("Goa weekend", ["Rahul", "Priya", "Aman", "You"], [ledger, plan, next])
e1 = Expense("Airport cab", 2400, "Rahul", ["Rahul", "Priya", "Aman", "You"], "travel")
e2 = Expense("Beach shack dinner", 3600, "You", ["Rahul", "Aman", "You"], "food")
ledger = Ledger([e1, e2])
plan = Settle([e1, e2])
next = FollowUps(["What do I owe?", "Where did the money go?"])`,
    `root = Screen("Friday lunch", ["Meera", "Tom", "You"], [ledger, plan, note, next])
e1 = Expense("Thali lunch", 1800, "You", ["Meera", "You"], "food")
e2 = Expense("Tom's sandwich", 250, "Tom", ["Tom"], "food")
ledger = Ledger([e1, e2])
plan = Settle([e1, e2])
note = Note("Tom paid for his own sandwich, so he is left out of the thali bill.")
next = FollowUps(["What does Meera owe me?"])`,
  ],
};
