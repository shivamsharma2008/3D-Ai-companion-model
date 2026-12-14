import {planNavigation} from "./navigation.mjs";
import {generateGeminiSpeech, speechError, SpeechError} from "./speech.mjs";
import "dotenv/config";
import Groq from "groq-sdk";
import express from "express";
import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { WebSocketServer, WebSocket } from "ws";
import { GoogleGenAI, Modality } from "@google/genai";
import {
  elainaIdentity,
  requestMessages,
  keyFor,
  apiError,
  generateReply,
  transcribe,
  parseReply,
} from "./companion.mjs";
import { validOrigin } from "./security.mjs";
import { sessions, allowedHost, rateLimiter } from "./hosting.mjs";
const hasKey = (value) =>
  !!value?.trim() && !/YOUR_.*KEY|^your[-_ ]|^placeholder$/i.test(value);

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const port = Number(process.env.PORT || 5173);
const cloud = process.env.VERCEL === "1";
if (cloud && (process.env.ELAINA_SESSION_SECRET || "").length < 32)
  throw new Error(
    "Configure ELAINA_SESSION_SECRET with at least 32 random characters.",
  );
const sessionTokens = sessions(
  process.env.ELAINA_SESSION_SECRET || randomBytes(32).toString("hex"),
);
const allowRequest = rateLimiter();
const allowVoice = rateLimiter(6);
const clientIP = (req) =>
  cloud
    ? String(
        req.headers["x-vercel-forwarded-for"] ||
          req.headers["x-forwarded-for"] ||
          req.socket.remoteAddress,
      )
        .split(",")[0]
        .trim()
    : req.socket.remoteAddress;
