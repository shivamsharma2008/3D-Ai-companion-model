import type {VoicePerformance} from "./VoicePerformance";
import {SpeechFailure, SpeechCooldowns, fallbackProvider, retryDelay} from "./SpeechPolicy";

import { speechChunks, type SpeechProvider } from "../lib/speech";

import { microphoneError } from "./RecordedMicrophone";

import type { Reaction } from "../config/elainaIdentity";

import type { CharacterState } from "../character/EmotionController";

import type { Message, Provider } from "./GeminiService";

export type VoiceSettings = {

  muted: boolean;

  volume: number;

  speed: number;

  voice: string;

  browserVoice: string;

  automatic?: boolean;

  nativeLive?: boolean;

  groqFallback?: boolean;

  browserFallback?: boolean;
  silenceMs?:number;

};

type Hooks = {

  state: (s: CharacterState) => void;

  caption: (t: string) => void;

  error: (s: string) => void;

  transcript: (role: "user" | "assistant", text: string) => void;

  microphone?: (on: boolean) => void;

  completed?: () => void;

  reaction?: (r: Reaction) => void;

  speechStatus?: (provider: SpeechProvider | "none", status:string) => void;

};



export class VoiceService {

  credentialsFor?: (provider: "gemini"|"groq") => {available:boolean;apiKey:string};

  private cooldowns=new SpeechCooldowns();

  private finishBrowser?:()=>void;
  private cancelInput?:()=>void;
  private progressiveActive=false;
  performance?:VoicePerformance;

  retryText="";

  lastErrorCode="";

  provider: Provider = "gemini";

  speechProvider: SpeechProvider = "gemini";

  apiKey = "";

  voiceStyle = "calm";

  liveVoice = "Kore";

  settings: VoiceSettings = {

    muted: false,

    volume: 0.8,

    speed: 1,

    voice: "Leda",

    browserVoice: "",

  };

  context?: AudioContext;

  analyser?: AnalyserNode;

  private gain?: GainNode;

  private samples?: Float32Array<ArrayBuffer>;

  private sources = new Set<AudioBufferSourceNode>();

  private next = 0;

  private request?: AbortController;

  private ws?: WebSocket;

  private stream?: MediaStream;

  private capture?: AudioWorkletNode;

  private input?: MediaStreamAudioSourceNode;

  private generation = 0;

  private micGeneration = 0;

  private utterance?: SpeechSynthesisUtterance;

  private playbackSpeed = 1;

  private turnDone = false;

  private captions = "";

  private userTranscript = "";

  private assistantTranscript = "";

  private inputSampleRate = 16000;

  private audioItem?: { id: string; index: number };

  private playbackStart = 0;

  private audioReceivedMs = 0;

  private finishCapture?: (commit?: boolean) => void;

  audioState: "idle"|"generating"|"buffering"|"playing"|"paused"|"interrupted"|"error" = "idle";

  listening = false;

  handsFree = false;

  constructor(private hooks: Hooks) {}

  async unlock() {

    if (!this.context) {

      this.context = new AudioContext();

      this.gain = this.context.createGain();

      this.analyser = this.context.createAnalyser();

      this.analyser.fftSize = 256;

      this.samples = new Float32Array(this.analyser.fftSize);

      this.gain.connect(this.analyser);

      this.analyser.connect(this.context.destination);

    }

    await this.context.resume();

    this.applySettings();

  }

  applySettings() {

    if (this.gain)

      this.gain.gain.value = this.settings.muted ? 0 : this.settings.volume;

    if (this.settings.muted && (this.utterance || this.sources.size || this.request)) this.stopSpeech();

  }

  amplitude() {

    if (

      !this.analyser ||

      !this.samples ||

      !this.sources.size ||

      this.settings.muted || this.context?.state === "suspended"

    )

      return 0;

    this.analyser.getFloatTimeDomainData(this.samples);

    let sum = 0;

    for (const x of this.samples) sum += x * x;

    return Math.sqrt(sum / this.samples.length);

  }

