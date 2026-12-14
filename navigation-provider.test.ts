import test from 'node:test';import assert from 'node:assert/strict';
import {planNavigation} from '../server/navigation.mjs';
test('Groq native navigation prepares one action without waiting for an acknowledgement, validates URLs and limits calls',async()=>{
 const original=globalThis.fetch;const sent:any[]=[];let mode='ok';
 globalThis.fetch=async(input,init)=>{const r=new Request(input,init),body=await r.json();sent.push(body);
 if(body.tool_choice==='none')return Response.json({choices:[{message:{content:'Ready to open.'}}]});
 const call={id:'call-test-1',type:'function',function:{name:'open_website',arguments:JSON.stringify({url:mode==='wrong'?'https://www.youtube.com':mode==='unsafe'?'javascript:alert(1)':'https://example.com'})}};
 return Response.json({choices:[{message:{role:'assistant',content:null,tool_calls:mode==='duplicate'?[call,call]:[call]}}]});};
 try{
 const a=await planNavigation('groq','synthetic-key','Please open the official site https://example.com',{model:'openai/gpt-oss-20b'});assert.equal(a.url,'https://example.com/');assert.equal(a.status,'ready');assert.equal(a.confirmation,false);assert.equal(a.toolCallId,'call-test-1');assert.ok(a.id);
 assert.equal(sent.length,1);
 assert.ok(sent[0].tools.some((t:any)=>t.function.name==='open_website'));
 mode='wrong';await assert.rejects(planNavigation('groq','synthetic-key','Open the official Gmail website',{model:'openai/gpt-oss-20b'}),/does not match/);
 mode='unsafe';await assert.rejects(planNavigation('groq','synthetic-key','Open that website',{model:'openai/gpt-oss-20b'}));
 mode='duplicate';await assert.rejects(planNavigation('groq','synthetic-key','Open that website',{model:'openai/gpt-oss-20b'}));
 const count=sent.length;await assert.rejects(planNavigation('groq','synthetic-key','Never open websites',{model:'openai/gpt-oss-20b'}));assert.equal(sent.length,count);
 }finally{globalThis.fetch=original;}
});
test('Groq navigation has one strict JSON fallback only on tool-output validation failure',async()=>{
 const original=globalThis.fetch;let calls=0;
 globalThis.fetch=async(input,init)=>{calls++;const r=new Request(input,init),b=await r.json();if(calls===1)return Response.json({error:{code:'tool_use_failed',message:'format'}},{status:400});assert.equal(b.response_format.type,'json_schema');return Response.json({choices:[{message:{content:JSON.stringify({tool:'searchYouTube',value:'relaxing music'})}}]});};
 try{const a=await planNavigation('groq','synthetic-key','Find relaxing music using YouTube',{model:'openai/gpt-oss-20b'});assert.equal(calls,2);assert.equal(new URL(a.url).searchParams.get('search_query'),'relaxing music');}finally{globalThis.fetch=original;}
});
