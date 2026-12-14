import test from 'node:test';
import assert from 'node:assert/strict';
import {VoiceService} from '../src/services/VoiceService';

test('speech failures preserve retry text and selected provider, clear playback state and bound transport retries without switching provider',async()=>{
 const original=globalThis.fetch,previousWindow=globalThis.window;(globalThis as any).window={speechSynthesis:{cancel(){}}};
 try{
 for(const mode of ['provider','missing','decode','network','blocked']){
 const states:string[]=[],errors:string[]=[];let calls=0;
 const voice=new VoiceService({state:s=>states.push(s),caption(){},error:e=>errors.push(e),transcript(){}});
 voice.unlock=async()=>{if(mode==='blocked')throw new Error('blocked');};
 (voice as any).context={currentTime:1,decodeAudioData:async()=>{throw new Error('bad audio');}};
 globalThis.fetch=async()=>{calls++;if(mode==='network')throw new TypeError('fetch failed');if(mode==='provider')return Response.json({code:'unsupported_tts_model',error:'Gemini: Speech model unavailable.'},{status:400});if(mode==='missing')return Response.json({mimeType:'audio/wav'});return Response.json({data:'AAAAAA==',mimeType:'audio/wav'});};
 await voice.speak('Keep this response.', 'fake-token');
 assert.equal(calls,mode==='blocked'?0:mode==='network'?2:1);assert.equal(voice.speechProvider,'gemini');assert.equal(voice.retryText,'Keep this response.');assert.equal(voice.audioState,'error');assert.equal(states.at(-1),'idle');assert.equal(voice.amplitude(),0);assert.equal(errors.length,1);
 assert.equal(voice.lastErrorCode,{provider:'unsupported_tts_model',missing:'missing_audio',decode:'audio_decode_failed',network:'network_error',blocked:'playback_blocked'}[mode]);
 voice.stopSpeech();assert.equal(voice.retryText,'');
 }
 }finally{globalThis.fetch=original;(globalThis as any).window=previousWindow;}
});

import {speechChunks} from '../src/lib/speech';
test('Gemini batches short sentences into one speech request while Groq keeps its small chunks',()=>{assert.deepEqual(speechChunks('Hello. How are you? Lovely to see you.',3500,false),['Hello. How are you? Lovely to see you.']);assert.equal(speechChunks('Hello. How are you?',200).length,2);assert.ok(speechChunks('a '.repeat(4000),3500,false).every(c=>c.length<=3500));});
