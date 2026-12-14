import {GoogleGenAI} from '@google/genai';

export const geminiTtsVoices = ['Leda','Aoede','Sulafat','Achernar','Vindemiatrix','Kore'];
const styles = {
 calm:'Soft, natural and relaxed, at a comfortable conversational pace.',
 cheerful:'Warm and cheerful, naturally expressive without exaggeration.',
 gentle:'Soft, gentle and reassuring, with clear natural pronunciation.',
 thoughtful:'Calm and thoughtful, with natural pauses.',
 amused:'Warm and lightly amused, with a subtle playful tone.'
};
export class SpeechError extends Error {
 constructor(code,message,status=502){super(message);this.code=code;this.status=status;}
}
export function speechError(error,provider='gemini') {
 const label=provider==='groq'?'Groq':'Gemini';
 const rawRetry=error?.headers?.get?.('retry-after')||error?.headers?.['retry-after']||/"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/.exec(typeof error?.body==='string'?error.body:JSON.stringify(error?.error||{}))?.[1];
 const retryAfter=rawRetry?(Number.isFinite(Number(rawRetry))?Number(rawRetry):Math.max(0,Math.ceil((Date.parse(rawRetry)-Date.now())/1000))):undefined;
 const result=(status,code,message)=>({status,code,error:`${label}: ${message}`,...(Number.isFinite(retryAfter)&&retryAfter>0?{retryAfter}:{})});
 if(error instanceof SpeechError)return result(error.status,error.code,error.message);
 const status=Number(error?.status||error?.statusCode||error?.code);
 // Upstream details are inspected only here, never sent to clients or logs.
 const detail=[error?.name,error?.message,error?.code,error?.error?.code,error?.error?.message,error?.error?.error?.code,error?.error?.error?.message,error?.body,error?.cause?.body].filter(x=>typeof x==='string').join(' ');
 if(/API_KEY_INVALID|API_KEY_EXPIRED|invalid.*api.?key|api.?key.*(?:invalid|expired|not valid)|revoked.*key|unauthenticated/i.test(detail)||status===401)return result(401,'invalid_key','Invalid or revoked API key. Replace the selected speech provider key in Settings.');
 if(/model_terms_required|terms acceptance/i.test(detail))return result(403,'terms_required','An authorized organization administrator must review and accept the Orpheus model terms in the Groq console for the organization that owns this API key.');
 if(/billing.*(?:disabled|not enabled|not configured|required)|payment.required|insufficient.balance/i.test(detail)||status===402)return result(402,'billing_required','Speech requires account billing configuration. Review it in the provider console.');
 if(/insufficient_quota|quota_exhausted|per.?day|daily|quota.*limit[=: ]+0\b|quotaValue[" :]+0\b/i.test(detail))return result(429,'quota_exhausted','Speech quota is exhausted. Check billing or daily limits before retrying.');
 if(status===429)return result(429,'rate_limited','Speech rate limit reached. Wait before retrying.');
 if(/voice.*(?:unsupported|not supported|invalid|not found|unknown)|(?:unsupported|invalid|unknown).*voice/i.test(detail))return result(400,'unsupported_voice','This voice is unavailable. Choose a compatible voice in Settings.');
 if(status===404||/model.*(?:unavailable|not found|not supported|unsupported|decommissioned|access)|(?:unsupported|unknown).*model/i.test(detail))return result(400,'unsupported_tts_model',`The configured speech model is unavailable to this key. Check ${provider==='groq'?'GROQ':'GEMINI'}_TTS_MODEL and model access.`);
 if(status===403)return result(403,'access_denied','Speech access is denied. Check API key restrictions and model permissions.');
 if(/timeout|timed out|AbortError/i.test(detail))return result(504,'timeout','Speech generation timed out. You can retry.');
 if(status===400||status===422)return result(400,'invalid_parameters','Speech request parameters were rejected. Check the model API format and voice configuration.');
 if(/fetch|network|connection|ENOTFOUND|ECONN/i.test(detail))return result(502,'network_error','Could not connect to the speech service. Check the connection and retry.');
 return result(502,'provider_failure','The speech service is unavailable. You can retry.');
}
export function extractSpeechAudio(result){
 const audio=result?.output_audio || result?.steps?.filter(s=>s.type==='model_output').flatMap(s=>s.content||[]).filter(p=>p.type==='audio').at(-1);
 if(!audio?.data)throw new SpeechError('missing_audio','The speech model returned no audio. You can retry.');
 if(typeof audio.data!=='string'||!/^[A-Za-z0-9+/]+={0,2}$/.test(audio.data)||audio.data.length%4===1)throw new SpeechError('invalid_audio','The speech service returned invalid audio data.');
 const bytes=Buffer.from(audio.data,'base64');
 const isWav=bytes.length>=44&&bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WAVE';
 if(isWav)return {data:audio.data,mimeType:'audio/wav'};
 const mime=String(audio.mime_type||audio.mimeType||'').toLowerCase();
 if(/^audio\/(?:l16|pcm)(?:;|$)/.test(mime)){
  const rate=Number(audio.sample_rate||/rate=(\d+)/.exec(mime)?.[1]);
  if(!Number.isInteger(rate)||rate<8000||rate>96000||!bytes.length||bytes.length%2)throw new SpeechError('invalid_audio','Speech PCM data has an invalid sample rate or sample length.');
  // Gemini PCM is signed 16-bit little-endian mono; preserve its declared rate.
  return {data:audio.data,mimeType:`audio/pcm;rate=${rate}`};
 }
 throw new SpeechError('invalid_audio','The speech service returned an invalid or unsupported audio format.');
}
export async function generateGeminiSpeech({apiKey,model='gemini-3.8-flash-tts',voice='Leda',text,style='calm',signal}){
 if(!geminiTtsVoices.includes(voice))throw new SpeechError('unsupported_voice','Choose Leda, Aoede, Sulafat, Achernar, Vindemiatrix or Kore.',400);
 if(typeof model!=='string'||!/^gemini-[a-z0-9.-]*tts(?:-preview)?$/.test(model))throw new SpeechError('unsupported_tts_model','Configure a Gemini TTS model separately from the chat model.',400);
 const ai=new GoogleGenAI({apiKey,httpOptions:{apiVersion:'v1beta',timeout:60000}});
 // Gemini 3.8 TTS uses Interactions; generateContent/Live parameters do not belong here.
 const result=await ai.interactions.create({
  model,input:[{type:'user_input',content:[{type:'text',text:text.replace(/<[^>]*>/g,''),annotations:[{type:'speech_metadata',style:styles[style]||styles.calm}]}]}],
  response_format:{type:'audio'},generation_config:{speech_config:[{voice}]},store:false,automatic_continuation:false
 },{signal,timeout:60000,maxRetries:0});
 return extractSpeechAudio(result);
}
