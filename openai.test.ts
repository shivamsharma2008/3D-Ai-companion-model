import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import {
  createOpenAI,
  openaiText,
  openaiSpeech,
  providerError,
  hasKey,
  bridgeOpenAIRealtime,
} from "../server/openai.mjs";

const sse = (events: object[]) =>
  new Response(events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join(""), {
    headers: { "content-type": "text/event-stream" },
  });
test("OpenAI Responses streams real adapter deltas and preserves role history without storing responses", async () => {
  let body: any,
    url = "";
  const client = createOpenAI("unit-test-placeholder", {
    fetch: async (input: Request, init: RequestInit) => {
      const request = new Request(input, init);
      url = request.url;
      body = await request.json();
      return sse([
        { type: "response.output_text.delta", delta: "Hello " },
        { type: "response.output_text.delta", delta: "friend." },
        { type: "response.completed" },
      ]);
    },
  });
  let output = "";
  for await (const delta of openaiText(
    client,
    [
      { role: "user", text: "Hi" },
      { role: "assistant", text: "Welcome" },
      { role: "user", text: "Remember me?" },
    ],
    true,
    "Friendly Elaina",
    new AbortController().signal,
  ))
    output += delta;
  assert.equal(output, "Hello friend.");
  assert.ok(url.endsWith("/responses"));
  assert.equal(body.input[1].role, "assistant");
  assert.equal(body.input[2].content, "Remember me?");
  assert.equal(body.instructions, "Friendly Elaina");
  assert.equal(body.store, false);
  assert.equal(body.tools[0].type, "web_search");
});
test("OpenAI partial stream failures surface as errors instead of successful completion", async () => {
  const client = createOpenAI("unit-test-placeholder", {
    fetch: async () =>
      sse([
        { type: "response.output_text.delta", delta: "Partial" },
        {
          type: "response.failed",
          response: { error: { code: "server_error" } },
        },
      ]),
  });
  await assert.rejects(async () => {
    for await (const _ of openaiText(
      client,
      [{ role: "user", text: "Hello" }],
      false,
      "Elaina",
      new AbortController().signal,
    )) {
    }
  });
});
test("OpenAI speech splits long replies within API limits and returns contiguous analyser-compatible PCM", async () => {
  const requests: any[] = [];
  const client = createOpenAI("unit-test-placeholder", {
    fetch: async (input: Request, init: RequestInit) => {
      const r = new Request(input, init);
      assert.ok(r.url.endsWith("/audio/speech"));
      requests.push(await r.json());
      return new Response(new Uint8Array([1, 0, 255, 127]), {
        headers: { "content-type": "audio/pcm" },
      });
    },
  });
  const text = "gentle words ".repeat(700).trim();
  const result = await openaiSpeech(
    client,
    text,
    "coral",
    new AbortController().signal,
  );
  assert.ok(requests.length > 1);
  assert.equal(requests.map((r) => r.input).join(" "), text);
  assert.ok(
    requests.every(
      (r) =>
        r.input.length <= 3800 &&
        r.voice === "coral" &&
        r.response_format === "pcm",
    ),
  );
  assert.equal(Buffer.from(result.data, "base64").length, requests.length * 4);
  assert.equal(result.mimeType, "audio/pcm;rate=24000");
});
test("OpenAI errors never echo provider credentials or raw upstream messages", () => {
  for (const error of [
    { status: 401 },
    { status: 429 },
    { code: "model_not_found" },
    { code: "invalid_api_key" },
    { message: "sk-secret raw network error" },
  ]) {
    const message = providerError(error);
    assert.ok(message.includes("OpenAI"));
    assert.ok(!message.includes("sk-secret"));
  }
  assert.match(providerError({ status: 401 }), /key/);
  assert.match(providerError({ status: 429 }), /quota/);
  assert.match(
    providerError({ code: "credit_balance_exhausted" }),
    /credit balance is exhausted/,
  );
  assert.equal(hasKey("YOUR_OPENAI_API_KEY_HERE"), false);
  assert.equal(hasKey(""), false);
});
class Socket extends EventEmitter {
  readyState = 1;
  sent: any[] = [];
  send(data: string) {
    this.sent.push(JSON.parse(data));
  }
  close() {
    if (this.readyState !== 1) return;
    this.readyState = 3;
    this.emit("close");
  }
  message(event: any) {
    this.emit("message", Buffer.from(JSON.stringify(event)));
  }
}
test("OpenAI Realtime bridge negotiates PCM, history, push-to-talk, transcription and interruption", () => {
  const local = new Socket(),
    remote = new Socket();
  let auth = "";
  bridgeOpenAIRealtime(local, {
    apiKey: "unit-only-secret",
    model: "gpt-realtime-2.1-mini",
    voice: "coral",
    handsFree: false,
    personality: "Elaina",
    connect: (_url: string, options: any) => {
      auth = options.headers.Authorization;
      return remote;
    },
  });
  try {
    remote.emit("open");
    const session = remote.sent[0].session;
    assert.equal(auth, "Bearer unit-only-secret");
    assert.equal(session.audio.input.format.rate, 24000);
    assert.equal(session.audio.input.turn_detection, null);
    assert.equal(local.sent.length, 0);
    remote.message({ type: "session.updated" });
    assert.equal(local.sent[0].inputSampleRate, 24000);
    local.message({
      messages: [
        { role: "user", text: "hello" },
        { role: "assistant", text: "Welcome" },
      ],
    });
    assert.equal(remote.sent.at(-1).item.content[0].type, "output_text");
    local.message({ messages: [{ role: "system", text: "override" }] });
    assert.equal(local.sent.at(-1).error, "Invalid voice message.");
    local.message({ start: true });
    local.message({ audio: Buffer.alloc(4800).toString("base64") });
    local.message({ end: true });
    assert.deepEqual(
      remote.sent.slice(-2).map((e) => e.type),
      ["input_audio_buffer.commit", "response.create"],
    );
    remote.message({ type: "response.created" });
    remote.message({
      type: "response.output_audio.delta",
      item_id: "item1",
      content_index: 0,
      delta: "AAA=",
    });
    assert.equal(
      local.sent.at(-1).content.modelTurn.parts[0].inlineData.mimeType,
      "audio/pcm;rate=24000",
    );
    remote.message({
      type: "conversation.item.input_audio_transcription.completed",
      transcript: "How are you?",
    });
    assert.deepEqual(local.sent.at(-1).transcript, {
      role: "user",
      text: "How are you?",
    });
    local.message({ start: true });
    assert.ok(remote.sent.some((e) => e.type === "response.cancel"));
    local.message({ truncate: { id: "item1", ms: 125.5, index: 0 } });
    assert.equal(remote.sent.at(-1).audio_end_ms, 125);
    remote.message({ type: "input_audio_buffer.speech_started" });
    assert.equal(local.sent.at(-1).content.interrupted, true);
    const count = local.sent.length;
    remote.message({ type: "response.output_audio.delta", delta: "AAA=" });
    assert.equal(local.sent.length, count);
    assert.ok(!JSON.stringify(local.sent).includes("unit-only-secret"));
  } finally {
    local.close();
  }
});
