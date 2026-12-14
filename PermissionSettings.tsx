import {previews} from "../lib/movementCommands";
import { speechVoices, type SpeechProvider } from "../lib/speech";
import type { ReactNode } from "react";
import type { useElainaAI } from "../hooks/useElainaAI";
import { useEffect, useRef, useState } from "react";
import { X, ShieldCheck, FolderOpen, ExternalLink } from "lucide-react";
import type { Permissions } from "../services/PermissionService";
import type { VoiceSettings } from "../services/VoiceService";
import type { Provider } from "../services/GeminiService";
export type Settings = {
  quality: string;
  mouth: boolean;
  reduced: boolean;
  handsFree: boolean;
};
type Props = {
  onClose: () => void;
  permissions: Permissions;
  onPermission: (k: keyof Permissions, v: boolean) => void;
  settings: Settings;
  onSettings: (s: Settings) => void;
  voice: VoiceSettings;
  onVoice: (v: VoiceSettings) => void;
  clips: string[];
  motion:{speed:number;strength:number};
  onMotion:(value:{speed:number;strength:number})=>void;
  onAnimation: (n: string) => void;
  onFolder: () => void;
  onWebsite: (url: string) => void;
  configured: boolean;
  provider: Provider;
  voiceProvider: SpeechProvider;
  onPreviewVoice: () => void;
  speechStatus:{provider:string;status:string};
  canRetryVoice:boolean;
  groqAuthorizationRequired:boolean;
  onRetryVoice:()=>void;
  onVoiceProvider: (provider: SpeechProvider) => void;
  ai: ReturnType<typeof useElainaAI>;
  token: string;
  onKeySave: () => void;
  onKeyRemove: () => void;
  onKeyChange: (value: string) => void;
  memoryPanel: ReactNode;
  onProvider: (provider: Provider) => void;
};
const permissionLabels: Record<keyof Permissions, [string, string]> = {
  microphone: [
    "Microphone",
    "Only while holding the button, or in hands-free mode.",
  ],
  files: ["Selected files", "Read only files you choose."],
  folders: ["Selected folders", "Choose a folder and specific files to share."],
  share: [
    "Share selected file text",
    "A separate preview asks you to confirm each attachment.",
  ],
  search: [
    "Web search",
    "Allow your selected AI provider to search for your questions.",
  ],
  websites: ["Open websites", "Enable the manual website launcher below. Explicit chat commands authorize ordinary navigation themselves; unusual destinations still require confirmation."],
};
export function PermissionSettings(p: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [tab, setTab] = useState("Experience");
  const [showKey, setShowKey] = useState(false);
  useEffect(() => setShowKey(false), [p.provider]);
  const [url, setUrl] = useState("");
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  useEffect(() => {
    dialog.current?.showModal();
    const sync = () => setVoices(window.speechSynthesis?.getVoices() || []);
    sync();
    window.speechSynthesis?.addEventListener("voiceschanged", sync);
    return () =>
      window.speechSynthesis?.removeEventListener("voiceschanged", sync);
  }, []);
  return (
    <dialog
      ref={dialog}
      className="settings panel"
      onCancel={p.onClose}
      onClick={(e) => {
        if (e.target === dialog.current) p.onClose();
      }}
    >
      <div className="settings-inner">
        <header className="panel-header">
          <div>
            <span className="eyebrow">MAKE YOURSELF AT HOME</span>
            <h2>A quiet space, your way.</h2>
            <span className="fine-print">Elaina v0.02.07 Beta</span>
          </div>
          <button
            className="icon-button"
            onClick={p.onClose}
            aria-label="Close settings"
          >
            <X size={20} />
          </button>
        </header>
        <div className="tabs">
          {["Experience", "Movement", "Permissions"].map((t) => (
            <button
              className={tab === t ? "selected" : ""}
              key={t}
              onClick={() => setTab(t)}
            >
              {t}
            </button>
          ))}
        </div>
        <div className="settings-body">
          {tab === "Experience" && (
            <>
              <p className="connection-note">
                {p.configured
                  ? "A key is available for the selected provider. Use Test connection to verify it."
                  : "Enter your own key below to connect."}{" "}
                Elaina’s voice is AI-generated.
              </p>
              <label className="setting-row">
                AI provider
                <select
                  value={p.provider}
                  onChange={(e) => p.onProvider(e.target.value as Provider)}
                >
                  <option value="groq">Groq</option>
                  <option value="gemini">Gemini</option>
                </select>
              </label>
              <p className="fine-print">
                Your next message shares this session’s conversation with the
                selected provider.
              </p>
              <label className="settings-field">
                {p.provider === "gemini" ? "Gemini API key" : "Groq API key"}
                <input
                  type={showKey ? "text" : "password"}
                  autoComplete="off"
                  spellCheck={false}
                  aria-label="Provider API key"
                  maxLength={512}
                  placeholder="Use server default or enter a key"
                  value={p.ai.draftKey}
                  onChange={(e) => p.onKeyChange(e.target.value)}
                />
              </label>
              <p className="fine-print">
                Your entered key will be sent securely to this app’s backend and
                only to your selected provider. It stays in this tab’s memory
                and is removed on reload. It is never saved with conversation
                memory. Removing it restores an available server default.
              </p>
              <Toggle
                label="Allow secure key submission"
                description="Required before sending a key you enter. No key is sent by typing here."
                checked={p.ai.consent}
                onChange={(value) => {
                  p.ai.setConsent(value);
                }}
              />
              <div className="settings-actions">
              <button type="button" onClick={() => setShowKey(v=>!v)} aria-pressed={showKey}>{showKey ? "Hide key" : "Show key"}</button>
              <button type="button" onClick={p.onKeySave} disabled={!p.ai.draftKey.trim() || !p.ai.consent}>Save key</button>
              <button
                className="secondary-button"
                onClick={p.onKeyRemove}
              >
                Remove key
              </button>
              <button
                className="secondary-button"
                disabled={p.ai.testing || !p.token || p.ai.draftKey !== p.ai.currentKey}
                onClick={() => void p.ai.testConnection(p.token)}
              >
                Test connection
              </button>
              </div>
              {p.ai.draftKey !== p.ai.currentKey && <p className="fine-print">Unsaved key. Save it before testing or chatting with it.</p>}
              <p role="status">
                Active AI: {p.provider} · {p.ai.status}
              </p>
              <label className="setting-row">
                Speech provider
                <select
                  value={p.voiceProvider}
                  onChange={(e) =>
                    p.onVoiceProvider(e.target.value as SpeechProvider)
                  }
                >
                  <option value="gemini">Google Gemini</option>
                  <option value="groq">Groq Hannah</option>
                  <option value="browser">Browser voice</option>
                </select>
              </label>
              <p className="fine-print">
                Speech uses the engine you select here, independently of chat. Cross-provider speech shares the reply with that engine using its own configured key. Browser speech has no audio-driven mouth analysis.
              </p>
              <label className="setting-row">
                Voice
                <select
                  value={p.voice.voice}
                  onChange={(e) =>
                    p.onVoice({ ...p.voice, voice: e.target.value })
                  }
                >
                  {(p.voiceProvider === "browser"
                    ? ["Browser voice selected below"]
                    : speechVoices[p.voiceProvider]
                  ).map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
              </label>
              <Toggle label="Automatic Groq fallback" description="Allow Gemini quota or rate-limit failures to send the remaining reply text to Groq Hannah using your Groq key. No chat regeneration." checked={!!p.voice.groqFallback} onChange={v=>p.onVoice({...p.voice,groqFallback:v})}/>
              <Toggle label="Browser voice fallback" description="Allow the browser speech engine to read the remaining reply if external speech fails. Some browser voices use an online service." checked={!!p.voice.browserFallback} onChange={v=>p.onVoice({...p.voice,browserFallback:v})}/>
              <p role="status">Active speech provider: {p.speechStatus.provider} · {p.speechStatus.status}</p>
              {p.groqAuthorizationRequired && <div role="status">
                <p>An authorized organization administrator must review and accept the Orpheus model terms for the organization that owns your Groq API key. Then click Retry Voice. Chat and character movements remain available.</p>
                <a className="secondary-button" href="https://console.groq.com/playground" target="_blank" rel="noopener noreferrer">Activate Groq Voice</a>
              </div>}
              {p.canRetryVoice && <button type="button" className="secondary-button" onClick={p.onRetryVoice}>Retry Voice</button>}
              <Toggle label="Gemini native live voice" description="Optional legacy Gemini live mode uses its native voice instead of the selected speech engine. Off uses recorded turns and your selected voice, with no listening during playback." checked={!!p.voice.nativeLive} onChange={v=>p.onVoice({...p.voice,nativeLive:v})}/>
              <button className="secondary-button" onClick={p.onPreviewVoice}>Preview voice</button>
              <Toggle label="Spoken replies" description="Enable voice playback." checked={!p.voice.muted} onChange={v=>p.onVoice({...p.voice,muted:!v})}/>
              <Toggle label="Automatic voice playback" description="Speak new text replies automatically." checked={p.voice.automatic !== false} onChange={v=>p.onVoice({...p.voice,automatic:v})}/>
              <label className="setting-row">
                Volume{" "}
                <input
                  aria-label="Volume"
                  type="range"
                  min="0"
                  max="1"
                  step="0.05"
                  value={p.voice.volume}
                  onChange={(e) =>
                    p.onVoice({ ...p.voice, volume: +e.target.value })
                  }
                />
              </label>
              <label className="setting-row">
                Speaking speed{" "}
                <span>
                  {p.voice.speed.toFixed(1)}×{" "}
                  <input
                    disabled={p.voiceProvider !== "browser"}
                  aria-label="Speaking speed"
                    type="range"
                    min="0.7"
                    max="1.3"
                    step="0.1"
                    value={p.voice.speed}
                    onChange={(e) =>
                      p.onVoice({ ...p.voice, speed: +e.target.value })
                    }
                  />
                </span>
              </label>
              <label className="setting-row">
                Browser voice choice
                <select
                  value={p.voice.browserVoice}
                  onChange={(e) =>
                    p.onVoice({ ...p.voice, browserVoice: e.target.value })
                  }
                >
                  <option value="">Automatic</option>
                  {voices.map((v) => (
                    <option key={v.voiceURI} value={v.name}>
                      {v.name}
                    </option>
                  ))}
                </select>
              </label>
              {p.memoryPanel}
              <label className="setting-row">
                Graphics
                <select
                  value={p.settings.quality}
                  onChange={(e) =>
                    p.onSettings({ ...p.settings, quality: e.target.value })
                  }
                >
                  {["high", "balanced", "low"].map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
              </label>
              <Toggle
                label="Hands-free conversation"
                description="Keeps the microphone active until you stop it. Requires microphone permission."
                checked={p.settings.handsFree}
                onChange={(v) => p.onSettings({ ...p.settings, handsFree: v })}
              />
              <label className="setting-row">End-of-speech pause
                <select aria-label="End-of-speech pause" value={p.voice.silenceMs||900} onChange={e=>p.onVoice({...p.voice,silenceMs:Number(e.target.value)})}>
                  <option value={650}>Fast · 0.65 seconds</option><option value={900}>Balanced · 0.9 seconds</option><option value={1400}>Relaxed · 1.4 seconds</option>
                </select>
              </label>
              <Toggle
                label="Reduce motion"
                description="Pause body movement for a calmer experience."
                checked={p.settings.reduced}
                onChange={(v) => p.onSettings({ ...p.settings, reduced: v })}
              />
              <Toggle
                label="Audio-driven mouth"
                description="Uses authored mouth controls when available. This avatar has no compatible original mouth or jaw control; speaking gestures remain available."
                checked={p.settings.mouth}
                onChange={(v) => p.onSettings({ ...p.settings, mouth: v })}
              />
            </>
          )}
          {tab === "Movement" && (
            <>
              <p>{p.settings.reduced?"Turn off Reduced motion to preview gestures.":"Preview movement locally without AI requests."}</p>
              <label className="setting-row">Speed {p.motion.speed.toFixed(2)}×
                <input aria-label="Animation speed" type="range" min=".7" max="1.3" step=".05" value={p.motion.speed}
                  onChange={e=>p.onMotion({...p.motion,speed:Number(e.target.value)})}/>
              </label>
              <label className="setting-row">Intensity {Math.round(p.motion.strength*100)}%
                <input aria-label="Animation intensity" type="range" min=".65" max="1" step=".05" value={p.motion.strength}
                  onChange={e=>p.onMotion({...p.motion,strength:Number(e.target.value)})}/>
              </label>
              <div className="animation-grid">
                {Object.keys(previews).filter(n=>p.clips.includes(n)).concat("reset").map((n) => (
                  <button disabled={p.settings.reduced} key={n} onClick={() => p.onAnimation(n)}>
                    {previews[n]??"Reset posture"}
                  </button>
                ))}
              </div>
              <p className="fine-print">
                Walk is an in-place preview. Gestures return to the current conversation. The
                model has eye bones, but no original mouth or eyelid controls.
              </p>
            </>
          )}
          {tab === "Permissions" && (
            <>
              <details>
                <summary>One-time setup for automatic website opening</summary>
                <p className="fine-print">
                  In Brave, Chrome or Edge, click the site controls icon beside the address bar.
                  Open Site settings or Permissions for this site, set Pop-ups and redirects
                  to Allow for {window.location.origin} only, then reload Elaina.
                </p>
                <p className="fine-print">
                  You can also use the blocked pop-up icon to allow this site.
                  Keep your global settings unchanged. If a tab doesn’t appear,
                  use the website link in chat. Elaina stays open.
                </p>
              </details>
              <p className="permission-intro">
                <ShieldCheck size={20} /> Every capability starts off. Revoke it
                whenever you like.
              </p>
              {(Object.keys(permissionLabels) as (keyof Permissions)[]).map(
                (k) => (
                  <Toggle
                    key={k}
                    label={permissionLabels[k][0]}
                    description={permissionLabels[k][1]}
                    checked={p.permissions[k]}
                    onChange={(v) => p.onPermission(k, v)}
                  />
                ),
              )}
              <button
                className="secondary-button"
                onClick={p.onFolder}
                disabled={!p.permissions.folders}
              >
                <FolderOpen size={17} /> Choose folder
              </button>
              <form
                className="website-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  p.onWebsite(url);
                }}
              >
                <input
                  aria-label="Website address"
                  placeholder="https://example.com"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                />
                <button
                  aria-label="Open website"
                  disabled={!p.permissions.websites}
                >
                  <ExternalLink size={18} />
                </button>
              </form>
              <DesktopPermissions />
              <p className="fine-print">
                App capability switches reset when you reload. Your browser
                controls whether microphone permission is remembered. File text
                leaves your device only after your approval. Chat and voice are
                sent to your selected AI provider when used.
              </p>
            </>
          )}
        </div>
        <footer className="settings-footer">
          Elaina model by{" "}
          <a
            href="https://sketchfab.com/Antro3d"
            target="_blank"
            rel="noreferrer"
          >
            Antro
          </a>{" "}
          · CC BY-NC 4.0
        </footer>
      </div>
    </dialog>
  );
}
function Toggle(p: {
  label: string;
  description: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="toggle-row">
      <span>
        {p.label}
        <small>{p.description}</small>
      </span>
      <input
        type="checkbox"
        checked={p.checked}
        onChange={(e) => p.onChange(e.target.checked)}
      />
    </label>
  );
}
function DesktopPermissions() {
  const bridge = (window as any).elainaDesktop;
  const [permissions, setPermissions] = useState<Record<string, boolean>>({});
  const [result, setResult] = useState("");
  useEffect(() => {
    bridge?.permissions().then(setPermissions);
  }, []);
  if (!bridge)
    return (
      <p className="fine-print">
        Optional desktop access is available in the separately installed desktop
        companion.
      </p>
    );
  return (
    <div className="desktop-controls">
      <h3>Desktop access</h3>
      {[
        "folders",
        "documents",
        "websites",
        "apps",
        "manageFiles",
        "commands",
        "browser",
      ].map((k) => (
        <Toggle
          key={k}
          label={k}
          description="Each action is previewed in a native confirmation dialog."
          checked={!!permissions[k]}
          onChange={async (v) =>
            setPermissions(await bridge.setPermission(k, v))
          }
        />
      ))}
      <button
        onClick={async () => {
          try {
            setResult(
              JSON.stringify(
                await bridge.action({ type: "chooseFolder" }),
                null,
                2,
              ),
            );
          } catch (e) {
            setResult(String(e));
          }
        }}
      >
        Choose authorized folder
      </button>
      <DesktopAction bridge={bridge} onResult={setResult} />
      {result && <pre>{result}</pre>}
    </div>
  );
}
function DesktopAction({
  bridge,
  onResult,
}: {
  bridge: any;
  onResult: (s: string) => void;
}) {
  const [type, setType] = useState("list");
  const [value, setValue] = useState("");
  const [destination, setDestination] = useState("");
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        try {
          onResult(
            JSON.stringify(
              await bridge.action({
                type,
                path: value,
                query: value,
                url: value,
                app: value,
                command: value,
                destination,
              }),
              null,
              2,
            ),
          );
        } catch (error) {
          onResult(String(error));
        }
      }}
    >
      <label>
        Desktop action
        <select value={type} onChange={(e) => setType(e.target.value)}>
          {[
            "list",
            "search",
            "read",
            "open",
            "website",
            "app",
            "move",
            "trash",
            "command",
            "browserContext",
          ].map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
      </label>
      <input
        aria-label="Desktop action path or value"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder="Path, search, URL, app, or command"
      />
      {type === "move" && (
        <input
          aria-label="Destination"
          value={destination}
          onChange={(e) => setDestination(e.target.value)}
          placeholder="Destination path"
        />
      )}
      <button>Review action</button>
    </form>
  );
}
