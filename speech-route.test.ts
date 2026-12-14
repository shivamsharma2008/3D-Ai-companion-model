import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
test('actual speech route uses supplied or server credentials, independent model/voice, and categorized errors',async()=>{
 process.env.VERCEL='1';process.env.ELAINA_SESSION_SECRET='test-only-speech-session-not-a-real-secret';
 process.env.GEMINI_API_KEY='synthetic-server-key';process.env.GEMINI_TTS_VOICE='Leda';process.env.GEMINI_TTS_MODEL='gemini-3.8-flash-tts';
 process.env.GROQ_API_KEY='synthetic-groq-key';
 const {default:server}=await import('../server/index.mjs');server.listen(0,'127.0.0.1');await once(server,'listening');
 const host=`127.0.0.1:${server.address().port}`;process.env.VERCEL_URL=host;
 const original=globalThis.fetch;let mode='ok';const sent:any[]=[],groqSent:any[]=[];
 const bytes=Buffer.alloc(46);bytes.write('RIFF');bytes.write('WAVE',8);
 globalThis.fetch=async(input,init)=>{const req=new Request(input,init);
 if(req.url.startsWith('https://api.groq.com/')){const body=await req.json();groqSent.push({body,key:req.headers.get('authorization')});
  if(req.url.endsWith('/audio/speech'))return mode==='terms'?Response.json({error:{code:'model_terms_required',message:'Accept terms'}},{status:400}):new Response(bytes,{headers:{'content-type':'audio/wav'}});
  return Response.json({choices:[{message:body.tool_choice==='none'?{content:'Link prepared.'}:{role:'assistant',tool_calls:[{id:'route-call-1',type:'function',function:{name:'openKnownWebsite',arguments:JSON.stringify({name:'github'})}}]}}]});
 }
 if(!req.url.startsWith('https://generativelanguage.googleapis.com/'))return original(input,init);
 sent.push({key:req.headers.get('x-goog-api-key'),body:await req.json(),url:req.url});
 if(mode==='rate')return Response.json({error:{message:'per minute limit'}},{status:429});
 return Response.json({status:'completed',output_audio:{data:bytes.toString('base64'),mime_type:'audio/wav'}});};
 try{
 const config=await (await fetch(`http://${host}/api/config`)).json();assert.equal(config.providers.gemini.ttsVoice,'Leda');assert.ok(!JSON.stringify(config).includes('synthetic-server-key'));
 const send=(body:any)=>fetch(`http://${host}/api/speech`,{method:'POST',headers:{'content-type':'application/json','x-elaina-token':config.token},body:JSON.stringify({provider:'gemini',text:'Hello',...body})});
 let r=await send({apiKey:'synthetic-personal-key',voice:'Achernar'});assert.equal(r.status,200);assert.equal((await r.json()).mimeType,'audio/wav');assert.equal(sent[0].key,'synthetic-personal-key');assert.equal(sent[0].body.generation_config.speech_config[0].voice,'Achernar');
 r=await send({});assert.equal(r.status,200);assert.equal(sent[1].key,'synthetic-server-key');assert.equal(sent[1].body.generation_config.speech_config[0].voice,'Leda');
 r=await send({voice:'missing'});assert.equal(r.status,400);assert.equal((await r.json()).code,'unsupported_voice');assert.equal(sent.length,2);
 mode='rate';r=await send({});assert.equal(r.status,429);assert.equal((await r.json()).code,'rate_limited');assert.equal(sent.length,3);
 r=await send({provider:'groq',voice:'hannah'});assert.equal(r.status,200);assert.equal((await r.json()).mimeType,'audio/wav');assert.equal(groqSent[0].body.model,'canopylabs/orpheus-v1-english');assert.equal(groqSent[0].key,'Bearer synthetic-groq-key');
 mode='terms';r=await send({provider:'groq',voice:'hannah'});assert.equal(r.status,403);const denied=await r.json();assert.equal(denied.code,'terms_required');assert.match(denied.error,/authorized organization administrator/);assert.ok(!JSON.stringify(denied).includes('synthetic-groq-key'));assert.equal(groqSent.length,2);
 mode='ok';r=await send({provider:'groq',voice:'hannah'});assert.equal(r.status,200);assert.equal((await r.json()).mimeType,'audio/wav');
 r=await fetch(`http://${host}/api/navigation`,{method:'POST',headers:{'content-type':'application/json','x-elaina-token':config.token},body:JSON.stringify({provider:'groq',message:'Open the official GitHub website'})});assert.equal(r.status,200);const action=(await r.json()).action;assert.equal(action.url,'https://github.com/');assert.equal(action.status,'ready');assert.equal(action.confirmation,false);assert.equal(action.toolCallId,'route-call-1');
 }finally{globalThis.fetch=original;server.closeAllConnections();await new Promise<void>(r=>server.close(()=>r()));}
});
