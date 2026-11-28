import { FormEvent, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search as SearchIcon, MapPin, LocateFixed, Loader2, X } from 'lucide-react';
import { api, qs } from '../api';
import { useApp } from '../store';
import { useDebounced } from './ui';

export type Place = { locality: string; state: string; postcode: string; lat: number; lng: number };
type Initial = Partial<Record<'q' | 'location' | 'types' | 'country' | 'state' | 'place' | 'lat' | 'lng', string>>;
type Props = { initial?: Initial; compact?: boolean; autoDetect?: boolean };

const AU = 'Australia';
const PLACE_KEY = 'askmedi.place';
const ASKED_KEY = 'askmedi.geoAsked';

let placesCache: Promise<{ countries: string[]; states: [string, string][] }> | null = null;
const loadPlaces = () => (placesCache ||= api.get('/places/countries').catch(() => { placesCache = null; return { countries: [AU], states: [] }; }));

export const placeLabel = (p: Place) => `${p.locality} ${p.state} ${p.postcode}`;
const savedPlace = (): Place | null => { try { return JSON.parse(localStorage.getItem(PLACE_KEY) || 'null'); } catch { return null; } };

/** Ask the browser for the position and turn it into the nearest Australian suburb. */
export function detectPlace(): Promise<Place | null> {
  return new Promise((resolve) => {
    if (!navigator.geolocation) return resolve(null);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const r = await api.get(`/places/nearest${qs({ lat: pos.coords.latitude, lng: pos.coords.longitude })}`);
          if (r.place) localStorage.setItem(PLACE_KEY, JSON.stringify(r.place));
          resolve(r.place || null);
        } catch { resolve(null); }
      },
      () => resolve(null),
      { timeout: 10000, maximumAge: 600000 },
    );
  });
}

