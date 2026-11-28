import { FormEvent, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Sparkles, Send, X, AlertTriangle } from 'lucide-react';
import { api, qs } from '../api';
import { useApp } from '../store';
import { Stars } from './ui';

type Msg = { role: 'user' | 'assistant'; content: string; results?: any; search?: any; emergency?: boolean };

const STARTERS = [
  'I have had lower back pain for two weeks, who should I see in Parramatta?',
  'Find a female GP who bulk bills near Melbourne',
  'I want knee replacement surgery overseas, what are my options?',
  'Recommend a remedial massage therapist in Brisbane',
];

export default function AskMedi({ onClose }: { onClose: () => void }) {
  const { meta } = useApp();
  const nav = useNavigate();
  const [msgs, setMsgs] = useState<Msg[]>([{ role: 'assistant', content: `Hi, I'm Ask Medi. Tell me what you need help with, and where you are, and I'll suggest the right kind of provider and find some for you. I give general information only, not medical advice.` }]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ behavior: 'smooth' }); }, [msgs, busy]);

  const send = async (content: string) => {
    if (!content.trim() || busy) return;
    const next: Msg[] = [...msgs, { role: 'user', content: content.trim() }];
    setMsgs(next); setText(''); setBusy(true);
    try {
      const r = await api.post('/ai/ask', { messages: next.slice(1).map(({ role, content }) => ({ role, content })) });
      setMsgs([...next, { role: 'assistant', content: r.reply, results: r.results, search: r.search, emergency: r.emergency }]);
    } catch (e: any) {
      setMsgs([...next, { role: 'assistant', content: e.message || 'Sorry, something went wrong.' }]);
    } finally { setBusy(false); }
  };
  const submit = (e: FormEvent) => { e.preventDefault(); send(text); };

  return (
    <aside className="ask-panel" aria-label="Ask Medi assistant">
      <div className="ask-head">
        <strong><Sparkles size={18} /> Ask Medi</strong>
        <button className="icon-btn" onClick={onClose} aria-label="Close assistant"><X size={18} /></button>
      </div>
      <div className="ask-body">
        {msgs.map((m, i) => (
          <div key={i} className={`bubble ${m.role}`}>
            {m.emergency && <div className="emergency"><AlertTriangle size={16} /> If this is an emergency call <a href="tel:000">000</a> now.</div>}
            <p>{m.content}</p>
            {m.results && m.results.items.length > 0 && (
              <div className="ask-results">
                {m.results.items.map((p: any) => (
                  <Link key={p.id} to={`/p/${p.id}`} className="ask-result" onClick={onClose}>
                    <strong>{p.name}</strong>
                    <span className="muted small">{[p.specialty || meta?.types[p.type]?.label, p.suburb || p.country].filter(Boolean).join(' · ')}{p.distance != null ? ` · ${p.distance} km` : ''}</span>
                    <Stars value={p.rating_avg} count={p.rating_count} size={12} />
                  </Link>
                ))}
                <button className="link-btn" onClick={() => { onClose(); nav(`/search${qs(m.search || {})}`); }}>See all {m.results.total} result{m.results.total === 1 ? "" : "s"} in search</button>
              </div>
            )}
            {m.results && m.results.items.length === 0 && <p className="muted small">No matching listings yet. Try a nearby suburb.</p>}
          </div>
        ))}
        {msgs.length === 1 && (
          <div className="starters">
            {STARTERS.map((s) => <button key={s} className="chip-btn" onClick={() => send(s)}>{s}</button>)}
          </div>
        )}
        {busy && <div className="bubble assistant typing"><span /><span /><span /></div>}
        <div ref={end} />
      </div>
      <form className="ask-input" onSubmit={submit}>
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Describe what you need..." maxLength={1000} aria-label="Message" autoFocus />
        <button className="btn btn-sm" disabled={busy || !text.trim()} aria-label="Send"><Send size={16} /></button>
      </form>
      <div className="ask-foot small muted">General information only, not medical advice. In an emergency call 000.</div>
    </aside>
  );
}
