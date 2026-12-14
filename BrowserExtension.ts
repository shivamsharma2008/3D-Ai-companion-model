import {navigationIntent,needsConfirmation,validateWebsiteUrl,type NavigationAction} from '../lib/navigation';

const STORAGE='elaina_browser_extension_v1';
const validId=(id:string)=>/^[a-p]{32}$/.test(id);
type Runtime={lastError?:{message?:string};sendMessage:(id:string,message:unknown,callback:(response:any)=>void)=>void};
export type ExtensionState={id:string;enabled:boolean;status:string;authorized:boolean;checking:boolean};
type Reply={protocol:number;requestId:string;status:string;success:boolean;enabled?:boolean};
export class BrowserExtension {
 private state:ExtensionState={id:'',enabled:false,status:'Not connected',authorized:false,checking:false};
 private listeners=new Set<(state:ExtensionState)=>void>();
 private attempts=new Map<string,Promise<NavigationAction>>();
 private revision=0;
 constructor(private runtime=()=>((globalThis as any).chrome?.runtime as Runtime|undefined),private storage:Pick<Storage,'getItem'|'setItem'>|undefined=typeof localStorage==='undefined'?undefined:localStorage,private timeoutMs=2500) {
  try{const saved=JSON.parse(storage?.getItem(STORAGE)||'{}');if(validId(saved.id||'')){this.state.id=saved.id;this.state.enabled=saved.enabled===true;}}catch{}
 }
 snapshot=()=>({...this.state});
 subscribe=(listener:(state:ExtensionState)=>void)=>{this.listeners.add(listener);return ()=>{this.listeners.delete(listener);};};
 private update(patch:Partial<ExtensionState>){this.state={...this.state,...patch};this.listeners.forEach(l=>l(this.snapshot()));}
 private persist(){try{this.storage?.setItem(STORAGE,JSON.stringify({id:this.state.id,enabled:this.state.enabled}));}catch{this.update({status:'Browser settings could not be saved; connection lasts for this page.'});}}
 configure(id:string){this.revision++;this.update({id:id.trim(),enabled:false,authorized:false,checking:false,status:'Not connected'});this.persist();}
 enable(enabled:boolean){this.revision++;this.update({enabled:enabled&&this.state.authorized});this.persist();}
 disconnect(){this.revision++;this.update({enabled:false,authorized:false,checking:false,status:'Disconnected'});this.persist();}
 available(){return this.state.enabled&&validId(this.state.id)&&typeof this.runtime()?.sendMessage==='function';}
 private send(action:string,fields:Record<string,unknown>={},requestId:string=crypto.randomUUID()):Promise<Reply> {
  const runtime=this.runtime();
  if(!validId(this.state.id)||!runtime?.sendMessage)return Promise.resolve({protocol:1,requestId,status:'unavailable',success:false});
  const extensionId=this.state.id;
  return new Promise(resolve=>{
   let ended=false;
   const done=(r:Reply)=>{if(ended)return;ended=true;clearTimeout(timer);resolve(r);};
   const timer=setTimeout(()=>done({protocol:1,requestId,status:'uncertain',success:false}),this.timeoutMs);
   try{runtime.sendMessage(extensionId,{protocol:1,action,requestId,...fields},r=>{
    // Messaging failure after dispatch cannot establish whether a tab was already created.
    if(runtime.lastError){done({protocol:1,requestId,status:'uncertain',success:false});return;}
    if(!r||r.protocol!==1||r.requestId!==requestId||typeof r.success!=='boolean'||typeof r.status!=='string'){done({protocol:1,requestId,status:'uncertain',success:false});return;}
    done(r);
   });}catch{done({protocol:1,requestId,status:'unavailable',success:false});}
  });
 }
 async connect(){
  const revision=this.revision;this.update({checking:true,status:'Checking extension…'});
  const reply=await this.send('PING');if(revision!==this.revision)return;
  const connected=reply.success&&reply.status==='connected';
  this.update({checking:false,authorized:connected&&reply.enabled===true,status:connected?(reply.enabled?'Connected and authorized':'Connected · enable navigation in the extension popup'):'Unavailable · check the ID, extension and allowed site'});
 }
 open(action:NavigationAction,command:string):Promise<NavigationAction>{
  const old=this.attempts.get(action.id);if(old)return old;
  const task=this.openOnce(action,command);this.attempts.set(action.id,task);
  // Session dedup is bounded; durable worker reservations are the final duplicate guard.
  if(this.attempts.size>256)this.attempts.delete(this.attempts.keys().next().value!);
  return task;
 }
 private async openOnce(action:NavigationAction,command:string):Promise<NavigationAction>{
  const url=validateWebsiteUrl(action.url);
  if(!this.available()||!navigationIntent(command)||needsConfirmation(url))return {...action,status:'ready'};
  const reply=await this.send('OPEN_WEBSITE',{url,command,tool:action.tool,issuedAt:Date.now()},action.id);
  if(reply.success&&reply.status==='tab_created'){this.update({status:'Connected · tab created'});return {...action,url,status:'tab_created'};}
  if(['uncertain','unavailable'].includes(reply.status)){this.update({status:'No confirmed result · automatic retry stopped'});return {...action,url,status:'uncertain'};}
  if(reply.status==='disabled')this.update({authorized:false,status:'Automatic navigation is disabled in the extension'});
  else this.update({status:'Extension declined this navigation · use the website review flow'});
  return {...action,url,status:'ready'};
 }
}
