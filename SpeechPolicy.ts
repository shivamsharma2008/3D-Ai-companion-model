import type {SpeechProvider} from '../lib/speech';
export class SpeechFailure extends Error {
 constructor(public code:string,message:string,public retryAfter=0){super(message);}
}
export function retryDelay(value:string|null,body:unknown,now=Date.now()):number {
 const n=Number(value||body||0);if(Number.isFinite(n))return Math.max(0,n);
 const date=Date.parse(String(value));return Number.isFinite(date)?Math.max(0,(date-now)/1000):0;
}
export class SpeechCooldowns {
 private entries=new Map<string,{until:number;failure:SpeechFailure}>();
 get(provider:SpeechProvider,key:string,now=Date.now()){const item=this.entries.get(provider+'|'+key);if(item&&item.until>now)return item.failure;this.entries.delete(provider+'|'+key);}
 clearAuthorization(provider:SpeechProvider,key:string){
  const id=provider+'|'+key;if(this.entries.get(id)?.failure.code==='terms_required')this.entries.delete(id);
 }
 record(provider:SpeechProvider,key:string,e:SpeechFailure,now=Date.now()){
  if((this.entries.get(provider+'|'+key)?.until||0)>now)return;
  const seconds=e.code==='terms_required'?Infinity:e.code==='quota_exhausted'?Math.max(3600,e.retryAfter):e.code==='rate_limited'?Math.max(30,e.retryAfter):['billing_required','terms_required','invalid_key','unsupported_tts_model','unsupported_voice','access_denied'].includes(e.code)?300:e.retryAfter;
  if(seconds>0)this.entries.set(provider+'|'+key,{until:now+seconds*1000,failure:e});
 }
}
export function fallbackProvider(current:SpeechProvider,errorCode:string,options:{groq:boolean;browser:boolean;groqAvailable:boolean}):SpeechProvider|undefined {
 if(current==='gemini'&&['quota_exhausted','rate_limited'].includes(errorCode)&&options.groq&&options.groqAvailable)return 'groq';
 if(current!=='browser'&&options.browser&&errorCode!=='playback_blocked')return 'browser';
}
