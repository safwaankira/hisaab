import { mergeStatements, Renderer } from "@openuidev/react-lang";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BoardContext, emptyTaps, library, type Taps } from "./library";
import { samples, type Sample } from "./samples";

type Msg = { role: "user" | "assistant"; content: string };
type Source = "idle" | "live" | "recorded" | "example";

/** Expense statements by name, to show what a follow-up added or changed. */
const expenseLines = (program: string) =>
  Object.fromEntries([...program.matchAll(/^(\w+)\s*=\s*(Expense\(.*)$/gm)].map((m) => [m[1], m[2].trim()]));

/** Models sometimes wrap the program in a code fence. Drop the fence lines. */
const clean = (raw: string) =>
  raw
    .split("\n")
    .filter((l) => !l.trim().startsWith("```"))
    .join("\n");

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function App() {
  const [draft, setDraft] = useState("");
  const [follow, setFollow] = useState("");
  const [program, setProgram] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [source, setSource] = useState<Source>("idle");
  const [error, setError] = useState("");
  const [taps, setTapsState] = useState<Taps>(emptyTaps);
  const [changed, setChanged] = useState<Record<string, "new" | "changed">>({});
  const history = useRef<Msg[]>([]);
  const base = useRef("");
  const sample = useRef<Sample | null>(null);
  const busy = useRef(false);
  const boardRef = useRef<HTMLDivElement>(null);

  const setTaps = useCallback((fn: (t: Taps) => Taps) => setTapsState(fn), []);
  const board = useMemo(() => ({ taps, setTaps, changed }), [taps, setTaps, changed]);

  const show = useCallback((raw: string, first: boolean) => {
    const text = clean(raw);
    setProgram(first ? text : mergeStatements(base.current, text));
  }, []);

  const ask = useCallback(
    async (text: string, opts: { fresh: boolean; from?: Sample; example?: boolean }) => {
      const message = text.trim();
      if (!message || busy.current) return;
      busy.current = true;
      setError("");
      setStreaming(true);
      if (opts.fresh) {
        history.current = [];
        base.current = "";
        sample.current = opts.from ?? null;
        setTapsState(emptyTaps);
        setProgram("");
      }
      setChanged({});
      const first = history.current.length === 0;
      const messages: Msg[] = [...history.current, { role: "user", content: message }];
      let raw = "";
      let used: Source = "live";
      try {
        if (opts.example) throw new Error("example");
        const res = await fetch("/api/chat", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ messages: messages.slice(-9) }),
        });
        if (!res.ok || !res.body) throw new Error((await res.text().catch(() => "")) || "The live model is unavailable.");
        setSource("live");
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          raw += decoder.decode(value, { stream: true });
          show(raw, first);
        }
        if (!raw.trim()) throw new Error("The model sent nothing back.");
      } catch (err) {
        // Fall back to a reply recorded from the same model, and say so.
        const rec = first ? sample.current?.recorded : sample.current?.followUps?.[message];
        if (!rec || (first && sample.current?.text.trim() !== message)) {
          setError(err instanceof Error ? err.message : "Something went wrong.");
          setStreaming(false);
          busy.current = false;
          return;
        }
        used = opts.example ? "example" : "recorded";
        setSource(used);
        raw = "";
        for (let i = 0; i < rec.length; i += 5) {
          raw = rec.slice(0, i + 5);
          show(raw, first);
          await sleep(14);
        }
      }
      const finalText = clean(raw);
      const before = expenseLines(base.current);
      base.current = first ? finalText : mergeStatements(base.current, finalText);
      if (!first) {
        const after = expenseLines(base.current);
        const diff: Record<string, "new" | "changed"> = {};
        for (const [name, line] of Object.entries(after)) {
          if (!(name in before)) diff[name] = "new";
          else if (before[name] !== line) diff[name] = "changed";
        }
        setChanged(diff);
        // a model-changed row wins over an earlier tap on that row
        setTapsState((t) => ({ ...t, split: Object.fromEntries(Object.entries(t.split).filter(([id]) => !diff[id])) }));
      }
      setProgram(base.current);
      history.current = [...messages, { role: "assistant", content: base.current }];
      setSource(used);
      setStreaming(false);
      busy.current = false;
    },
    [show],
  );

  // Show the payoff at once: play the first example from its recording, no model call.
  const played = useRef(false);
  useEffect(() => {
    if (played.current || !samples[0]?.recorded) return;
    played.current = true;
    setDraft(samples[0].text);
    void ask(samples[0].text, { fresh: true, from: samples[0], example: true });
  }, [ask]);

  const start = (text: string, from?: Sample) => {
    void ask(text, { fresh: true, from });
    requestAnimationFrame(() => boardRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
  };

  return (
    <div className="page">
      <header className="top">
        <p className="mark">
          <span lang="hi">हिसाब</span> Hisaab
        </p>
        <p className="tag">Paste the group chat. Get the settle-up.</p>
      </header>

      <main>
        <section className="mess" aria-label="Your chat">
          <h2 className="label">1. The mess</h2>
          <div className="tries">
            <span>Try one:</span>
            {samples.map((s) => (
              <button
                key={s.label}
                type="button"
                className="btn ghost"
                disabled={streaming}
                onClick={() => {
                  setDraft(s.text);
                  start(s.text, s);
                }}
              >
                {s.label}
              </button>
            ))}
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              start(draft, samples.find((s) => s.text.trim() === draft.trim()));
            }}
          >
            <label className="sr" htmlFor="chat">
              Paste who paid for what
            </label>
            <textarea
              id="chat"
              value={draft}
              maxLength={3500}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={"Paste it exactly as it is in the group.\n\nrahul paid 2400 for the cab\ni paid dinner 3600 but priya didnt come\n…"}
              rows={9}
            />
            <button type="submit" className="btn primary" disabled={streaming || !draft.trim()}>
              {streaming ? "Writing the khata…" : "Do the hisaab"}
            </button>
          </form>
          <p className="fine">
            The model only reads the chat and lists the expenses. Every share and payment is worked out by plain code you can read in{" "}
            <a href="https://github.com/safwaankira/hisaab/blob/main/src/settle.ts">settle.ts</a>. Your chat is not stored; the server only counts requests for its daily cap.
          </p>
        </section>

        <section className="answer" aria-label="The settle-up" ref={boardRef}>
          <h2 className="label">
            2. The hisaab
            {source !== "idle" && (
              <span className={"src " + source}>
                {source === "live" ? "live model" : source === "example" ? "example, recorded reply" : "recorded reply, live model is off"}
              </span>
            )}
          </h2>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          {!program && !error && (
            <div className="empty">
              <p lang="hi" aria-hidden="true">
                श्री
              </p>
              <p>{streaming ? "Opening a fresh page…" : "Your settle-up shows up here as a ledger you can tap, not a wall of text."}</p>
            </div>
          )}
          <BoardContext.Provider value={board}>
            <Renderer
              response={program || null}
              library={library}
              isStreaming={streaming}
              onAction={(event) => {
                if (event.humanFriendlyMessage) void ask(event.humanFriendlyMessage, { fresh: false });
              }}
            />
          </BoardContext.Provider>
          {program && (
            <form
              className="followup"
              onSubmit={(e) => {
                e.preventDefault();
                void ask(follow, { fresh: false });
                setFollow("");
              }}
            >
              <label className="sr" htmlFor="follow">
                Change or ask something
              </label>
              <input id="follow" value={follow} maxLength={300} onChange={(e) => setFollow(e.target.value)} placeholder="Change or ask: add chai 240 paid by Aman" />
              <button type="submit" className="btn" disabled={streaming || !follow.trim()}>
                Send
              </button>
            </form>
          )}
        </section>
      </main>

      <footer>
        <p>
          Built on <a href="https://github.com/thesysdev/openui">OpenUI</a> for Burn the Chat. <a href="https://github.com/safwaankira/hisaab">Source on GitHub</a>.
        </p>
      </footer>
    </div>
  );
}