const app = express();
// Dynamic HTML/API responses must not reuse timestamp-based deployment ETags.
// Hashed static assets are served independently by Vercel's CDN.
if (cloud) app.disable("etag");
const server = createServer(app);
const geminiConfigured = hasKey(process.env.GEMINI_API_KEY);
const models = {
  text:
    process.env.GEMINI_MODEL ||
    process.env.GEMINI_TEXT_MODEL ||
    "gemini-3.5-flash-lite",
  tts: process.env.GEMINI_TTS_MODEL || "gemini-3.8-flash-tts",
  live: process.env.GEMINI_LIVE_MODEL || "gemini-3.8-live",
};
const defaultProvider = process.env.AI_PROVIDER === "gemini" ? "gemini" : "groq";
const providers = {
  groq: {
    configured: hasKey(process.env.GROQ_API_KEY),
    models: {
      text: process.env.GROQ_MODEL || "openai/gpt-oss-20b",
      tts: process.env.GROQ_TTS_MODEL || "canopylabs/orpheus-v1-english",
      live: "whisper-large-v3-turbo",
    },
    voice: process.env.GROQ_VOICE || "hannah",
  },
  gemini: {
    configured: geminiConfigured,
    models,
    voice: process.env.GEMINI_VOICE || "Kore",
    ttsVoice: process.env.GEMINI_TTS_VOICE || "Leda",
  },
};
const personality = elainaIdentity;
app.use((req, res, next) => {
  if (!allowedHost(req.headers.host, cloud))
    return res.status(403).json({ error: "This host is not allowed." });
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (req.path.startsWith("/api")) res.setHeader("Cache-Control", "no-store");
  res.setHeader("Referrer-Policy", "no-referrer");
  if (req.headers.origin && !validOrigin(req.headers.origin, req.headers.host))
    return res.status(403).json({ error: "Cross-origin access denied." });
  next();
});
app.use(express.json({ limit: "2mb" }));
app.get("/api/config", (req, res) =>
  res.json({
    ...providers[defaultProvider],
    provider: defaultProvider,
    voiceProvider: process.env.VOICE_PROVIDER === "gemini" ? "gemini" : "groq",
    providers,
    token: sessionTokens.issue(req.headers.host),
  }),
);
app.use("/api", (req, res, next) => {
  if (!sessionTokens.verify(req.headers["x-elaina-token"], req.headers.host))
    return res.status(403).json({ error: "Refresh the page to reconnect." });
  if (!allowRequest(clientIP(req)))
    return res
      .set("Retry-After", "60")
      .status(429)
      .json({ error: "Too many requests. Please wait a minute.", code:"rate_limited", retryAfter:60 });
  const provider = req.body?.provider || defaultProvider;
  try {
    req.provider = provider;
    req.apiKey = keyFor({ ...req.body, provider });
  } catch (e) {
    return res.status(400).json({ error: e.message });
  }
  if (!req.apiKey)
    return res.status(503).json({
      error: `Enter your ${provider === "groq" ? "Groq" : "Gemini"} key in Settings. The 3D companion and local demo work without a key.`,
    });
  next();
});
let active = 0;
app.use("/api", (req, res, next) => {
  if (active >= 3)
    return res
      .status(429)
      .set("Retry-After","2").json({ error: "Please wait for the current request.", code:"rate_limited", retryAfter:2 });
  active++;
  res.once("close", () => active--);
  next();
});
const publicError = (e) => apiError(e, "gemini").error;
app.post("/api/navigation", async (req,res)=>{
 const abort=new AbortController();res.on("close",()=>abort.abort());
 try {const action=await planNavigation(req.provider,req.apiKey,req.body.message,{model:providers[req.provider].models.text,signal:abort.signal});if(!res.destroyed)res.json({action});}
 catch(e){if(!res.destroyed){const failure=apiError(e,req.provider);res.status(failure.status).json({error:"Website command could not be resolved. Give an explicit address or search command.",code:failure.code});}}
});
app.post("/api/chat", async (req, res) => {
  let messages;
  try {
    messages = requestMessages(req.body);
  } catch (e) {
    return res.status(400).json({ error: e.message });
  }
  const abort = new AbortController();
  res.on("close", () => abort.abort());
  try {
    let streamed='';
    const write=async frame=>{
      if(res.destroyed||abort.signal.aborted)return;
      if(!res.headersSent){res.type('application/x-ndjson');res.set('X-Accel-Buffering','no');res.flushHeaders();}
      if(!res.write(JSON.stringify(frame)+'\n'))await new Promise(resolve=>{const done=()=>{res.off('drain',done);res.off('close',done);resolve();};res.once('drain',done);res.once('close',done);});
    };
    const reply = await generateReply(req.provider, req.apiKey, messages, {
      signal: abort.signal,
      search: req.provider === "gemini" && req.body.search === true,
      avatar: req.body.avatar,
      avatarResults: req.body.avatarResults,
      model: providers[req.provider].models.text,
      simple: /^(?:hi|hello|hey|thanks|thank you|good morning|good night|how are you)[!?.\s]*$/i.test(req.body.message.trim()),
      onText: req.provider==='groq'?async text=>{streamed+=text;await write({text});}:undefined,
    });
    if (!res.destroyed) {
      const rest=streamed?reply.reply.slice(streamed.length):reply.reply;
      await write({text:rest,reaction:reply});
      res.end(JSON.stringify({ done: true }) + "\n");
    }
  } catch (e) {
    if (!res.destroyed) {
      const failure = apiError(e, req.provider);
      if(res.headersSent)res.end(JSON.stringify({error:failure.error,code:failure.code})+'\n');
      else res.status(failure.status).json({ error: failure.error, code: failure.code });
    }
  }
});
app.post("/api/connection", async (req, res) => {
  const abort = new AbortController();
  res.on("close", () => abort.abort());
  try {
    await generateReply(
      req.provider,
      req.apiKey,
      [{ role: "user", text: "Say hello in one short sentence." }],
      { signal: abort.signal, model: providers[req.provider].models.text },
    );
    if (!res.destroyed) res.json({ ok: true, provider: req.provider });
  } catch (e) {
    if (!res.destroyed) {
      const failure = apiError(e, req.provider);
      res.status(failure.status).json({ error: failure.error, code: failure.code });
    }
  }
});
app.post("/api/transcribe", async (req, res) => {
  const { data, mimeType } = req.body;
  if (
    typeof data !== "string" ||
    data.length > 1800000 ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(data) ||
    ![
      "audio/webm",
      "audio/webm;codecs=opus",
      "audio/mp4",
      "audio/ogg;codecs=opus",
    ].includes(mimeType)
  )
    return res
      .status(400)
      .json({ error: "Unsupported or oversized audio recording." });
  const abort = new AbortController();
  res.on("close", () => abort.abort());
  try {
    let result;
    if(req.provider === "gemini") {
      const ai=new GoogleGenAI({apiKey:req.apiKey,httpOptions:{timeout:60000}});
      const transcript=await ai.models.generateContent({model:models.text,contents:[{role:"user",parts:[{text:"Transcribe only the spoken words in this recording. Return plain text, no commentary. If silent, return an empty string."},{inlineData:{data,mimeType}}]}],config:{abortSignal:abort.signal}});
      result={text:(transcript.text||"").trim().slice(0,4000)};
    } else result = await transcribe(req.apiKey, data, mimeType, abort.signal);
    if (!res.destroyed) res.json({ text: result.text });
  } catch (e) {
    if (!res.destroyed) {
      const failure = apiError(e, req.provider);
      res.status(failure.status).json({ error: failure.error, code: failure.code });
    }
  }
});
app.post("/api/speech", async (req, res) => {
  const { text } = req.body;
  const voice=req.body.voice ?? (req.provider==="groq"?providers.groq.voice:providers.gemini.ttsVoice);
  if (typeof text !== "string" || !text.trim() || text.length > 12000)
    return res
      .status(400)
      .json({ error: "Speech text must be 1–12,000 characters." });
  const abort = new AbortController();
  res.on("close", () => abort.abort());
  try {
    if (req.provider === "groq") {
      if (!["hannah","diana","autumn"].includes(voice) || text.length > 200)
        throw new SpeechError(!["hannah","diana","autumn"].includes(voice)?"unsupported_voice":"invalid_parameters","Choose Hannah, Diana or Autumn; each speech chunk must be at most 200 characters.",400);
      const client = new Groq({apiKey:req.apiKey,timeout:60000,maxRetries:0});
      const audio=await client.audio.speech.create({model:providers.groq.models.tts,input:text.replace(/\[[^\]]*\]|<[^>]*>/g,""),voice,response_format:"wav"},{signal:abort.signal});
      const bytes=Buffer.from(await audio.arrayBuffer());
      if(!bytes.length)throw new SpeechError("missing_audio","The speech service returned no audio.");
      if(!res.destroyed)res.json({data:bytes.toString("base64"),mimeType:"audio/wav"});return;
    }
    const audio=await generateGeminiSpeech({apiKey:req.apiKey,model:models.tts,voice,text,style:req.body.voice_style,signal:abort.signal});
    if(!res.destroyed)res.json(audio);
  } catch (e) {
    if(!res.destroyed){
      const failure=speechError(e,req.provider);
      // Only our fixed category is logged: no transcript, credentials or SDK error object.
      console.warn(JSON.stringify({event:"speech_failed",provider:req.provider,code:failure.code,status:failure.status}));
      if(failure.retryAfter)res.set("Retry-After",String(failure.retryAfter));
      res.status(failure.status).json(failure);
    }
  }
});

