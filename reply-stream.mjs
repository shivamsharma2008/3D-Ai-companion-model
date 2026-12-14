// Extract only a top-level reply string. Nested commands and reasoning never enter speech.
export function partialReply(raw) {
 let depth=0;
 for(let i=0;i<raw.length;i++) {
  const c=raw[i];
  if(c==='{'||c==='['){depth++;continue;}
  if(c==='}'||c===']'){depth--;continue;}
  if(c!=='"')continue;
  const start=i++;let escaped=false;
  for(;i<raw.length;i++){if(!escaped&&raw[i]==='"')break;if(!escaped&&raw[i]==='\\')escaped=true;else escaped=false;}
  if(i===raw.length)return '';
  if(depth!==1)continue;
  let key;try{key=JSON.parse(raw.slice(start,i+1));}catch{return '';}
  if(key!=='reply')continue;
  let at=i+1;while(/\s/.test(raw[at]||'x'))at++;
  if(raw[at++]!==':')continue;while(/\s/.test(raw[at]||'x'))at++;
  if(raw[at++]!=='"')return '';
  let text='';
  for(;at<raw.length;at++) {
   const char=raw[at];if(char==='"')return text.trimStart().slice(0,12000);
   if(char==='\\'){
    const next=raw[++at];if(next===undefined)break;
    if(next==='u'){const hex=raw.slice(at+1,at+5);if(hex.length<4)break;if(!/^[\da-f]{4}$/i.test(hex))return '';text+=String.fromCharCode(parseInt(hex,16));at+=4;}
    else {const escapes={'"':'"','\\':'\\','/':'/','b':'\b','f':'\f','n':'\n','r':'\r','t':'\t'};if(!(next in escapes))return '';text+=escapes[next];}
   } else {if(char<' ')return '';text+=char;}
  }
  // Hold an incomplete UTF-16 pair until its low surrogate arrives.
  return text.replace(/[\uD800-\uDBFF]$/,'').trimStart().slice(0,12000);
 }
 return '';
}

export async function groqCompletion(client,request,{signal,onText}={}) {
 if(!onText)return client.chat.completions.create(request,{signal});
 const stream=await client.chat.completions.create({...request,stream:true},{signal});
 let content='',emitted='',finish;const calls=new Map();
 for await(const chunk of stream) {
  if(signal?.aborted)throw new DOMException('Aborted','AbortError');
  const choice=chunk.choices?.[0];if(!choice)continue;
  if(choice.finish_reason)finish=choice.finish_reason;
  const delta=choice.delta||{};
  // delta.reasoning is intentionally ignored.
  if(typeof delta.content==='string')content+=delta.content;
  for(const part of delta.tool_calls||[]) {
   if(part.index!==0)throw new Error('Invalid avatar function response');
   const call=calls.get(part.index)||{id:'',type:'function',function:{name:'',arguments:''}};
   if(part.id)call.id=part.id;
   if(part.function?.name)call.function.name+=part.function.name;
   if(part.function?.arguments)call.function.arguments+=part.function.arguments;
   calls.set(part.index,call);
  }
  const call=calls.get(0),raw=request.tools ? (call?.function.name==='controlAvatar'?call.function.arguments:'') : content;
  if(raw.length>60000)throw new Error('Response exceeded limit');
  const plain=request.tool_choice==='auto'&&!call;
  const reply=plain?content.trimStart().slice(0,12000):partialReply(raw);
  if(reply.startsWith(emitted)&&reply.length>emitted.length){const addition=reply.slice(emitted.length);emitted=reply;await onText(addition);}
 }
 if(!finish||finish==='length')throw new Error('Incomplete response');
 return {choices:[{message:{content,tool_calls:[...calls.values()]}}]};
}
