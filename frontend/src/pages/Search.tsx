import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Map as MapIcon, List, SlidersHorizontal } from 'lucide-react';
import { api, qs } from '../api';
import { useApp } from '../store';
import SearchBar from '../components/SearchBar';
import ResultCard from '../components/ResultCard';
import MapView from '../components/MapView';
import { Empty } from '../components/ui';

export default function Search() {
  const { meta } = useApp();
  const [sp, setSp] = useSearchParams();
  const params = Object.fromEntries(sp.entries());
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');
  const [view, setView] = useState<'split' | 'list' | 'map'>('split');
  const [active, setActive] = useState<number | null>(null);
  const [showFilters, setShowFilters] = useState(false);

  useEffect(() => {
    setLoading(true); setErr('');
    api.get(`/search${qs({ ...params, page_size: 20 })}`).then(setData).catch((e) => setErr(e.message)).finally(() => setLoading(false));
    window.scrollTo(0, 0);
  }, [sp.toString()]);

  const set = (k: string, v: any) => {
    const n = new URLSearchParams(sp);
    if (v === '' || v === null || v === undefined || v === false) n.delete(k); else n.set(k, String(v));
    if (k !== 'page') n.delete('page');
    setSp(n);
  };
  const types = (params.types || '').split(',').filter(Boolean);
  const person = types.length === 0 || types.some((t) => meta?.types[t]?.person);
  const specs = useMemo(() => (meta?.specialties || []).filter((s) => !types.length || s.group_types.some((g) => types.includes(g))), [meta, params.types]);
  const pages = data ? Math.ceil(data.total / data.pageSize) : 0;
  const title = types.length === 1 ? meta?.types[types[0]]?.plural : types.length ? 'Alternative treatment' : 'All listings';

  return (
    <div className="search-page">
      <div className="search-top"><div className="wrap"><SearchBar compact initial={{ q: params.q, location: params.location, types: params.types }} /></div></div>
      <div className="wrap search-layout">
        <aside className={`filters ${showFilters ? 'open' : ''}`}>
          <h3>Refine</h3>
          <label className="field"><span>Specialty</span>
            <select value={params.specialty_id || ''} onChange={(e) => set('specialty_id', e.target.value)}>
              <option value="">Any</option>{specs.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </label>
          <label className="field"><span>Condition or procedure</span>
            <select value={params.condition_id || ''} onChange={(e) => set('condition_id', e.target.value)}>
              <option value="">Any</option>{(meta?.conditions || []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
          {person && (
            <label className="field"><span>Gender</span>
              <select value={params.gender || ''} onChange={(e) => set('gender', e.target.value)}>
                <option value="">Any</option>{(meta?.lookups.gender || []).map((g) => <option key={g.value}>{g.value}</option>)}
              </select>
            </label>
          )}
          <label className="field"><span>Minimum rating</span>
            <select value={params.min_rating || ''} onChange={(e) => set('min_rating', e.target.value)}>
              <option value="">Any</option><option value="3">3+ stars</option><option value="4">4+ stars</option><option value="4.5">4.5+ stars</option>
            </select>
          </label>
          {(params.location || params.lat) && (
            <label className="field"><span>Distance</span>
              <select value={params.radius || ''} onChange={(e) => set('radius', e.target.value)}>
                <option value="">Default (25 km)</option><option value="5">Within 5 km</option><option value="10">Within 10 km</option><option value="50">Within 50 km</option><option value="200">Within 200 km</option>
              </select>
            </label>
          )}
          {person && <label className="check"><input type="checkbox" checked={params.accepting === 'true'} onChange={(e) => set('accepting', e.target.checked && 'true')} /> Accepting new patients</label>}
          <label className="check"><input type="checkbox" checked={params.telehealth === 'true'} onChange={(e) => set('telehealth', e.target.checked && 'true')} /> Telehealth</label>
          <label className="check"><input type="checkbox" checked={params.verified === 'true'} onChange={(e) => set('verified', e.target.checked && 'true')} /> Verified only</label>
          {types.includes('tourism') && (
            <label className="field"><span>Country</span><input value={params.country || ''} onChange={(e) => set('country', e.target.value)} placeholder="e.g. Thailand" /></label>
          )}
          <button className="link-btn" onClick={() => setSp(new URLSearchParams(Object.entries({ q: params.q || '', types: params.types || '', location: params.location || '' }).filter(([, v]) => v)))}>Clear filters</button>
        </aside>

        <section className="results">
          <div className="results-head">
            <div>
              <h1>{title}</h1>
              <div className="muted">
                {loading ? 'Searching...' : data ? `${data.total} result${data.total === 1 ? '' : 's'}` : ''}
                {params.q && <> for <strong>{params.q}</strong></>}
                {data?.center?.label && <> near <strong>{data.center.label}</strong></>}
              </div>
            </div>
            <div className="results-tools">
              <button className="btn btn-sm btn-outline filter-toggle" onClick={() => setShowFilters(!showFilters)}><SlidersHorizontal size={15} /> Filters</button>
              <select value={params.sort || 'relevance'} onChange={(e) => set('sort', e.target.value)} aria-label="Sort">
                <option value="relevance">Best match</option><option value="rating">Highest rated</option><option value="reviews">Most reviewed</option>
                {(params.location || params.lat) && <option value="distance">Nearest</option>}<option value="name">Name A-Z</option>
              </select>
              <div className="seg">
                <button className={view !== 'map' ? 'on' : ''} onClick={() => setView(view === 'list' ? 'split' : 'list')} aria-label="List"><List size={16} /></button>
                <button className={view !== 'list' ? 'on' : ''} onClick={() => setView(view === 'map' ? 'split' : 'map')} aria-label="Map"><MapIcon size={16} /></button>
              </div>
            </div>
          </div>
          {err && <div className="alert err">{err}</div>}
          <div className={`results-body view-${view}`}>
            {view !== 'map' && (
              <div className="result-list">
                {data?.items.map((p: any) => <ResultCard key={p.id} p={p} active={active === p.id} onHover={setActive} />)}
                {data && data.items.length === 0 && (
                  <Empty>
                    <h3>No listings found</h3>
                    <p>Try a different spelling, a nearby suburb, a wider distance, or fewer filters.</p>
                  </Empty>
                )}
                {pages > 1 && (
                  <div className="pager">
                    <button className="btn btn-sm btn-outline" disabled={data.page <= 1} onClick={() => set('page', data.page - 1)}>Previous</button>
                    <span>Page {data.page} of {pages}</span>
                    <button className="btn btn-sm btn-outline" disabled={data.page >= pages} onClick={() => set('page', data.page + 1)}>Next</button>
                  </div>
                )}
              </div>
            )}
            {view !== 'list' && data && (
              <div className="result-map"><MapView items={data.items} center={data.center} height={view === 'map' ? 640 : 560} activeId={active} onSelect={setActive} /></div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
