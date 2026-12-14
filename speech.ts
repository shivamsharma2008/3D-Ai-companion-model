export const speechVoices = {gemini:["Leda","Aoede","Sulafat","Achernar","Vindemiatrix","Kore"],groq:["hannah","diana","autumn"],browser:["Browser voice"]};
export type SpeechProvider = keyof typeof speechVoices;
export function speechChunks(text:string,limit=200,splitSentences=true):string[] {
 const result:string[]=[];let current="";
 for(const word of text.trim().split(/\s+/)) {
  if(word.length>limit) throw new Error("Speech contains a word longer than the provider limit.");
  if(current && (current.length+1+word.length>limit || (splitSentences && /[.!?]$/.test(current)))) {result.push(current);current="";}
  current += (current?" ":"")+word;
 }
 if(current)result.push(current);return result;
}
export function loadVoicePreferences():Record<string,unknown> {
 try {const p=JSON.parse(localStorage.getItem("elaina_voice_v1")||"{}");return p && typeof p==="object"?p:{};}catch{return {};}
}
