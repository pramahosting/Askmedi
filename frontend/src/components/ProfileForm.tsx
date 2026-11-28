// Edit form shared by admins (all fields), owners (their listing) and members suggesting a listing.
import { FormEvent, useMemo, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { useApp, Field } from '../store';
import { api } from '../api';
import { DAYS } from './ui';

type Props = {
  type: string;
  initial?: any;
  mode: 'admin' | 'owner' | 'suggest';
  onSubmit: (data: any) => Promise<void>;
  submitLabel?: string;
};

const PERSON_CORE = [['first_name', 'First name'], ['middle_name', 'Middle name'], ['last_name', 'Last name']];

export function FieldInput({ f, value, onChange }: { f: Field; value: any; onChange: (v: any) => void }) {
  const { meta } = useApp();
  const opts = f.group ? meta?.lookups[f.group] || [] : [];
  switch (f.kind) {
    case 'textarea': return <textarea rows={3} value={value || ''} onChange={(e) => onChange(e.target.value)} />;
    case 'number': return <input type="number" value={value ?? ''} onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))} />;
    case 'bool': return <label className="check"><input type="checkbox" checked={!!value} onChange={(e) => onChange(e.target.checked)} /> Yes</label>;
    case 'list': return <input value={Array.isArray(value) ? value.join(', ') : value || ''} onChange={(e) => onChange(e.target.value)} placeholder="Separate with commas" />;
    case 'lookup': return (
      <select value={value || ''} onChange={(e) => onChange(e.target.value)}>
        <option value="">-</option>
        {opts.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        {value && !opts.find((o) => o.value === value) && <option value={value}>{value}</option>}
      </select>
    );
    case 'multi': {
      const arr: string[] = Array.isArray(value) ? value : value ? String(value).split(',').map((s) => s.trim()) : [];
      return (
        <div className="multi">
          {opts.map((o) => (
            <label key={o.value} className="check"><input type="checkbox" checked={arr.includes(o.value)}
              onChange={(e) => onChange(e.target.checked ? [...arr, o.value] : arr.filter((x) => x !== o.value))} /> {o.label}</label>
          ))}
        </div>
      );
    }
    case 'table': {
      const rows: any[] = Array.isArray(value) ? value : [];
      const cols = f.columns || [];
      const set = (i: number, k: string, v: string) => onChange(rows.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
      return (
        <div className="table-input">
          <table>
            <thead><tr>{cols.map(([k, l]) => <th key={k}>{l}</th>)}<th /></tr></thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i}>
                  {cols.map(([k]) => <td key={k}><input value={r[k] || ''} onChange={(e) => set(i, k, e.target.value)} /></td>)}
                  <td><button type="button" className="link-btn" onClick={() => onChange(rows.filter((_, j) => j !== i))}>Remove</button></td>
                </tr>
              ))}
            </tbody>
          </table>
          <button type="button" className="btn btn-sm btn-outline" onClick={() => onChange([...rows, {}])}>Add row</button>
        </div>
      );
    }
    default: return <input value={value || ''} onChange={(e) => onChange(e.target.value)} />;
  }
}

function CheckList({ options, value, onChange }: { options: { id: number; label: string }[]; value: number[]; onChange: (v: number[]) => void }) {
  const [q, setQ] = useState('');
  const shown = options.filter((o) => !q || o.label.toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="checklist">
      <input placeholder="Filter..." value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="checklist-box">
        {shown.map((o) => (
          <label key={o.id} className="check"><input type="checkbox" checked={value.includes(o.id)} onChange={(e) => onChange(e.target.checked ? [...value, o.id] : value.filter((x) => x !== o.id))} /> {o.label}</label>
        ))}
      </div>
      {value.length > 0 && <small className="muted">{value.length} selected</small>}
    </div>
  );
}

