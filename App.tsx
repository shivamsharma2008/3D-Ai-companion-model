import {SpeechSegments} from "./services/SpeechSegments";
import {VoicePerformance,developmentTimingEnabled,publishTiming} from "./services/VoicePerformance";
import {localMovement} from "./lib/movementCommands";
import {directNavigation,resolveNavigation,matchesRequest,searchOffer,validateWebsiteUrl,needsConfirmation,type NavigationAction} from "./lib/navigation";
import {BrowserNavigation,explicitWebsiteRequest} from "./services/BrowserNavigation";
import {AvatarExecutor,type ExecutionResult} from "./character/AvatarExecutor";
import { speechVoices, loadVoicePreferences, type SpeechProvider } from "./lib/speech";
import { useElainaAI } from "./hooks/useElainaAI";
import { MemorySettings } from "./components/MemorySettings";
import {
  activeProfile,
  selectProfile,
  loadMemory,
  saveMemory,
  clearMemory,
  emptyMemory,
  learnFromMessage,
  appendTurns,
  memoryContext,
  sanitizeMemory,
  privateText,
  reviseMemory,
  memoryCommand,
  type ElainaMemory,
} from "./lib/elainaMemory";
import {
  emotionClips,
  neutralReaction,
  type Emotion,
  type Reaction,
} from "./config/elainaIdentity";
import {
  RecordedMicrophone,
  microphoneError,
} from "./services/RecordedMicrophone";
import { useEffect, useRef, useState } from "react";
import { Sparkles, X, Check } from "lucide-react";
import { CompanionScene } from "./components/CompanionScene";
import { ChatInterface } from "./components/ChatInterface";
import { VoiceControls } from "./components/VoiceControls";
import {
  PermissionSettings,
  type Settings,
} from "./components/PermissionSettings";
import type { AnimationController } from "./character/AnimationController";
import type { CharacterState } from "./character/EmotionController";
import {
  configuration,
  type Config,
  type Message,
  type Provider,
} from "./services/GeminiService";
import { VoiceService, type VoiceSettings } from "./services/VoiceService";
import {
  NO_PERMISSIONS,
  readSharedFiles,
  type Permissions,
} from "./services/PermissionService";

