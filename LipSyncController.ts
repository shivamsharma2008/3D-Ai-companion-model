import * as THREE from "three";
// Use only authored mouth controls. Never synthesize geometry or bone transforms.
export class LipSyncController {
 private meshes:{mesh:THREE.Mesh;index:number;base:number}[]=[];
 enabled=true;value=0;
 get supported(){return this.meshes.length>0;}
 constructor(root:THREE.Object3D){root.traverse(o=>{
  if(!(o instanceof THREE.Mesh))return;
  for(const [name,index] of Object.entries(o.morphTargetDictionary||{}))
   if(/^(mouthOpen|jawOpen|viseme_aa)$/i.test(name))this.meshes.push({mesh:o,index,base:o.morphTargetInfluences?.[index]||0});
 });}
 reset(){this.value=0;for(const {mesh,index,base} of this.meshes)if(mesh.morphTargetInfluences)mesh.morphTargetInfluences[index]=base;}
 update(amplitude:number,dt:number){
  amplitude=Number.isFinite(amplitude)?amplitude:0;dt=Number.isFinite(dt)?Math.max(0,Math.min(dt,.05)):0;
  const target=this.enabled&&this.supported?Math.min(.65,Math.max(0,amplitude)*5):0;
  this.value=THREE.MathUtils.damp(this.value,target,target>this.value?25:18,Math.min(dt,.05));
  for(const {mesh,index,base} of this.meshes)if(mesh.morphTargetInfluences)mesh.morphTargetInfluences[index]=Math.max(base,this.value);
 }
}
