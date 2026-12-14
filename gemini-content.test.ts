import test from 'node:test';
import assert from 'node:assert/strict';
import {generateGeminiSpeech,extractSpeechAudio,speechError} from '../server/speech.mjs';
import {GoogleGenAI} from '@google/genai';
function wav(){const b=Buffer.alloc(46);b.write('RIFF');b.writeUInt32LE(38,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(24000,24);b.writeUInt32LE(48000,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(2,40);return b.toString('base64');}
test('Gemini chat keeps GenerateContent while production TTS uses Interactions with Leda and no mixed parameters',async()=>{
 const original=globalThis.fetch;const calls:any[]=[];
 globalThis.fetch=async(input,init)=>{const req=new Request(input,init),body=await req.json();calls.push({url:req.url,body,key:req.headers.get('x-goog-api-key')});
 return req.url.includes('/interactions')?Response.json({status:'completed',output_audio:{data:wav(),mime_type:'audio/wav'}}):Response.json({candidates:[{content:{role:'model',parts:[{text:'Hello'}]}}]});};
 try{
 const ai=new GoogleGenAI({apiKey:'synthetic-chat-key'});await ai.models.generateContent({model:'gemini-3.5-flash-lite',contents:[{role:'user',parts:[{text:'Hi'}]},{role:'model',parts:[{text:'Welcome'}]}]});
 const audio=await generateGeminiSpeech({apiKey:'synthetic-speech-key',text:'Hello',voice:'Leda',style:'gentle'});
 assert.equal(calls[0].body.contents[1].role,'model');assert.ok(calls[1].url.endsWith('/interactions'));assert.equal(calls[1].key,'synthetic-speech-key');
 const b=calls[1].body;assert.equal(b.model,'gemini-3.8-flash-tts');assert.equal(b.generation_config.speech_config[0].voice,'Leda');assert.equal(b.input[0].content[0].annotations[0].type,'speech_metadata');assert.equal(b.response_format.type,'audio');assert.equal(b.store,false);assert.equal(b.automatic_continuation,undefined); // SDK consumes this client-side control before serialization.

 for(const name of ['contents','config','generationConfig','speechMetadata'])assert.equal(b[name],undefined);
 assert.equal(audio.mimeType,'audio/wav');assert.equal(Buffer.from(audio.data,'base64').toString('ascii',0,4),'RIFF');
 }finally{globalThis.fetch=original;}
});
test('audio extraction identifies WAV and preserves explicit PCM format/rate, never guesses a container',()=>{
 assert.equal(extractSpeechAudio({steps:[{type:'model_output',content:[{type:'audio',data:wav()}]}]}).mimeType,'audio/wav');
 assert.equal(extractSpeechAudio({output_audio:{data:'AAAAAA==',mime_type:'audio/l16',sample_rate:24000}}).mimeType,'audio/pcm;rate=24000');
 for(const a of [undefined,{data:''},{data:'bad?!'},{data:'AAAA',mime_type:'audio/wav'},{data:'AA==',mime_type:'audio/l16',sample_rate:24000},{data:'AAAAAA==',mime_type:'audio/l16'}])assert.throws(()=>extractSpeechAudio({output_audio:a}));
});
test('speech errors distinguish key/model/voice/parameters/rate/quota/network/timeout without exposing details',()=>{
 for(const [error,code] of [
 [{status:401,message:'secret-key'},'invalid_key'],[{status:400,body:'[{"error":{"details":[{"reason":"API_KEY_INVALID"}],"message":"secret-key"}}]'},'invalid_key'],[{status:404,message:'model unavailable secret-key'},'unsupported_tts_model'],
 [{status:400,message:'voice unsupported secret-key'},'unsupported_voice'],[{status:400,message:'bad parameters secret-key'},'invalid_parameters'],
 [{status:429,message:'per minute exceeded secret-key'},'rate_limited'],[{status:429,message:'quota PerDay secret-key'},'quota_exhausted'],
 [{name:'APIConnectionTimeoutError',message:'secret-key'},'timeout'],[{message:'fetch failed secret-key'},'network_error']
 ] as const){const e=speechError(error);assert.equal(e.code,code);assert.ok(!JSON.stringify(e).includes('secret-key'));}
});
test('unsupported voice/model fail before a provider request; upstream failures are not retried',async()=>{
 let calls=0;const original=globalThis.fetch;globalThis.fetch=async()=>{calls++;return Response.json({error:{message:'test rate limit'}},{status:429});};
 try{
 await assert.rejects(generateGeminiSpeech({apiKey:'test-key',text:'Hello',voice:'invented'}),e=>speechError(e).code==='unsupported_voice');
 await assert.rejects(generateGeminiSpeech({apiKey:'test-key',text:'Hello',model:'gemini-chat'}),e=>speechError(e).code==='unsupported_tts_model');assert.equal(calls,0);
 await assert.rejects(generateGeminiSpeech({apiKey:'test-key',text:'Hello'}));assert.equal(calls,1);
 }finally{globalThis.fetch=original;}
});
