import test from "node:test";
import assert from "node:assert/strict";
import { VoiceService } from "../src/services/VoiceService";
test("interruption while audio unlock is pending never sends stale speech", async () => {
  const originalWindow = globalThis.window,
    originalFetch = globalThis.fetch;
  let calls = 0;
  (globalThis as any).window = { speechSynthesis: { cancel() {} } };
  globalThis.fetch = async () => {
    calls++;
    throw new Error("Should not be called");
  };
  try {
    let resume!: () => void;
    const voice = new VoiceService({
      state() {},
      caption() {},
      error() {},
      transcript() {},
    });
    voice.unlock = () =>
      new Promise<void>((resolve) => {
        resume = resolve;
      });
    const pending = voice.speak("Old reply", "test");
    voice.stopSpeech();
    resume();
    await pending;
    assert.equal(calls, 0);
    assert.equal(voice.amplitude(), 0);
  } finally {
    (globalThis as any).window = originalWindow;
    globalThis.fetch = originalFetch;
  }
});
test("releasing before microphone readiness cancels listening state", () => {
  const states: string[] = [];
  const microphone: boolean[] = [];
  const voice = new VoiceService({
    state: (s) => states.push(s),
    caption() {},
    error() {},
    transcript() {},
    microphone: (s) => microphone.push(s),
  });
  voice.releaseMicrophone();
  assert.equal(voice.listening, false);
  assert.equal(states.at(-1), "idle");
  assert.equal(microphone.at(-1), false);
});
test("Gemini PCM speech feeds the existing playback analyser and acknowledges only after sound ends", async () => {
  const previousWindow = globalThis.window,
    previousFetch = globalThis.fetch;
  (globalThis as any).window = { speechSynthesis: { cancel() {} } };
  const states: string[] = [],
    captions: string[] = [],
    sources: any[] = [];
  let completed = 0,
    request: any;
  const voice = new VoiceService({
    state: (s) => states.push(s),
    caption: (s) => captions.push(s),
    error: (s) => assert.fail(s),
    transcript() {},
    completed: () => completed++,
  });
  voice.provider = "gemini";
  voice.speechProvider = "gemini";
  voice.unlock = async () => {};
  (voice as any).context = {
    currentTime: 1,
    createBuffer: (_channels: number, length: number, rate: number) => ({
      duration: length / rate,
      getChannelData: () => new Float32Array(length),
    }),
    createBufferSource: () => {
      const source = {
        playbackRate: { value: 1 },
        connect() {},
        disconnect() {},
        start() {},
        stop() {},
        onended: null,
      };
      sources.push(source);
      return source;
    },
  };
  (voice as any).analyser = {
    getFloatTimeDomainData: (data: Float32Array) => data.fill(0.25),
  };
  (voice as any).samples = new Float32Array(256);
  globalThis.fetch = async (_url, init) => {
    request = JSON.parse(init!.body as string);
    return Response.json({
      data: Buffer.from(new Int16Array(2400).fill(8000).buffer).toString(
        "base64",
      ),
      mimeType: "audio/pcm;rate=24000",
    });
  };
  try {
    const pending=voice.speak("A gentle hello", "local-test-token");
    await new Promise(r=>setTimeout(r,10));
    assert.equal(request.provider, "gemini");
    assert.equal(sources.length, 1);
    assert.equal(states.at(-1), "speaking");
    assert.equal(voice.amplitude(), 0.25);
    assert.equal(completed, 0);
    sources[0].onended();
    await pending;
    assert.equal(completed, 1);
    assert.equal(states.at(-1), "idle");
    assert.equal(captions.at(-1), "");
    assert.equal(voice.amplitude(), 0);
  } finally {
    (globalThis as any).window = previousWindow;
    globalThis.fetch = previousFetch;
  }
});
test("microphone release waits for the final PCM flush before committing and stop cancels a pending commit", () => {
  const oldWindow = globalThis.window,
    oldSocket = globalThis.WebSocket;
  (globalThis as any).window = { setTimeout, speechSynthesis: { cancel() {} } };
  (globalThis as any).WebSocket = { OPEN: 1 };
  const sent: any[] = [];
  const voice = new VoiceService({
    state() {},
    caption() {},
    error() {},
    transcript() {},
  });
  const internal = voice as any;
  internal.ws = {
    readyState: 1,
    send: (s: string) => sent.push(JSON.parse(s)),
    close() {},
  };
  let flushes = 0;
  const capture = {
    disconnect() {},
    port: {
      postMessage: (s: string) => {
        if (s === "flush") flushes++;
      },
    },
  };
  try {
    internal.capture = capture;
    voice.listening = true;
    voice.releaseMicrophone();
    assert.equal(flushes, 1);
    assert.equal(sent.length, 0);
    internal.finishCapture();
    assert.deepEqual(sent, [{ end: true }]);
    sent.length = 0;
    internal.capture = capture;
    voice.listening = true;
    voice.releaseMicrophone();
    voice.disconnect();
    assert.equal(sent.length, 0);
  } finally {
    (globalThis as any).window = oldWindow;
    (globalThis as any).WebSocket = oldSocket;
  }
});
