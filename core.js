import {directNavigation,navigationIntent,validateWebsiteUrl,needsConfirmation,navigationTools} from './navigation.js';

const ID=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const result=(requestId,status,success=false)=>({protocol:1,requestId,status,success});
// A durable reservation is written BEFORE tabs.create. A crash is uncertain, never retried.
export function createHandler(api,origin,{now=Date.now,digest=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),b=>b.toString(16).padStart(2,'0')).join('')}={}) {
 let serial=Promise.resolve();
 async function handle(m,sender) {
  const id=typeof m?.requestId==='string'?m.requestId:'';
  let senderOrigin;
  try {senderOrigin=new URL(sender.url).origin;}catch{return result(id,'unauthorized_origin');}
  if(senderOrigin!==origin || (sender.origin && sender.origin!==origin) || sender.id || sender.frameId!==0 || !Number.isInteger(sender.tab?.id))return result(id,'unauthorized_origin');
  if(!m||m.protocol!==1||!ID.test(id)||!['PING','OPEN_WEBSITE'].includes(m.action))return result(id,'invalid_request');
  const {enabled=false}=await api.storage.local.get('enabled');
  if(m.action==='PING')return {...result(id,'connected',true),enabled:enabled===true};
  if(enabled!==true)return result(id,'disabled');
  if(Object.keys(m).some(k=>!['protocol','requestId','action','issuedAt','url','command','tool'].includes(k)) || !Number.isFinite(m.issuedAt) || now()-m.issuedAt>30000 || m.issuedAt-now()>5000)return result(id,'stale_or_invalid_request');
  if(typeof m.command!=='string'||m.command.length>4000||!navigationIntent(m.command)||!navigationTools.some(t=>t.function.name===m.tool))return result(id,'explicit_command_required');
  let url;
  try {
   url=validateWebsiteUrl(m.url);
   if(needsConfirmation(url))return result(id,'review_required');
   const direct=directNavigation(m.command);
   if(direct&&(direct.url!==url||direct.tool!==m.tool))return result(id,'destination_mismatch');
  }catch{return result(id,'invalid_url');}
  const fingerprint=await digest(JSON.stringify([origin,sender.tab.id,url,m.command,m.tool]));
  const saved=await api.storage.local.get('requests');
  const records=saved.requests&&typeof saved.requests==='object'&&!Array.isArray(saved.requests)?saved.requests:{};
  const old=records[id];
  if(old){if(old.fingerprint!==fingerprint)return result(id,'request_conflict');return result(id,old.status==='tab_created'?'tab_created':'uncertain',old.status==='tab_created');}
  // Keep recent reservations through worker/browser restarts. Stale requests expire sooner than records.
  const recent=Object.fromEntries(Object.entries(records).filter(([,v])=>v&&Number.isFinite(v.time)&&now()-v.time<600000));
  if(Object.keys(recent).length>=256)return result(id,'busy');
  recent[id]={fingerprint,time:now(),status:'pending'};
  await api.storage.local.set({requests:recent});
  // Disable in the popup takes effect even if this request waited in the worker queue.
  if((await api.storage.local.get('enabled')).enabled!==true)return result(id,'disabled');
  if(now()-m.issuedAt>30000)return result(id,'stale_or_invalid_request');
  try {
   const tab=await api.tabs.create({url,active:true});
   if(!Number.isInteger(tab?.id))return result(id,'uncertain');
   recent[id].status='tab_created';
   await api.storage.local.set({requests:recent});
   return result(id,'tab_created',true);
  }catch{return result(id,'uncertain');}
 }
 return (m,sender)=>{const task=serial.then(()=>handle(m,sender));serial=task.catch(()=>{});return task.catch(()=>result(typeof m?.requestId==='string'?m.requestId:'','unavailable'));};
}
