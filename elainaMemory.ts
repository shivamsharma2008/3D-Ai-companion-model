export type ChatTurn = { role: "user" | "model"; text: string; id?:string; timestamp?:number; conversationId?:string };
export type ElainaMemory = {
  name: string;
  facts: string[];
  history: ChatTurn[];
  summary?: string;
  conversationId?: string;
  retention?: "all" | "last60";
  enabled?: boolean;
  provider?: "gemini" | "groq";
  preferences?: { quality: string; mouth: boolean; reduced: boolean };
};
export const STORAGE_KEY = "elaina_memory_v1";
export function activeProfile() {
  try {
    return (
      localStorage.getItem("elaina_active_profile_v1")?.slice(0, 60) ||
      "default"
    );
  } catch {
    return "default";
  }
}
export function selectProfile(profile: string) {
  try {
    localStorage.setItem("elaina_active_profile_v1", profile.slice(0, 60));
  } catch {
    /* Session-only when unavailable. */
  }
}
export function emptyMemory(): ElainaMemory {
  return {
    name: "",
    facts: [],
    history: [],
    summary: "",
    enabled: false,
    provider: "gemini",
    retention: "all",
  };
}
// Never persist credential-like strings, shared files, or explicitly private material.
export function privateText(text: string) {
  return /<user_selected_file_data>|\b(?:private|do not remember|don’t remember|password|api[ _-]?key|secret|credit card|ssn|passport|diagnosis|medical record|private address)\b|\b(?:sk-|gsk_|AIza|AQ\.)[\w.-]{12,}|[A-Za-z0-9_-]{48,}/i.test(
    text,
  );
}
export function sanitizeMemory(value: unknown): ElainaMemory {
  const d =
    value && typeof value === "object"
      ? (value as Record<string, unknown>)
      : {};
  const safe = (s: unknown, limit: number) =>
    typeof s === "string" && !privateText(s) ? s.trim().slice(0, limit) : "";
  const facts = Array.isArray(d.facts)
    ? d.facts.map((x) => safe(x, 160)).filter(Boolean)
    : [];
  const history: ChatTurn[] = Array.isArray(d.history)
    ? d.history
        .filter(
          (x) =>
            x &&
            (x.role === "user" || x.role === "model") &&
            typeof x.text === "string" &&
            !privateText(x.text),
        )
        .map((x) => ({ role: x.role, text: x.text, id: typeof x.id === "string" ? x.id : crypto.randomUUID(), timestamp: Number.isFinite(x.timestamp) ? x.timestamp : Date.now(), conversationId: typeof x.conversationId === "string" ? x.conversationId : typeof d.conversationId === "string" ? d.conversationId : "legacy" }))
    : [];
  const pref =
    d.preferences && typeof d.preferences === "object"
      ? (d.preferences as Record<string, unknown>)
      : null;
  return {
    ...(pref
      ? {
          preferences: {
            quality: ["high", "balanced", "low"].includes(String(pref.quality))
              ? String(pref.quality)
              : "high",
            mouth: pref.mouth !== false,
            reduced: pref.reduced === true,
          },
        }
      : {}),
    name: safe(d.name, 60),
    facts: [
      ...new Map(
        facts.map((f) => [f.toLowerCase().replace(/[.!]+$/, ""), f]),
      ).values(),
    ].slice(-20),
    history: d.retention === "last60" ? history.slice(-60) : history,
    ...(typeof d.conversationId === "string" ? {conversationId:d.conversationId} : {}),
    retention: d.retention === "last60" ? "last60" : "all",
    summary: safe(d.summary, 2400),
    enabled: d.enabled === true,
    provider: d.provider === "groq" ? "groq" : "gemini",
  };
}
const key = (profile: string) =>
  profile === "default"
    ? STORAGE_KEY
    : `${STORAGE_KEY}:${encodeURIComponent(profile.slice(0, 60))}`;
