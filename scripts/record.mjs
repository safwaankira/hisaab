// Records real model replies for the three example chats, and for every
// follow-up button those replies offer, from the live site.
//   node scripts/record.mjs https://your-site.netlify.app
// Writes src/recorded.json. The app plays these only when the live model is off.
import { readFileSync, writeFileSync } from "node:fs";

const site = process.argv[2];
if (!site) throw new Error("usage: node scripts/record.mjs <site url>");

const src = readFileSync(new URL("../src/samples.ts", import.meta.url), "utf8");
const texts = [...src.matchAll(/label: "([^"]+)",\s*text: `([\s\S]*?)`,/g)].map((m) => ({ label: m[1], text: m[2] }));
if (texts.length === 0) throw new Error("no samples found");

const clean = (raw) => raw.split("\n").filter((l) => !l.trim().startsWith("```")).join("\n").trim();

async function chat(messages) {
  const res = await fetch(site.replace(/\/$/, "") + "/api/chat", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ messages }),
  });
  if (!res.ok) throw new Error(res.status + " " + (await res.text()));
  return clean(await res.text());
}

const strings = (list) => [...list.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((m) => JSON.parse('"' + m[1] + '"'));

const out = { source: "deepseek-chat via " + site + ", recorded " + new Date().toISOString().slice(0, 10), samples: {} };
for (const { label, text } of texts) {
  const recorded = await chat([{ role: "user", content: text }]);
  const asks = [];
  for (const m of recorded.matchAll(/=\s*FollowUps\(\[([\s\S]*?)\]\)/g)) asks.push(...strings(m[1]));
  for (const m of recorded.matchAll(/=\s*Ask\("((?:[^"\\]|\\.)*)",\s*\[([\s\S]*?)\]\)/g))
    for (const o of strings(m[2])) asks.push(JSON.parse('"' + m[1] + '"') + " " + o);
  const followUps = {};
  for (const ask of asks) {
    followUps[ask] = await chat([
      { role: "user", content: text },
      { role: "assistant", content: recorded },
      { role: "user", content: ask },
    ]);
    console.log("  +", ask);
  }
  out.samples[label] = { recorded, followUps };
  console.log("recorded:", label, "(" + asks.length + " follow-ups)");
}
writeFileSync(new URL("../src/recorded.json", import.meta.url), JSON.stringify(out, null, 2) + "\n");
console.log("src/recorded.json written");
