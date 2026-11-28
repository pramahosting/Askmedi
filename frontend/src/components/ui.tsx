import { ReactNode, useEffect, useState } from 'react';
import { Star, BadgeCheck, Crown } from 'lucide-react';

export function Stars({ value, size = 16, count }: { value: number; size?: number; count?: number }) {
  const v = Number(value) || 0;
  return (
    <span className="stars" aria-label={`${v.toFixed(1)} out of 5`}>
      {[1, 2, 3, 4, 5].map((i) => (
        <Star key={i} size={size} className={i <= Math.round(v) ? 'on' : 'off'} fill={i <= Math.round(v) ? 'currentColor' : 'none'} />
      ))}
      {count !== undefined && <span className="muted small">&nbsp;{v ? v.toFixed(1) : '-'} ({count})</span>}
    </span>
  );
}

export function StarInput({ value, onChange, label }: { value: number; onChange: (n: number) => void; label: string }) {
  const [hover, setHover] = useState(0);
  return (
    <div className="star-input" role="radiogroup" aria-label={label}>
      {[1, 2, 3, 4, 5].map((i) => (
        <button type="button" key={i} role="radio" aria-checked={value === i} aria-label={`${i} star${i > 1 ? 's' : ''}`}
          onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(0)} onClick={() => onChange(i)}>
          <Star size={22} className={i <= (hover || value) ? 'on' : 'off'} fill={i <= (hover || value) ? 'currentColor' : 'none'} />
        </button>
      ))}
    </div>
  );
}

export function Badges({ p }: { p: any }) {
  return (
    <>
      {p.is_verified && <span className="badge ok" title="Verified listing"><BadgeCheck size={13} /> Verified</span>}
      {p.plan === 'premium' && <span className="badge gold" title="Premium provider"><Crown size={13} /> Premium</span>}
      {p.is_sample && <span className="badge muted-badge" title="Sample data for evaluation">Sample</span>}
    </>
  );
}

export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head"><h3>{title}</h3><button className="icon-btn" onClick={onClose} aria-label="Close">×</button></div>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) { return <div className="empty">{children}</div>; }

export function Bars({ data, label }: { data: { day: string; n: number }[]; label: string }) {
  const days: { day: string; n: number }[] = [];
  const map = new Map(data.map((d) => [d.day, d.n]));
  for (let i = 29; i >= 0; i--) {
    const d = new Date(Date.now() - i * 86400000).toISOString().slice(0, 10);
    days.push({ day: d, n: map.get(d) || 0 });
  }
  const max = Math.max(1, ...days.map((d) => d.n));
  const total = days.reduce((a, d) => a + d.n, 0);
  return (
    <figure className="bars">
      <figcaption><strong>{total}</strong> {label} in the last 30 days</figcaption>
      <div className="bars-row">
        {days.map((d) => <div key={d.day} className="bar" style={{ height: `${(d.n / max) * 100}%` }} title={`${d.day}: ${d.n}`} />)}
      </div>
    </figure>
  );
}

export function useDebounced<T>(value: T, ms = 250) {
  const [v, setV] = useState(value);
  useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return v;
}

export const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
