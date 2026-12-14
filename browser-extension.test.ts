import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import {createHandler} from '../browser-extension/core.js';
import {ALLOWED_ORIGIN} from '../browser-extension/config.js';
import {BrowserExtension} from '../src/services/BrowserExtension';
import {directNavigation,needsConfirmation} from '../src/lib/navigation';

const origin='https://elaina-ai-companion.vercel.app';
const sender={url:origin+'/',origin,frameId:0,tab:{id:7}};
const storage=()=>{const data:Record<string,any>={enabled:true};return {data,local:{async get(k:string){return structuredClone({[k]:data[k]});},async set(v:any){Object.assign(data,structuredClone(v));}}};};
function fixture(){const saved=storage(),opened:any[]=[];const api={storage:saved,tabs:{async create(v:any){opened.push(v);return {id:opened.length};}}};return {saved,opened,api,handle:createHandler(api,origin)};}
function message(command='Open YouTube'){const a=directNavigation(command)!;return {protocol:1,action:'OPEN_WEBSITE',requestId:a.id,issuedAt:Date.now(),command,url:a.url,tool:a.tool};}
test('extension manifest grants only storage and exact verified production origin; generated policy stays synchronized',()=>{
 const m=JSON.parse(readFileSync('browser-extension/manifest.json','utf8'));assert.equal(m.manifest_version,3);assert.deepEqual(m.permissions,['storage']);assert.deepEqual(m.externally_connectable.matches,[origin+'/*']);assert.equal(m.host_permissions,undefined);assert.equal(m.content_scripts,undefined);assert.equal(ALLOWED_ORIGIN,origin);
 const expected=ts.transpileModule(readFileSync('src/lib/navigation.ts','utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ES2022}}).outputText;
 assert.equal(readFileSync('browser-extension/navigation.js','utf8').split('\n').slice(1).join('\n'),expected);
});
test('authorized text and asynchronous voice commands create real API calls for sites and encoded searches',async()=>{
 const {handle,opened}=fixture();
 for(const command of ['Open YouTube','Open Gmail','Open https://example.com','Search Google for C++ & tea','Search YouTube for quiet music','Search Maps for tea shops','Open WhatsApp Web','Open Groq Console']){
  await new Promise(r=>setTimeout(r,1));const result=await handle(message(command),sender);assert.equal(result.status,'tab_created');assert.equal(result.success,true);
 }
 assert.equal(opened.length,8);assert.equal(new URL(opened[3].url).searchParams.get('q'),'C++ & tea');assert.ok(opened.every(v=>v.active===true));
});
test('concurrent duplicate messages and worker restarts never create a second tab',async()=>{
 const {handle,opened,api,saved}=fixture(),m=message();const results=await Promise.all([handle(m,sender),handle(m,sender)]);assert.ok(results.every(r=>r.status==='tab_created'));assert.equal(opened.length,1);
 assert.equal((await createHandler(api,origin)(m,sender)).status,'tab_created');assert.equal(opened.length,1);
 assert.equal((await handle({...m,url:'https://example.com',command:'Open https://example.com',tool:'openWebsite'},sender)).status,'request_conflict');
 const serialized=JSON.stringify(saved.data.requests);assert.ok(!serialized.includes('youtube'));assert.ok(!serialized.includes('Open '));
});
test('pending reservations survive uncertain browser outcomes and worker restart',async()=>{
 const {api,opened}=fixture();api.tabs.create=async v=>{opened.push(v);throw Error('worker lost response');};const m=message();assert.equal((await createHandler(api,origin)(m,sender)).status,'uncertain');
 assert.equal((await createHandler(api,origin)(m,sender)).status,'uncertain');assert.equal(opened.length,1);
});
test('authorization, frame origin, explicit command, destination match, stale and malformed messages fail closed',async()=>{
 const {handle,opened,saved}=fixture();
 for(const bad of [{...sender,url:'https://evil.example/'},{...sender,origin:'https://evil.example'},{...sender,frameId:1},{...sender,id:'other-extension'},{...sender,tab:undefined}])assert.equal((await handle(message(),bad)).status,'unauthorized_origin');
 saved.data.enabled=false;assert.equal((await handle(message(),sender)).status,'disabled');saved.data.enabled=true;
 assert.equal((await handle({...message(),issuedAt:Date.now()-31000},sender)).status,'stale_or_invalid_request');
 assert.equal((await handle({...message(),requestId:'anything'},sender)).status,'invalid_request');
 assert.equal((await handle({...message(),command:'Tell me about YouTube'},sender)).status,'explicit_command_required');
 assert.equal((await handle({...message(),url:'https://evil.example'},sender)).status,'destination_mismatch');assert.equal(opened.length,0);
});
test('unsafe, private, insecure, encoded-download and secret-bearing destinations never auto-open',async()=>{
 const {handle,opened}=fixture();
 for(const url of ['javascript:alert(1)','data:text/html,a','file:///tmp/a','blob:https://example.com/a','https://u:p@example.com','https://example.com/?api_key=secret','http://example.com','https://127.0.0.1','https://2130706433','https://[::1]','https://router.local','https://xn--pple-43d.com','https://example.com/app%2eexe','https://example.com/%2564ownload/a','https://example.com/checkout']){
  const r=await handle({...message(),url,command:'Open '+url,tool:'openWebsite'},sender);assert.equal(r.success,false,url);
 }
 assert.equal(opened.length,0);assert.equal(needsConfirmation('https://example.com/app%2eexe'),true);
});
test('storage failure and bounded receipt capacity cannot silently execute a tab',async()=>{
 const {api,opened,saved}=fixture();saved.local.set=async()=>{throw Error('disk');};assert.equal((await createHandler(api,origin)(message(),sender)).success,false);assert.equal(opened.length,0);
 const f=fixture();f.saved.data.requests=Object.fromEntries(Array.from({length:256},(_,i)=>['r'+i,{time:Date.now(),status:'pending'}]));assert.equal((await f.handle(message(),sender)).status,'busy');assert.equal(f.opened.length,0);
});
function clientStore(){let value='';return {getItem:()=>value||null,setItem:(_k:string,v:string)=>{value=v;}};}
test('frontend connection requires both preferences, persists no key, deduplicates and accepts confirmed results only',async()=>{
 const f=fixture(),saved=clientStore();let requests=0;
 const runtime={sendMessage(_id:string,m:any,done:(r:any)=>void){if(m.action==='OPEN_WEBSITE')requests++;void f.handle(m,sender).then(done);}};
 const c=new BrowserExtension(()=>runtime,saved);c.configure('a'.repeat(32));await c.connect();assert.equal(c.snapshot().authorized,true);assert.equal(c.available(),false);c.enable(true);
 const a=directNavigation('Open YouTube')!;const results=await Promise.all([c.open(a,'Open YouTube'),c.open(a,'Open YouTube')]);assert.ok(results.every(r=>r.status==='tab_created'));assert.equal(requests,1);assert.equal(f.opened.length,1);
 const reloaded=new BrowserExtension(()=>runtime,saved);assert.equal(reloaded.available(),true);reloaded.disconnect();assert.equal(reloaded.available(),false);assert.deepEqual(Object.keys(JSON.parse(saved.getItem()!)).sort(),['enabled','id']);
});
test('frontend timeout and malformed acknowledgement remain uncertain with no automatic resend',async()=>{
 let sends=0;const runtime={sendMessage(_id:string,m:any,done:(r:any)=>void){sends++;if(m.action==='PING')done({protocol:1,requestId:m.requestId,status:'connected',success:true,enabled:true});}};
 const c=new BrowserExtension(()=>runtime,clientStore(),10);c.configure('b'.repeat(32));await c.connect();c.enable(true);const a=directNavigation('Open Gmail')!;assert.equal((await c.open(a,'Open Gmail')).status,'uncertain');assert.equal((await c.open(a,'Open Gmail')).status,'uncertain');assert.equal(sends,2);
 runtime.sendMessage=(_id,m,done)=>{done({protocol:1,requestId:'wrong',status:'tab_created',success:true});};assert.equal((await c.open(directNavigation('Open GitHub')!,'Open GitHub')).status,'uncertain');
});
test('disconnect invalidates pending connection checks and absent runtimes remain usable through website fallback',async()=>{
 let respond:(r:any)=>void=()=>{},request:any;
 const c=new BrowserExtension(()=>({sendMessage(_id,m,done){request=m;respond=done;}}),clientStore());c.configure('c'.repeat(32));const pending=c.connect();c.disconnect();respond({protocol:1,requestId:request.requestId,status:'connected',success:true,enabled:true});await pending;assert.equal(c.snapshot().status,'Disconnected');assert.equal(c.available(),false);
 const absent=new BrowserExtension(()=>undefined,clientStore());await absent.connect();assert.equal(absent.available(),false);assert.equal((await absent.open(directNavigation('Open Gmail')!,'Open Gmail')).status,'ready');
});
