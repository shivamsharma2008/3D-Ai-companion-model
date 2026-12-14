import test from "node:test";
import assert from "node:assert/strict";
import {speechChunks,speechVoices} from "../src/lib/speech";
import {VoiceService} from "../src/services/VoiceService";
import * as THREE from "three";
import {LipSyncController} from "../src/character/LipSyncController";
test("speech chunking preserves words, punctuation and order within Orpheus limits",()=>{
 const text="Hello, this is a sentence. "+"Another naturally spoken phrase! ".repeat(40);
 const chunks=speechChunks(text);assert.ok(chunks.every(s=>s.length<=200));assert.equal(chunks.join(" "),text.trim());assert.throws(()=>speechChunks("x".repeat(201)));
 assert.deepEqual(speechVoices.groq,["hannah","diana","autumn"]);
});
test("authored mouth control follows bounded audio and releases without changing geometry",()=>{
 const g=new THREE.BufferGeometry();g.setAttribute("position",new THREE.Float32BufferAttribute([0,0,0],3));g.morphAttributes.position=[new THREE.Float32BufferAttribute([0,0,0],3)];
 const mesh=new THREE.Mesh(g);mesh.morphTargetDictionary={mouthOpen:0};const root=new THREE.Group();root.add(mesh);const lip=new LipSyncController(root);
 assert.ok(lip.supported);lip.update(1,.05);assert.ok(lip.value>0 && lip.value<=.65);for(let i=0;i<180;i++)lip.update(0,1/60);assert.ok(lip.value<1e-6);assert.equal(mesh.geometry,g);
});
test("Groq WAV chunks decode in sequence and interruption cancels pending chunks",async()=>{
 const oldWindow=globalThis.window,oldFetch=globalThis.fetch;
 (globalThis as any).window={speechSynthesis:{cancel(){}}};let calls=0,decoded=0;const sources:any[]=[];
 const v=new VoiceService({state(){},caption(){},error(s){assert.fail(s)},transcript(){}});v.speechProvider="groq";v.settings.voice="hannah";v.unlock=async()=>{};
 (v as any).context={currentTime:0,decodeAudioData:async()=>{decoded++;return {duration:.1}},createBufferSource:()=>{const s={playbackRate:{value:1},connect(){},disconnect(){},start(){},stop(){},onended:null};sources.push(s);return s;}};
 globalThis.fetch=async(_url,init)=>{calls++;const body=JSON.parse(String(init?.body));assert.equal(body.provider,"groq");assert.ok(body.text.length<=200);return Response.json({data:btoa("RIFF test"),mimeType:"audio/wav"});};
 try {const pending=v.speak("First sentence. Second sentence.","test");await new Promise(r=>setTimeout(r,10));assert.equal(calls,2);assert.equal(decoded,1);v.stopSpeech();await pending;assert.equal(calls,2);assert.equal(v.amplitude(),0);}finally{globalThis.fetch=oldFetch;(globalThis as any).window=oldWindow;}
});

test("later speech chunks retain the original engine, voice and credential",async()=>{
 const oldWindow=globalThis.window,oldFetch=globalThis.fetch;
 (globalThis as any).window={speechSynthesis:{cancel(){}}};const bodies:any[]=[];const sources:any[]=[];
 const v=new VoiceService({state(){},caption(){},error(s){assert.fail(s)},transcript(){}});v.speechProvider="groq";v.apiKey="synthetic-test-only";v.settings.voice="hannah";v.unlock=async()=>{};
 (v as any).context={currentTime:0,decodeAudioData:async()=>({duration:.1}),createBufferSource:()=>{const s={playbackRate:{value:1},connect(){},disconnect(){},start(){},stop(){},onended:null};sources.push(s);return s;}};
 globalThis.fetch=async(_url,init)=>{bodies.push(JSON.parse(String(init?.body)));return Response.json({data:btoa("test wav"),mimeType:"audio/wav"});};
 try {
  const pending=v.speak("First sentence. Second sentence.","test");await new Promise(r=>setTimeout(r,10));
  v.speechProvider="gemini";v.apiKey="different-test-only";v.settings.voice="Leda";
  sources[0].onended();await new Promise(r=>setTimeout(r,50));sources[1].onended();await pending;
  assert.equal(bodies.length,2);assert.equal(bodies[1].provider,"groq");assert.equal(bodies[1].voice,"hannah");assert.equal(bodies[1].apiKey,"synthetic-test-only");
  v.stopSpeech();assert.equal(v.audioState,"interrupted");
 }finally{globalThis.fetch=oldFetch;(globalThis as any).window=oldWindow;}
});
