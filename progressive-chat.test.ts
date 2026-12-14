import test from 'node:test';import assert from 'node:assert/strict';
import {partialReply,groqCompletion} from '../server/reply-stream.mjs';
import {generateAvatarReply} from '../server/companion.mjs';
import {SpeechSegments} from '../src/services/SpeechSegments';
import {directNavigation,needsConfirmation} from '../src/lib/navigation';
import {BrowserNavigation} from '../src/services/BrowserNavigation';

test('partial reply decoder excludes nested tools/reasoning and handles escaped partial strings',()=>{
 assert.equal(partialReply('{"commands":[{"reply":"never speak"}],"reply":"Hello\\nfriend \\u263a'), 'Hello\nfriend ☺');
 assert.equal(partialReply('{"reply":"Hello \\u26'),'Hello ');
 assert.equal(partialReply('{"reasoning":"hidden","commands":['),'');
 const raw=JSON.stringify({reply:'Hello "friend". A smile ☺.',commands:[]});
 assert.equal(partialReply(raw),'Hello "friend". A smile ☺.');
});
test('native Groq SDK stream emits reply before completion and validates commands only after final arguments',async()=>{
 const old=globalThis.fetch;let final=false,firstBeforeFinal=false,requests=0;
 const plan={reply:'Hello, it is lovely to see you. Let us explore together.',emotion:'happy',intensity:.4,voice_style:'gentle',commands:[{action:'performGesture',target:'wave',duration:1,intensity:.4}]};
 const raw=JSON.stringify(plan),split=raw.indexOf(' Let');
 globalThis.fetch=async(_input,init)=>{
  const body=JSON.parse(String(init?.body));assert.equal(body.stream,true);requests++;
  return new Response(new ReadableStream({async start(c){const frame=(delta:any,finish_reason:any=null)=>c.enqueue(new TextEncoder().encode('data: '+JSON.stringify({choices:[{delta,finish_reason}]})+'\n\n'));
   frame({reasoning:'never send this',tool_calls:[{index:0,id:'call-1',function:{name:'controlAvatar',arguments:raw.slice(0,split)}}]});
   await new Promise(r=>setTimeout(r,20));final=true;
   frame({tool_calls:[{index:0,function:{arguments:raw.slice(split)}}]});frame({},'tool_calls');c.enqueue(new TextEncoder().encode('data: [DONE]\n\n'));c.close();
  }}),{headers:{'content-type':'text/event-stream'}});
 };
 try{let text='';const reply=await generateAvatarReply('groq','synthetic',[{role:'user',text:'hello'}],{model:'openai/gpt-oss-20b',avatar:{clips:['idle','Wave_RightHand'],head:true},onText:(chunk:string)=>{text+=chunk;if(!final)firstBeforeFinal=true;}});
 assert.equal(requests,1);assert.equal(firstBeforeFinal,true);assert.equal(text,plan.reply);assert.equal(reply.commands[0].target,'wave');assert.ok(!text.includes('reasoning'));}
 finally{globalThis.fetch=old;}
});
test('incomplete streamed calls never produce executable plans; wrong functions cannot leak arguments',async()=>{
 const fake={chat:{completions:{create:async()=>async function*(){yield {choices:[{delta:{tool_calls:[{index:0,function:{name:'executeCode',arguments:'{"reply":"not spoken"}'}}]},finish_reason:'tool_calls'}]};}()}}};
 let text='';await groqCompletion(fake,{tools:[{}]},{onText:(s:string)=>text+=s});assert.equal(text,'');
 const incomplete={chat:{completions:{create:async()=>async function*(){yield {choices:[{delta:{content:'{"reply":"partial'}}]};}()}}};
 await assert.rejects(groqCompletion(incomplete,{}, {onText(){}}),/Incomplete response/);
});
test('sentence queue preserves order and text, groups short clauses, bounds segments and cancels pending reads',async()=>{
 const q=new SpeechSegments();q.push('Hello. This is a complete natural sentence. ');const first=await q.next();assert.equal(first.value,'Hello. This is a complete natural sentence.');
 const tail='A longer sentence with many ordinary words '.repeat(15);q.push(tail);q.finish();const rest=[];for await(const p of q)rest.push(p);assert.equal(rest.join(' '),tail.trim());assert.ok(rest.every(t=>t.length<=200));
 const stopped=new SpeechSegments();const waiting=stopped.next();stopped.cancel();assert.equal((await waiting).done,true);
});
test('explicit safe commands need no extra permission, unsafe destinations retain confirmation, opening is synchronous',()=>{
 let opens=0,confirms=0;const router=new BrowserNavigation(()=>{opens++;return null},()=>{confirms++;return false});
 for(const site of ['YouTube','Gmail','Google','Instagram','GitHub','WhatsApp','Netflix','Spotify','Vercel','Amazon','https://example.com']){
  const action=directNavigation('Elaina, open '+site+'.')!;assert.ok(action);assert.equal(router.request(action,true).status,'requested');router.request(action,true);
 }
 assert.equal(opens,11);assert.equal(confirms,0);
 const voice=directNavigation('Open Gmail')!;const dispatched=router.request(voice,false);assert.equal(dispatched.status,'requested');assert.equal(router.allowLink(dispatched,true),true);assert.equal(confirms,0);
 for(const url of ['https://intranet','http://example.com','https://example.com/app.exe','https://example.com/checkout','https://xn--pple-43d.com'])assert.equal(needsConfirmation(url),true);
});
