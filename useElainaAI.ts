import { useRef, useState } from "react";
import { chat, type Message, type Provider } from "../services/GeminiService";
import type { Reaction } from "../config/elainaIdentity";
export type AIProvider = Provider;
export function useElainaAI() {
  const [provider, setProvider] = useState<Provider>("gemini");
  const [keys, setKeys] = useState({ gemini: "", groq: "" });
  const [drafts, setDrafts] = useState({gemini:"",groq:""});
  const [consent, setConsent] = useState(false);
  const [status, setStatus] = useState("Connection not tested");
  const [testing, setTesting] = useState(false);
  const version = useRef(0);
  const currentKey = keys[provider];
  function invalidate() {
    version.current++;
    setStatus("Connection not tested");
    setTesting(false);
  }
  function changeProvider(value: Provider) {
    invalidate();
    setProvider(value);
  }
  function setCurrentKey(value: string) {
    invalidate();
    setDrafts((k) => ({ ...k, [provider]: value }));
  }
  function credentials() {
    if (currentKey && !consent)
      throw new Error("Allow secure submission of your key in Settings first.");
    return { provider, apiKey: currentKey || undefined };
  }
  async function testConnection(token: string) {
    const id = ++version.current;
    try {
      const auth = credentials();
      setTesting(true);
      setStatus("Testing…");
      const r = await fetch("/api/connection", {
        method: "POST",
        cache: "no-store",
        headers: {
          "Content-Type": "application/json",
          "X-Elaina-Token": token,
        },
        body: JSON.stringify(auth),
        signal: AbortSignal.timeout(65000),
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || "Connection failed");
      if (id === version.current) setStatus("Connected successfully");
    } catch (e) {
      if (id === version.current)
        setStatus((e as Error).message || "Network connection failed");
    } finally {
      if (id === version.current) setTesting(false);
    }
  }
  async function sendMessage(
    messages: Message[],
    token: string,
    search: boolean,
    signal: AbortSignal,
    onText: (s: string) => void,
    onReaction: (r: Reaction) => void,
    memory: object,
    attachment: string,
  ) {
    const auth = credentials();
    try { await chat(
      messages,
      token,
      search,
      signal,
      onText,
      provider,
      { ...auth, ...memory, attachment },
      onReaction,
    ); setStatus("Connected"); } catch(e) { if (!signal.aborted) setStatus((e as Error).message || "Connection failed"); throw e; }
  }
  return {
    clearKeys: () => {
      invalidate();
      setKeys({ gemini: "", groq: "" });
      setDrafts({ gemini: "", groq: "" });
      setConsent(false);
    },
    provider,
    setProvider: changeProvider,
    currentKey,
    draftKey: drafts[provider],
    saveKey: () => {
      if (!consent) {setStatus("Allow secure key submission before saving."); return;}
      const key = drafts[provider].trim();
      if (!key || /[\s\x00-\x1f]/.test(key)) {setStatus("Enter a valid API key."); return;}
      invalidate(); setKeys(k=>({...k,[provider]:key})); setDrafts(k=>({...k,[provider]:key})); setStatus("Saved for this session — not tested");
    },
    setCurrentKey,
    clearCurrentKey: () => { invalidate(); setKeys(k=>({...k,[provider]:""})); setDrafts(k=>({...k,[provider]:""})); setStatus("Personal key removed; server default applies if available"); },
    consent,
    setConsent,
    status,
    testing,
    testConnection,
    sendMessage,
    credentials,
    credentialsFor: (selected:Provider) => {if(keys[selected] && !consent)throw new Error("Allow secure key submission in Settings first.");return {provider:selected,apiKey:keys[selected]||undefined};},
  };
}
