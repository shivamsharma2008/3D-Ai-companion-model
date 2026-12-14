import { timingSafeEqual } from "node:crypto";
export function safeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const x = Buffer.from(a),
    y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
export function validOrigin(origin, host) {
  try {
    const u = new URL(origin);
    return ["http:", "https:"].includes(u.protocol) && u.host === host;
  } catch {
    return false;
  }
}
export function validateMessages(messages) {
  if (!Array.isArray(messages) || !messages.length || messages.length > 60)
    throw new Error("Send between 1 and 60 messages.");
  let total = 0;
  for (const m of messages) {
    if (
      !m ||
      !["user", "assistant"].includes(m.role) ||
      typeof m.text !== "string" ||
      m.text.length > 40000
    )
      throw new Error("Invalid conversation.");
    total += m.text.length;
  }
  if (total > 160000)
    throw new Error("Conversation is too large. Start a new conversation.");
  return messages.map((m) => ({ role: m.role, text: m.text }));
}
