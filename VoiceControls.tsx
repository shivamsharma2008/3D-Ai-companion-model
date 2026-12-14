import {
  MessageCircle,
  Mic,
  MicOff,
  Volume2,
  VolumeX,
  Square,
  Settings2,
} from "lucide-react";
type Props = {
  chatOpen: boolean;
  muted: boolean;
  listening: boolean;
  busy: boolean;
  handsFree: boolean;
  onChat: () => void;
  onMute: () => void;
  onSettings: () => void;
  onStart: () => void;
  onRelease: () => void;
  onStop: () => void;
};
export function VoiceControls(p: Props) {
  return (
    <nav className="dock" aria-label="Companion controls">
      <button
        className={p.chatOpen ? "selected" : ""}
        onClick={p.onChat}
        title="Open chat"
        aria-label="Open chat"
      >
        <MessageCircle size={20} />
      </button>
      <span className="dock-divider" />
      <button
        className={`mic ${p.listening ? "active" : ""}`}
        aria-label={
          p.handsFree ? "Toggle hands-free conversation" : "Hold to talk"
        }
        title={
          p.handsFree ? "Click to start or stop hands-free" : "Hold to talk"
        }
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          p.onStart();
        }}
        onPointerUp={() => {
          if (!p.handsFree) p.onRelease();
        }}
        onPointerCancel={p.onRelease}
        onKeyDown={(e) => {
          if ((e.key === " " || e.key === "Enter") && !e.repeat) {
            e.preventDefault();
            p.onStart();
          }
        }}
        onKeyUp={(e) => {
          if ((e.key === " " || e.key === "Enter") && !p.handsFree) {
            e.preventDefault();
            p.onRelease();
          }
        }}
      >
        {p.listening ? <MicOff size={22} /> : <Mic size={22} />}
        <span>
          {p.listening
            ? "Listening"
            : p.handsFree
              ? "Let’s talk"
              : "Hold to talk"}
        </span>
      </button>
      <span className="dock-divider" />
      <button
        onClick={p.onMute}
        aria-label={p.muted ? "Unmute voice" : "Mute voice"}
        title={p.muted ? "Unmute" : "Mute"}
      >
        {p.muted ? <VolumeX size={20} /> : <Volume2 size={20} />}
      </button>
      {p.busy && (
        <button
          onClick={p.onStop}
          aria-label="Interrupt response"
          title="Interrupt"
        >
          <Square size={18} />
        </button>
      )}
      <button
        onClick={p.onSettings}
        aria-label="Open settings"
        title="Settings"
      >
        <Settings2 size={20} />
      </button>
    </nav>
  );
}
