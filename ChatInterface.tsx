import type {NavigationAction} from "../lib/navigation";
import { useEffect, useRef, useState } from "react";
import { X, Send, Paperclip, Square, Trash2, RotateCcw } from "lucide-react";
import type { Message } from "../services/GeminiService";
type Props = {
  messages: Message[];
  navigation?:NavigationAction|null;
  onNavigationClick?:(event:React.MouseEvent<HTMLAnchorElement>)=>void;
  busy: boolean;
  onClose: () => void;
  onSend: (text: string) => Promise<boolean | undefined>;
  onStop: () => void;
  onAttach: () => void;
  onClear: () => void;
  attachment: string;
  onRemoveAttachment: () => void;
};
export function ChatInterface(p: Props) {
  const [text, setText] = useState("");
  const sending = useRef(0);
  const inFlightDraft=useRef('');
  async function submit() {
    if (!text.trim() || text===inFlightDraft.current) return;
    const draft=text,id=++sending.current;inFlightDraft.current=draft;
    if(p.busy)p.onStop();
    try { if (await p.onSend(draft.trim()) !== false && id===sending.current) setText(current => current === draft ? "" : current); }
    finally {if(id===sending.current)inFlightDraft.current='';}
  }
  const end = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    input.current?.focus();
  }, []);
  useEffect(() => {
    if (p.messages.length > 0)
      end.current?.scrollIntoView({ behavior: "smooth" });
  }, [p.messages]);
  return (
    <section className="chat panel" aria-label="Conversation">
      <header className="panel-header">
        <div>
          <span className="eyebrow">A LITTLE COMPANY</span>
          <h2>Stay a while.</h2>
        </div>
        <button
          className="icon-button"
          onClick={p.onClose}
          aria-label="Close chat"
        >
          <X size={20} />
        </button>
      </header>
      <div className="messages" role="log" aria-live="polite">
        {p.messages.length === 0 ? (
          <div className="empty-chat">
            <p>Where shall we wander today?</p>
            <span>A question, a small idea, or just hello.</span>
            <div className="suggestions">
              {["Hello, Elaina", "Help me study", "Let’s talk"].map((t) => (
                <button key={t} onClick={() => p.onSend(t)}>
                  {t}
                </button>
              ))}
            </div>
          </div>
        ) : (
          p.messages.map((m, i) => (
            <div key={i} className={`message ${m.role}`}>
              <span>{m.role === "user" ? "You" : "Elaina"}</span>
              <p>{m.text || "Thinking…"}</p>
            </div>
          ))
        )}
        {p.navigation && <div className="message assistant" role="status">
          <span>Website</span><p>{p.navigation.url}</p>
          <p>{p.navigation.status==='requested'?'Tab requested. Your browser may block pop-ups.':p.navigation.status==='cancelled'?'Opening cancelled.':p.navigation.confirmation?'Review this destination before opening it.':'Ready to open.'}</p>
          <a className="secondary-button" href={p.navigation.url} target="_blank" rel="noopener noreferrer" onClick={p.onNavigationClick}>
            {p.navigation.status==='requested'?'No tab? Open Website':'Open Website'}
          </a>
        </div>}
        <div ref={end} />
      </div>
      {p.attachment && (
        <div className="attachment">
          <Paperclip size={14} />
          <span>Selected files ready to share</span>
          <button
            onClick={p.onRemoveAttachment}
            aria-label="Remove selected files"
          >
            <X size={16} />
          </button>
        </div>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (text.trim()) {
            void submit();
          }
        }}
      >
        <label className="sr-only" htmlFor="message">
          Your message
        </label>
        <textarea
          ref={input}
          id="message"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Tell me what’s on your mind…"
          rows={2}
          maxLength={8000}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              if (text.trim()) {
                void submit();
              }
            }
          }}
        />
        <div className="compose-actions">
          <button
            type="button"
            className="icon-button"
            onClick={p.onAttach}
            aria-label="Select files"
          >
            <Paperclip size={18} />
          </button>
          <span>{p.busy?"Enter to interrupt with a new message":"Enter to send"}</span>
          {p.busy ? (
            <button
              type="button"
              className="send"
              onClick={(event) => { event.preventDefault(); p.onStop(); }}
              aria-label="Stop response"
            >
              <Square size={16} />
            </button>
          ) : (
            <button
              className="send"
              disabled={!text.trim()}
              aria-label="Send message"
            >
              <Send size={17} />
            </button>
          )}
        </div>
      </form>
      <footer className="chat-footer">
        <span>Memory is managed in Settings.</span>
        <button onClick={p.onClear} title="Clear conversation">
          <Trash2 size={14} /> Clear
        </button>
        {p.messages.at(-1)?.role === "user" && (
          <button
            onClick={() => p.onSend(p.messages.at(-1)!.text)}
            title="Retry last message"
          >
            <RotateCcw size={14} />
          </button>
        )}
      </footer>
    </section>
  );
}
