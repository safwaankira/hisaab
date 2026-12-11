// POST /api/chat  { messages: [{ role: "user" | "assistant", content: string }] }
// Streams the model's OpenUI Lang back as plain text.
// The key stays here. Every limit below is enforced in code, not in the prompt.
import { getStore } from "@netlify/blobs";
import promptFile from "./prompt.json" with { type: "json" };

const LIMITS = {
  dailyRequests: 400, // whole site, per UTC day
  perIpPerDay: 80,
  maxMessages: 9,
  maxCharsPerMessage: 4000,
  maxOutputTokens: 1400,
};

const text = (body: string, status: number) =>
  new Response(body, { status, headers: { "content-type": "text/plain; charset=utf-8" } });

async function bump(store: ReturnType<typeof getStore>, key: string): Promise<number> {
  const n = Number((await store.get(key)) ?? 0) + 1;
  await store.set(key, String(n));
  return n;
}

export default async (req: Request, context: { ip?: string }) => {
  if (req.method !== "POST") return text("POST only", 405);
  const key = process.env.DEEPSEEK_API_KEY;
  if (!key) return text("The live model is not configured.", 503);

  let messages: { role: string; content: string }[];
  try {
    messages = (await req.json()).messages;
  } catch {
    return text("Bad JSON", 400);
  }
  if (
    !Array.isArray(messages) ||
    messages.length === 0 ||
    messages.length > LIMITS.maxMessages ||
    messages.some(
      (m) =>
        (m.role !== "user" && m.role !== "assistant") ||
        typeof m.content !== "string" ||
        m.content.length === 0 ||
        m.content.length > LIMITS.maxCharsPerMessage,
    )
  )
    return text("That message is too long or malformed.", 400);

  // Spending cap: count first, refuse when over.
  try {
    const day = new Date().toISOString().slice(0, 10);
    const store = getStore("hisaab-usage");
    const [site, mine] = await Promise.all([bump(store, day + ":all"), bump(store, day + ":" + (context.ip ?? "unknown"))]);
    if (site > LIMITS.dailyRequests || mine > LIMITS.perIpPerDay)
      return text("Today's free limit is used up. The recorded examples still work.", 429);
  } catch {
    return text("Usage counter unavailable, so the live model is off.", 503); // fail closed
  }

  const upstream = await fetch("https://api.deepseek.com/chat/completions", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: "Bearer " + key },
    body: JSON.stringify({
      model: "deepseek-chat",
      stream: true,
      temperature: 0.2,
      max_tokens: LIMITS.maxOutputTokens,
      messages: [{ role: "system", content: promptFile.prompt }, ...messages],
    }),
  });
  if (!upstream.ok || !upstream.body) return text("The model did not answer (" + upstream.status + ").", 502);

  // Turn the provider's SSE into a plain text stream of deltas.
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  let buffer = "";
  const stream = upstream.body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        buffer += decoder.decode(chunk, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) {
          if (!line.startsWith("data:")) continue;
          const data = line.slice(5).trim();
          if (data === "[DONE]") continue;
          try {
            const delta = JSON.parse(data).choices?.[0]?.delta?.content;
            if (delta) controller.enqueue(encoder.encode(delta));
          } catch {
            /* partial line: ignored */
          }
        }
      },
    }),
  );
  return new Response(stream, { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
};

export const config = { path: "/api/chat" };