  stopSpeech() {
    this.cancelInput?.();this.cancelInput=undefined;this.progressiveActive=false;

    this.finishBrowser?.(); this.finishBrowser=undefined;

    this.retryText="";

    if (

      this.audioItem &&

      this.sources.size &&

      this.ws?.readyState === WebSocket.OPEN

    ) {

      const ms = Math.max(

        0,

        Math.min(

          this.audioReceivedMs,

          (this.context!.currentTime - this.playbackStart) *

            1000 *

            this.playbackSpeed,

        ),

      );

      this.ws.send(JSON.stringify({ truncate: { ...this.audioItem, ms } }));

    }

    this.audioItem = undefined;

    this.playbackStart = 0;

    this.audioReceivedMs = 0;

    this.audioState = "interrupted";

    this.generation++;

    this.request?.abort();

    this.request = undefined;

    for (const source of this.sources) {

      source.onended = null;

      try {

        source.stop();

        source.disconnect();

      } catch {}

    }

    this.sources.clear();

    this.next = 0;

    window.speechSynthesis?.cancel();

    this.utterance = undefined;

    this.hooks.caption("");

    this.hooks.state(this.listening ? "listening" : "idle");

  }

  private queue(buffer: AudioBuffer) {

    if (!this.sources.size) this.playbackSpeed = 1;

    const source = this.context!.createBufferSource();

    source.buffer = buffer;

    source.playbackRate.value = this.playbackSpeed;

    source.connect(this.gain!);

    const start = Math.max(this.next, this.context!.currentTime + 0.015);

    if (this.audioItem && !this.playbackStart) this.playbackStart = start;

    this.next = start + buffer.duration / this.playbackSpeed;

    this.sources.add(source);

    source.onended = () => {

      this.sources.delete(source);

      source.disconnect();

      if (!this.sources.size && this.turnDone) {

        this.audioState = "idle";

        this.audioItem = undefined;

        this.hooks.caption("");

        this.hooks.state(this.listening ? "listening" : "idle");

        if (!this.listening && !this.progressiveActive) this.hooks.completed?.();

      }

    };

    source.start(start);
    this.performance?.mark("playbackStart",performance.now()+Math.max(0,start-this.context!.currentTime)*1000);

    this.audioState = "playing";

    this.hooks.state("speaking");

  }

