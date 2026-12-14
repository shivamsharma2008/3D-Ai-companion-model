import test from 'node:test';import assert from 'node:assert/strict';import {once} from 'node:events';
test('HTTP route forwards live chunks before provider completion and sends metadata only at completion',async()=>{
 process.env.VERCEL='1';process.env.ELAINA_SESSION_SECRET='synthetic-progressive-route-session-secret';process.env.GROQ_API_KEY='synthetic-key';
 const {default:server}=await import('../server/index.mjs');server.listen(0,'127.0.0.1');await once(server,'listening');
 const host=`127.0.0.1:${server.address().port}`;process.env.VERCEL_URL=host;const old=globalThis.fetch;let finish!:()=>void;
 globalThis.fetch=async(input,init)=>{const req=new Request(input,init);if(!req.url.startsWith('https://api.groq.com/'))return old(input,init);
  const body=await req.json();assert.equal(body.stream,true);assert.equal(body.tool_choice,'auto');
  return new Response(new ReadableStream({start(c){const frame=(delta:any,reason:any=null)=>c.enqueue(new TextEncoder().encode('data: '+JSON.stringify({choices:[{delta,finish_reason:reason}]})+'\n\n'));
   frame({reasoning:'hidden',content:'A friendly first sentence. '});finish=()=>{frame({content:'A second sentence.'},'stop');c.enqueue(new TextEncoder().encode('data: [DONE]\n\n'));c.close();};
  }}),{headers:{'content-type':'text/event-stream'}});
 };
 try{const config=await(await fetch(`http://${host}/api/config`)).json();const r=await fetch(`http://${host}/api/chat`,{method:'POST',headers:{'content-type':'application/json','x-elaina-token':config.token},body:JSON.stringify({provider:'groq',message:'Hello',avatar:{clips:['idle'],head:false}}),signal:AbortSignal.timeout(5000)});
  assert.equal(r.status,200);assert.equal(r.headers.get('x-accel-buffering'),'no');const reader=r.body!.getReader();const first=new TextDecoder().decode((await reader.read()).value);assert.match(first,/A friendly first sentence/);assert.ok(!first.includes('done'));assert.ok(!first.includes('hidden'));finish();let rest='';for(;;){const chunk=await reader.read();if(chunk.done)break;rest+=new TextDecoder().decode(chunk.value);}assert.match(rest,/A second sentence/);assert.match(rest,/"done":true/);assert.match(rest,/"commands":\[\]/);
 }finally{globalThis.fetch=old;server.closeAllConnections();await new Promise<void>(r=>server.close(()=>r()));}
});
