import test from 'node:test';import assert from 'node:assert/strict';
import {VoiceService} from '../src/services/VoiceService';
import {SpeechCooldowns,SpeechFailure,retryDelay} from '../src/services/SpeechPolicy';
import {speechError} from '../server/speech.mjs';
test('Groq structured model authorization errors stay distinct from keys, rate and quota',()=>{
 for(const error of [{status:400,code:'model_terms_required'},{status:403,error:{code:'model_terms_required'}},{status:400,error:{error:{code:'model_terms_required'}}}])assert.equal(speechError(error,'groq').code,'terms_required');
 assert.equal(speechError({status:401,message:'invalid api key'},'groq').code,'invalid_key');
 assert.equal(speechError({status:429,message:'per minute limit'},'groq').code,'rate_limited');
 assert.equal(speechError({status:429,error:{code:'insufficient_quota'}},'groq').code,'quota_exhausted');
 const c=new SpeechCooldowns();c.record('groq','key',new SpeechFailure('terms_required','Review terms'),0);
 assert.equal(c.get('groq','key',10**12)?.code,'terms_required');
 assert.equal(c.get('groq','new-key',1),undefined);c.clearAuthorization('groq','key');assert.equal(c.get('groq','key',1),undefined);
 c.record('groq','key',new SpeechFailure('rate_limited','Wait',90),0);c.clearAuthorization('groq','key');assert.equal(c.get('groq','key',1)?.code,'rate_limited');
});
function fixture(){
 const original={fetch:globalThis.fetch,window:globalThis.window,utterance:globalThis.SpeechSynthesisUtterance};
 const played:string[]=[],sent:any[]=[],statuses:string[]=[],states:string[]=[];let browserText='';let active=0,maxActive=0;
 (globalThis as any).SpeechSynthesisUtterance=class {constructor(public text:string){}};
 (globalThis as any).window={speechSynthesis:{cancel(){},getVoices(){return []},speak(u:any){browserText+=u.text;u.onstart?.();setTimeout(()=>u.onend?.(),5);}}};
 const voice=new VoiceService({state:s=>states.push(s),caption(){},error(){},transcript(){},speechStatus:(p,s)=>statuses.push(p+':'+s)});
 voice.unlock=async()=>{};
 (voice as any).gain={};
 (voice as any).context={currentTime:0,decodeAudioData:async(bytes:ArrayBuffer)=>({duration:.001,text:Buffer.from(bytes).toString()}),createBufferSource(){return {buffer:null as any,playbackRate:{value:1},connect(){},disconnect(){},stop(){active=Math.max(0,active-1)},start(){active++;maxActive=Math.max(maxActive,active);played.push(this.buffer.text);setTimeout(()=>{active=Math.max(0,active-1);(this as any).onended?.()},5)}}}};
 voice.credentialsFor=p=>({available:true,apiKey:p+'-synthetic-key'});
 const respond=(body:any)=>Response.json({data:Buffer.from(body.text).toString('base64'),mimeType:'audio/wav'});
 return {voice,played,sent,statuses,states,respond,stats:()=>({browserText,maxActive}),restore(){globalThis.fetch=original.fetch;(globalThis as any).window=original.window;(globalThis as any).SpeechSynthesisUtterance=original.utterance;}};
}
test('authorized Gemini quota fallback uses only Groq credentials, sequential Hannah chunks and cooldown',async()=>{
 const f=fixture();try{f.voice.settings.groqFallback=true;globalThis.fetch=async(_,init)=>{const b=JSON.parse(String(init?.body));f.sent.push(b);return b.provider==='gemini'?Response.json({code:'quota_exhausted',error:'Daily quota'},{status:429}):f.respond(b)};
 const text='Hello there. '+('A comfortable sentence for you. ').repeat(10);await f.voice.speak(text,'token');
 assert.equal(f.sent[0].provider,'gemini');assert.ok(f.sent.slice(1).every(b=>b.provider==='groq'&&b.voice==='hannah'&&b.apiKey==='groq-synthetic-key'&&b.text.length<=200));assert.equal(f.played.join(' '),text.trim());assert.equal(f.stats().maxActive,1);assert.equal(f.states.at(-1),'idle');assert.equal(f.voice.speechProvider,'gemini');
 await f.voice.speak('Again.','token');assert.equal(f.sent.filter(b=>b.provider==='gemini').length,1);assert.ok(f.statuses.some(s=>s.startsWith('groq:Using')));
 }finally{f.restore();}
});
test('disabled fallback or missing Groq credentials never transfers reply text to Groq',async()=>{
 for(const unavailable of [false,true]){const f=fixture();try{f.voice.settings.groqFallback=unavailable;f.voice.credentialsFor=p=>({available:p==='gemini',apiKey:'test'});globalThis.fetch=async(_,init)=>{f.sent.push(JSON.parse(String(init?.body)));return Response.json({code:'rate_limited',error:'wait'},{status:429})};await f.voice.speak('Private response.','token');assert.equal(f.sent.length,1);assert.equal(f.voice.retryText,'Private response.');assert.equal(f.voice.amplitude(),0);}finally{f.restore();}}
});
test('direct Groq failure uses enabled Browser only for unplayed remainder; never calls Gemini',async()=>{
 const f=fixture();try{f.voice.speechProvider='groq';f.voice.settings.voice='hannah';f.voice.settings.browserFallback=true;globalThis.fetch=async(_,init)=>{const b=JSON.parse(String(init?.body));f.sent.push(b);return f.sent.length===1?f.respond(b):Response.json({code:'terms_required',error:'Terms required'},{status:403})};await f.voice.speak('First sentence. Remaining sentence.','token');assert.deepEqual(f.played,['First sentence.']);assert.equal(f.stats().browserText,'Remaining sentence.');assert.ok(f.sent.every(b=>b.provider==='groq'));assert.equal(f.voice.audioState,'idle');}finally{f.restore();}
});
test('speech cancellation discards stale replies and stops further chunks',async()=>{
 const f=fixture();try{let release!:(r:Response)=>void;globalThis.fetch=async(_,init)=>{f.sent.push(JSON.parse(String(init?.body)));return new Promise(r=>release=r)};const pending=f.voice.speak('No stale audio.','token');await new Promise(r=>setTimeout(r,1));f.voice.stopSpeech();release(f.respond({text:'stale'}));await pending;assert.deepEqual(f.played,[]);assert.equal(f.voice.amplitude(),0);assert.equal(f.sent.length,1);}finally{f.restore();}
});
test('missing authorization suppresses repeated requests; explicit retry recovers without chat regeneration',async()=>{
 const f=fixture();try{
  f.voice.speechProvider='groq';f.voice.settings.voice='hannah';let authorized=false;
  globalThis.fetch=async(_,init)=>{const b=JSON.parse(String(init?.body));f.sent.push(b);return authorized?f.respond(b):Response.json({code:'terms_required',error:'Review Orpheus terms'},{status:403})};
  await f.voice.speak('Hello from Elaina.','token');
  assert.equal(f.sent.length,1);assert.equal(f.voice.groqAuthorizationRequired,true);assert.equal(f.voice.amplitude(),0);assert.equal(f.states.at(-1),'idle');assert.equal((f.voice as any).sources.size,0);
  await f.voice.speak('Another reply.','token');assert.equal(f.sent.length,1);assert.equal(f.stats().browserText,'');
  await f.voice.retrySpeech(f.voice.retryText,'token');assert.equal(f.sent.length,2);assert.equal(f.voice.groqAuthorizationRequired,true);
  authorized=true;await f.voice.retrySpeech(f.voice.retryText,'token');assert.equal(f.sent.length,3);
  assert.deepEqual(f.played,['Another reply.']);assert.equal(f.voice.groqAuthorizationRequired,false);assert.equal(f.voice.lastErrorCode,'');assert.equal(f.voice.audioState,'idle');assert.equal(f.voice.amplitude(),0);assert.equal((f.voice as any).sources.size,0);assert.equal(f.stats().maxActive,1);
  assert.ok(f.sent.every(b=>b.provider==='groq'&&b.voice==='hannah'));
 }finally{f.restore();}
});
test('Browser fallback keeps Groq activation actionable and explicit retry tests Hannah without changing preferences',async()=>{
 const f=fixture();try{
  f.voice.settings.groqFallback=true;f.voice.settings.browserFallback=true;let authorized=false;
  globalThis.fetch=async(_,init)=>{const b=JSON.parse(String(init?.body));f.sent.push(b);return b.provider==='gemini'?Response.json({code:'quota_exhausted',error:'Quota'},{status:429}):authorized?f.respond(b):Response.json({code:'terms_required',error:'Terms'},{status:403})};
  await f.voice.speak('Hello.','token');assert.equal(f.stats().browserText,'Hello.');assert.equal(f.voice.groqAuthorizationRequired,true);assert.equal(f.voice.audioState,'idle');
  await f.voice.speak('Second reply.','token');assert.equal(f.sent.length,2);assert.equal(f.voice.groqAuthorizationRequired,true);
  authorized=true;await f.voice.retrySpeech('Authorization preview.','token');assert.equal(f.sent.length,3);assert.equal(f.sent.at(-1).provider,'groq');assert.equal(f.sent.at(-1).voice,'hannah');assert.equal(f.voice.speechProvider,'gemini');assert.equal(f.voice.groqAuthorizationRequired,false);
  await f.voice.speak('Third reply.','token');assert.equal(f.sent.filter(b=>b.provider==='gemini').length,1);
 }finally{f.restore();}
});
test('temporary network failures have one bounded retry; quota and Retry-After stay distinct',async()=>{
 const f=fixture();try{globalThis.fetch=async()=>{f.sent.push({});throw Error('network')};await f.voice.speak('Hello','token');assert.equal(f.sent.length,2);assert.equal(f.voice.lastErrorCode,'network_error');}finally{f.restore();}
 assert.equal(speechError({status:429,message:'per minute limit; see billing docs'}).code,'rate_limited');
 assert.equal(speechError({status:402,message:'payment required'}).code,'billing_required');
 assert.equal(speechError({status:400,message:'model_terms_required'}).code,'terms_required');
 assert.equal(speechError({status:429,headers:new Headers({'retry-after':'90'})}).retryAfter,90);
 assert.equal(retryDelay('90',0),90);assert.equal(retryDelay(new Date(120000).toUTCString(),0,60000),60);
 const c=new SpeechCooldowns();c.record('gemini','key',new SpeechFailure('rate_limited','wait',90),0);assert.ok(c.get('gemini','key',89000));c.record('gemini','key',new SpeechFailure('rate_limited','wait',90),89000);assert.equal(c.get('gemini','key',91000),undefined);assert.equal(c.get('gemini','new-key',1),undefined);
});
