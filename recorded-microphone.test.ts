import test from "node:test";
import assert from "node:assert/strict";
import {
  RecordedMicrophone,
  microphoneError,
} from "../src/services/RecordedMicrophone";
test("releasing while the permission prompt is pending stops the eventual stream without recording", async () => {
  const oldWindow = globalThis.window,
    oldNav = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  let resolve!: (s: any) => void,
    stopped = 0;
  (globalThis as any).window = { MediaRecorder: class {} };
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: {
      mediaDevices: { getUserMedia: () => new Promise((r) => (resolve = r)) },
    },
  });
  try {
    const recorder = new RecordedMicrophone();
    const pending = recorder.start(false, () =>
      assert.fail("Unexpected upload"),
    );
    recorder.stop(true);
    resolve({ getTracks: () => [{ stop: () => stopped++ }] });
    await pending;
    assert.equal(stopped, 1);
  } finally {
    (globalThis as any).window = oldWindow;
    if (oldNav) Object.defineProperty(globalThis, "navigator", oldNav);
  }
});
test("microphone permission and device errors provide actionable messages", () => {
  assert.match(
    microphoneError({ name: "NotAllowedError" }),
    /permission was denied/,
  );
  assert.match(microphoneError({ name: "NotFoundError" }), /No microphone/);
  assert.match(microphoneError({ name: "NotReadableError" }), /busy/);
});

test('hands-free silence threshold is configurable and push-to-talk commits without waiting for silence',async()=>{
 const old={window:globalThis.window,navigator:Object.getOwnPropertyDescriptor(globalThis,'navigator'),MediaRecorder:globalThis.MediaRecorder,AudioContext:globalThis.AudioContext,now:performance.now};
 let clock=0,tick=()=>{},level=.1,commits=0,endedAt=-1,stops=0;
 class Recorder {static isTypeSupported(){return true;}state='inactive';ondataavailable?:Function;onstop?:Function;constructor(..._args:any[]){}start(){this.state='recording';}stop(){this.state='inactive';this.ondataavailable?.({data:new Blob(['a'.repeat(200)])});this.onstop?.();}}
 (globalThis as any).MediaRecorder=Recorder;(globalThis as any).window={MediaRecorder:Recorder,setTimeout(){return 0;},setInterval(fn:()=>void){tick=fn;return 0;}};
 (globalThis as any).AudioContext=class {async resume(){}async close(){}createMediaStreamSource(){return {connect(){}};}createAnalyser(){return {fftSize:1024,getFloatTimeDomainData(samples:Float32Array){samples.fill(level);}};}};
 Object.defineProperty(globalThis,'navigator',{configurable:true,value:{mediaDevices:{async getUserMedia(){return {getTracks:()=>[{stop(){stops++;}}]};}}}});
 performance.now=()=>clock;
 try{const mic=new RecordedMicrophone();await mic.start(true,()=>commits++,{silenceMs:900,onSpeechEnd:time=>endedAt=time});tick();level=0;clock=800;tick();assert.equal(commits,0);clock=1000;tick();assert.equal(commits,1);assert.equal(endedAt,0);assert.equal(stops,1);
  await mic.start(false,()=>commits++,{silenceMs:1400,onSpeechEnd:time=>endedAt=time});clock=1100;mic.stop(true);assert.equal(commits,2);assert.equal(endedAt,1100);
 }finally{performance.now=old.now;(globalThis as any).window=old.window;(globalThis as any).MediaRecorder=old.MediaRecorder;(globalThis as any).AudioContext=old.AudioContext;if(old.navigator)Object.defineProperty(globalThis,'navigator',old.navigator);}
});
