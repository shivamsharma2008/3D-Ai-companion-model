import test from "node:test";
import assert from "node:assert/strict";
import { GoogleGenAI } from "@google/genai";
test("official SDK serializes text history and speech metadata (transport contract only)", async () => {
  const original = globalThis.fetch;
  const requests: any[] = [];
  globalThis.fetch = async (input, init) => {
    const req = input instanceof Request ? input : new Request(input, init);
    const body = JSON.parse(await req.text());
    requests.push(body);
    if (body.stream)
      return new Response(
        "data: " +
          JSON.stringify({
            event_type: "step.delta",
            delta: { type: "text", text: "contract-test" },
          }) +
          "\n\n",
        { headers: { "content-type": "text/event-stream" } },
      );
    return new Response(
      JSON.stringify({
        id: "contract-only",
        status: "completed",
        output_audio: { data: "", mime_type: "audio/wav" },
      }),
      { headers: { "content-type": "application/json" } },
    );
  };
  try {
    const ai = new GoogleGenAI({ apiKey: "unit-test-not-a-real-key" });
    const stream = await ai.interactions.create({
      model: "gemini-4-hydrogen",
      input: [
        { type: "user_input", content: [{ type: "text", text: "Hello" }] },
        { type: "model_output", content: [{ type: "text", text: "Hi" }] },
      ],
      stream: true,
      store: false,
    });
    let chunks = 0;
    for await (const event of stream)
      if (event.event_type === "step.delta") chunks++;
    assert.equal(chunks, 1);
    await ai.interactions.create({
      model: "gemini-3.8-flash-tts",
      input: [
        {
          type: "user_input",
          content: [
            {
              type: "text",
              text: "Test",
              annotations: [
                { type: "speech_metadata", speaker: "Elaina", style: "warm" },
              ],
            },
          ],
        },
      ],
      response_format: { type: "audio" },
      generation_config: {
        speech_config: { speakers: [{ speaker: "Elaina", voice: "Kore" }] },
      },
      store: false,
    });
    assert.equal(requests[0].input[1].type, "model_output");
    assert.equal(
      requests[1].generation_config.speech_config.speakers[0].voice,
      "Kore",
    );
    assert.equal(requests[1].input[0].content[0].annotations[0].style, "warm");
  } finally {
    globalThis.fetch = original;
  }
});