const wss = new WebSocketServer({ noServer: true, maxPayload: 256 * 1024 });
server.on("upgrade", (req, socket, head) => {
  const u = new URL(req.url, "http://localhost");
  if (u.pathname !== "/api/live") {
    if (!cloud && !process.argv.includes("--production")) return; // Vite owns its HMR socket.
    return socket.end("HTTP/1.1 404 Not Found\r\n\r\n");
  }
  if (
    !allowedHost(req.headers.host, cloud) ||
    !validOrigin(req.headers.origin, req.headers.host) ||
    !sessionTokens.verify(u.searchParams.get("token"), req.headers.host)
  ) {
    socket.end("HTTP/1.1 403 Forbidden\r\n\r\n");
    return;
  }
  if (wss.clients.size >= 3 || !allowVoice(clientIP(req))) {
    socket.end("HTTP/1.1 429 Too Many Requests\r\n\r\n");
    return;
  }
  wss.handleUpgrade(req, socket, head, (ws) => wss.emit("connection", ws, req));
});
wss.on("connection", async (ws, req) => {
  const send = (data) => {
    if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(data));
  };
  if (cloud) {
    const timer = setTimeout(() => {
      send({
        error:
          "Voice session finished. Tap the microphone to reconnect and continue.",
      });
      ws.close(1000, "Session time limit");
    }, 240000);
    ws.once("close", () => clearTimeout(timer));
  }
  const url = new URL(req.url, "http://localhost");
  const provider = url.searchParams.get("provider") || defaultProvider;
  if (provider !== "gemini") {
    send({ error: "Use Groq recording mode for microphone conversations." });
    ws.close();
    return;
  }
  // Keys travel only in the first encrypted WebSocket frame, never a URL or log.
  let liveKey;
  try {
    const credentials = await new Promise((resolve, reject) => {
      const cleanup = () => {
        clearTimeout(timer);
        ws.off("message", message);
        ws.off("close", close);
      };
      const message = (raw) => {
        cleanup();
        try {
          resolve(JSON.parse(raw.toString()));
        } catch {
          reject(new Error("Invalid credentials"));
        }
      };
      const close = () => {
        cleanup();
        reject(new Error("Closed"));
      };
      const timer = setTimeout(() => {
        cleanup();
        reject(new Error("Authentication timeout"));
      }, 10000);
      ws.once("message", message);
      ws.once("close", close);
    });
    liveKey = keyFor({ provider: "gemini", apiKey: credentials.apiKey });
    if (!liveKey) throw new Error("Missing key");
  } catch {
    send({ error: "Enter a Gemini key in Settings and reconnect." });
    ws.close();
    return;
  }
  if (ws.readyState !== WebSocket.OPEN) return;
  const liveAI = new GoogleGenAI({
    apiKey: liveKey,
    httpOptions: { apiVersion: "v1beta", timeout: 60000 },
  });
  let session;
  let closed = false;
  ws.on("close", () => {
    closed = true;
    session?.close();
  });
  try {
    const u = new URL(req.url, "http://localhost");
    const handsFree = u.searchParams.get("handsFree") === "true";
    const voice = ["Kore", "Aoede", "Leda", "Sulafat"].includes(
      u.searchParams.get("voice"),
    )
      ? u.searchParams.get("voice")
      : "Kore";
    session = await liveAI.live.connect({
      model: models.live,
      config: {
        responseModalities: [Modality.AUDIO],
        systemInstruction:
          personality +
          " Before speaking, call react with a suitable restrained emotion when helpful. Never read tool arguments aloud.",
        tools: [
          {
            functionDeclarations: [
              {
                name: "react",
                description:
                  "Set a brief supported skeletal reaction while speaking.",
                parameters: {
                  type: "OBJECT",
                  properties: {
                    emotion: {
                      type: "STRING",
                      enum: [
                        "neutral",
                        "happy",
                        "laughing",
                        "confused",
                        "curious",
                        "thinking",
                        "appreciative",
                        "surprised",
                        "empathetic",
                      ],
                    },
                    intensity: { type: "NUMBER" },
                  },
                  required: ["emotion", "intensity"],
                },
              },
            ],
          },
        ],
        inputAudioTranscription: {},
        outputAudioTranscription: {},
        speechConfig: {
          voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } },
        },
        realtimeInputConfig: {
          automaticActivityDetection: { disabled: !handsFree },
        },
      },
      callbacks: {
        onmessage: (m) => {
          send({ content: m.serverContent });
          for (const call of m.toolCall?.functionCalls || []) {
            if (call.name === "react") {
              const reaction = parseReply(
                JSON.stringify({
                  reply: "reaction",
                  emotion: call.args?.emotion,
                  intensity: call.args?.intensity,
                  voice_style: "calm",
                }),
              );
              send({ reaction });
              session?.sendToolResponse({
                functionResponses: [
                  {
                    id: call.id,
                    name: call.name,
                    response: { result: "Reaction applied" },
                  },
                ],
              });
            }
          }
        },
        onerror: (e) => send({ error: publicError(e) }),
        onclose: () => {
          send({ closed: true });
          ws.close();
        },
      },
    });
    if (closed) {
      session.close();
      return;
    }
    send({ ready: true });
    ws.on("message", (raw) => {
      try {
        const m = JSON.parse(raw.toString());
        if (m.audio && typeof m.audio === "string" && m.audio.length < 100000)
          session.sendRealtimeInput({
            audio: { data: m.audio, mimeType: "audio/pcm;rate=16000" },
          });
        else if (m.start && !handsFree)
          session.sendRealtimeInput({ activityStart: {} });
        else if (m.end && !handsFree)
          session.sendRealtimeInput({ activityEnd: {} });
        else if (m.context && typeof m.context === "string")
          session.sendClientContent({
            turns: [
              {
                role: "user",
                parts: [
                  {
                    text:
                      "Previous conversation for context only; do not respond until the user speaks:\n" +
                      m.context.slice(0, 50000),
                  },
                ],
              },
            ],
            turnComplete: false,
          });
      } catch {
        send({ error: "Invalid voice message." });
      }
    });
  } catch (e) {
    send({ error: publicError(e) });
    ws.close();
  }
});
app.use("/api", (_req, res) =>
  res.status(404).json({ error: "Unknown API route." }),
);
if (cloud) {
  app.get("/{*path}", (_req, res) =>
    // Deployment bundles normalize file timestamps. A stat-based ETag can
    // incorrectly validate an older HTML shell of the same size.
    res.set("Cache-Control", "no-store").sendFile("index.html", {
      root: path.join(root, "public"),
      lastModified: false, cacheControl: false,
    }),
  );
} else if (process.argv.includes("--production"))
  app.use(express.static(path.join(root, "dist")));
else {
  const { createServer: createViteServer } = await import("vite");
  const vite = await createViteServer({
    root,
    server: { middlewareMode: true, hmr: { server, clientPort: port } },
    appType: "spa",
  });
  app.use(vite.middlewares);
}
app.use((err, req, res, next) => {
  res.status(400).json({ error: "Invalid request." });
});
if (!cloud)
  server.listen(port, "127.0.0.1", () =>
    console.log(
      `Elaina is ready at http://127.0.0.1:${port} · ${defaultProvider} ${providers[defaultProvider].configured ? "configured" : "needs API key in .env"}`,
    ),
  );
export default server;
