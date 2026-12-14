import type { Reaction } from "../config/elainaIdentity";
export type Message = { role: "user" | "assistant"; text: string };
export type Provider = "gemini" | "groq";
export type ProviderConfig = {
  configured: boolean;
  models: { text: string; tts: string; live: string };
  voice: string;
  ttsVoice?: string;
};
export type Config = ProviderConfig & {
  token: string;
  provider: Provider;
  voiceProvider: "gemini" | "groq" | "browser";
  providers: Record<Provider, ProviderConfig>;
};
export async function configuration(): Promise<Config> {
  const r = await fetch("/api/config");
  if (!r.ok) throw new Error("Unable to reach the companion server.");
  return r.json();
}
export async function chat(
  messages: Message[],
  token: string,
  search: boolean,
  signal: AbortSignal,
  onText: (text: string) => void,
  provider: Provider = "gemini",
  extra: Record<string, unknown> = {},
  onReaction?: (reaction: Reaction) => void,
) {
  const r = await fetch("/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Elaina-Token": token },
    cache: "no-store",
    body: JSON.stringify({
      message: messages.at(-1)?.text,
      history: messages
        .slice(0, -1)
        .slice(-16)
        .map((m) => ({
          role: m.role === "assistant" ? "model" : "user",
          text: m.text,
        })),
      search,
      provider,
      ...extra,
    }),
    signal,
  });
  if (!r.ok)
    throw new Error((await r.json()).error || "Unable to send message.");
  const reader = r.body!.getReader();
  const decoder = new TextDecoder();
  let pending = "";
  let complete = false;
  try {
    while (true) {
      const { value, done } = await reader.read();
      pending += decoder.decode(value, { stream: !done });
      let index;
      while ((index = pending.indexOf("\n")) >= 0) {
        const line = pending.slice(0, index);
        pending = pending.slice(index + 1);
        if (!line) continue;
        const chunk = JSON.parse(line);
        if (chunk.error) throw new Error(chunk.error);
        if (chunk.reaction) onReaction?.(chunk.reaction);
        if (chunk.text) onText(chunk.text);
        if (chunk.done) complete = true;
      }
      if (done) break;
    }
    if (!complete)
      throw new Error(
        "The connection ended before the response finished. Please retry.",
      );
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