export default function ProfileForm({ type, initial = {}, mode, onSubmit, submitLabel = 'Save' }: Props) {
  const { meta, toast } = useApp();
  const t = meta!.types[type];
  const [v, setV] = useState<any>(() => ({
    ...initial,
    details: { ...(initial.details || {}) },
    other_specialty_ids: (initial.other_specialties || []).map((s: any) => s.id),
    condition_ids: (initial.conditions || []).map((c: any) => c.id),
    hours: DAYS.map((_, d) => {
      const h = (initial.hours || []).find((x: any) => x.weekday === d);
      return { weekday: d, start_time: h?.start_time || '', end_time: h?.end_time || '', is_holiday: !!h?.is_holiday };
    }),
  }));
  const [busy, setBusy] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const specs = useMemo(() => meta!.specialties.filter((s) => s.group_types.includes(type)), [meta, type]);
  const set = (k: string, val: any) => setV((x: any) => ({ ...x, [k]: val }));
  const setD = (k: string, val: any) => setV((x: any) => ({ ...x, details: { ...x.details, [k]: val } }));
  const paid = mode === 'admin' || ['standard', 'premium'].includes(initial.plan);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const data = { ...v, hours: v.hours.filter((h: any) => h.is_holiday || (h.start_time && h.end_time)) };
      delete data.images; delete data.linked; delete data.other_specialties; delete data.conditions;
      await onSubmit(data);
    } catch (err: any) { toast(err.message, 'err'); } finally { setBusy(false); }
  };
  const aiBio = async () => {
    setAiBusy(true);
    try { const r = await api.post(`/my/listings/${initial.id}/ai-bio`, {}); set('biography', r.text); toast('Draft written. Check it before saving.'); }
    catch (err: any) { toast(err.message, 'err'); } finally { setAiBusy(false); }
  };
  const text = (k: string, label: string, props: any = {}) => (
    <label className="field" key={k}><span>{label}</span><input value={v[k] ?? ''} onChange={(e) => set(k, e.target.value)} {...props} /></label>
  );

  return (
    <form className="profile-form" onSubmit={submit}>
      <fieldset>
        <legend>{t.person ? 'Practitioner' : 'Organisation'}</legend>
        <div className="grid2">
          {text('name', t.person ? 'Display name (e.g. Dr Jane Smith)' : 'Organisation name', { required: mode !== 'owner' })}
          {t.person ? PERSON_CORE.map(([k, l]) => text(k, l)) : [text('trading_name', 'Trading name'), text('abn', 'ACN / ABN')]}
          {t.person && (
            <label className="field"><span>Gender</span>
              <select value={v.gender || ''} onChange={(e) => set('gender', e.target.value)}>
                <option value="">-</option>{(meta!.lookups.gender || []).map((g) => <option key={g.value}>{g.value}</option>)}
              </select>
            </label>
          )}
          <label className="field"><span>Main specialty</span>
            <select value={v.specialty_id || ''} onChange={(e) => set('specialty_id', e.target.value ? Number(e.target.value) : '')}>
              <option value="">-</option>{specs.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </label>
          {text('primary_practice', t.person ? 'Primary practice' : 'Primary practice / category')}
        </div>
        <div className="grid2">
          <div className="field"><span>Other specialties</span>
            <CheckList options={specs.map((x) => ({ id: x.id, label: x.name }))} value={v.other_specialty_ids} onChange={(x) => set('other_specialty_ids', x)} />
          </div>
          <div className="field"><span>Procedures and conditions treated</span>
            <CheckList options={meta!.conditions.map((c) => ({ id: c.id, label: `${c.name} (${c.kind === 'P' ? 'procedure' : 'condition'})` }))} value={v.condition_ids} onChange={(x) => set('condition_ids', x)} />
          </div>
        </div>
        <label className="field"><span>Short summary</span><textarea rows={2} value={v.summary || ''} onChange={(e) => set('summary', e.target.value)} /></label>
        <label className="field"><span>Biography / about {mode !== 'suggest' && initial.id && meta!.ai.available && <button type="button" className="link-btn" onClick={aiBio} disabled={aiBusy}><Sparkles size={14} /> {aiBusy ? 'Writing...' : 'Draft with AI'}</button>}</span>
          <textarea rows={5} value={v.biography || ''} onChange={(e) => set('biography', e.target.value)} />
        </label>
        <div className="grid2">
          {t.person && <label className="check"><input type="checkbox" checked={!!v.accepting_new_patients} onChange={(e) => set('accepting_new_patients', e.target.checked)} /> Accepting new patients</label>}
          <label className="check"><input type="checkbox" checked={!!v.telehealth} onChange={(e) => set('telehealth', e.target.checked)} /> Offers telehealth</label>
        </div>
      </fieldset>

      <fieldset>
        <legend>Contact</legend>
        <div className="grid2">
          {text('phone', 'Phone')}{text('phone2', 'Second phone')}
          {text('email', 'Email', { type: 'email' })}{text('email2', 'Second email', { type: 'email' })}
          {text('website', 'Website')}{text('facebook', 'Facebook')}{text('twitter', 'X / Twitter')}
        </div>
      </fieldset>

      <fieldset>
        <legend>Location</legend>
        <div className="grid3">
          {text('building', 'Building')}{text('level_number', 'Level')}{text('unit_number', 'Shop / suite / unit')}
          {text('street_number', 'Street number')}{text('street', 'Street')}{text('suburb', 'Suburb / city')}
          {text('state', 'State')}{text('postcode', 'Postcode')}{text('country', 'Country')}
          {text('lat', 'Latitude', { type: 'number', step: 'any' })}{text('lng', 'Longitude', { type: 'number', step: 'any' })}
        </div>
        <p className="small muted">Latitude and longitude place the listing on the map. You can copy them from Google Maps (right-click the location).</p>
      </fieldset>

      <fieldset>
        <legend>Working hours</legend>
        <div className="hours-edit">
          {v.hours.map((h: any, i: number) => (
            <div key={i} className="hours-row">
              <span>{DAYS[h.weekday]}</span>
              <input type="time" value={h.start_time} disabled={h.is_holiday} onChange={(e) => set('hours', v.hours.map((x: any, j: number) => (j === i ? { ...x, start_time: e.target.value } : x)))} />
              <input type="time" value={h.end_time} disabled={h.is_holiday} onChange={(e) => set('hours', v.hours.map((x: any, j: number) => (j === i ? { ...x, end_time: e.target.value } : x)))} />
              <label className="check"><input type="checkbox" checked={h.is_holiday} onChange={(e) => set('hours', v.hours.map((x: any, j: number) => (j === i ? { ...x, is_holiday: e.target.checked } : x)))} /> Closed</label>
            </div>
          ))}
        </div>
      </fieldset>

      <fieldset>
        <legend>{t.label} details</legend>
        <div className="grid2">
          {t.fields.map((f) => (
            <label key={f.key} className={`field ${['textarea', 'table', 'multi'].includes(f.kind) ? 'span2' : ''}`}>
              <span>{f.label}{f.private && <em className="muted small"> (not shown publicly)</em>}</span>
              <FieldInput f={f} value={v.details[f.key]} onChange={(val) => setD(f.key, val)} />
            </label>
          ))}
        </div>
      </fieldset>

      {mode !== 'suggest' && (
        <fieldset>
          <legend>Call to action {!paid && <span className="badge">Standard and Premium</span>}</legend>
          <div className="grid2">
            {text('call_for_action_title', 'Button text (e.g. Book now)', { disabled: !paid })}
            {text('call_for_action_url', 'Button link', { disabled: !paid })}
          </div>
        </fieldset>
      )}

      {mode === 'admin' && (
        <fieldset>
          <legend>Administration</legend>
          <div className="grid3">
            <label className="check"><input type="checkbox" checked={v.is_pub !== false} onChange={(e) => set('is_pub', e.target.checked)} /> Published</label>
            <label className="check"><input type="checkbox" checked={!!v.is_hld} onChange={(e) => set('is_hld', e.target.checked)} /> On hold</label>
            <label className="check"><input type="checkbox" checked={!!v.is_verified} onChange={(e) => set('is_verified', e.target.checked)} /> Verified</label>
            <label className="field"><span>Plan</span>
              <select value={v.plan || ''} onChange={(e) => set('plan', e.target.value)}>
                <option value="">None</option><option value="basic">Basic</option><option value="standard">Standard</option><option value="premium">Premium</option>
              </select>
            </label>
            <label className="field"><span>Search priority</span><input type="number" value={v.priority ?? 0} onChange={(e) => set('priority', e.target.value)} /></label>
            <label className="field"><span>Plan expires</span><input type="date" value={v.claim_expires_at ? String(v.claim_expires_at).slice(0, 10) : ''} onChange={(e) => set('claim_expires_at', e.target.value)} /></label>
            {text('photo_url', 'Photo URL')}
          </div>
        </fieldset>
      )}

      <div className="form-actions"><button className="btn" disabled={busy}>{busy ? 'Saving...' : submitLabel}</button></div>
    </form>
  );
}