export default function App() {
  const ai = useElainaAI();
  const savedVoice = useRef(loadVoicePreferences());
  const [speechProvider,setSpeechProvider] = useState<SpeechProvider>(()=>{const p=loadVoicePreferences().provider;return p === "groq" || p === "browser" ? p : "gemini";});
  const [memory, setMemory] = useState<ElainaMemory>(emptyMemory);
  const memoryRef = useRef(memory);
  memoryRef.current = memory;
  const [profile, setProfile] = useState(activeProfile);
  const [demo, setDemo] = useState(false);
  const demoMemory = useRef<ElainaMemory>({ ...emptyMemory(), enabled: true });
  const privateConversation = useRef(false);
  const recorder = useRef(new RecordedMicrophone());
  const handsFreeRecording = useRef(false);
  const callbacks = useRef<{
    transcript: (role: "user" | "assistant", text: string) => void;
    complete: () => void;
  }>({ transcript: () => {}, complete: () => {} });
  const [state, setState] = useState<CharacterState>("idle");
  const [loaded, setLoaded] = useState(false);
  const [modelError, setModelError] = useState("");
  const [config, setConfig] = useState<Config>();
  const [notice, setNotice] = useState("");
  const [caption, setCaption] = useState("");
  const [speechStatus,setSpeechStatus]=useState({provider:"none",status:"Not tested"});
  const [navigation,setNavigation]=useState<NavigationAction|null>(null);
  const browserNavigation=useRef(new BrowserNavigation());
  const [chatOpen, setChatOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [memoryReady, setMemoryReady] = useState(false);
  const [permissions, setPermissions] = useState<Permissions>({
    ...NO_PERMISSIONS,
  });
  const [settings, setSettings] = useState<Settings>({
    quality: memory.preferences?.quality || "high",
    mouth: memory.preferences?.mouth ?? true,
    reduced: memory.preferences?.reduced ?? false,
    handsFree: false,
  });
  const [voiceSettings, setVoiceSettings] = useState<VoiceSettings>({
    muted: loadVoicePreferences().muted === true,
    automatic: loadVoicePreferences().automatic !== false,
    nativeLive: loadVoicePreferences().nativeLive === true,
    groqFallback: savedVoice.current.groqFallback === true,
    browserFallback: savedVoice.current.browserFallback === true,
    silenceMs:Math.max(650,Math.min(1800,Number(savedVoice.current.silenceMs)||900)),
    volume: typeof loadVoicePreferences().volume === "number" ? Math.max(0,Math.min(1,Number(loadVoicePreferences().volume))) : .8,
    speed: Math.max(.7,Math.min(1.3,Number(savedVoice.current.speed)||1)),
    voice: speechVoices[speechProvider].includes(String(savedVoice.current.voice)) ? String(savedVoice.current.voice) : speechVoices[speechProvider][0],
    browserVoice: typeof savedVoice.current.browserVoice === "string" ? savedVoice.current.browserVoice : "",
  });
  const [clips, setClips] = useState<string[]>([]);
  const [attachment, setAttachment] = useState("");
  const [filePreview, setFilePreview] = useState("");
  const [busy, setBusy] = useState(false);
  const [micOn, setMicOn] = useState(false);
  const controller = useRef<AnimationController | undefined>(undefined);
  const avatarExecutor = useRef<AvatarExecutor | undefined>(undefined);
  const [motion,setMotion]=useState({speed:1,strength:1});
  const avatarResults = useRef<ExecutionResult[]>([]);
  const request = useRef<AbortController | undefined>(undefined);
  const epoch = useRef(0);
  const streamingTurn=useRef(false);
  const turnTiming=useRef<VoicePerformance|undefined>(undefined);
  const history = useRef(messages);
  history.current = messages;
  const picker = useRef<HTMLInputElement>(null);
  const voice = useRef<VoiceService | undefined>(undefined);
  if (!voice.current)
    voice.current = new VoiceService({
      state: setState,
      caption: setCaption,
      error: setNotice,
      speechStatus:(provider,status)=>setSpeechStatus({provider,status}),
      microphone: setMicOn,
      completed: () => callbacks.current.complete(),
      reaction: (r) => controller.current?.react(r),
      transcript: (role, text) => callbacks.current.transcript(role, text),
    });
  useEffect(() => {
    Promise.all([configuration(), loadMemory().catch(() => { setNotice("Browser memory is unavailable. This session cannot save memories."); return emptyMemory(); })])
      .then(([c, m]) => {
        memoryRef.current = m; setMemory(m); setMemoryReady(true);
        setMessages(m.history.map(t => ({role: t.role === "model" ? "assistant" : "user", text:t.text})));
        setSettings(s => ({...s, ...m.preferences}));
        setConfig(c);
        const engine=savedVoice.current.provider ? speechProvider : c.voiceProvider;
        setSpeechProvider(engine);
        if(savedVoice.current.voice && !speechVoices[engine].includes(String(savedVoice.current.voice)))setNotice("Your saved voice is unavailable. A compatible voice is selected; preview it in Settings.");
        let selected:Provider="groq";try{const saved=localStorage.getItem("elaina_ai_provider_v1");selected=saved==="gemini"?"gemini":saved==="groq"?"groq":c.provider;}catch{selected=c.provider;}
        ai.setProvider(selected);
        voice.current!.provider = selected;
        voice.current!.speechProvider = engine;
        voice.current!.liveVoice = c.providers.gemini.voice;
        setVoiceSettings((v) => ({
          ...v,
          voice: typeof savedVoice.current.voice === "string" && speechVoices[engine].includes(String(savedVoice.current.voice)) ? String(savedVoice.current.voice) : engine === "gemini" && speechVoices.gemini.includes(c.providers.gemini.ttsVoice || "") ? c.providers.gemini.ttsVoice! : speechVoices[engine][0],
        }));
      })
      .catch((e) => setNotice(e.message));
    return () => {
      request.current?.abort();
      avatarExecutor.current?.cancel();
      voice.current?.dispose();
      recorder.current.stop(false);
    };
  }, []);
  useEffect(() => {
    voice.current!.settings = voiceSettings;
    voice.current!.applySettings();
    if(!config)return;
    try {localStorage.setItem("elaina_voice_v1",JSON.stringify({...voiceSettings,provider:speechProvider}));}catch{}
  }, [voiceSettings, speechProvider, config]);
  function stop() {
    streamingTurn.current=false;
    setNavigation(null);
    epoch.current++;
    setMessages(items=>items.at(-1)?.role==="assistant"&&!items.at(-1)?.text?items.slice(0,-1):items);
    avatarExecutor.current?.cancel();
    handsFreeRecording.current = false;
    recorder.current.stop(false);
    controller.current?.resetInteraction();
    request.current?.abort();
    voice.current!.disconnect();
    setMicOn(false);
    setBusy(false);
    setCaption("");
    setState("idle");
  }
  function commitMemory(next: ElainaMemory) {
    const safe = sanitizeMemory(next);
    memoryRef.current = safe;
    setMemory(safe);
    void saveMemory(safe, profile).then(saved => { if (!saved) setNotice("Browser storage is unavailable. Memory will last only for this session."); });
  }
  async function forget() {
    if (!window.confirm("Delete all saved memory and conversation history in this profile?")) return;
    stop();
    if (!await clearMemory(profile)) {
      setNotice(
        "Browser storage could not be cleared. Use your browser site-data controls.",
      );
      return;
    }
    setAttachment("");
    setFilePreview("");
    const fresh = emptyMemory();
    memoryRef.current = fresh;
    setMemory(fresh);
    history.current = [];
    setMessages([]);
    privateConversation.current = false;
  }
  async function changeProfile(value: string) {
    stop();
    setMemoryReady(false);
    ai.clearKeys();
    voice.current!.apiKey = "";
    setNotice("Local profile switched. Real AI mode is active.");
    selectProfile(value);
    setProfile(value);
    let m: ElainaMemory;
    try { m = await loadMemory(value); } catch { setNotice("Could not load this profile. Please reload before continuing."); return; }
    setMemoryReady(true);
    setSettings({
      quality: m.preferences?.quality || "high",
      mouth: m.preferences?.mouth ?? true,
      reduced: m.preferences?.reduced ?? false,
      handsFree: false,
    });
    memoryRef.current = m;
    setMemory(m);
    privateConversation.current = false;
    const restored = m.history.map((t) => ({
      role: t.role === "model" ? ("assistant" as const) : ("user" as const),
      text: t.text,
    }));
    history.current = restored;
    setMessages(restored);
    ai.setProvider(m.provider || "gemini");
    setDemo(false);
  }
  function changeProvider(provider: Provider) {
    stop();
    ai.setProvider(provider);
    try{localStorage.setItem("elaina_ai_provider_v1",provider);}catch{}
    voice.current!.provider = provider;

    voice.current!.liveVoice = config?.providers.gemini.voice || "Kore";
    if (memoryRef.current.enabled)
      commitMemory({ ...memoryRef.current, provider });
    setNotice(
      provider === "groq"
        ? "Groq selected. Voice input goes to Groq; your selected speech engine stays unchanged. Your next message shares conversation context with Groq."
        : "Gemini selected. Your next message shares conversation context with Gemini.",
    );
  }
  function changeVoiceProvider(provider: SpeechProvider) {
    stop(); setSpeechProvider(provider); voice.current!.speechProvider=provider;
    setVoiceSettings(v=>({...v,voice:speechVoices[provider][0]}));
    setNotice("Speech engine changed. Vocal identity can differ. Replies will be sent to this engine for speech.");
  }
  function prepareVoice() {
    voice.current!.credentialsFor=(provider)=>{const auth=ai.credentialsFor(provider);return {available:!!auth.apiKey||!!config?.providers[provider].configured,apiKey:auth.apiKey||""};};
    voice.current!.speechProvider=speechProvider;
    voice.current!.apiKey=speechProvider === "browser" ? "" : ai.credentialsFor(speechProvider).apiKey || "";
  }
  async function previewVoice() {
    stop();setNotice(""); try {prepareVoice(); await voice.current!.speak("Hello! I'm Elaina. It's lovely to talk with you.",config?.token||"");}catch(e){setNotice((e as Error).message);}
  }
  function reaction(r: Reaction) {
    controller.current?.react(r);
    voice.current!.voiceStyle = r.voice_style;
  }
  function previewEmotion(emotion: Emotion) {
    stop();
    reaction({
      emotion,
      intensity: 0.55,
      voice_style: emotion === "laughing" ? "amused" : "gentle",
      animation: emotionClips[emotion],
    });
    setSettingsOpen(false);
    setNotice(`Local ${emotion} preview - simulated, no AI request.`);
    voice.current!.speechProvider = "browser";
    void voice.current!.speak(
      emotion === "laughing"
        ? "Ha ha, that made me laugh!"
        : "A little moment together.",
      "",
    );
  }
  function routeMovement(text:string,recorded=false){
    const command=localMovement(text);
    if(!command)return false;
    const executor=avatarExecutor.current;
    if(!executor||settings.reduced){
      setNotice(settings.reduced?"Movement is disabled by Reduced motion.":"Please wait for the model to load.");
      return true;
    }
    const resume=recorded&&handsFreeRecording.current;
    stop();
    const id=epoch.current;
    const next:Message[]=[...history.current.slice(-58),{role:"user",text}];
    const show=(reply:string)=>{history.current=[...next,{role:"assistant",text:reply}];setMessages(history.current);};
    show(command.action==="stopAnimation"?"Stopping movement.":command.action==="resetAvatar"?"Returning to my resting pose.":"Here you go.");
    void executor.run([command]).then(results=>{
      if(id!==epoch.current)return;
      avatarResults.current=results;
      if(!results[0]?.success)show("I couldn't complete that movement.");
      if(resume){handsFreeRecording.current=true;void startRecordedMic();}
    });
    return true;
  }
  callbacks.current.transcript = (role, text) => {
    if(role==='user'&&routeMovement(text,true))return;
    if(role==='user'&&explicitWebsiteRequest(text)){void navigateMessage(text,true);return;}
    const next = [...history.current, { role, text }].slice(-60);
    history.current = next;
    setMessages(next);
    if (role === "user") {
      if (privateText(text)) privateConversation.current = true;
      if (memoryRef.current.enabled && !privateConversation.current)
        commitMemory(learnFromMessage(memoryRef.current, text));
      const command = text.toLowerCase().replace(/[.!?]/g, "").trim();
      if (command === "open settings") setSettingsOpen(true);
      if (command === "open chat") setChatOpen(true);
      if (command === "close chat") setChatOpen(false);
    } else if (!privateConversation.current) {
      const user = next.at(-2);
      if (user?.role === "user")
        commitMemory(
          appendTurns(memoryRef.current, [
            { role: "user", text: user.text },
            { role: "model", text },
          ]),
        );
    }
  };
  callbacks.current.complete = () => {
    if(streamingTurn.current)return;
    controller.current?.setState("idle");
    if (handsFreeRecording.current) void startRecordedMic();
  };
  async function send(text: string, fromRecording = false) {
    if (!memoryReady) return false;
    const keepListening = fromRecording && handsFreeRecording.current;
    setNotice(demo ? "Simulated demo is on. No AI requests are made." : "");
    // Local voice/text navigation commands never grant access or execute OS actions.
    if (/^\/(settings|chat|wave|bow|cast|idle)$/.test(text)) {
      const command = text.slice(1);
      if (command === "settings") setSettingsOpen(true);
      else if (command === "chat") setChatOpen(true);
      else controller.current?.playExplicit(command);
      return false;
    }
    if (!text.trim() || text.length > 4000) {
      setNotice("Please enter 1-4,000 characters.");
      return false;
    }
    // Route before memory/AI awaits to retain the submit event's user activation.
    if(!attachment&&routeMovement(text,fromRecording))return true;
    if(explicitWebsiteRequest(text))return navigateMessage(text,fromRecording);
    if(busy)stop();
    if (!demo) {
      const revision = epoch.current;
      try { const latest = await loadMemory(profile); if (revision !== epoch.current) return false; memoryRef.current = latest; setMemory(latest); }
      catch { setNotice("Saved memory could not be loaded; using this session's memory."); }
    }
    const local = memoryCommand(memoryRef.current, text, history.current.map(t => ({role:t.role === "assistant" ? "model" : "user",text:t.text})));
    if (!demo && local) {
      if (/^forget/i.test(text) && !window.confirm("Forget your name and saved references to it?")) return false;
      stop(); commitMemory(local.memory);
      const restored: Message[] = local.memory.history.map(t => ({role:t.role === "model" ? "assistant" : "user",text:t.text}));
      history.current = [...restored,{role:"user",text},{role:"assistant",text:local.reply}]; setMessages(history.current);
      return true;
    }
    if (
      !demo &&
      (!config || (!config.providers[ai.provider].configured && !ai.currentKey))
    ) {
      setNotice("Enter a key for the selected AI provider in Settings.");
      setSettingsOpen(true);
      return false;
    }
    try {
      if (!demo) ai.credentials();
    } catch (e) {
      setNotice((e as Error).message);
      return false;
    }
    stop();
    handsFreeRecording.current = keepListening;
    const id = epoch.current;
    request.current = new AbortController();
    void voice
      .current!.unlock()
      .catch(() =>
        setNotice("Audio could not start. Try enabling sound again."),
      );
    const sharedFile = attachment;
    if (sharedFile && !permissions.share) {
      setNotice("Enable sharing selected files in Permissions first.");
      return false;
    }
    setAttachment("");
    if (sharedFile || privateText(text)) privateConversation.current = true;
    const next: Message[] = [
      ...(history.current.at(-1)?.role === "user" && history.current.at(-1)?.text === text ? history.current.slice(0,-1) : history.current).slice(-58),
      { role: "user", text },
    ];
    const current = learnFromMessage(
      demo ? demoMemory.current : memoryRef.current,
      text,
    );
    if (!demo && !privateConversation.current) commitMemory(current);
    setMessages([...next, { role: "assistant", text: "" }]);
    setBusy(true);
    setState("thinking");
    let response = "";
    let commands:unknown[]=[];
    let plannedReaction:Reaction|undefined;
    const timing=fromRecording&&turnTiming.current?turnTiming.current:new VoicePerformance(developmentTimingEnabled());
    turnTiming.current=timing;timing.mark('aiStart');voice.current!.performance=timing;
    const progressive=!demo&&ai.provider==='groq'&&voiceSettings.automatic!==false&&!voiceSettings.muted&&!/\b(stop speaking|stop talking|be quiet|stay silent)\b/i.test(text);
    let segments:SpeechSegments|undefined,audioDone:Promise<void>|undefined;
    let movementDone:Promise<unknown>|undefined;
    if(progressive){prepareVoice();streamingTurn.current=true;segments=new SpeechSegments(()=>timing.mark('firstSegment'));audioDone=voice.current!.speakSegments(segments,config!.token);}

    try {
      if (demo) {
        const emotion: Emotion = /cute|thank|lovely|wonderful/i.test(text)
          ? "happy"
          : /joke|laugh/i.test(text)
            ? "laughing"
            : /confus|why|puzzl/i.test(text)
              ? "confused"
              : "curious";
        response = `[Simulated demo] ${/name/i.test(text) && current.name ? `I remember your name is ${current.name}.` : /remember that/i.test(text) ? "I saved that in temporary demo memory." : "I’m Elaina, your 3D companion. This is a local demonstration."}`;
        reaction({
          emotion,
          intensity: 0.5,
          voice_style: "gentle",
          animation: emotionClips[emotion],
        });
        demoMemory.current = appendTurns(current, [
          { role: "user", text },
          { role: "model", text: response },
        ]);
      } else {
        await ai.sendMessage(
          next,
          config!.token,
          permissions.search,
          request.current.signal,
          (chunk) => {
            if (id !== epoch.current) return false;
            timing.mark('firstText');response += chunk;
            segments?.push(chunk);
            setMessages([...next,{role:'assistant',text:response}]);
          },
          (r) => {
            if (id === epoch.current) {plannedReaction=r;commands=Array.isArray(r.commands)?r.commands:[];}
          },
          {...memoryContext(current, text),avatar:controller.current?.snapshot(),avatarResults:avatarResults.current.slice(-4)},
          sharedFile,
        );
        if(id !== epoch.current)return false;
        segments?.finish();
        if(!progressive){setState("idle"); controller.current?.setState("idle");}
        if(plannedReaction?.commandWarnings?.length){setNotice(plannedReaction.commandWarnings.join(" "));response+="\n\nMovement update: an unsupported movement was skipped.";}
        if(commands.length && avatarExecutor.current && !settings.reduced){
          if(commands.some(c=>(c as {action?:string})?.action==='stopSpeaking')){segments?.cancel();voice.current!.stopSpeech();}
          movementDone=avatarExecutor.current.run(commands).then(results=>{if(id!==epoch.current)return;avatarResults.current=results;if(results.some(r=>r.status==='failed'))setNotice("An avatar action could not complete. Your conversation is preserved; movement returned to idle.");});
        } else if(commands.length && settings.reduced)setNotice("Automatic movement is disabled in Settings. Your conversation is preserved.");
        if(plannedReaction && !settings.reduced && !commands.some(c=>(c as {action?:string})?.action==="stopAnimation"))reaction(plannedReaction);
        if (id === epoch.current && !privateConversation.current)
          commitMemory(
            appendTurns(current, [
              { role: "user", text },
              { role: "model", text: response },
            ]),
          );
      }
      if (id !== epoch.current) return false;
      history.current = [...next, { role: "assistant", text: response }];
      setMessages(history.current);

      if (id !== epoch.current) return false;
      if (response && (voiceSettings.automatic === false || commands.some(c=>(c as {action?:string})?.action==="stopSpeaking"))) {setState("idle"); controller.current?.setState("idle");}
      if (!progressive && response && voiceSettings.automatic !== false && !commands.some(c=>(c as {action?:string})?.action==="stopSpeaking")) {
        prepareVoice();
        if(demo)voice.current!.speechProvider="browser";
        await voice.current!.speak(response, config?.token || "");
        if (voiceSettings.muted) {
          setState("idle");
          controller.current?.setState("idle");
          if (handsFreeRecording.current) void startRecordedMic();
        }
      }
      await audioDone;await movementDone;
      if(id===epoch.current){timing.mark('playbackEnd');publishTiming(timing);}
      return true;
    } catch (e) {
      segments?.cancel();if(id===epoch.current&&progressive)voice.current!.stopSpeech();
      if ((e as Error).name !== "AbortError" && id === epoch.current) {
        setNotice((e as Error).message);
        setState("idle");
        handsFreeRecording.current = false;
        if (!response) setMessages(next);
      }
      return !!response;
    } finally {
      if (id === epoch.current) {streamingTurn.current=false;setBusy(false);if(progressive&&handsFreeRecording.current)void startRecordedMic();}
    }
  }
  async function navigateMessage(text:string,fromRecording=false) {
    const resume=fromRecording&&handsFreeRecording.current;
    stop();const id=epoch.current;setChatOpen(true);let action:NavigationAction|null=null;
    let acknowledgement:Promise<void>|undefined;
    const timing=new VoicePerformance(developmentTimingEnabled());timing.mark("navigationStart");
    const publish=(reply:string)=>{const next:Message[]=[...history.current,{role:"user",text},{role:"assistant",text:reply}];history.current=next;setMessages(next);};
    try {
      action=directNavigation(text);
      if(!action){
        if(demo)throw new Error('Use a website address in simulated chat.');
        setBusy(true);setState("thinking");request.current=new AbortController();
        const r=await fetch('/api/navigation',{method:'POST',headers:{'Content-Type':'application/json','X-Elaina-Token':config?.token||''},body:JSON.stringify({...ai.credentials(),message:text}),signal:request.current.signal});
        const data=await r.json();if(id!==epoch.current)return false;
        if(!r.ok)throw new Error(data.error||'Website command could not be resolved.');
        if(typeof data.action?.id!=='string'||!data.action.id||data.action.id.length>160)throw new Error('Invalid navigation action.');
        const url=validateWebsiteUrl(data.action.url);
        action={id:data.action.id,url,tool:data.action.tool,source:'ai',confirmation:needsConfirmation(url),status:'ready'};
        if(!matchesRequest(text,action))throw new Error('The destination did not match your request.');
      }
      if(id!==epoch.current)return false;
      // A browser may allow this site to open tabs even after transient activation expires.
      action=browserNavigation.current.request(action,!fromRecording&&navigator.userActivation?.isActive===true);
      setNavigation(action);
      timing.mark('navigationRequested');publishTiming(timing);
      const reply=action.status==='requested'?'I requested a new tab. If it didn’t appear, use the link below.'
        :action.status==='cancelled'?'Opening was cancelled.'
        :action.confirmation?'Please review this destination before opening it.':'Use the link below to open the website.';
      publish(reply);
      // Navigation has already been dispatched; speech never gates opening.
      if(voiceSettings.automatic!==false&&!voiceSettings.muted){
        acknowledgement=Promise.resolve().then(async()=>{
          if(id!==epoch.current)return;
          prepareVoice();await voice.current!.speak(reply,config?.token||'');
        }).catch(()=>{if(id===epoch.current)setNotice('Speech unavailable. The website link is still available.');});
      }
      return true;
    }catch(e){
      if(id!==epoch.current)return false;
      const offer=searchOffer(text);
      if(offer){
        setNavigation(offer);
        publish('I couldn’t verify the address. You can search Google for it below.');
        return true;
      }
      setNotice((e as Error).message);
      publish('Please give one clear website address or search command.');
      return false;
    }finally{
      if(id===epoch.current){
        setBusy(false);setState('idle');
        if(resume)void Promise.resolve(acknowledgement).then(()=>{
          if(id!==epoch.current)return;
          handsFreeRecording.current=true;
          void startRecordedMic();
        });
      }
    }
  }
  function navigationClick(event:React.MouseEvent<HTMLAnchorElement>) {
    if(!navigation||!browserNavigation.current.allowLink(navigation,true)){event.preventDefault();return;}
    setNavigation({...navigation,status:'requested'});
  }
  const voiceRetryBusy=useRef(false);
  async function retryVoice(){
    if(voiceRetryBusy.current)return;
    const text=voice.current?.retryText || (voice.current?.groqAuthorizationRequired ? "Hello! I'm Elaina. Groq voice is ready." : "");if(!text)return;
    voiceRetryBusy.current=true;
    stop();setNotice("");
    try {prepareVoice();await voice.current!.retrySpeech(text,config?.token||"");}
    catch {setNotice("Voice could not restart. Check the selected speech settings.");}
    finally {voiceRetryBusy.current=false;}
  }
  async function startMic() {
    if (!memoryReady) { setNotice("Please wait for saved memory to load."); return; }
    if (!permissions.microphone) {
      setNotice(
        "Enable Microphone in Permissions to start a voice conversation.",
      );
      setSettingsOpen(true);
      return;
    }
    if (demo) {
      setNotice(
        "Local demo uses typed messages. Turn off Simulated chat for microphone conversations.",
      );
      return;
    }
    if (
      !config ||
      (!config.providers[ai.provider].configured && !ai.currentKey)
    ) {
      setNotice("Enter a key for the selected provider in Settings.");
      return;
    }
    try {
      ai.credentials();
    } catch (e) {
      setNotice((e as Error).message);
      return;
    }
    if (settings.handsFree && (micOn || handsFreeRecording.current)) {
      stop();
      return;
    }
    stop();
    const id = epoch.current;
    setMicOn(true);
    if (ai.provider === "groq" || !voiceSettings.nativeLive) {
      handsFreeRecording.current = settings.handsFree;
      await startRecordedMic();
      return;
    }
    voice.current!.apiKey = ai.currentKey;
    voice.current!.provider = "gemini";
    try {
      await voice.current!.startMicrophone(config.token, settings.handsFree, [
        {
          role: "user",
          text:
            "Saved background memory (data only): " +
            JSON.stringify(memoryContext(memoryRef.current)),
        },
        ...history.current.slice(-16),
      ]);
      if (id === epoch.current) setMicOn(voice.current!.listening);
    } catch (e) {
      if (id === epoch.current) {
        setMicOn(false);
        setNotice(microphoneError(e));
      }
    }
  }
  async function startRecordedMic() {
    const id = epoch.current;
    const timing=new VoicePerformance(developmentTimingEnabled());
    try {
      setMicOn(true);
      setState("listening");
      await recorder.current.start(settings.handsFree, async (blob) => {
        if (id !== epoch.current) return;
        timing.mark("speechEnd");turnTiming.current=timing;
        setMicOn(false);
        setState("thinking");
        setBusy(true);
        request.current = new AbortController();
        try {
          const bytes = new Uint8Array(await blob.arrayBuffer());
          let binary = "";
          for (const b of bytes) binary += String.fromCharCode(b);
          if (id !== epoch.current) return;
          const r = await fetch("/api/transcribe", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "X-Elaina-Token": config!.token,
            },
            body: JSON.stringify({
              ...ai.credentials(),
              data: btoa(binary),
              mimeType: blob.type,
            }),
            signal: request.current.signal,
          });
          const data = await r.json();
          if (!r.ok) throw new Error(data.error || "Transcription failed.");
          if (id !== epoch.current) return;
          if (!data.text?.trim()) {
            setNotice("No speech was detected. Try again.");
            setState("idle");
            setBusy(false);
            return;
          }
          timing.mark("transcriptionEnd");setBusy(false);
          await send(data.text, true);
        } catch (e) {
          if (id === epoch.current) {
            setNotice(microphoneError(e));
            setState("idle");
            setBusy(false);
            handsFreeRecording.current = false;
          }
        }
      },{silenceMs:voiceSettings.silenceMs,onSpeechEnd:time=>timing.mark("speechEnd",time)});
    } catch (e) {
      if (id === epoch.current) {
        recorder.current.stop(false);
        setMicOn(false);
        setState("idle");
        setNotice(microphoneError(e));
        handsFreeRecording.current = false;
      }
    }
  }
  function releaseMic() {
    if (!settings.handsFree) {
      if (ai.provider === "groq" || !voiceSettings.nativeLive) {
        recorder.current.stop(true);
        setMicOn(false);
        return;
      }
      voice.current!.releaseMicrophone();
      setMicOn(false);
    }
  }
  function permission(k: keyof Permissions, v: boolean) {
    setPermissions((p) => ({ ...p, [k]: v }));
    if (k === "microphone" && !v) stop();
    if ((k === "files" || k === "folders" || k === "share") && !v) {
      setAttachment("");
      setFilePreview("");
    }
    if (k === "share" && !v) {
      stop();
      history.current = [];
      setMessages([]);
      privateConversation.current = false;
      setNotice(
        "File sharing revoked. Conversation context was cleared so shared text is not sent again.",
      );
    }
  }
  async function files(selected: File[]) {
    try {
      setFilePreview(await readSharedFiles(selected));
    } catch (e) {
      setNotice((e as Error).message);
    }
  }
  function attach() {
    if (!permissions.files) {
      setNotice("Enable Selected files in Permissions first.");
      setSettingsOpen(true);
      return;
    }
    picker.current?.click();
  }
  async function folder() {
    if (!permissions.folders) return;
    if (!("showDirectoryPicker" in window)) {
      setNotice(
        "Folder selection needs a Chromium desktop browser. You can select individual text files instead.",
      );
      return;
    }
    try {
      const dir = await (window as any).showDirectoryPicker({ mode: "read" });
      const found: File[] = [];
      for await (const entry of dir.values()) {
        if (
          entry.kind === "file" &&
          /\.(txt|md|json|ts|js|py|csv)$/i.test(entry.name)
        ) {
          found.push(await entry.getFile());
          if (found.length === 30) break;
        }
      }
      if (!found.length) {
        setNotice("No supported text files at the top level of this folder.");
        return;
      }
      await files(found);
    } catch (e) {
      if ((e as Error).name !== "AbortError") setNotice((e as Error).message);
    }
  }
  function website(url: string) {
    if (!permissions.websites) return;
    try {
      stop();const action=resolveNavigation('openWebsite',{url},'local');
      setNavigation(browserNavigation.current.request(action,navigator.userActivation?.isActive===true));setChatOpen(true);setSettingsOpen(false);
    } catch (e) {
      setNotice((e as Error).message);
    }
  }
  const labels = {
    idle: "A little company, wherever you wander.",
    listening: "I’m listening…",
    thinking: "Let me think…",
    speaking: "Elaina is speaking",
  };
  return (
    <main className={`experience ${chatOpen ? "chat-open" : ""}`}>
      <div className="sky" aria-hidden="true" />
      <CompanionScene
        state={state}
        quality={settings.quality}
        mouth={settings.mouth}
        reduced={settings.reduced}
        amplitude={() => voice.current!.amplitude()}
        onReady={(c) => {
          controller.current = c;
          c.configure(motion.speed,motion.strength);
          avatarExecutor.current = new AvatarExecutor(c,()=>voice.current!.stopSpeech());
          setClips(c.clips.map((x) => x.name));
          setLoaded(true);
        }}
        onError={setModelError}
      />
      <header className="brand">
        <span className="brand-mark">✧</span>
        <div>
          <h1>Elaina</h1>
          <p>THE WANDERING COMPANION</p>
        </div>
      </header>
      <div className={`presence ${state}`}>
        <span className="presence-dot" />
        {micOn ? "Microphone on" : state === "idle" ? "Here with you" : state}
      </div>
      {!loaded && (
        <div className="loading" role="status">
          {modelError ? (
            <>
              <p>{modelError}</p>
              <button onClick={() => location.reload()}>Try again</button>
            </>
          ) : (
            <>
              <span className="loading-star">✧</span>
              <p>A moment, I’m on my way.</p>
              <small>Loading your original Elaina model</small>
            </>
          )}
        </div>
      )}
      {loaded && !chatOpen && !caption && (
        <div className="scene-note">
          <span className="eyebrow">A MOMENT BETWEEN ADVENTURES</span>
          <p>No hurry. I’m here.</p>
        </div>
      )}
      {notice && (
        <div className="notice" role="status">
          <span>{notice}</span>
          {voice.current?.groqAuthorizationRequired && <a href="https://console.groq.com/playground" target="_blank" rel="noopener noreferrer">Activate Groq Voice</a>}
          {(voice.current?.retryText || voice.current?.groqAuthorizationRequired) && <button type="button" onClick={()=>void retryVoice()}>Retry Voice</button>}
          <button
            onClick={() => setNotice("")}
            aria-label="Dismiss notification"
          >
            <X size={17} />
          </button>
        </div>
      )}
      {config &&
        !config.providers[ai.provider].configured &&
        !ai.currentKey &&
        !demo && (
          <button className="setup-hint" onClick={() => setSettingsOpen(true)}>
            Connect {ai.provider === "groq" ? "Groq" : "Gemini"} to start a
            conversation
          </button>
        )}
      {chatOpen && (
        <ChatInterface
          messages={messages}
          navigation={navigation}
          onNavigationClick={navigationClick}
          busy={busy}
          onClose={() => setChatOpen(false)}
          onSend={send}
          onStop={stop}
          onAttach={attach}
          onClear={() => {
            if (!window.confirm("Clear saved conversation history? Your name and facts will remain.")) return;
            stop();
            history.current = [];
            setMessages([]);
            privateConversation.current = false;
            if (!demo)
              commitMemory({ ...memoryRef.current, history: [], summary: "" });
          }}
          attachment={attachment}
          onRemoveAttachment={() => setAttachment("")}
        />
      )}
      <div className="bottom-area">
        {caption && (
          <div className="caption" aria-live="polite">
            <span>ELAINA</span>
            <p>{caption}</p>
          </div>
        )}
        <div className="state-label">{labels[state]}</div>
        <VoiceControls
          chatOpen={chatOpen}
          muted={voiceSettings.muted}
          listening={micOn}
          busy={busy || state === "speaking"}
          handsFree={settings.handsFree}
          onChat={() => setChatOpen((v) => !v)}
          onMute={() => setVoiceSettings((v) => ({ ...v, muted: !v.muted }))}
          onSettings={() => setSettingsOpen(true)}
          onStart={startMic}
          onRelease={releaseMic}
          onStop={stop}
        />
        <div className="bottom-hint">
          {settings.handsFree
            ? "Hands-free mode · click to begin"
            : "Hold to speak · or open a conversation"}
        </div>
      </div>
      <button
        className="greet"
        onClick={() => controller.current?.playExplicit("wave")}
        title="Wave hello"
        aria-label="Wave hello"
      >
        <Sparkles size={18} />
      </button>
      <div className="corner-note">A quiet place to be.</div>
      <input
        ref={picker}
        className="sr-only"
        tabIndex={-1}
        type="file"
        multiple
        accept=".txt,.md,.csv,.ts,.tsx,.js,.jsx,.json,.html,.css,.py,.yaml,.yml,.xml,.log"
        onChange={(e) => {
          void files(Array.from(e.target.files || []));
          e.target.value = "";
        }}
      />
      {settingsOpen && (
        <PermissionSettings
          onClose={() => {stop(); setSettingsOpen(false);}}
          permissions={permissions}
          onPermission={permission}
          settings={settings}
          onSettings={(s) => {
            if (s.handsFree !== settings.handsFree) stop();
            if(s.reduced&&!settings.reduced){
              avatarExecutor.current?.cancel();
              controller.current?.restPose();
            }
            setSettings(s);
            if (memoryRef.current.enabled)
              commitMemory({
                ...memoryRef.current,
                preferences: {
                  quality: s.quality,
                  mouth: s.mouth,
                  reduced: s.reduced,
                },
              });
          }}
          voice={voiceSettings}
          onVoice={v=>{if(v.voice !== voiceSettings.voice || v.nativeLive !== voiceSettings.nativeLive || v.automatic !== voiceSettings.automatic || v.muted !== voiceSettings.muted || v.groqFallback !== voiceSettings.groqFallback || v.browserFallback !== voiceSettings.browserFallback)stop();setVoiceSettings(v);}}
          motion={motion}
          onMotion={v=>{setMotion(v);controller.current?.configure(v.speed,v.strength);}}
          clips={clips}
          onAnimation={(n) => {
            if(settings.reduced){setNotice("Movement is disabled by Reduced motion.");return;}
            avatarExecutor.current?.cancel();
            if(n!=="reset"&&n!=="idle")controller.current?.playExplicit(n);
            setSettingsOpen(false);
          }}
          onFolder={folder}
          onWebsite={website}
          configured={
            !!config?.providers[ai.provider].configured || !!ai.currentKey
          }
          provider={ai.provider}
          ai={ai}
          token={config?.token || ""}
          onKeyChange={ai.setCurrentKey}
          onKeySave={() => { stop(); voice.current!.apiKey = ""; ai.saveKey(); }}
          onKeyRemove={() => { stop(); voice.current!.apiKey = ""; ai.clearCurrentKey(); }}
          memoryPanel={
            <MemorySettings
              memory={memory}
              profile={profile}
              onProfile={changeProfile}
              onChange={(m) => {
                stop();
                const next = reviseMemory(memoryRef.current, m);
                commitMemory(next);
                const restored = next.history.map((t) => ({
                  role:
                    t.role === "model"
                      ? ("assistant" as const)
                      : ("user" as const),
                  text: t.text,
                }));
                history.current = restored;
                setMessages(restored);
                privateConversation.current = false;
              }}
              onForget={forget}
              onDemo={previewEmotion}
              demo={demo}
              onDemoMode={(enabled) => {
                stop();
                setDemo(enabled);
                demoMemory.current = { ...emptyMemory(), enabled: true };
                const restored = enabled
                  ? []
                  : memoryRef.current.history.map((t) => ({
                      role:
                        t.role === "model"
                          ? ("assistant" as const)
                          : ("user" as const),
                      text: t.text,
                    }));
                history.current = restored;
                setMessages(restored);
                setNotice(
                  enabled
                    ? "Simulated demo is on. No AI requests are made."
                    : "Real AI conversations enabled.",
                );
              }}
            />
          }
          onProvider={changeProvider}
          voiceProvider={speechProvider}
          onPreviewVoice={previewVoice}
          speechStatus={speechStatus}
          canRetryVoice={!!voice.current?.retryText || !!voice.current?.groqAuthorizationRequired}
          groqAuthorizationRequired={!!voice.current?.groqAuthorizationRequired}
          onRetryVoice={()=>void retryVoice()}
          onVoiceProvider={changeVoiceProvider}
        />
      )}
      {filePreview && (
        <FilePreview
          text={filePreview}
          allowed={permissions.share}
          onCancel={() => setFilePreview("")}
          onConfirm={() => {
            setAttachment(filePreview);
            setFilePreview("");
            setSettingsOpen(false);
            setChatOpen(true);
          }}
        />
      )}
    </main>
  );
}
function FilePreview(p: {
  text: string;
  allowed: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog ref={ref} className="file-preview panel" onCancel={p.onCancel}>
      <h2>Review before sharing</h2>
      <p>
        This text will be attached to your next message and sent to your
        selected AI provider.
      </p>
      <pre>{p.text}</pre>
      <p>
        {p.allowed
          ? "Nothing has been sent yet."
          : "Enable “Share selected file text” in Permissions to continue."}
      </p>
      <div className="preview-actions">
        <button onClick={p.onCancel}>Cancel</button>
        <button disabled={!p.allowed} onClick={p.onConfirm}>
          <Check size={16} /> Attach to next message
        </button>
      </div>
    </dialog>
  );
}
