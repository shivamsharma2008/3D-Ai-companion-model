import test from "node:test";
import assert from "node:assert/strict";
import {safeSnapshot,avatarTool,validateCommand} from "../src/lib/avatarCommands";
import {AvatarExecutor} from "../src/character/AvatarExecutor";
import {AnimationController} from "../src/character/AnimationController";
import {loadGeometry} from "../scripts/model-utils.mjs";
import {generateAvatarReply} from "../server/companion.mjs";
const snapshot=safeSnapshot({clips:["idle","Wave_RightHand","Nod_Yes"],head:true});
test("avatar registry rejects invented functions, targets and parameters",()=>{
 for(const action of ["blink","setFacialExpression","constructor","executeCode"])assert.throws(()=>validateCommand({action,target:"",intensity:.5,duration:1},snapshot));
 assert.throws(()=>validateCommand({action:"playAnimation",target:"missing",intensity:.5,duration:1},snapshot));
 assert.throws(()=>validateCommand({action:"moveHead",target:"left",intensity:NaN,duration:1},snapshot));
 assert.throws(()=>validateCommand({action:"moveHead",target:"left",intensity:.5,duration:1},safeSnapshot({head:false})));
 assert.equal(validateCommand({action:"moveHead",target:"left",intensity:100,duration:100},snapshot).duration,3);
 assert.ok(!avatarTool(safeSnapshot({head:false})).parameters.properties.commands.items.anyOf.some(s=>s.properties.action.enum.includes("moveHead")));
});
test("real avatar executor confirms clip start, cancels a sequence and resets pose",async()=>{
 const g=await loadGeometry("public/assets/models/elaina.glb");const c=new AnimationController(g.scene,g.animations);const executor=new AvatarExecutor(c,()=>{});
 const pending=executor.run([{action:"performGesture",target:"wave",intensity:.5,duration:2},{action:"moveHead",target:"left",intensity:.5,duration:1}]);
 assert.equal(c.current?.getClip().name,"Wave_RightHand");executor.cancel();const result=await pending;
 assert.equal(result[0].status,"cancelled");assert.equal(c.current?.getClip().name,"idle");
 const failed=await executor.run([{action:"blink",target:"",duration:1,intensity:.5}]);assert.equal(failed[0].success,false);
 const done=await executor.run([{action:"getAvatarState",target:"",duration:1,intensity:0}]);assert.equal(done[0].status,"completed");assert.equal(done[0].state?.currentAnimation,"idle");c.dispose();
});
test("both official SDKs request the shared function and preserve planned commands",async()=>{
 const original=globalThis.fetch;const plan={reply:"I will wave.",emotion:"happy",intensity:.4,voice_style:"cheerful",action:"idle",commands:[{action:"performGesture",target:"wave",duration:1,intensity:.4}]};
 try {
  for(const provider of ["gemini","groq"]){
   globalThis.fetch=async(input,init)=>{const body=JSON.parse(String(init?.body || await (input as Request).text()));
    if(provider==="gemini"){assert.equal(body.tools[0].functionDeclarations[0].name,"controlAvatar");return Response.json({candidates:[{content:{role:"model",parts:[{functionCall:{name:"controlAvatar",args:plan}}]}}]});}
    assert.equal(body.tools[0].function.name,"controlAvatar");return Response.json({choices:[{message:{role:"assistant",tool_calls:[{id:"test",type:"function",function:{name:"controlAvatar",arguments:JSON.stringify(plan)}}]}}]});
   };
   const r=await generateAvatarReply(provider,"synthetic-test-key",[{role:"user",text:"Wave at me"}],{model:provider==="gemini"?"gemini-3.5-flash-lite":"openai/gpt-oss-20b",avatar:snapshot});
   assert.equal(r.commands[0].target,"wave");assert.equal(r.commandStatus,"planned");
  }
 }finally{globalThis.fetch=original;}
});
