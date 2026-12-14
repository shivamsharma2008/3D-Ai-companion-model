import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
test("microphone worklet resamples 48 kHz to 16 kHz signed PCM without overflow", () => {
  let Processor: any;
  const chunks: ArrayBuffer[] = [];
  class Worklet {
    port = { postMessage: (buffer: ArrayBuffer) => chunks.push(buffer) };
  }
  vm.runInNewContext(readFileSync("public/microphone-worklet.js", "utf8"), {
    AudioWorkletProcessor: Worklet,
    sampleRate: 48000,
    registerProcessor: (_name: string, value: any) => {
      Processor = value;
    },
    Int16Array,
  });
  const processor = new Processor();
  const input = new Float32Array(4800).fill(0.5);
  processor.process([[input]]);
  assert.equal(chunks.length, 1);
  const pcm = new Int16Array(chunks[0]);
  assert.equal(pcm.length, 1600);
  assert.equal(pcm[0], 16384);
  processor.process([[new Float32Array(4800).fill(-2)]]);
  assert.equal(new Int16Array(chunks[1])[0], -32768);
});
test("microphone worklet resamples OpenAI 24 kHz and flushes the final partial chunk before committing", () => {
  let Processor: any;
  const messages: any[] = [];
  class Worklet {
    port = {
      postMessage: (buffer: any) => messages.push(buffer),
      onmessage: (_event: any) => {},
    };
  }
  vm.runInNewContext(readFileSync("public/microphone-worklet.js", "utf8"), {
    AudioWorkletProcessor: Worklet,
    sampleRate: 48000,
    registerProcessor: (_name: string, value: any) => {
      Processor = value;
    },
    Int16Array,
  });
  const p = new Processor({ processorOptions: { sampleRate: 24000 } });
  p.process([[new Float32Array(4800).fill(-0.5)]]);
  assert.equal(new Int16Array(messages[0]).length, 2400);
  assert.equal(new Int16Array(messages[0])[0], -16384);
  p.process([[new Float32Array(480).fill(0.25)]]);
  p.port.onmessage({ data: "flush" });
  assert.equal(new Int16Array(messages[1]).length, 240);
  assert.equal(messages[2].flushed, true);
});