// A single transaction queue preserves edit/delete ordering, including during migration.
let writes: Promise<unknown> = Promise.resolve();
function database(): Promise<IDBDatabase> {
  return new Promise((resolve,reject)=>{
    if(typeof indexedDB==='undefined'){reject(new Error('Browser storage unavailable'));return;}
    const request=indexedDB.open('elaina_memory',1);
    request.onupgradeneeded=()=>request.result.createObjectStore('profiles');
    request.onerror=()=>reject(new Error('Browser memory could not be opened'));
    request.onblocked=()=>reject(new Error('Close other Elaina tabs to upgrade memory'));
    request.onsuccess=()=>resolve(request.result);
  });
}
async function transact(profile:string,value?:ElainaMemory,remove=false):Promise<unknown>{
  const db=await database();
  return new Promise((resolve,reject)=>{
    const tx=db.transaction('profiles',value||remove?'readwrite':'readonly');
    const store=tx.objectStore('profiles');
    const request=remove?store.delete(profile):value?store.put(value,profile):store.get(profile);
    let result:unknown;
    request.onsuccess=()=>{result=request.result;};
    tx.oncomplete=()=>{db.close();resolve(result);};
    tx.onerror=tx.onabort=()=>{db.close();reject(new Error('Browser memory transaction failed'));};
  });
}
export async function loadMemory(profile=activeProfile()):Promise<ElainaMemory>{
  await writes;
  const found=await transact(profile);
  if(found!==undefined)return sanitizeMemory(found);
  let legacy:string|null=null;
  try{legacy=localStorage.getItem(key(profile));}catch{}
  if(legacy){
    let migrated;try{migrated=sanitizeMemory(JSON.parse(legacy));}catch{return emptyMemory();}
    await transact(profile,migrated);
    try{localStorage.removeItem(key(profile));}catch{}
    return migrated;
  }
  return emptyMemory();
}
export function saveMemory(memory:ElainaMemory,profile=activeProfile()):Promise<boolean>{
  const safe=sanitizeMemory(memory);
  const op=writes.then(()=>transact(profile,safe)).then(()=>true,()=>false);
  writes=op;return op;
}
export function clearMemory(profile=activeProfile()):Promise<boolean>{
  const op=writes.then(async()=>{
    // Remove migration source too, preventing deleted memory from reappearing.
    try{localStorage.removeItem(key(profile));}catch{}
    await transact(profile,emptyMemory());
  }).then(()=>true,()=>false);writes=op;return op;
}
export function summarizeHistory(history:ChatTurn[]):string {
  return history.slice(0,-16).filter(t=>t.role==='user').map(t=>`User said: ${t.text.slice(0,180)}`).join('\n').slice(-2400);
}
export function reviseMemory(previous:ElainaMemory,next:ElainaMemory):ElainaMemory {
  // Deleted/changed explicit facts must not leak back from old chats or excerpts.
  const removed=[...(previous.name!==next.name && previous.name ? [previous.name] : []),...previous.facts.filter(f=>!next.facts.includes(f))];
  const history=next.history.filter(t=>!removed.some(f=>t.text.toLowerCase().includes(f.toLowerCase())));
  return sanitizeMemory({...next,history,summary:summarizeHistory(history)});
}
export function memoryCommand(memory:ElainaMemory,message:string,context:ChatTurn[]=[]):{memory:ElainaMemory;reply:string}|null {
  if(/^forget my name[.!]?$/i.test(message.trim()))return {memory:reviseMemory(memory,{...memory,name:''}),reply:'I have removed your name and references to it from saved memory.'};
  if(/^remember my name[.!]?$/i.test(message.trim())){
    const learned=context.filter(t=>t.role==='user').reduce((m,t)=>learnFromMessage({...m,enabled:true},t.text),memory);
    return {memory:{...memory,name:learned.name},reply:learned.name?`I will remember your name: ${learned.name}.`:'Please tell me your name first.'};
  }
  if(/^what do you remember about me\??$/i.test(message.trim()))return {memory,reply:[memory.name?`Your name is ${memory.name}.`:'',...memory.facts].filter(Boolean).join(' ')||'You have not saved a name or facts yet.'};
  return null;
}
export function learnFromMessage(
  memory: ElainaMemory,
  message: string,
): ElainaMemory {
  const updated = { ...memory, facts: [...memory.facts] };
  if ((!memory.enabled && !/^remember that\s/i.test(message.trim())) || privateText(message)) return updated;
  const name = message.match(
    /\b(?:my name is|call me)\s+([\p{L}][\p{L}'’-]*(?:\s+(?!(?:and|but)\b)[\p{L}][\p{L}'’-]*){0,2})(?=[.!?,]|$|\s+(?:and|but)\b)/iu,
  );
  if (name) updated.name = name[1].trim().slice(0, 60);
  const fact = message.trim().match(/^remember that\s+(.{1,160}?)[.!]?$/i);
  if (fact) updated.facts.push(fact[1].trim());
  else if(memory.enabled && /^(?:I (?:prefer|like|enjoy|study|am studying|am working on)|my (?:preferred language|project) is)\s.{1,140}[.!]?$/i.test(message.trim()))updated.facts.push(message.trim().replace(/[.!]$/,''));
  return sanitizeMemory(updated);
}
export function appendTurns(
  memory: ElainaMemory,
  turns: ChatTurn[],
): ElainaMemory {
  // Exclude the entire pair, including the reply, when private input is involved.
  if (!memory.enabled || turns.some((t) => privateText(t.text))) return memory;
  const conversationId=memory.conversationId || crypto.randomUUID();
  const all=[...memory.history,...turns.map(t=>({...t,id:t.id||crypto.randomUUID(),timestamp:t.timestamp||Date.now(),conversationId:t.conversationId||conversationId}))];
  return sanitizeMemory({...memory,conversationId,history:all,summary:summarizeHistory(all)});
}
export function memoryContext(memory:ElainaMemory,message='') {
  const words=message.toLowerCase().match(/[\p{L}]{3,}/gu)||[];
  const score=(s:string)=>words.filter(w=>s.toLowerCase().includes(w)).length;
  const facts=[...memory.facts].sort((a,b)=>score(b)-score(a)).slice(0,8);
  const summary=summarizeHistory(memory.history) || memory.summary || '';
  return {name:memory.name,facts,summary:summary.slice(-2400)};
}
