import { FormEvent, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search as SearchIcon, MapPin, LocateFixed } from 'lucide-react';
import { api, qs } from '../api';
import { useApp } from '../store';
import { useDebounced } from './ui';

type Props = { initial?: { q?: string; location?: string; types?: string }; compact?: boolean };

export default function SearchBar({ initial = {}, compact }: Props) {
  const { meta } = useApp();
  const nav = useNavigate();
  const [q, setQ] = useState(initial.q || '');
  const [location, setLocation] = useState(initial.location || '');
  const [types, setTypes] = useState(initial.types || '');
  const [geo, setGeo] = useState<{ lat: number; lng: number } | null>(null);
  const [nameSugg, setNameSugg] = useState<any>(null);
  const [locSugg, setLocSugg] = useState<any[]>([]);
  const [focus, setFocus] = useState<'q' | 'loc' | null>(null);
  const dq = useDebounced(q);
  const dl = useDebounced(location);
  const box = useRef<HTMLFormElement>(null);

  useEffect(() => { setQ(initial.q || ''); setLocation(initial.location || ''); setTypes(initial.types || ''); }, [initial.q, initial.location, initial.types]);
  useEffect(() => {
    if (focus !== 'q' || dq.trim().length < 2) return setNameSugg(null);
    api.get(`/suggest${qs({ q: dq })}`).then(setNameSugg).catch(() => {});
  }, [dq, focus]);
  useEffect(() => {
    if (focus !== 'loc' || dl.trim().length < 2 || dl === 'Near me') return setLocSugg([]);
    api.get(`/locations${qs({ q: dl })}`).then((r) => setLocSugg(r.items)).catch(() => {});
  }, [dl, focus]);
  useEffect(() => {
    const h = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setFocus(null); };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, []);

  const go = (over: Record<string, any> = {}) => {
    setFocus(null);
    const params: any = { q, types, ...over };
    if (geo && location === 'Near me') { params.lat = geo.lat; params.lng = geo.lng; params.radius = 25; params.sort = 'distance'; }
    else params.location = over.location ?? location;
    nav(`/search${qs(params)}`);
  };
  const submit = (e: FormEvent) => { e.preventDefault(); go(); };
  const nearMe = () => {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition((pos) => {
      setGeo({ lat: pos.coords.latitude, lng: pos.coords.longitude });
      setLocation('Near me');
    });
  };

  return (
    <form ref={box} className={`searchbar ${compact ? 'compact' : ''}`} onSubmit={submit} role="search">
      <select value={types} onChange={(e) => setTypes(e.target.value)} aria-label="What are you looking for">
        <option value="">All listings</option>
        {meta && Object.entries(meta.types).map(([k, t]) => <option key={k} value={k}>{t.plural}</option>)}
        <option value="alt_centre,alt_practitioner">All alternative treatment</option>
      </select>
      <div className="sb-field">
        <SearchIcon size={18} />
        <input value={q} onChange={(e) => setQ(e.target.value)} onFocus={() => setFocus('q')} placeholder="Name, specialty, condition or procedure" aria-label="Search keyword" />
        {focus === 'q' && nameSugg && (nameSugg.specialties.length > 0 || nameSugg.profiles.length > 0) && (
          <ul className="suggest">
            {nameSugg.specialties.map((s: any) => <li key={`s${s.id}`}><button type="button" onClick={() => { setQ(s.name); go({ q: s.name }); }}><strong>{s.name}</strong> <span className="muted">specialty</span></button></li>)}
            {nameSugg.profiles.map((p: any) => <li key={`p${p.id}`}><button type="button" onClick={() => nav(`/p/${p.id}`)}>{p.name} <span className="muted">{meta?.types[p.type]?.label}{p.suburb ? `, ${p.suburb}` : ''}</span></button></li>)}
          </ul>
        )}
      </div>
      <div className="sb-field">
        <MapPin size={18} />
        <input value={location} onChange={(e) => { setLocation(e.target.value); setGeo(null); }} onFocus={() => setFocus('loc')} placeholder="Suburb, postcode or country" aria-label="Location" />
        <button type="button" className="icon-btn" title="Use my location" aria-label="Use my location" onClick={nearMe}><LocateFixed size={18} /></button>
        {focus === 'loc' && locSugg.length > 0 && (
          <ul className="suggest">
            {locSugg.map((l, i) => {
              const label = [l.suburb, l.state, l.postcode].filter(Boolean).join(' ');
              return <li key={i}><button type="button" onClick={() => { setLocation(label); go({ location: label }); }}>{label} <span className="muted">{l.n} listing{l.n > 1 ? 's' : ''}</span></button></li>;
            })}
          </ul>
        )}
      </div>
      <button className="btn" type="submit">Search</button>
    </form>
  );
}
