import test from "node:test";
import assert from "node:assert/strict";
import { chat } from "../src/services/GeminiService";
test("chat rejects a truncated stream and preserves the explicitly selected provider", async () => {
  const original = globalThis.fetch;
  let body: any;
  globalThis.fetch = async (_url, init) => {
    body = JSON.parse(init!.body as string);
    return new Response('{"text":"Partial"}\n');
  };
  try {
    let output = "";
    await assert.rejects(
      chat(
        [{ role: "user", text: "Hello" }],
        "local",
        false,
        new AbortController().signal,
        (t) => (output += t),
        "gemini",
      ),
      /before the response finished/,
    );
    assert.equal(output, "Partial");
    assert.equal(body.provider, "gemini");
    globalThis.fetch = async () =>
      new Response('{"text":"Complete"}\n{"done":true}\n');
    await chat(
      [{ role: "user", text: "Hello" }],
      "local",
      false,
      new AbortController().signal,
      () => {},
      "groq",
    );
  } finally {
    globalThis.fetch = original;
  }
});
