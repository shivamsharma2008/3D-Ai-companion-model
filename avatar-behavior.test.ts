import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {AnimationController} from '../src/character/AnimationController';
import {AvatarExecutor} from '../src/character/AvatarExecutor';
import {IdleBehavior} from '../src/character/IdleBehavior';
import {loadGeometry} from '../scripts/model-utils.mjs';
import {generateAvatarReply,apiError} from '../server/companion.mjs';
import {safeSnapshot,avatarTool} from '../src/lib/avatarCommands';
const command=(action:string,target='',duration=.3)=>({action,target,duration,intensity:.5});
const avatar=safeSnapshot({clips:['idle','Wave_RightHand','Shake_No','Eye_Tracking'],head:true});
const make=async()=>{const g=await loadGeometry('public/assets/models/elaina.glb');return new AnimationController(g.scene,g.animations);};
const frames=async(c:AnimationController,n:number)=>{for(let i=0;i<n;i++){c.update(.05,0);await Promise.resolve();}};
const plan={reply:'I can still talk with you.',emotion:'happy',intensity:.4,voice_style:'gentle',action:'idle',commands:[] as any[]};
const response=(p:any)=>Response.json({choices:[{message:{tool_calls:[{id:'test',type:'function',function:{name:'controlAvatar',arguments:JSON.stringify(p)}}]}}]});
test('actual shake/eye clips are registered; absent controls never create empty target enums',()=>{
 assert.ok(avatar.clips.includes('Shake_No'));assert.ok(avatar.clips.includes('Eye_Tracking'));
 for(const variant of avatarTool(safeSnapshot({})).parameters.properties.commands.items.anyOf)assert.ok(variant.properties.target.enum.length);
});
test('one-shot speaking clip resumes looping and explicit action owns the body until completion',async()=>{
 const c=await make();try{
 c.setState('speaking');c.play('Talking_Gesture',true);await frames(c,100);
 assert.equal(c.current?.loop,THREE.LoopRepeat);assert.ok(c.current?.isRunning());
 const x=new AvatarExecutor(c,()=>{});const run=x.run([command('performGesture','wave',.5)]);
 c.setState('thinking');await frames(c,3);assert.equal(c.current?.getClip().name,'Wave_RightHand');
 c.setState('speaking');assert.equal(c.current?.getClip().name,'Wave_RightHand');
 await frames(c,10);assert.equal((await run)[0].status,'completed');assert.equal(c.current?.getClip().name,'Talking_Gesture');
 }finally{c.dispose();}
});
test('scheduler uses animation frames, blends compatible layers, rejects invalid action independently',async()=>{
 const c=await make();try{
 const x=new AvatarExecutor(c,()=>{});let resolved=false;
 const run=x.run([command('blink'),command('performGesture','wave',.5),command('setEmotion','happy',.5)]).then(r=>{resolved=true;return r;});
 await new Promise(r=>setTimeout(r,20));assert.equal(resolved,false);
 await frames(c,11);const results=await run;
 assert.equal(results[0].status,'failed');assert.equal(results.filter(r=>r.success).length,2);
 assert.ok(c.elapsed<.7,'emotion and wave should share the same half-second');assert.equal(c.current?.getClip().name,'idle');
 }finally{c.dispose();}
});
test('paused scene watchdog fails, disposal cancels pending frames, stale cleanup cannot reset a new gesture',async()=>{
 const c=await make();const x=new AvatarExecutor(c,()=>{});
 await assert.rejects(c.waitForMotion(1,new AbortController().signal,15),/timeout/);
 const old=x.run([command('performGesture','wave',2)]);
 const latest=x.run([command('performGesture','shake',.5)]);
 assert.equal((await old)[0].status,'cancelled');assert.equal(c.current?.getClip().name,'Shake_No');
 await frames(c,11);assert.equal((await latest)[0].status,'completed');
 const pending=x.run([command('moveHead','left',2)]);c.dispose();assert.equal((await pending)[0].success,false);
});
test('stop wins over movement, stays frozen during speech, query does not reset pose',async()=>{
 const c=await make();try{
 c.playExplicit('Wave_RightHand');await frames(c,3);const before=c.current?.time;
 const x=new AvatarExecutor(c,()=>{});const result=await x.run([command('stopAnimation'),command('performGesture','shake')]);
 assert.ok(result.some(r=>r.status==='cancelled'));c.setState('speaking');await frames(c,10);
 assert.equal(c.current?.getClip().name,'Wave_RightHand');assert.equal(c.current?.time,before);
 const state=await x.run([command('getAvatarState')]);assert.equal(state[0].state?.isSpeaking,true);assert.equal(c.current?.time,before);
 x.cancel();await frames(c,10);assert.equal(c.current?.getClip().name,'idle');assert.ok(c.current?.isRunning());
 }finally{c.dispose();}
});
test('head commands stay bounded, reset restores additions, text emotions and all actual clips remain finite',async()=>{
 const c=await make();try{
 const head=c.root.getObjectByName('Head_020')!;
 c.react({emotion:'happy',intensity:.6,voice_style:'cheerful',animation:'idle'});assert.equal(c.snapshot().emotion,'happy');
 for(const target of ['left','right','up','down','tilt','center']){
 c.moveHead(target,.7,.6);await frames(c,8);assert.ok(Math.abs(head.quaternion.length()-1)<1e-5);
 c.resetInteraction();assert.equal(c.snapshot().emotion,'neutral');await frames(c,10);
 }
 for(const clip of c.clips){c.playExplicit(clip.name);await frames(c,8);c.root.traverse(o=>assert.ok(o.quaternion.toArray().every(Number.isFinite)));}
 assert.equal(c.capabilities.hasMouthMorphTargets,false);assert.equal(c.capabilities.canBlink,false);
 assert.ok(c.capabilities.boneGroups.eyes.length===2);
 }finally{c.dispose();}
});
test('local idle never repeats the previous gesture or requests missing clips',()=>{
 const idle=new IdleBehavior(['Eye_Tracking','Nod_Yes']);let previous='';
 for(let i=0;i<10;i++){const next=idle.update(30,true)!;assert.notEqual(next,previous);assert.ok(['Eye_Tracking','Nod_Yes'].includes(next));previous=next;}
 assert.equal(new IdleBehavior([]).update(30,true),null);
});
test('mocked Groq preserves dialogue for unsupported and malformed movement plans',async()=>{
 const original=globalThis.fetch;try{
 for(const commands of [[command('blink'),command('performGesture','shake')],null,Array(5).fill(command('moveHead','left'))]){
 globalThis.fetch=async()=>response({...plan,commands});
 const r=await generateAvatarReply('groq','synthetic-key',[{role:'user',text:'hello'}],{avatar,model:'openai/gpt-oss-20b'});
 assert.equal(r.reply,plan.reply);assert.ok(r.commandWarnings.length);assert.equal(r.commands.length,Array.isArray(commands)&&commands.length===2?1:0);
 }
 }finally{globalThis.fetch=original;}
});
test('mocked Groq tool validation gets one schema fallback; auth/rate/network errors never retry',async()=>{
 const original=globalThis.fetch;try{
 let calls=0;globalThis.fetch=async(input,init)=>{
 calls++;if(calls===1)return Response.json({error:{code:'tool_use_failed',message:'test'}},{status:400});
 const body=JSON.parse(String(init?.body||await (input as Request).text()));assert.equal(body.response_format.json_schema.strict,true);assert.equal(body.response_format.json_schema.schema.properties.commands.items.anyOf,undefined);
 return Response.json({choices:[{message:{content:JSON.stringify(plan)}}]});};
 assert.equal((await generateAvatarReply('groq','synthetic-key',[{role:'user',text:'hello'}],{avatar,model:'openai/gpt-oss-20b'})).reply,plan.reply);assert.equal(calls,2);
 for(const status of [401,429,503]){
 calls=0;globalThis.fetch=async()=>{calls++;return Response.json({error:{message:'sensitive-test-detail'}},{status});};
 await assert.rejects(generateAvatarReply('groq','synthetic-key',[{role:'user',text:'hello'}],{avatar,model:'openai/gpt-oss-20b'}),e=>{assert.ok(!JSON.stringify(apiError(e,'groq')).includes('sensitive-test-detail'));return true;});assert.equal(calls,1);
 }
 }finally{globalThis.fetch=original;}
});
