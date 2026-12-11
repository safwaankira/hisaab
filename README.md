# Hisaab (हिसाब)

Paste the messy "who paid what" chat from your group. Hisaab answers with a ledger you can tap and a settle-up plan with UPI QR codes, not a wall of text.

| | |
| --- | --- |
| **Try it, no login** | https://hisaab-settle.netlify.app (an example plays on load; tap "Flat, this month" for the live model) |
| **Demo video (40 s)** | https://youtu.be/b9TgS4-o3QE |
| **Built for** | [Burn the Chat](https://www.burnthechat.com), OpenUI's buildathon. Track: Application |
| **Built at the event** | Everything in this repo, 11 Dec 2026 |
| **Built on** | [OpenUI](https://github.com/thesysdev/openui) (`@openuidev/react-lang`), MIT |

![Hisaab turning a pasted trip chat into a settle-up ledger](public/og.png)

## The problem

Splitting a trip or a flat's bills means typing every expense into an app, one form at a time. Splitwise, the default app for this, now limits free users to a few expenses a day with a wait before each one ([News18 via IT Voice](https://www.itvoice.in/splitwise-has-introduced-restrictions-on-the-number-of-free-expenses-users-can-add), [Trustpilot reviews](https://www.trustpilot.com/review/splitwise.com)). Meanwhile the expenses are already written down, in the group chat. Pasting that chat into a chatbot gets you paragraphs of arithmetic you cannot check or change.

## What it does

1. You paste the chat as it is, Hinglish and typos included.
2. The model streams back an interface written in OpenUI Lang: a ledger, a settle-up plan, and a question if something is unclear.
3. You tap, not type:
   - tap a name on any row to add or drop that person from the split, and the payments recalculate at once
   - tap **Mark paid** to stamp a payment चुकता
   - tap **UPI QR** to get a scannable payment code for the exact amount
   - tap a follow-up ("What do I owe?") and the screen changes to fit that question

## Measured

The live model read **11 of 11** hand-labelled messy chats exactly right (every amount, payer and group of sharers), and all 11 replies were valid OpenUI Lang. Run on 11 Dec 2026 against the live site with `deepseek-chat`.

- Cases: [`evals/cases.json`](evals/cases.json). I wrote and labelled them myself, so treat this as a smoke test, not a benchmark.
- Raw model output for every case: [`evals/results.json`](evals/results.json).
- Rerun: `npx tsx scripts/eval.ts https://hisaab-settle.netlify.app`
- **It is not always 11.** Two earlier runs the same day scored 10 of 11. Both missed `same-table-own-bill`: five people sat at one lunch, one paid for his own food in cash, and the model still put him on the shared card bill. Model output varies between runs, so expect an occasional miss like this. In the app it takes one tap to correct (tap his name on that row), which is the reason the ledger is tappable.

The money itself is not the model's job. It never adds or divides. `src/settle.ts` does all of it, and its tests check that balances sum to zero and that paying the plan leaves everyone at zero across 200 random groups.

## Where OpenUI does the work

| What | Where |
| --- | --- |
| Component library the model may use: `Screen`, `Expense`, `Ledger`, `Settle`, `PersonView`, `Breakdown`, `Note`, `Ask`, `FollowUps` | [`src/library.tsx`](src/library.tsx) |
| System prompt generated from that library with `library.prompt()` (edit mode on) | [`scripts/gen-prompt.ts`](scripts/gen-prompt.ts) |
| Streaming render with `<Renderer>` while the reply arrives | [`src/App.tsx`](src/App.tsx) |
| Follow-ups return only the changed statements, merged with `mergeStatements` | [`src/App.tsx`](src/App.tsx) |
| One `Expense` statement referenced by several blocks, so the ledger, plan and charts never disagree | [`src/library.tsx`](src/library.tsx) |
| Buttons that talk back to the model with `useTriggerAction` (`Ask`, `FollowUps`) | [`src/library.tsx`](src/library.tsx) |
| Recorded replies checked against the library with `createParser` | [`tests/library.test.ts`](tests/library.test.ts) |

The model picks the blocks. "Settle this" gets a ledger and a plan. "What do I owe?" gets one person's position. "Where did the money go?" gets bars. An unclear chat gets a question with tap answers.

## Guardrails, in code

- All arithmetic is in [`src/settle.ts`](src/settle.ts). Rows the model gets wrong in shape (no payer, zero or negative amount, nobody sharing) are shown greyed out and never counted.
- The API key stays in the server function. [`netlify/functions/chat.mts`](netlify/functions/chat.mts) caps the site at 400 requests a day and 80 per IP, limits message size and output tokens, and refuses to call the model if the counter cannot be read.
- If the live model is off or over its cap, the three example chats play replies recorded from the same model ([`src/recorded.json`](src/recorded.json), made by [`scripts/record.mjs`](scripts/record.mjs)) and the screen says "recorded reply".
- UPI IDs you type stay in the page. Chats are not stored; the server keeps only request counts per IP for the daily cap.

## Run it

```sh
npm ci
npm test          # 22 tests
npm run build     # generates the prompt, builds the site
```

Live model locally: `DEEPSEEK_API_KEY=... npx netlify-cli dev`. Without a key the example chats still work from the recordings.

## Limits

- One currency per screen. No percentage or unequal-share splits yet: a cost is shared equally by the people on its row.
- The model can misread who shared a cost (see the earlier misses above). Check the ledger before paying anyone.
- The UPI QR is a standard `upi://pay` link. Hisaab does not move money or confirm payments; "Mark paid" is your own note.

## Built on

- [OpenUI](https://github.com/thesysdev/openui) (`@openuidev/react-lang`, `@openuidev/lang-core`), MIT
- [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator), MIT
- React, Vite, Netlify Functions and Blobs, DeepSeek `deepseek-chat`

Everything in this repo was written for Burn the Chat (8 to 20 Dec 2026), with AI coding tools.

MIT licence.
