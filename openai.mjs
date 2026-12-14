import OpenAI from "openai";
import { WebSocket } from "ws";
import { validateMessages } from "./security.mjs";

export const OPENAI_VOICES = [
  "coral",
  "marin",
  "shimmer",
  "sage",
  "alloy",
  "cedar",
];
export const openaiModels = {
  text:
    process.env.OPENAI_MODEL || process.env.OPENAI_TEXT_MODEL || "gpt-5.4-mini",
  tts: process.env.OPENAI_TTS_MODEL || "gpt-4o-mini-tts",
  live: process.env.OPENAI_REALTIME_MODEL || "gpt-realtime-2.1-mini",
};
export function hasKey(value) {
  return !!value?.trim() && !/YOUR_.*KEY|^your[-_ ]|^placeholder$/i.test(value);
}
export function providerError(error, provider = "OpenAI") {
  const status = Number(error?.status || error?.statusCode);
  const code = error?.code || error?.error?.code;
  if (code === "credit_balance_exhausted")
    return `${provider} API credit balance is exhausted. Add API credits in your provider account, then retry.`;
  if (status === 429 || /rate_limit|insufficient_quota/.test(code || ""))
    return `${provider} quota or rate limit reached. Check your API billing/quota and retry shortly.`;
  if (
    [401, 403].includes(status) ||
    /invalid_api_key|permission_denied/.test(code || "")
  )
    return `${provider} rejected the API key or model permission. Check the key in your local .env and restart the server.`;
  if (status === 404 || code === "model_not_found")
    return `The selected ${provider} model is unavailable. Choose a supported model in .env.`;
  if (status === 400 || code === "invalid_request_error")
    return `${provider} rejected the request configuration. Check the selected model and audio settings in .env.`;
  return `${provider} could not complete this request. Check your connection and server configuration, then retry.`;
}
export function createOpenAI(apiKey, options = {}) {
  return new OpenAI({ apiKey, timeout: 60000, maxRetries: 0, ...options });
}
export async function* openaiText(
  client,
  messages,
  search,
  personality,
  signal,
  models = openaiModels,
) {
  const stream = await client.responses.create(
    {
      model: models.text,
      instructions: personality,
      input: messages.map((m) => ({ role: m.role, content: m.text })),
      max_output_tokens: 1800,
      store: false,
      stream: true,
      ...(search ? { tools: [{ type: "web_search" }] } : {}),
    },
    { signal },
  );
  for await (const event of stream) {
    if (event.type === "response.output_text.delta") yield event.delta;
    if (event.type === "response.refusal.delta") yield event.delta;
    if (event.type === "error")
      throw Object.assign(new Error("Provider stream error"), {
        code: event.code || event.error?.code,
      });
    if (["response.failed", "response.incomplete"].includes(event.type))
      throw Object.assign(new Error("Provider response incomplete"), {
        code: event.response?.error?.code,
      });
  }
}
export function speechChunks(text) {
  const chunks = [];
  let rest = text.trim();
  while (rest.length > 3800) {
    let boundary = rest.lastIndexOf(" ", 3800);
    if (boundary < 1900) boundary = 3800;
    chunks.push(rest.slice(0, boundary));
    rest = rest.slice(boundary).trimStart();
  }
  if (rest) chunks.push(rest);
  return chunks;
}
export async function openaiSpeech(
  client,
  text,
  voice,
  signal,
  models = openaiModels,
) {
  const buffers = [];
  for (const input of speechChunks(text)) {
    const audio = await client.audio.speech.create(
      {
        model: models.tts,
        voice: OPENAI_VOICES.includes(voice) ? voice : "coral",
        input,
        instructions:
          "Speak with a gentle, warm, natural feminine voice. Calm and friendly, with conversational pacing. Read the supplied text faithfully.",
        response_format: "pcm",
      },
      { signal },
    );
    buffers.push(Buffer.from(await audio.arrayBuffer()));
  }
  const pcm = Buffer.concat(buffers);
  if (!pcm.length || pcm.length % 2) throw new Error("Invalid speech audio");
  return { data: pcm.toString("base64"), mimeType: "audio/pcm;rate=24000" };
}

