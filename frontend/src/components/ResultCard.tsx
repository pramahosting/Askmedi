import { Link } from 'react-router-dom';
import { MapPin, Phone, Video, UserPlus, ExternalLink } from 'lucide-react';
import { useApp } from '../store';
import { Stars, Badges } from './ui';

export function Avatar({ p, size = 64 }: { p: any; size?: number }) {
  const initials = (p.name || '?').replace(/^(Dr\.?|Prof\.?)\s+/i, '').split(/\s+/).slice(0, 2).map((w: string) => w[0]).join('').toUpperCase();
  return p.photo_url
    ? <img className="avatar" src={p.photo_url} alt="" style={{ width: size, height: size }} loading="lazy" />
    : <div className={`avatar ph t-${p.type}`} style={{ width: size, height: size, fontSize: size / 2.8 }} aria-hidden>{initials}</div>;
}

export default function ResultCard({ p, active, onHover }: { p: any; active?: boolean; onHover?: (id: number | null) => void }) {
  const { meta } = useApp();
  return (
    <article className={`result ${active ? 'active' : ''} ${p.plan === 'premium' ? 'premium' : ''}`} onMouseEnter={() => onHover?.(p.id)} onMouseLeave={() => onHover?.(null)}>
      <Avatar p={p} />
      <div className="result-main">
        <div className="result-top">
          <Link to={`/p/${p.id}`} className="result-name">{p.name}</Link>
          <Badges p={p} />
        </div>
        <div className="muted">{[p.specialty || p.primary_practice, meta?.types[p.type]?.label].filter(Boolean).join(' · ')}</div>
        <Stars value={p.rating_avg} count={p.rating_count} />
        {p.address && <div className="result-addr"><MapPin size={14} /> <span>{p.address}</span></div>}
        <div className="result-meta">
          {p.distance != null && <strong>{p.distance} km away</strong>}
          {p.phone && <a href={`tel:${p.phone}`}><Phone size={14} /> {p.phone}</a>}
          {p.telehealth && <span className="chip"><Video size={13} /> Telehealth</span>}
          {p.accepting_new_patients && <span className="chip"><UserPlus size={13} /> New patients</span>}
        </div>
        <div className="result-cta">
          <Link to={`/p/${p.id}`} className="btn btn-sm btn-outline">View profile</Link>
          {p.call_for_action_url && (p.plan === 'standard' || p.plan === 'premium') && (
            <a href={p.call_for_action_url} target="_blank" rel="noopener noreferrer" className="btn btn-sm">{p.call_for_action_title || 'Book now'} <ExternalLink size={13} /></a>
          )}
        </div>
      </div>
    </article>
  );
}
