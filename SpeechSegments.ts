// Text-only, bounded producer/consumer queue. Never stores keys, recordings or tool arguments.
export class SpeechSegments implements AsyncIterable<string>, AsyncIterator<string> {
 private buffer='';
 private ready:string[]=[];
 private ended=false;
 private wake?:()=>void;
 private total=0;
 constructor(private segmentReady?:()=>void){}
 push(text:string){
  if(this.ended)return;
  const part=text.slice(0,Math.max(0,12000-this.total));this.total+=part.length;this.buffer+=part;
  this.flush(false);
 }
 private flush(final:boolean){
  while(this.buffer.trim()){
   this.buffer=this.buffer.trimStart();
   // A complete sentence needs punctuation followed by whitespace; wait for partial decimals/abbreviations.
   const match=[...this.buffer.matchAll(/(?<=[.!?])\s+/g)].find(m=>m.index>=24&&!/\b(?:Mr|Mrs|Ms|Dr|Prof|Sr|Jr|e\.g|i\.e)\.$/i.test(this.buffer.slice(0,m.index)));
   let cut=match?.index||0;
   if(!cut&&this.buffer.length>180){const prefix=this.buffer.slice(0,180);cut=Math.max(prefix.lastIndexOf('; '),prefix.lastIndexOf(', '));if(cut<40)cut=prefix.lastIndexOf(' ');}
   if(cut<=0){if(!final)break;cut=this.buffer.length;}
   const segment=this.buffer.slice(0,cut).trim();this.buffer=this.buffer.slice(cut);
   if(segment){this.ready.push(segment);this.segmentReady?.();this.wake?.();this.wake=undefined;}
  }
 }
 finish(){if(this.ended)return;this.flush(true);this.ended=true;this.wake?.();this.wake=undefined;}
 cancel(){this.buffer='';this.ready=[];this.ended=true;this.wake?.();this.wake=undefined;}
 async next():Promise<IteratorResult<string>>{while(!this.ready.length&&!this.ended)await new Promise<void>(r=>this.wake=r);return this.ready.length?{done:false,value:this.ready.shift()!}:{done:true,value:undefined};}
 async return():Promise<IteratorResult<string>>{this.cancel();return {done:true,value:undefined};}
 [Symbol.asyncIterator](){return this;}
}