// The local browser protocol is shared with Gemini; credentials never leave Node.
export function bridgeOpenAIRealtime(
  ws,
  {
    apiKey,
    model,
    voice,
    handsFree,
    personality,
    connect = (url, options) => new WebSocket(url, options),
  },
) {
  const upstream = connect(
    `wss://api.openai.com/v1/realtime?model=${encodeURIComponent(model)}`,
    {
      headers: { Authorization: `Bearer ${apiKey}` },
      maxPayload: 2 * 1024 * 1024,
      handshakeTimeout: 15000,
    },
  );
  let ready = false,
    responseActive = false,
    audioBytes = 0,
    interrupted = false,
    failed = false;
  const send = (value) => {
    if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(value));
  };
  const emit = (value) => {
    if (upstream.readyState === WebSocket.OPEN)
      upstream.send(JSON.stringify(value));
  };
  const fail = (error) => {
    if (failed) return;
    failed = true;
    clearTimeout(timeout);
    send({ error: providerError(error) });
    upstream.close();
    ws.close();
  };
  const timeout = setTimeout(() => fail(new Error("Voice timeout")), 15000);
  upstream.on("open", () =>
    emit({
      type: "session.update",
      session: {
        type: "realtime",
        instructions: personality,
        output_modalities: ["audio"],
        audio: {
          input: {
            format: { type: "audio/pcm", rate: 24000 },
            transcription: { model: "gpt-4o-mini-transcribe" },
            turn_detection: handsFree
              ? {
                  type: "server_vad",
                  create_response: true,
                  interrupt_response: true,
                }
              : null,
          },
          output: {
            format: { type: "audio/pcm", rate: 24000 },
            voice: OPENAI_VOICES.includes(voice) ? voice : "coral",
          },
        },
      },
    }),
  );
  upstream.on("message", (raw) => {
    let event;
    try {
      event = JSON.parse(raw.toString());
    } catch {
      return fail(new Error("Invalid upstream event"));
    }
    switch (event.type) {
      case "session.updated":
        if (!ready) {
          ready = true;
          clearTimeout(timeout);
          send({ ready: true, inputSampleRate: 24000 });
        }
        break;
      case "response.created":
        responseActive = true;
        interrupted = false;
        break;
      case "response.output_audio.delta":
        if (!interrupted)
          send({
            content: {
              modelTurn: {
                parts: [
                  {
                    inlineData: {
                      data: event.delta,
                      mimeType: "audio/pcm;rate=24000",
                    },
                  },
                ],
              },
            },
            audioItem: { id: event.item_id, index: event.content_index },
          });
        break;
      case "response.output_audio_transcript.delta":
        if (!interrupted)
          send({ content: { outputTranscription: { text: event.delta } } });
        break;
      case "conversation.item.input_audio_transcription.completed":
        if (event.transcript?.trim())
          send({ transcript: { role: "user", text: event.transcript } });
        break;
      case "conversation.item.input_audio_transcription.failed":
        send({
          error:
            "OpenAI could not transcribe this voice turn. Please try again.",
        });
        break;
      case "input_audio_buffer.speech_started":
        interrupted = true;
        send({ content: { interrupted: true } });
        break;
      case "response.done":
        responseActive = false;
        if (event.response?.status === "failed")
          send({ error: providerError(event.response.status_details?.error) });
        send({ content: { turnComplete: true } });
        break;
      case "error":
        fail(event.error);
        break;
    }
  });
  ws.on("message", (raw) => {
    if (!ready) return;
    try {
      const m = JSON.parse(raw.toString());
      if (
        typeof m.audio === "string" &&
        m.audio.length < 100000 &&
        /^[A-Za-z0-9+/]*={0,2}$/.test(m.audio)
      ) {
        audioBytes += Buffer.byteLength(m.audio, "base64");
        emit({ type: "input_audio_buffer.append", audio: m.audio });
      } else if (m.start && !handsFree) {
        if (responseActive) emit({ type: "response.cancel" });
        emit({ type: "input_audio_buffer.clear" });
        audioBytes = 0;
        interrupted = true;
      } else if (m.end && !handsFree) {
        if (audioBytes >= 4800) {
          emit({ type: "input_audio_buffer.commit" });
          emit({ type: "response.create" });
        } else
          send({
            content: { turnComplete: true },
            error: "Hold the microphone a little longer, then release to send.",
          });
        audioBytes = 0;
      } else if (
        m.truncate &&
        typeof m.truncate.id === "string" &&
        Number.isFinite(m.truncate.ms)
      ) {
        emit({
          type: "conversation.item.truncate",
          item_id: m.truncate.id.slice(0, 200),
          content_index: 0,
          audio_end_ms: Math.max(0, Math.floor(m.truncate.ms)),
        });
      } else if (Array.isArray(m.messages)) {
        for (const entry of validateMessages(m.messages).slice(-38)) {
          if (!entry.text.trim()) continue;
          emit({
            type: "conversation.item.create",
            item: {
              type: "message",
              role: entry.role,
              content: [
                {
                  type:
                    entry.role === "assistant" ? "output_text" : "input_text",
                  text: entry.text,
                },
              ],
            },
          });
        }
      }
    } catch {
      send({ error: "Invalid voice message." });
    }
  });
  upstream.on("unexpected-response", (_req, response) => {
    response.resume();
    fail({ status: response.statusCode });
  });
  upstream.on("error", () => fail(new Error("Voice connection failed")));
  upstream.on("close", () => {
    clearTimeout(timeout);
    send({ closed: true });
    ws.close();
  });
  ws.on("close", () => {
    clearTimeout(timeout);
    upstream.close();
  });
  return upstream;
}