export default function SearchBar({ initial = {}, compact, autoDetect }: Props) {
  const { meta } = useApp();
  const nav = useNavigate();
  const fromUrl = !!(initial.location || initial.lat || initial.country || initial.state);
  const [q, setQ] = useState(initial.q || '');
  const [types, setTypes] = useState(initial.types || '');
  const [country, setCountry] = useState(fromUrl ? initial.country || '' : initial.types === 'tourism' ? '' : AU);
  const [state, setState] = useState(initial.state || '');
  const [location, setLocation] = useState(initial.place || initial.location || '');
  const [picked, setPicked] = useState<Place | null>(
    initial.lat && initial.lng ? { locality: initial.place || '', state: initial.state || '', postcode: '', lat: Number(initial.lat), lng: Number(initial.lng) } : null);
  const [places, setPlaces] = useState<{ countries: string[]; states: [string, string][] }>({ countries: [AU], states: [] });
  const [detecting, setDetecting] = useState(false);
  const [nameSugg, setNameSugg] = useState<any>(null);
  const [locSugg, setLocSugg] = useState<any[]>([]);
  const [focus, setFocus] = useState<'q' | 'loc' | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [stateList, setStateList] = useState<Place[]>([]);
  const locInput = useRef<HTMLInputElement>(null);
  const dq = useDebounced(q);
  const dl = useDebounced(location);
  const box = useRef<HTMLFormElement>(null);
  const isAU = country === AU;

  useEffect(() => { loadPlaces().then(setPlaces); }, []);

  const usePlace = (p: Place) => { setCountry(AU); setState(p.state || ''); setPicked(p); setLocation(placeLabel(p)); };

  // First visit: detect the visitor's suburb once; later visits reuse the remembered suburb.
  useEffect(() => {
    if (fromUrl || !autoDetect) return;
    const s = savedPlace();
    if (s) { usePlace(s); return; }
    if (localStorage.getItem(ASKED_KEY)) return;
    localStorage.setItem(ASKED_KEY, '1');
    setDetecting(true);
    detectPlace().then((p) => { if (p) usePlace(p); }).finally(() => setDetecting(false));
  }, []);

  useEffect(() => { setQ(initial.q || ''); setTypes(initial.types || ''); }, [initial.q, initial.types]);
  useEffect(() => {
    if (!fromUrl) return;
    setCountry(initial.country || '');
    setState(initial.state || '');
    setLocation(initial.place || initial.location || '');
    setPicked(initial.lat && initial.lng ? { locality: initial.place || '', state: initial.state || '', postcode: '', lat: Number(initial.lat), lng: Number(initial.lng) } : null);
  }, [initial.location, initial.country, initial.state, initial.place, initial.lat, initial.lng]);

  useEffect(() => {
    if (focus !== 'q' || dq.trim().length < 2) return setNameSugg(null);
    api.get(`/suggest${qs({ q: dq })}`).then(setNameSugg).catch(() => {});
  }, [dq, focus]);
  // With a state chosen, load all of its suburbs once so the list shows straight away and filters as you type.
  const listFor = useRef('');
  useEffect(() => {
    if (!isAU || !state) { listFor.current = ''; return setStateList([]); }
    if (focus !== 'loc' || listFor.current === state) return;
    listFor.current = state;
    setStateList([]);
    api.get(`/places/suburbs${qs({ state })}`).then((r) => { if (listFor.current === state) setStateList(r.items); }).catch(() => { listFor.current = ''; });
  }, [isAU, state, focus]);
  useEffect(() => {
    if (focus !== 'loc' || picked) return setLocSugg([]);
    const t = dl.trim().toLowerCase();
    if (isAU && state && stateList.length) {
      const starts = stateList.filter((p) => p.locality.toLowerCase().startsWith(t) || p.postcode.startsWith(t));
      const has = t ? stateList.filter((p) => !starts.includes(p) && p.locality.toLowerCase().includes(t)) : [];
      const exact = starts.filter((p) => p.locality.toLowerCase() === t);
      return setLocSugg([...exact, ...starts.filter((p) => !exact.includes(p)), ...has].slice(0, 200));
    }
    if (t.length < 2) return setLocSugg([]);
    const req = isAU ? api.get(`/places/suburbs${qs({ q: dl, state, limit: 12 })}`) : api.get(`/locations${qs({ q: dl })}`);
    req.then((r) => setLocSugg(r.items)).catch(() => {});
  }, [dl, focus, isAU, state, picked, stateList]);
  useEffect(() => {
    const h = (e: MouseEvent | TouchEvent) => { if (box.current && !box.current.contains(e.target as Node)) setFocus(null); };
    document.addEventListener('mousedown', h);
    document.addEventListener('touchstart', h);
    return () => { document.removeEventListener('mousedown', h); document.removeEventListener('touchstart', h); };
  }, []);

  const go = (over: { q?: string; place?: Place } = {}) => {
    setFocus(null);
    setExpanded(false);
    const p = over.place || picked;
    const params: Record<string, any> = { q: over.q ?? q, types };
    if (p) {
      Object.assign(params, { lat: p.lat, lng: p.lng, radius: 25, sort: 'distance', place: over.place ? placeLabel(p) : location, country: AU, state: p.state || state });
    } else {
      if (country) params.country = country;
      if (isAU && state) params.state = state;
      if (location.trim()) params.location = location.trim();
    }
    nav(`/search${qs(params)}`);
  };
  const submit = (e: FormEvent) => { e.preventDefault(); go(); };
  const nearMe = async () => {
    setDetecting(true);
    const p = await detectPlace();
    setDetecting(false);
    if (p) usePlace(p);
  };
  const clearLoc = () => { setLocation(''); setPicked(null); localStorage.removeItem(PLACE_KEY); };
  const states = places.states.length ? places.states : [];

  return (
    <form ref={box} className={`searchbar ${compact ? 'compact' : ''} ${compact && !expanded ? 'collapsed' : ''}`} onSubmit={submit} role="search">
      {compact && (
        <button type="button" className="sb-summary" onClick={() => setExpanded(true)} aria-label="Change search">
          <SearchIcon size={18} />
          <span>{[q || (types ? meta?.types[types]?.plural || 'Alternative treatment' : 'All listings'), location || (isAU && state) || country || 'Anywhere'].join(' · ')}</span>
          <span className="sb-edit">Change</span>
        </button>
      )}
      <div className="sb-row">
        <select className="sb-type" value={types} onChange={(e) => setTypes(e.target.value)} aria-label="What are you looking for">
          <option value="">All listings</option>
          {meta && Object.entries(meta.types).map(([k, t]) => <option key={k} value={k}>{t.plural}</option>)}
          <option value="alt_centre,alt_practitioner">All alternative treatment</option>
        </select>
        <div className="sb-field sb-q">
          <SearchIcon size={18} />
          <input value={q} onChange={(e) => setQ(e.target.value)} onFocus={() => setFocus('q')} placeholder="Name, specialty, condition or procedure" aria-label="Search keyword" enterKeyHint="search" />
          {focus === 'q' && nameSugg && (nameSugg.specialties.length > 0 || nameSugg.profiles.length > 0) && (
            <ul className="suggest">
              {nameSugg.specialties.map((s: any) => <li key={`s${s.id}`}><button type="button" onClick={() => { setQ(s.name); go({ q: s.name }); }}><strong>{s.name}</strong> <span className="muted">specialty</span></button></li>)}
              {nameSugg.profiles.map((p: any) => <li key={`p${p.id}`}><button type="button" onClick={() => nav(`/p/${p.id}`)}>{p.name} <span className="muted">{meta?.types[p.type]?.label}{p.suburb ? `, ${p.suburb}` : ''}</span></button></li>)}
            </ul>
          )}
        </div>
      </div>
      <div className="sb-row">
        <select className="sb-country" value={country} onChange={(e) => { setCountry(e.target.value); setPicked(null); setLocation(''); setState(''); }} aria-label="Country">
          <option value="">Any country</option>
          {places.countries.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        {isAU && (
          <select className="sb-state" value={state} onChange={(e) => { setState(e.target.value); setPicked(null); setLocation(''); if (e.target.value) { setFocus('loc'); locInput.current?.focus(); } }} aria-label="State or territory">
            <option value="">All states</option>
            {states.map(([code, name]) => <option key={code} value={code} title={name}>{code}</option>)}
          </select>
        )}
        <div className="sb-field sb-loc">
          <MapPin size={18} />
          <input
            ref={locInput}
            value={location}
            onChange={(e) => { setLocation(e.target.value); setPicked(null); }}
            onFocus={() => setFocus('loc')}
            onClick={() => setFocus('loc')}
            placeholder={detecting ? 'Finding your suburb…' : isAU ? (state ? `Pick or type a ${state} suburb` : 'Suburb or postcode') : country ? 'City or area' : 'City, suburb or country'}
            aria-label="Suburb or city"
            autoComplete="off"
          />
          {location && <button type="button" className="icon-btn" aria-label="Clear location" onClick={clearLoc}><X size={16} /></button>}
          <button type="button" className="icon-btn" title="Use my location" aria-label="Use my location" onClick={nearMe} disabled={detecting}>
            {detecting ? <Loader2 size={18} className="spin" /> : <LocateFixed size={18} />}
          </button>
          {focus === 'loc' && locSugg.length > 0 && (
            <ul className="suggest">
              {isAU
                ? locSugg.map((l: Place) => (
                  <li key={`${l.locality}${l.postcode}`}><button type="button" onClick={() => { usePlace(l); go({ place: l }); }}>
                    {l.locality} <span className="muted">{l.state} {l.postcode}</span></button></li>))
                : locSugg.map((l, i) => {
                  const label = [l.suburb, l.state, l.postcode].filter(Boolean).join(' ');
                  return <li key={i}><button type="button" onClick={() => { setLocation(label); setFocus(null); }}>{label} <span className="muted">{l.n} listing{l.n > 1 ? 's' : ''}</span></button></li>;
                })}
            </ul>
          )}
        </div>
        <button className="btn sb-go" type="submit"><SearchIcon size={18} className="only-mobile" /> Search</button>
      </div>
    </form>
  );
}
