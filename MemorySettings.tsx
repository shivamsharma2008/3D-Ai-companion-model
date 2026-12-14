import { useState, useEffect } from "react";
import type { ElainaMemory } from "../lib/elainaMemory";
import { emotions, type Emotion } from "../config/elainaIdentity";
export function MemorySettings(p: {
  memory: ElainaMemory;
  profile: string;
  onProfile: (s: string) => void;
  onChange: (m: ElainaMemory) => void;
  onForget: () => void;
  onDemo: (e: Emotion) => void;
  demo: boolean;
  onDemoMode: (v: boolean) => void;
}) {
  const [profile, setProfile] = useState(p.profile);
  const [emotion, setEmotion] = useState<Emotion>("happy");
  const [name, setName] = useState(p.memory.name);
  const [facts, setFacts] = useState(p.memory.facts.join("\n"));
  useEffect(() => {
    setName(p.memory.name);
    setFacts(p.memory.facts.join("\n"));
  }, [p.memory.name, p.memory.facts]);
  return (
    <section>
      <h3>Memory on this browser</h3>
      <p className="fine-print">
        Opt in to save chats, preferences, explicit “remember that…” facts and your
        name on this browser. Do not include sensitive information. Shared-file
        conversations are excluded. Local profiles are separate collections, not
        password-protected accounts; use separate browser profiles on a shared
        device. Memory uses IndexedDB on this device. Clearing site data or closing a private browsing session can erase it. Keys are never stored with memory.
      </p>
      <label className="toggle-row">
        <span>
          Remember permitted conversations
          <small>Turning this off stops new automatic saves. Existing memory stays available.</small>
        </span>
        <input
          type="checkbox"
          checked={!!p.memory.enabled}
          onChange={(e) =>
            p.onChange({ ...p.memory, enabled: e.target.checked })
          }
        />
      </label>
      <form
        className="website-form settings-profile-form"
        onSubmit={(e) => {
          e.preventDefault();
          p.onProfile(profile.trim() || "default");
        }}
      >
        <input
          aria-label="Local memory profile"
          maxLength={60}
          value={profile}
          onChange={(e) => setProfile(e.target.value)}
        />
        <button type="submit">Switch profile</button>
      </form>
      <p className="fine-print">
        Active profile: {p.profile} · {p.memory.history.length} saved messages
      </p>
      <label className="settings-field">
        Remembered name
        <input
          aria-label="Remembered name"
          maxLength={60}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <label className="settings-field">
        Remembered facts (one per line)
        <textarea
          aria-label="Remembered facts"
          rows={3}
          value={facts}
          onChange={(e) => setFacts(e.target.value)}
        />
      </label>
      <button
        onClick={() =>
          ((!p.memory.name || p.memory.name === name) && p.memory.facts.every(f => facts.split("\n").includes(f)) || window.confirm("Apply edits and remove deleted facts and matching saved chat references?")) && p.onChange({ ...p.memory, name, facts: facts.split("\n").slice(-20) })
        }
      >
        Save memory edits
      </button>
      <label className="settings-field">History retention
        <select value={p.memory.retention || "all"} onChange={e => {
          if (e.target.value === "last60" && !window.confirm("Keep only the latest 60 messages? Older saved messages will be deleted.")) return;
          p.onChange({...p.memory,retention:e.target.value as "all"|"last60"});
        }}><option value="all">Keep all until I delete them</option><option value="last60">Keep latest 60 messages</option></select>
      </label>
      <details>
        <summary>Review saved conversations and older excerpts</summary>
        <p>{p.memory.summary || "No older conversation excerpts yet."}</p>
        {p.memory.history.map((t, i) => (
          <p key={i}>
            <strong>{t.role === "user" ? "You" : "Elaina"}:</strong> {t.text}{" "}
            <button
              onClick={() =>
                window.confirm("Delete this saved message?") && p.onChange({
                  ...p.memory,
                  history: p.memory.history.filter((_, n) => n !== i),
                })
              }
            >
              Delete
            </button>
          </p>
        ))}
        <p className="fine-print">Older excerpts provide bounded context; the original messages remain below until you delete them.</p>
        <button onClick={() => window.confirm("Clear saved conversation history? Your name and facts will remain.") && p.onChange({...p.memory, history:[], summary:"", conversationId:undefined})}>Clear history</button>
      </details>
      <button className="secondary-button" onClick={p.onForget}>
        Forget everything in this profile
      </button>
      <h3>Local demonstration</h3>
      <label className="toggle-row">
        <span>
          Simulated chat
          <small>
            No API calls. Uses separate temporary demo memory; real saved
            conversations stay separate.
          </small>
        </span>
        <input
          type="checkbox"
          checked={p.demo}
          onChange={(e) => p.onDemoMode(e.target.checked)}
        />
      </label>
      <label className="setting-row">
        Emotion preview
        <select
          value={emotion}
          onChange={(e) => setEmotion(e.target.value as Emotion)}
        >
          {emotions.map((e) => (
            <option key={e}>{e}</option>
          ))}
        </select>
      </label>
      <button className="secondary-button" onClick={() => p.onDemo(emotion)}>
        Preview reaction without API
      </button>
    </section>
  );
}
