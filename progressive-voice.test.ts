import test from 'node:test';import assert from 'node:assert/strict';
import {VoiceService} from '../src/services/VoiceService';
import {SpeechSegments} from '../src/services/SpeechSegments';
const delay=(ms:number)=>new Promise(r=>setTimeout(r,ms));
test('first streamed sentence plays before response completion; one prefetch, ordered audio and full cancellation',async()=>{
 const saved={fetch:globalThis.fetch,window:globalThis.window};const played:string[]=[],requests:string[]=[];let active=0,maxActive=0,fetching=0,maxFetching=0,completed=0;
 (globalThis as any).window={speechSynthesis:{cancel(){}}};
 const voice=new VoiceService({state(){},caption(){},error:assert.fail,transcript(){},completed(){completed++;}});voice.speechProvider='groq';voice.settings.voice='hannah';voice.unlock=async()=>{};
 (voice as any).context={currentTime:0,decodeAudioData:async(b:ArrayBuffer)=>({duration:.06,text:Buffer.from(b).toString()}),createBufferSource(){let timer:any;return {buffer:null as any,playbackRate:{value:1},connect(){},disconnect(){},stop(){clearTimeout(timer);active=0;},start(){active++;maxActive=Math.max(active,maxActive);played.push(this.buffer.text);timer=setTimeout(()=>{active--; (this as any).onended?.();},60);}}}};
 globalThis.fetch=async(_,init)=>{const b=JSON.parse(String(init?.body));assert.equal(b.voice,'hannah');assert.ok(b.text.length<=200);requests.push(b.text);fetching++;maxFetching=Math.max(maxFetching,fetching);await delay(10);fetching--;return Response.json({data:Buffer.from(b.text).toString('base64'),mimeType:'audio/wav'});};
 try{
  const q=new SpeechSegments();const done=voice.speakSegments(q,'token');
  q.push('This first sentence is ready now. ');await delay(30);assert.deepEqual(played,['This first sentence is ready now.']);assert.equal(completed,0);
  q.push('The second sentence will follow. The third sentence will wait. ');await delay(15);assert.equal(requests.length,2);assert.equal(played.length,1);
  q.finish();await done;assert.deepEqual(played,requests);assert.equal(maxActive,1);assert.equal(maxFetching,1);assert.equal(completed,1);assert.equal(voice.audioState,'idle');assert.equal(voice.amplitude(),0);
  const cancelled=new SpeechSegments();const pending=voice.speakSegments(cancelled,'token');cancelled.push('Cancel this sentence while playing. A queued sentence should never play. ');await delay(30);voice.stopSpeech();await pending;const n=played.length;await delay(80);assert.equal(played.length,n);assert.equal((voice as any).sources.size,0);
  const waiting=new SpeechSegments();const idle=voice.speakSegments(waiting,'token');await delay(1);voice.stopSpeech();await idle;
 }finally{voice.stopSpeech();globalThis.fetch=saved.fetch;(globalThis as any).window=saved.window;}
});
