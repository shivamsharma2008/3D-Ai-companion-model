import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {loadGeometry} from '../scripts/model-utils.mjs';
import {AnimationController} from '../src/character/AnimationController';
import {LipSyncController} from '../src/character/LipSyncController';
test('calibrated head offsets are bounded and reset without accumulated rotations',async()=>{
 const a=await loadGeometry('public/assets/models/elaina.glb'),b=await loadGeometry('public/assets/models/elaina.glb');
 const moved=new AnimationController(a.scene,a.animations),reference=new AnimationController(b.scene,b.animations);
 const head=a.scene.getObjectByName('Head_020')!,ref=b.scene.getObjectByName('Head_020')!;
 try{
 for(const direction of ['left','right','up','down','tilt']){
 moved.beginSequence();reference.beginSequence();
 moved.moveHead(direction,.7,1);
 for(let i=0;i<20;i++){moved.update(.02,0);reference.update(.02,0);}
 const angle=head.quaternion.angleTo(ref.quaternion);assert.ok(angle>.05&&angle<.16,`${direction}: ${angle}`);
 moved.resetInteraction();reference.resetInteraction();
 moved.beginSequence();reference.beginSequence();
 for(let i=0;i<50;i++){moved.update(.02,0);reference.update(.02,0);}
 assert.ok(head.quaternion.angleTo(ref.quaternion)<.001,'reset must remove procedural head offsets');
 }
 }finally{moved.dispose();reference.dispose();}
});
test('nonfinite audio and clock values cannot poison authored mouth controls',()=>{
 const mesh=new THREE.Mesh();mesh.morphTargetDictionary={mouthOpen:0};mesh.morphTargetInfluences=[0];
 const lips=new LipSyncController(mesh);
 lips.update(NaN,NaN);assert.equal(lips.value,0);lips.update(1,.02);assert.ok(lips.value>0);
 lips.update(Infinity,-1);assert.ok(Number.isFinite(lips.value));lips.reset();assert.equal(mesh.morphTargetInfluences[0],0);
});