  private pcm(data: string, rate = 24000) {

    const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));

    const view = new DataView(bytes.buffer);

    const buffer = this.context!.createBuffer(

      1,

      Math.floor(bytes.length / 2),

      rate,

    );

    const out = buffer.getChannelData(0);

    for (let i = 0; i < out.length; i++)

      out[i] = view.getInt16(i * 2, true) / 32768;

    this.queue(buffer);

  }

  get groqAuthorizationRequired() {
    try {return this.cooldowns.get('groq',this.credentialsFor?.('groq').apiKey ?? (this.speechProvider==='groq'?this.apiKey:''))?.code==='terms_required';}
    catch {return false;}
  }

  async retrySpeech(text:string,token:string) {
    // Only an explicit Retry Voice click clears authorization blocking. Rate/quota cooldowns remain intact.
    if(this.groqAuthorizationRequired) {
      const key=this.credentialsFor?.('groq').apiKey ?? (this.speechProvider==='groq'?this.apiKey:'');
      this.cooldowns.clearAuthorization('groq',key);
      return this.speak(text,token,'groq');
    }
    return this.speak(text,token);
  }

  async speak(text: string, token: string, retryProvider?: SpeechProvider) {
    const groq=(retryProvider||this.speechProvider)==='groq';
    async function* input(){for(const chunk of speechChunks(text,groq?200:3500,groq))yield chunk;}
    return this.speakSegments(input(),token,retryProvider);
  }

  async speakSegments(input:AsyncIterable<string>,token:string,retryProvider?:SpeechProvider) {
    this.stopSpeech();this.lastErrorCode='';
    if(this.settings.muted){this.audioState='idle';return;}
    this.progressiveActive=true;
    const generation=this.generation,preferred=retryProvider||this.speechProvider;
    const selectedVoice=retryProvider==='groq'?'hannah':this.settings.voice,style=this.voiceStyle,initialKey=this.apiKey;
    const iterator=input[Symbol.asyncIterator]();
    const abort=new AbortController();this.request=abort;const signal=abort.signal;
    this.cancelInput=()=>{void iterator.return?.();abort.abort();};
    const alive=()=>generation===this.generation&&!signal.aborted&&!this.settings.muted;
    const credential=(p:SpeechProvider)=>p==='browser'?{available:true,apiKey:''}:this.credentialsFor?.(p)||{available:p===preferred,apiKey:p===preferred?initialKey:''};
    let engine=preferred,failed=false;const pending:string[]=[];
    const pause=async(ms:number)=>{const end=Date.now()+ms;while(alive()&&Date.now()<end)await new Promise(r=>setTimeout(r,Math.min(10,end-Date.now())));};
    const nextText=async()=>{
      if(!pending.length){
        let onAbort=()=>{};
        const cancelled=new Promise<IteratorResult<string>>(resolve=>{onAbort=()=>resolve({done:true,value:undefined});if(signal.aborted)onAbort();else signal.addEventListener('abort',onAbort,{once:true});});
        let next:IteratorResult<string>;try{next=await Promise.race([iterator.next(),cancelled]);}finally{signal.removeEventListener('abort',onAbort);}
        if(next.done||!alive())return '';pending.push(next.value);
      }
      const raw=pending.shift()!;const chunks=speechChunks(raw,engine==='groq'?200:3500,false);pending.unshift(...chunks.slice(1));return chunks[0]||'';
    };
    const prepare=async()=>{
      let text='',key='';
      try {
        text=await nextText();if(!text||!alive())return {done:true as const};
        if(failed)return {text,key,body:undefined};
        const auth=credential(engine);key=auth.apiKey;
        if(!auth.available)throw new SpeechFailure('missing_key','No authorized key is available for this speech provider.');
        const cooling=this.cooldowns.get(engine,key);if(cooling)throw cooling;
        if(engine==='browser')return {text,key,body:undefined};
        if(!this.sources.size){this.audioState='generating';this.hooks.state('thinking');}
        this.performance?.mark('ttsStart');
        let body:any;
        for(let attempt=0;attempt<2;attempt++){
          try {
            const r=await fetch('/api/speech',{method:'POST',headers:{'Content-Type':'application/json','X-Elaina-Token':token},body:JSON.stringify({text,voice:engine==='groq'&&preferred!=='groq'?'hannah':selectedVoice,provider:engine,apiKey:key||undefined,voice_style:style}),signal});
            body=await r.json();
            if(!r.ok)throw new SpeechFailure(typeof body.code==='string'?body.code:r.status===429?'rate_limited':'provider_failure',typeof body.error==='string'?body.error:'Speech generation failed.',retryDelay(r.headers.get('Retry-After'),body.retryAfter));
            this.performance?.mark('firstAudio');break;
          }catch(error){
            const e=error instanceof SpeechFailure?error:new SpeechFailure('network_error','The speech connection failed.');
            if(alive()&&attempt===0&&['network_error','timeout','provider_failure'].includes(e.code)&&e.retryAfter<=2){await pause(Math.max(500,e.retryAfter*1000));if(alive())continue;}
            throw e;
          }
        }
        return {text,key,body};
      }catch(error){return {text,key,error:error instanceof SpeechFailure?error:new SpeechFailure('invalid_speech','Speech segment could not be prepared.')};}
    };
    type Prepared=Awaited<ReturnType<typeof prepare>>;
    const failure=(e:SpeechFailure,key:string,text:string)=>{
      this.cooldowns.record(engine,key,e);this.lastErrorCode=e.code;
      let groqAvailable=false;try{groqAvailable=!!this.settings.groqFallback&&credential('groq').available;}catch{}
      const next=fallbackProvider(engine,e.code,{groq:this.settings.groqFallback===true,browser:this.settings.browserFallback===true,groqAvailable});
      if(next){engine=next;pending.unshift(text);return;}
      failed=true;this.audioState='error';this.retryText=[this.retryText,text].filter(Boolean).join(' ');this.hooks.state('idle');this.hooks.caption('');
      this.hooks.speechStatus?.('none',`Text only · ${e.code.replaceAll('_',' ')}.`);
      this.hooks.error(`${e.message} Text remains available. Retry voice or change speech settings.`);
    };
    try {
      try{await this.unlock();}catch{failure(new SpeechFailure('playback_blocked','Browser playback is blocked. Click Retry Voice to enable sound.'),'','');}
      let prepared:Promise<Prepared>=prepare();
      while(alive()){
        const item=await prepared;if(!alive()||'done' in item)break;
        if(failed){this.retryText=[this.retryText,item.text].filter(Boolean).join(' ');prepared=prepare();continue;}
        if(item.error){failure(item.error,item.key,item.text);prepared=prepare();continue;}
        let stage='decode';
        try {
          this.hooks.speechStatus?.('none',`Preparing ${engine==='groq'?'Groq Hannah':engine==='gemini'?'Gemini voice':'Browser voice'}...`);
          if(engine==='browser'){
            await this.speakBrowser(item.text,generation,preferred!==engine);prepared=prepare();continue;
          }
          if(typeof item.body?.data!=='string'||!item.body.data)throw new SpeechFailure('missing_audio','The speech service returned no audio.');
          if(typeof item.body.mimeType!=='string')throw new SpeechFailure('audio_decode_failed','Speech audio has no declared format.');
          const bytes=Uint8Array.from(atob(item.body.data),c=>c.charCodeAt(0));this.turnDone=true;
          if(/^audio\/(?:pcm|l16)(?:;|$)/i.test(item.body.mimeType)){
            const rate=Number(/rate=(\d+)/.exec(item.body.mimeType)?.[1]);
            if(!Number.isInteger(rate)||rate<8000||rate>96000||!bytes.length||bytes.length%2)throw new SpeechFailure('audio_decode_failed','Speech PCM has an invalid rate or length.');
            this.performance?.mark('decoded');stage='playback';this.pcm(item.body.data,rate);
          }else{
            const buffer=await this.context!.decodeAudioData(bytes.buffer);if(!alive())break;
            this.performance?.mark('decoded');stage='playback';this.queue(buffer);
          }
          this.performance?.mark('playbackStart');this.lastErrorCode='';this.hooks.caption(item.text);
          this.hooks.speechStatus?.(engine,preferred!==engine?`Using ${engine==='groq'?'Groq Hannah':'Browser voice'}; preferred speech is temporarily unavailable.`:`Playing ${engine==='groq'?'Groq '+selectedVoice:'Gemini '+selectedVoice}.`);
          // Exactly one request for the next segment overlaps the current playback.
          prepared=prepare();
          while(this.sources.size&&alive())await pause(10);
        }catch(error){if(!alive())break;failure(error instanceof SpeechFailure?error:new SpeechFailure(stage==='decode'?'audio_decode_failed':'playback_blocked',stage==='decode'?'Audio decoding failed.':'Browser audio playback was blocked.'),item.key,item.text);prepared=prepare();}
      }
      if(alive()&&!failed){this.audioState='idle';this.hooks.state('idle');this.hooks.caption('');this.hooks.speechStatus?.(engine,`Connected · ${engine==='groq'?'Groq '+(preferred==='groq'?selectedVoice:'Hannah'):engine==='gemini'?'Gemini '+selectedVoice:'Browser voice'} playback completed.`);this.performance?.mark('playbackEnd');}
    }finally{
      if(generation===this.generation){this.progressiveActive=false;this.cancelInput=undefined;this.request=undefined;if(!failed&&alive())this.hooks.completed?.();}
    }
  }

  private speakBrowser(text:string,generation:number,fallback:boolean):Promise<void> {

    if(!window.speechSynthesis||typeof SpeechSynthesisUtterance==='undefined')return Promise.reject(new SpeechFailure('browser_unavailable','Browser speech is unavailable.'));

    return new Promise((resolve,reject)=>{

      const u=new SpeechSynthesisUtterance(text);this.utterance=u;

      let settled=false;

      const finish=(error?:SpeechFailure)=>{if(settled)return;settled=true;clearTimeout(timer);this.finishBrowser=undefined;this.utterance=undefined;error?reject(error):resolve();};

      this.finishBrowser=()=>finish();

      // Covers browsers that never emit start/error after rejecting autoplay.

      const timer=setTimeout(()=>finish(new SpeechFailure('playback_blocked','Browser speech did not start. Click Retry voice.')),10000);

      u.volume=this.settings.volume;u.rate=this.settings.speed;u.pitch=1;

      const voices=window.speechSynthesis.getVoices();u.voice=voices.find(v=>v.name===this.settings.browserVoice)||voices.find(v=>/Zira|Samantha|Victoria/i.test(v.name))||voices.find(v=>v.lang.startsWith('en'))||null;

      u.onstart=()=>{if(generation!==this.generation)return;this.performance?.mark('playbackStart');clearTimeout(timer);this.lastErrorCode='';this.audioState='playing';this.hooks.state('speaking');this.hooks.caption(text);this.hooks.speechStatus?.('browser',fallback?'Using Browser voice; external speech is unavailable.':'Playing Browser voice.');};

      u.onend=()=>{if(generation===this.generation){this.audioState='idle';this.hooks.state('idle');this.hooks.caption('');this.hooks.speechStatus?.('browser','Browser playback completed.');}finish();if(generation===this.generation&&!this.progressiveActive)this.hooks.completed?.();};

      u.onerror=(event)=>finish(new SpeechFailure(event.error==='not-allowed'?'playback_blocked':'browser_unavailable','Browser speech could not play.'));

      window.speechSynthesis.speak(u);

    });

  }

  private receive(content: any) {

    if (!content) return;

    if (content.interrupted) {

      this.stopSpeech();

      this.assistantTranscript = "";

      this.captions = "";

      this.hooks.state("listening");

    }

    if (content.inputTranscription?.text)

      this.userTranscript += content.inputTranscription.text;

    if (content.outputTranscription?.text) {

      this.assistantTranscript += content.outputTranscription.text;

      this.captions += content.outputTranscription.text;

      this.hooks.caption(this.captions);

    }

    for (const p of content.modelTurn?.parts || [])

      if (p.inlineData?.data) {

        this.turnDone = false;

        const rate = Number(

          /rate=(\d+)/.exec(p.inlineData.mimeType || "")?.[1] || 24000,

        );

        this.pcm(p.inlineData.data, rate);

      }

    if (content.turnComplete) {

      this.turnDone = true;

      if (this.userTranscript.trim())

        this.hooks.transcript("user", this.userTranscript.trim());

      if (this.assistantTranscript.trim())

        this.hooks.transcript("assistant", this.assistantTranscript.trim());

      this.userTranscript = "";

      this.assistantTranscript = "";

      this.captions = "";

      if (!this.sources.size) {

        this.audioItem = undefined;

        this.hooks.caption("");

        this.hooks.state(this.listening ? "listening" : "idle");

      }

    }

  }

  async startMicrophone(token: string, handsFree: boolean, context: Message[]) {

    if (

      !navigator.mediaDevices?.getUserMedia ||

      !("AudioWorkletNode" in window)

    )

      throw new Error(

        "Voice needs a recent browser with microphone and AudioWorklet support, on localhost or HTTPS.",

      );

    const op = ++this.micGeneration;

    this.stopSpeech();

    this.hooks.state("listening");

    await this.unlock();

    if (op !== this.micGeneration) return;

    try {

      if (this.ws && this.handsFree !== handsFree) {

        this.ws.close();

        this.ws = undefined;

      }

      this.handsFree = handsFree;

      if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {

        const ws = new WebSocket(

          `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/api/live?token=${encodeURIComponent(token)}&handsFree=${handsFree}&voice=${encodeURIComponent(this.liveVoice)}&provider=${this.provider}`,

        );

        this.ws = ws;

        await new Promise<void>((resolve, reject) => {

          const timeout = window.setTimeout(() => {

            ws.close();

            reject(new Error("Voice connection timed out."));

          }, 15000);

          ws.onopen = () =>

            ws.send(JSON.stringify({ apiKey: this.apiKey || undefined }));

          ws.onmessage = (e) => {

            const m = JSON.parse(e.data);

            if (m.reaction) this.hooks.reaction?.(m.reaction);

            if (m.ready) {

              this.inputSampleRate =

                m.inputSampleRate === 24000 ? 24000 : 16000;

              clearTimeout(timeout);

              resolve();

            } else if (m.error) {

              clearTimeout(timeout);

              this.hooks.error(m.error);

              reject(new Error(m.error));

            } else {

              if (m.audioItem && this.audioItem?.id !== m.audioItem.id) {

                this.audioItem = m.audioItem;

                this.playbackStart = 0;

                this.audioReceivedMs = 0;

              }

              if (m.audioItem) {

                const data =

                  m.content?.modelTurn?.parts?.[0]?.inlineData?.data || "";

                this.audioReceivedMs += atob(data).length / 48;

              }

              if (m.transcript)

                this.hooks.transcript(m.transcript.role, m.transcript.text);

              this.receive(m.content);

            }

          };

          ws.onerror = () => {

            clearTimeout(timeout);

            reject(new Error("Voice connection failed."));

          };

          ws.onclose = () => {

            clearTimeout(timeout);

            reject(new Error("Voice connection closed."));

            if (this.ws === ws) {

              this.ws = undefined;

              this.releaseMicrophone(false);

              this.stopSpeech();

            }

          };

        });

        if (context.length)

          ws.send(

            JSON.stringify({

              context: context.map((m) => `${m.role}: ${m.text}`).join("\n"),

            }),

          );

      }

      if (op !== this.micGeneration) return;

      const stream = await navigator.mediaDevices.getUserMedia({

        audio: {

          echoCancellation: true,

          noiseSuppression: true,

          autoGainControl: true,

        },

        video: false,

      });

      if (op !== this.micGeneration) {

        stream.getTracks().forEach((t) => t.stop());

        return;

      }

      this.stream = stream;

      this.input = this.context!.createMediaStreamSource(stream);

      await this.context!.audioWorklet.addModule("/microphone-worklet.js");

      if (op !== this.micGeneration) {

        this.releaseMicrophone(false);

        return;

      }

      const capture = new AudioWorkletNode(this.context!, "pcm-capture", {

        processorOptions: { sampleRate: this.inputSampleRate },

      });

      this.capture = capture;

      capture.port.onmessage = (e) => {

        if (this.capture !== capture) return;

        if (e.data?.flushed) {

          this.finishCapture?.();

          return;

        }

        if (this.ws?.readyState === WebSocket.OPEN) {

          const bytes = new Uint8Array(e.data);

          let s = "";

          for (const byte of bytes) s += String.fromCharCode(byte);

          this.ws.send(JSON.stringify({ audio: btoa(s) }));

        }

      };

      this.listening = true;

      this.hooks.microphone?.(true);

      this.ws!.send(JSON.stringify({ start: true }));

      this.input.connect(this.capture);

      this.capture.connect(this.context!.destination);

      this.hooks.state("listening");

    } catch (e) {

      if (op === this.micGeneration) {

        this.releaseMicrophone(false);

        this.hooks.state("idle");

        this.hooks.error(microphoneError(e));

      }

      throw e;

    }

  }

  releaseMicrophone(commit = true) {

    this.finishCapture?.(commit);

    this.micGeneration++;

    const wasListening = this.listening;

    this.listening = false;

    this.hooks.microphone?.(false);

    this.stream?.getTracks().forEach((t) => t.stop());

    this.stream = undefined;

    this.input?.disconnect();

    this.input = undefined;

    const capture = this.capture;

    const ws = this.ws;

    const end =

      commit &&

      wasListening &&

      ws?.readyState === WebSocket.OPEN &&

      !this.handsFree;

    const finish = (allowCommit = true) => {

      this.finishCapture = undefined;

      capture?.disconnect();

      if (this.capture === capture) this.capture = undefined;

      if (

        allowCommit &&

        end &&

        this.ws === ws &&

        ws?.readyState === WebSocket.OPEN

      )

        ws.send(JSON.stringify({ end: true }));

    };

    if (end && capture) {

      let finished = false;

      const timer = window.setTimeout(() => this.finishCapture?.(), 150);

      this.finishCapture = (allowCommit = true) => {

        if (finished) return;

        finished = true;

        clearTimeout(timer);

        finish(allowCommit);

      };

      capture.port.postMessage("flush");

    } else finish();

    if (end) {

      this.hooks.state("thinking");

    } else if (!wasListening || !commit) this.hooks.state("idle");

  }

  disconnect() {

    this.releaseMicrophone(false);

    const ws = this.ws;

    this.ws = undefined;

    ws?.close();

    this.stopSpeech();

    this.hooks.state("idle");

  }

  dispose() {

    this.disconnect();

    void this.context?.close();

  }

}

