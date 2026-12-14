import Groq from 'groq-sdk';
import {GoogleGenAI} from '@google/genai';
import {randomUUID} from 'node:crypto';
import {navigationTools as browserTools,navigationIntent,resolveNavigation,matchesRequest} from '../src/lib/navigation.ts';
const navigationTools=browserTools.map(tool=>tool.function.name==='openWebsite'
 ? {...tool,function:{...tool.function,name:'open_website',description:'Open the exact HTTPS website explicitly requested by the user.'}}
 : tool);
const instructions='When the user explicitly requests opening an ordinary website and the destination is clear, treat that request as authorization. Select the appropriate navigation tool immediately. Do not ask for redundant confirmation. Only prepare the destination. The browser handles opening and reports the result. Resolve only the current explicit website-opening/search request. Call one supplied navigation tool only for a clear destination. Use openKnownWebsite for registry names and open_website for explicit HTTPS addresses. Never return a different site. If ambiguous, ask for one explicit address; never invent a URL or substitute an unrequested search. No private memory or credentials are supplied or may be put into URLs. Preparing a link does not mean a site opened or loaded. No arbitrary code, browser content reading, form submission or other actions.';
function checkedPlan(message,tool,args){
 if(!navigationTools.some(t=>t.function.name===tool))throw new Error('Unsupported navigation tool.');
 const action=resolveNavigation(tool==='open_website'?'openWebsite':tool,args,'ai',randomUUID());
 if(!matchesRequest(message,action))throw new Error('The destination does not match the request.');
 return action;
}
export async function planNavigation(provider,apiKey,message,{model,signal}={}) {
 if(typeof message!=='string'||!navigationIntent(message))throw new Error('An explicit website command is required.');
 let tool,args,callId;
 if(provider==='groq'){
  const ai=new Groq({apiKey,maxRetries:0,timeout:30000});
  const messages=[{role:'system',content:instructions},{role:'user',content:message}];
  let r;
  try {r=await ai.chat.completions.create({model,messages,tools:navigationTools,tool_choice:'auto',parallel_tool_calls:false,max_completion_tokens:512},{signal});}
  catch(e){
   const code=e?.error?.error?.code||e?.error?.code;
   if(code!=='tool_use_failed'||signal?.aborted)throw e;
   const schema={type:'object',additionalProperties:false,properties:{tool:{type:'string',enum:navigationTools.map(t=>t.function.name)},value:{type:'string'}},required:['tool','value']};
   const fallback=await ai.chat.completions.create({model,messages:[...messages,{role:'user',content:'Return the requested navigation as JSON {tool, value}; value is the URL, known name or search query. Do not claim execution.'}],response_format:{type:'json_schema',json_schema:{name:'navigation',strict:true,schema}},max_completion_tokens:512},{signal});
   const p=JSON.parse(fallback.choices[0]?.message?.content||'{}');tool=p.tool;args={[tool==='open_website'?'url':tool==='openKnownWebsite'?'name':'query']:p.value};
  }
  if(r){const msg=r.choices[0]?.message,calls=msg?.tool_calls||[];
   if(calls.length!==1)throw new Error('Exactly one navigation action is supported.');
   const call=calls[0];tool=call.function.name;args=JSON.parse(call.function.arguments);callId=call.id;
   const action=checkedPlan(message,tool,args);
   return {...action,toolCallId:callId};
  }
 }else{
  const ai=new GoogleGenAI({apiKey,httpOptions:{timeout:30000}});
  const r=await ai.models.generateContent({model,contents:message,config:{systemInstruction:instructions,abortSignal:signal,tools:[{functionDeclarations:navigationTools.map(t=>({name:t.function.name,description:t.function.description,parametersJsonSchema:t.function.parameters}))}],toolConfig:{functionCallingConfig:{mode:'ANY'}},maxOutputTokens:512}});
  const calls=r.functionCalls||[];if(calls.length!==1)throw new Error('Exactly one navigation action is supported.');tool=calls[0].name;args=calls[0].args;
 }
 return checkedPlan(message,tool,args);
}
