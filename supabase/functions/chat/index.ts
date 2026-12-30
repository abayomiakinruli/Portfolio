// The chat assistant. The browser sends one message; this function loads the earlier
// ones from the database, asks Claude, saves both and returns the answer.
// The AI key stays here, and a browser can't make up or change past messages.
import Anthropic from "@anthropic-ai/sdk";
import { limit, limitWholeSite, PublicError, rpc, serve, sha256, text, UUID } from "../_shared/http.ts";
import { BRIEF_FIELDS, LINKS, REPLY_SCHEMA, systemPrompt } from "../_shared/knowledge.ts";
import { currentPromotion, type Promotion } from "../_shared/offer.ts";

const MAX_MESSAGE = 1000; // characters
const MAX_TURNS = 30; // visitor messages in one conversation

type Brief = Record<(typeof BRIEF_FIELDS)[number], string>;
type Answer = { reply: string; link: string; suggestions: string[]; ready: boolean; brief: Brief };
type Context = { message_count: number; messages: { role: "visitor" | "assistant"; content: string }[] };

const apiKey = Deno.env.get("ANTHROPIC_API_KEY");
const client = apiKey ? new Anthropic({ apiKey, timeout: 45_000, maxRetries: 1 }) : null;
const dailyLimit = Number(Deno.env.get("CHAT_DAILY_LIMIT")) || 300;

serve(8_000, async (body, req) => {
  const message = text(body.message);
  if (!message) throw new PublicError(422, "empty_message");
  if (message.length > MAX_MESSAGE) throw new PublicError(422, "message_too_long");
  if (!client) throw new PublicError(503, "assistant_unavailable");
  await limit(req, "chat", [[12, 60], [40, 3600], [80, 86400]]);

  let id = text(body.conversation_id), token = text(body.token);
  let context: Context = { message_count: 0, messages: [] };
  if (id || token) {
    if (!UUID.test(id) || !token) throw new PublicError(403, "conversation_not_found");
    const saved = await rpc<Context | null>("chat_context", { p_id: id, p_token_hash: await sha256(token) });
    if (!saved) throw new PublicError(403, "conversation_not_found");
    if (saved.message_count >= MAX_TURNS) throw new PublicError(409, "conversation_full");
    context = saved;
  } else {
    id = crypto.randomUUID();
    token = crypto.randomUUID() + crypto.randomUUID();
  }
  await limitWholeSite("chat", dailyLimit);

  const { promotion } = await currentPromotion(); // looked up for every message
  const answer = await ask([...context.messages, { role: "visitor", content: message }], promotion);
  await rpc("save_chat_turn", {
    p_id: id, p_token_hash: await sha256(token), p_visitor: message, p_assistant: answer.reply,
    p_brief: answer.brief, p_ready: answer.ready, p_page: text(body.page).slice(0, 120),
  });
  return { conversation_id: id, token, ...answer, turns_left: MAX_TURNS - context.message_count - 1 };
});

async function ask(messages: Context["messages"], promotion: Promotion | null): Promise<Answer> {
  let response;
  try {
    response = await client!.beta.messages.create({
      model: Deno.env.get("ANTHROPIC_MODEL") || "claude-opus-5-6",
      max_tokens: 6000,
      // If the model's safety check declines a message, a second model gets a try
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "low", format: { type: "json_schema", schema: REPLY_SCHEMA } },
      system: [{ type: "text", text: systemPrompt(promotion), cache_control: { type: "ephemeral" } }],
      messages: messages.map((m) => ({ role: m.role === "visitor" ? "user" as const : "assistant" as const, content: m.content })),
    });
  } catch (e) {
    if (e instanceof Anthropic.RateLimitError) console.error("AI provider: rate limit or credit reached");
    else if (e instanceof Anthropic.AuthenticationError) console.error("AI provider: the API key was refused");
    else if (e instanceof Anthropic.APIError) console.error(`AI provider: error ${e.status ?? "connection"}`);
    else throw e;
    throw new PublicError(503, "assistant_unavailable");
  }
  if (response.stop_reason === "refusal") throw new PublicError(422, "cannot_answer");
  if (response.stop_reason !== "end_turn") {
    console.error(`AI provider: stopped early (${response.stop_reason})`);
    throw new PublicError(503, "assistant_unavailable");
  }
  return checked(response.content.map((b) => (b.type === "text" ? b.text : "")).join(""));
}

// The model's output is input like any other: check it before using it
function checked(raw: string): Answer {
  let data: Partial<Answer> | null = null;
  try { data = JSON.parse(raw); } catch { /* handled below */ }
  const reply = text(data?.reply).slice(0, 4000);
  if (!reply) {
    console.error("AI provider: unreadable answer");
    throw new PublicError(503, "assistant_unavailable");
  }
  const brief = Object.fromEntries(BRIEF_FIELDS.map((f) => [f, text(data?.brief?.[f]).slice(0, f === "summary" ? 2000 : 300)])) as Brief;
  return {
    reply,
    link: LINKS.includes(data?.link ?? "") ? data!.link! : "",
    brief,
    ready: data?.ready === true && brief.summary.length >= 20,
    suggestions: (Array.isArray(data?.suggestions) ? data.suggestions : []).map((s) => text(s).slice(0, 60)).filter(Boolean).slice(0, 4),
  };
}
