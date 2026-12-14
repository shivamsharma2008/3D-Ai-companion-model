export class IdleBehavior {
  private next=5+Math.random()*5;
  private previous="";
  constructor(private clips=["Look_Around","Eye_Tracking","Nod_Yes"]){}
  update(dt:number,active:boolean):string|null {
    if(!active){this.next=Math.max(this.next,4);return null;}
    this.next-=dt;if(this.next>0)return null;
    this.next=9+Math.random()*13;
    const candidates=["Look_Around","Eye_Tracking","Nod_Yes"].filter(c=>this.clips.includes(c)&&c!==this.previous);
    if(!candidates.length)return null;
    return this.previous=candidates[Math.floor(Math.random()*candidates.length)];
  }
}
