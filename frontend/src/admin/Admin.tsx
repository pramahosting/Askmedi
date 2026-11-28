// Admin Console: dashboard, listings, reviews, claims/payments, masters, CSV import/export,
// users, messages, images, settings (Groq, SMTP, PayPal, plans) and audit log.
import { FormEvent, useEffect, useState } from 'react';
import { NavLink, Route, Routes, Link, useNavigate, useParams } from 'react-router-dom';
import { api, qs, API } from '../api';
import { useApp, fmtDate, money } from '../store';
import { Bars, Stars, Empty, Modal } from '../components/ui';
import ProfileForm from '../components/ProfileForm';

const TABS: [string, string][] = [
  ['', 'Dashboard'], ['listings', 'Listings'], ['reviews', 'Reviews'], ['claims', 'Claims & payments'], ['masters', 'Specialties & lists'],
  ['import', 'Import / export'], ['users', 'Users'], ['messages', 'Messages'], ['images', 'Images'], ['settings', 'Settings'], ['audit', 'Audit log'],
];

export default function Admin() {
  return (
    <div className="admin">
      <aside className="admin-nav">
        <h3>Admin Console</h3>
        {TABS.map(([k, l]) => <NavLink key={k} end={k === ''} to={`/admin/${k}`}>{l}</NavLink>)}
      </aside>
      <section className="admin-main">
        <Routes>
          <Route index element={<Dashboard />} />
          <Route path="listings" element={<Listings />} />
          <Route path="listings/new/:type" element={<EditListing />} />
          <Route path="listings/:id" element={<EditListing />} />
          <Route path="reviews" element={<Reviews />} />
          <Route path="claims" element={<Claims />} />
          <Route path="masters" element={<Masters />} />
          <Route path="import" element={<ImportExport />} />
          <Route path="users" element={<Users />} />
          <Route path="messages" element={<Messages />} />
          <Route path="images" element={<Images />} />
          <Route path="settings" element={<Settings />} />
          <Route path="audit" element={<Audit />} />
        </Routes>
      </section>
    </div>
  );
}

function Dashboard() {
  const { meta } = useApp();
  const [d, setD] = useState<any>(null);
  useEffect(() => { api.get('/admin/dashboard').then(setD); }, []);
  if (!d || !meta) return <p>Loading...</p>;
  return (
    <>
      <h1>Dashboard</h1>
      <div className="tiles">
        <div className="tile"><span>Users</span><strong>{d.users.total}</strong><small>{d.users.new30} new in 30 days · {d.users.owners} owners</small></div>
        <div className="tile"><span>Reviews</span><strong>{d.ratings.total}</strong><small>{d.ratings.held} awaiting approval</small></div>
        <div className="tile"><span>Revenue</span><strong>{money(meta, d.revenue.total)}</strong><small>{money(meta, d.revenue.last30)} in 30 days</small></div>
        <Link to="/admin/claims" className="tile"><span>Pending claims</span><strong>{d.pendingClaims}</strong><small>needs review</small></Link>
        <Link to="/admin/listings?status=unpublished" className="tile"><span>Suggested listings</span><strong>{d.pendingListings}</strong><small>awaiting approval</small></Link>
        <Link to="/admin/messages" className="tile"><span>Messages</span><strong>{d.newContact}</strong><small>{d.newQuotes} new quote requests</small></Link>
      </div>
      <div className="grid2 gap">
        <section className="card"><Bars data={d.visits} label="profile views" /></section>
        <section className="card"><Bars data={d.ratingDays} label="new reviews" /></section>
      </div>
      <div className="grid2 gap">
        <section className="card">
          <h3>Listings by type</h3>
          <table className="data"><thead><tr><th>Type</th><th>Active</th><th>Claimed</th><th>On hold</th><th>Unpublished</th><th>Deleted</th></tr></thead>
            <tbody>{d.byType.map((r: any) => <tr key={r.type}><td><Link to={`/admin/listings?types=${r.type}`}>{meta.types[r.type]?.plural}</Link></td><td>{r.active}</td><td>{r.claimed}</td><td>{r.held}</td><td>{r.unpublished}</td><td>{r.deleted}</td></tr>)}</tbody></table>
        </section>
        <section className="card">
          <h3>Most viewed (30 days)</h3>
          {d.topVisited.length ? <ol>{d.topVisited.map((p: any) => <li key={p.id}><Link to={`/admin/listings/${p.id}`}>{p.name}</Link> <span className="muted small">{p.n} views</span></li>)}</ol> : <Empty>No views yet.</Empty>}
        </section>
      </div>
    </>
  );
}

function Listings() {
  const { meta, toast } = useApp();
  const nav = useNavigate();
  const init = Object.fromEntries(new URLSearchParams(location.search).entries());
  const [f, setF] = useState<any>({ q: '', types: '', status: '', sample: '', ...init });
  const [d, setD] = useState<any>(null);
  const [sel, setSel] = useState<number[]>([]);
  const [page, setPage] = useState(1);
  const load = () => api.get(`/admin/profiles${qs({ ...f, page, page_size: 50 })}`).then((r) => { setD(r); setSel([]); });
  useEffect(() => { load(); }, [f.types, f.status, f.sample, page]);
  const act = async (action: string) => {
    if (!sel.length) return;
    if (action === 'purge' && !confirm(`Permanently delete ${sel.length} listing(s)? This cannot be undone.`)) return;
    let reason;
    if (action === 'delete') reason = prompt('Reason for deleting (optional)') || undefined;
    try { const r = await api.post('/admin/profiles/bulk', { ids: sel, action, reason }); toast(`${r.affected} updated.`); load(); } catch (e: any) { toast(e.message, 'err'); }
  };
  const toggle = (id: number) => setSel(sel.includes(id) ? sel.filter((x) => x !== id) : [...sel, id]);
  return (
    <>
      <div className="row-between"><h1>Listings</h1>
        <select onChange={(e) => e.target.value && nav(`/admin/listings/new/${e.target.value}`)} value=""><option value="">+ New listing...</option>{meta && Object.entries(meta.types).map(([k, t]) => <option key={k} value={k}>{t.label}</option>)}</select>
      </div>
      <form className="toolbar" onSubmit={(e) => { e.preventDefault(); setPage(1); load(); }}>
        <input placeholder="Search name, specialty, suburb..." value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} />
        <select value={f.types} onChange={(e) => setF({ ...f, types: e.target.value })}><option value="">All types</option>{meta && Object.entries(meta.types).map(([k, t]) => <option key={k} value={k}>{t.plural}</option>)}</select>
        <select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}><option value="">Not deleted</option><option value="held">On hold</option><option value="unpublished">Unpublished / suggested</option><option value="deleted">Deleted</option><option value="all">Everything</option></select>
        <select value={f.sample} onChange={(e) => setF({ ...f, sample: e.target.value })}><option value="">Incl. sample data</option><option value="false">Real listings only</option></select>
        <button className="btn btn-sm">Search</button>
      </form>
      <div className="bulk">
        <span>{sel.length} selected</span>
        {['publish', 'unpublish', 'hold', 'unhold', 'verify', 'unverify', 'release', 'delete', 'undelete', 'purge'].map((a) => (
          <button key={a} className={`btn btn-sm ${a === 'purge' ? 'btn-danger' : 'btn-outline'}`} disabled={!sel.length} onClick={() => act(a)}>{a === 'purge' ? 'Delete permanently' : a === 'release' ? 'Release claim' : a[0].toUpperCase() + a.slice(1)}</button>
        ))}
      </div>
      {d && (
        <>
          <div className="table-scroll"><table className="data">
            <thead><tr><th><input type="checkbox" checked={sel.length === d.items.length && d.items.length > 0} onChange={(e) => setSel(e.target.checked ? d.items.map((i: any) => i.id) : [])} /></th><th>Name</th><th>Type</th><th>Location</th><th>Rating</th><th>Plan</th><th>Status</th><th>Updated</th></tr></thead>
            <tbody>{d.items.map((p: any) => (
              <tr key={p.id} className={p.is_del ? 'deleted' : ''}>
                <td><input type="checkbox" checked={sel.includes(p.id)} onChange={() => toggle(p.id)} /></td>
                <td><Link to={`/admin/listings/${p.id}`}>{p.name}</Link>{p.is_sample && <span className="badge muted-badge">sample</span>}<div className="small muted">{p.specialty}</div></td>
                <td>{meta?.types[p.type]?.label}</td>
                <td>{[p.suburb, p.state, p.country !== 'Australia' && p.country].filter(Boolean).join(', ')}</td>
                <td><Stars value={p.rating_avg} count={p.rating_count} size={12} /></td>
                <td>{p.plan || '-'}{p.is_claimed && ' (claimed)'}</td>
                <td>{p.is_del ? 'deleted' : !p.is_pub ? 'unpublished' : p.is_hld ? 'on hold' : 'live'}{p.is_verified && ' · verified'}</td>
                <td className="small">{fmtDate(p.updated_at)}</td>
              </tr>
            ))}</tbody>
          </table></div>
          <div className="pager"><button className="btn btn-sm btn-outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button><span>{d.total} listings · page {page} of {Math.max(1, Math.ceil(d.total / 50))}</span><button className="btn btn-sm btn-outline" disabled={page * 50 >= d.total} onClick={() => setPage(page + 1)}>Next</button></div>
        </>
      )}
    </>
  );
}

function EditListing() {
  const { id, type } = useParams();
  const { meta, toast } = useApp();
  const nav = useNavigate();
  const [p, setP] = useState<any>(id ? null : { type, is_pub: true });
  const [report, setReport] = useState<any>(null);
  const [linkQ, setLinkQ] = useState('');
  const [linkRes, setLinkRes] = useState<any[]>([]);
  const load = () => id && api.get(`/admin/profiles/${id}`).then(setP);
  useEffect(() => { load(); if (id) api.get(`/admin/profiles/${id}/report`).then(setReport); }, [id]);
  if (!p || !meta) return <p>Loading...</p>;
  const save = async (data: any) => {
    if (id) { await api.put(`/admin/profiles/${id}`, data); toast('Saved.'); load(); }
    else { const r = await api.post('/admin/profiles', { ...data, type }); toast('Created.'); nav(`/admin/listings/${r.id}`); }
  };
  const findLinks = async (e: FormEvent) => { e.preventDefault(); setLinkRes((await api.get(`/admin/profiles${qs({ q: linkQ, page_size: 10 })}`)).items.filter((x: any) => x.id !== p.id)); };
  const setLinks = async (ids: number[]) => { await api.put(`/admin/profiles/${id}`, { linked_profile_ids: ids }); load(); };
  return (
    <>
      <div className="row-between">
        <h1>{id ? p.name : `New ${meta.types[type!].label.toLowerCase()}`}</h1>
        {id && <div className="inline"><Link className="btn btn-outline btn-sm" to={`/p/${id}`}>Public page</Link><Link className="btn btn-outline btn-sm" to={`/admin/reviews?profile_id=${id}`}>Reviews</Link></div>}
      </div>
      {id && p.owner && <p className="muted">Claimed by {p.owner.name} ({p.owner.email}){p.claim_expires_at && `, until ${fmtDate(p.claim_expires_at)}`}</p>}
      {report && report.profile.rating_count > 0 && (
        <section className="card">
          <h3>Rating report</h3>
          <div className="cat-scores">{report.categories.map(([k, l]: any) => { const v = report.profile.rating_scores?.[k]; return <div className="cat" key={k}><span>{l}</span><div className="meter"><div style={{ width: `${((v || 0) / 5) * 100}%` }} /></div><strong>{v ?? '-'}</strong></div>; })}</div>
          <p className="small muted">Star distribution: {report.distribution.map((x: any) => `${x.stars}★ ${x.n}`).join(' · ')}</p>
          <Bars data={report.visits} label="profile views" />
        </section>
      )}
      {id && (
        <section className="card">
          <h3>Linked listings (doctors at facilities, partner hospitals)</h3>
          <ul>{p.linked.map((l: any) => <li key={l.id}>{l.name} <span className="muted small">{meta.types[l.type]?.label}</span> <button className="link-btn" onClick={() => setLinks(p.linked.filter((x: any) => x.id !== l.id).map((x: any) => x.id))}>Remove</button></li>)}</ul>
          <form className="inline" onSubmit={findLinks}><input placeholder="Find a listing to link" value={linkQ} onChange={(e) => setLinkQ(e.target.value)} /><button className="btn btn-sm btn-outline">Find</button></form>
          <ul>{linkRes.map((r) => <li key={r.id}>{r.name} <span className="muted small">{meta.types[r.type]?.label}, {r.suburb}</span> <button className="link-btn" onClick={() => { setLinks([...p.linked.map((x: any) => x.id), r.id]); setLinkRes([]); }}>Link</button></li>)}</ul>
        </section>
      )}
      <ProfileForm key={p.updated_at || 'new'} type={p.type} initial={p} mode="admin" onSubmit={save} submitLabel={id ? 'Save' : 'Create listing'} />
    </>
  );
}

function Reviews() {
  const { meta, toast } = useApp();
  const pid = new URLSearchParams(location.search).get('profile_id') || '';
  const [f, setF] = useState({ status: '', q: '', type: '' });
  const [items, setItems] = useState<any[]>([]);
  const [mail, setMail] = useState<any>(null);
  const load = () => api.get(`/admin/ratings${qs({ ...f, profile_id: pid })}`).then((r) => setItems(r.items));
  useEffect(() => { load(); }, [f.status, f.type, pid]);
  const act = async (id: number, a: string) => { await api.post(`/admin/ratings/${id}/${a}`); toast('Done.'); load(); };
  const send = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api.post(`/my/ratings/${mail.rating.id}/replies`, { message: mail.message, subject: mail.subject, is_public: mail.isPublic, email: true });
      toast('Reply sent.'); setMail(null); load();
    } catch (err: any) { toast(err.message, 'err'); }
  };
  return (
    <>
      <h1>Reviews {pid && <small className="muted">for one listing</small>}</h1>
      <form className="toolbar" onSubmit={(e) => { e.preventDefault(); load(); }}>
        <input placeholder="Search text, listing, reviewer email" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} />
        <select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}><option value="">All types</option>{meta && Object.entries(meta.types).map(([k, t]) => <option key={k} value={k}>{t.plural}</option>)}</select>
        <select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}><option value="">Visible</option><option value="held">Awaiting approval / on hold</option><option value="deleted">Deleted</option></select>
        <button className="btn btn-sm">Search</button>
      </form>
      {items.length === 0 && <Empty>No reviews match.</Empty>}
      <div className="reviews">{items.map((r) => (
        <article key={r.id} className="review">
          <div className="row-between"><div><Stars value={r.overall} /> <Link to={`/admin/listings/${r.profile_id}`}><strong>{r.profile_name}</strong></Link> <span className="muted small">by {r.author} ({r.author_email})</span></div><span className="small muted">{fmtDate(r.created_at)}</span></div>
          {r.comment && <p>{r.comment}</p>}
          <div className="small muted">{Object.entries(r.scores).map(([k, v]) => `${k}: ${v}`).join(' · ')} · {r.likes} helpful · {r.replies} replies</div>
          <div className="inline mt">
            {r.is_hld ? <button className="btn btn-sm" onClick={() => act(r.id, 'approve')}>Approve</button> : <button className="btn btn-sm btn-outline" onClick={() => act(r.id, 'hold')}>Hold</button>}
            {r.is_del ? <button className="btn btn-sm btn-outline" onClick={() => act(r.id, 'undelete')}>Restore</button> : <button className="btn btn-sm btn-outline" onClick={() => act(r.id, 'delete')}>Delete</button>}
            <button className="btn btn-sm btn-outline" onClick={() => setMail({ rating: r, subject: `About your review of ${r.profile_name}`, message: '', isPublic: false })}>Reply to user</button>
          </div>
        </article>
      ))}</div>
      {mail && (
        <Modal title={`Reply to ${mail.rating.author}`} onClose={() => setMail(null)}>
          <form onSubmit={send}>
            <label className="field"><span>Subject</span><input value={mail.subject} onChange={(e) => setMail({ ...mail, subject: e.target.value })} /></label>
            <label className="field"><span>Message</span><textarea rows={6} required value={mail.message} onChange={(e) => setMail({ ...mail, message: e.target.value })} /></label>
            <label className="check"><input type="checkbox" checked={mail.isPublic} onChange={(e) => setMail({ ...mail, isPublic: e.target.checked })} /> Also show publicly under the review</label>
            <div className="form-actions"><button className="btn">Send email</button></div>
          </form>
        </Modal>
      )}
    </>
  );
}

function Claims() {
  const { meta, toast } = useApp();
  const [status, setStatus] = useState('pending');
  const [items, setItems] = useState<any[]>([]);
  const [pays, setPays] = useState<any[]>([]);
  const load = () => { api.get(`/admin/claims${qs({ status })}`).then((r) => setItems(r.items)); api.get('/admin/payments').then((r) => setPays(r.items)); };
  useEffect(() => { load(); }, [status]);
  const act = async (id: number, a: string) => {
    const note = a === 'reject' ? prompt('Reason (optional, kept on the claim)') : undefined;
    await api.post(`/admin/claims/${id}/${a}`, { note }); toast('Done.'); load();
  };
  return (
    <>
      <h1>Claims</h1>
      <div className="seg mb">{['pending', 'active', 'expired', 'rejected', 'cancelled', ''].map((s) => <button key={s} className={status === s ? 'on' : ''} onClick={() => setStatus(s)}>{s || 'all'}</button>)}</div>
      {items.length === 0 ? <Empty>No claims.</Empty> : (
        <div className="table-scroll"><table className="data">
          <thead><tr><th>Listing</th><th>Claimed by</th><th>Plan</th><th>Status</th><th>Note</th><th>Requested</th><th>Expires</th><th>Payments</th><th /></tr></thead>
          <tbody>{items.map((c) => (
            <tr key={c.id}>
              <td><Link to={`/admin/listings/${c.profile_id}`}>{c.profile_name}</Link><div className="small muted">{meta?.types[c.type]?.label}</div></td>
              <td>{c.user_name}<div className="small muted">{c.user_email}</div></td>
              <td>{c.plan}{c.is_renewal && ' (renewal)'}</td><td>{c.status}</td><td className="small">{c.note}</td>
              <td className="small">{fmtDate(c.created_at)}</td><td className="small">{fmtDate(c.expires_at)}</td>
              <td className="small">{(c.payments || []).map((p: any) => <div key={p.id}>{p.currency} {p.amount} {p.gateway} {p.status}</div>)}</td>
              <td>{c.status === 'pending' && <div className="inline"><button className="btn btn-sm" onClick={() => act(c.id, 'approve')}>Approve</button><button className="btn btn-sm btn-outline" onClick={() => act(c.id, 'reject')}>Reject</button></div>}</td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
      <h2 className="mt">Payment log</h2>
      {pays.length === 0 ? <Empty>No payments yet.</Empty> : (
        <div className="table-scroll"><table className="data">
          <thead><tr><th>Date</th><th>Listing</th><th>User</th><th>Kind</th><th>Plan</th><th>Amount</th><th>Gateway</th><th>Reference</th><th>Status</th></tr></thead>
          <tbody>{pays.map((p) => <tr key={p.id}><td className="small">{fmtDate(p.created_at)}</td><td>{p.profile_name}</td><td className="small">{p.user_email}</td><td>{p.kind}</td><td>{p.plan}</td><td>{p.currency} {p.amount}</td><td>{p.gateway}</td><td className="small">{p.gateway_ref}</td><td>{p.status}{p.error && <div className="small err-text">{p.error}</div>}</td></tr>)}</tbody>
        </table></div>
      )}
    </>
  );
}

function Masters() {
  const { meta, reloadMeta, toast } = useApp();
  const [kind, setKind] = useState<'specialties' | 'conditions' | 'lookups'>('specialties');
  const [deleted, setDeleted] = useState(false);
  const [items, setItems] = useState<any[]>([]);
  const [edit, setEdit] = useState<any>(null);
  const load = () => api.get(`/admin/${kind}?deleted=${deleted}`).then((r) => setItems(r.items));
  useEffect(() => { load(); }, [kind, deleted]);
  const act = async (id: number, a: string) => {
    try {
      if (a === 'purge') { if (!confirm('Permanently delete?')) return; await api.del(`/admin/${kind}/${id}`); }
      else await api.post(`/admin/${kind}/${id}/${a}`);
      load(); reloadMeta();
    } catch (e: any) { toast(e.message, 'err'); }
  };
  const save = async (e: FormEvent) => {
    e.preventDefault();
    try {
      if (edit.id) await api.put(`/admin/${kind}/${edit.id}`, edit); else await api.post(`/admin/${kind}`, edit);
      setEdit(null); load(); reloadMeta(); toast('Saved.');
    } catch (err: any) { toast(err.message, 'err'); }
  };
  const typeKeys = meta ? Object.keys(meta.types) : [];
  const GroupPick = () => (
    <div className="multi">{typeKeys.map((t) => <label key={t} className="check"><input type="checkbox" checked={(edit.group_types || []).includes(t)} onChange={(e) => setEdit({ ...edit, group_types: e.target.checked ? [...(edit.group_types || []), t] : edit.group_types.filter((x: string) => x !== t) })} /> {meta!.types[t].plural}</label>)}</div>
  );
  return (
    <>
      <h1>Specialties and lists</h1>
      <div className="row-between mb">
        <div className="seg"><button className={kind === 'specialties' ? 'on' : ''} onClick={() => setKind('specialties')}>Specialties</button><button className={kind === 'conditions' ? 'on' : ''} onClick={() => setKind('conditions')}>Procedures & conditions</button><button className={kind === 'lookups' ? 'on' : ''} onClick={() => setKind('lookups')}>Dropdown values</button></div>
        <div className="inline"><label className="check"><input type="checkbox" checked={deleted} onChange={(e) => setDeleted(e.target.checked)} /> Show deleted</label>
          <button className="btn btn-sm" onClick={() => setEdit(kind === 'lookups' ? { group_key: 'facility_type', is_pub: true } : { group_types: kind === 'conditions' ? typeKeys : ['doctor'], kind: 'P', is_pub: true })}>Add</button></div>
      </div>
      <div className="table-scroll"><table className="data">
        <thead><tr>{kind === 'lookups' ? <><th>List</th><th>Value</th><th>Label</th></> : <><th>Name</th>{kind === 'conditions' && <th>Kind</th>}<th>Applies to</th>{kind === 'specialties' && <th>Listings</th>}</>}<th>Shown</th><th /></tr></thead>
        <tbody>{items.map((x) => (
          <tr key={x.id}>
            {kind === 'lookups' ? <><td>{x.group_key}</td><td>{x.value}</td><td>{x.label}</td></> : <><td>{x.name}</td>{kind === 'conditions' && <td>{x.kind === 'P' ? 'Procedure' : 'Condition'}</td>}<td className="small">{(x.group_types || []).map((g: string) => meta?.types[g]?.label).join(', ')}</td>{kind === 'specialties' && <td>{x.used}</td>}</>}
            <td>{x.is_pub ? 'yes' : 'hidden'}</td>
            <td className="inline">{!deleted && <><button className="link-btn" onClick={() => setEdit({ ...x })}>Edit</button><button className="link-btn" onClick={() => act(x.id, 'hold')}>{x.is_pub ? 'Hide' : 'Show'}</button><button className="link-btn" onClick={() => act(x.id, 'delete')}>Delete</button></>}
              {deleted && <><button className="link-btn" onClick={() => act(x.id, 'undelete')}>Restore</button><button className="link-btn danger" onClick={() => act(x.id, 'purge')}>Delete permanently</button></>}</td>
          </tr>
        ))}</tbody>
      </table></div>
      {edit && (
        <Modal title={edit.id ? 'Edit' : 'Add'} onClose={() => setEdit(null)}>
          <form onSubmit={save}>
            {kind === 'lookups' ? (
              <>
                <label className="field"><span>List</span><input list="groups" value={edit.group_key || ''} onChange={(e) => setEdit({ ...edit, group_key: e.target.value })} required /></label>
                <datalist id="groups">{Object.keys(meta?.lookups || {}).map((g) => <option key={g} value={g} />)}</datalist>
                <label className="field"><span>Label</span><input value={edit.label || ''} onChange={(e) => setEdit({ ...edit, label: e.target.value, value: edit.id ? edit.value : e.target.value })} required /></label>
                <label className="field"><span>Description</span><input value={edit.description || ''} onChange={(e) => setEdit({ ...edit, description: e.target.value })} /></label>
                <label className="field"><span>Sort order</span><input type="number" value={edit.sort || 0} onChange={(e) => setEdit({ ...edit, sort: e.target.value })} /></label>
              </>
            ) : (
              <>
                <label className="field"><span>Name</span><input value={edit.name || ''} onChange={(e) => setEdit({ ...edit, name: e.target.value })} required /></label>
                {kind === 'specialties' && <label className="field"><span>Plural (e.g. Cardiologists)</span><input value={edit.plural || ''} onChange={(e) => setEdit({ ...edit, plural: e.target.value })} /></label>}
                {kind === 'conditions' && <label className="field"><span>Kind</span><select value={edit.kind} onChange={(e) => setEdit({ ...edit, kind: e.target.value })}><option value="P">Procedure</option><option value="C">Condition</option></select></label>}
                <div className="field"><span>Applies to</span><GroupPick /></div>
              </>
            )}
            <label className="check"><input type="checkbox" checked={edit.is_pub !== false} onChange={(e) => setEdit({ ...edit, is_pub: e.target.checked })} /> Shown on the site</label>
            <div className="form-actions"><button className="btn">Save</button></div>
          </form>
        </Modal>
      )}
    </>
  );
}

function ImportExport() {
  const { meta, reloadMeta } = useApp();
  const [kind, setKind] = useState('doctor');
  const [file, setFile] = useState<File | null>(null);
  const [res, setRes] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const run = async (dry: boolean) => {
    if (!file) return;
    setBusy(true); setRes(null);
    const fd = new FormData(); fd.append('file', file);
    try { setRes(await api.post(`/admin/import/${kind}?dry_run=${dry}`, fd)); if (!dry) reloadMeta(); } catch (e: any) { setRes({ errors: [{ row: 0, error: e.message }] }); } finally { setBusy(false); }
  };
  const kinds: [string, string][] = [...Object.entries(meta?.types || {}).map(([k, t]) => [k, t.plural] as [string, string]), ['specialties', 'Specialties'], ['conditions', 'Procedures & conditions']];
  return (
    <>
      <h1>Import and export</h1>
      <section className="card">
        <h3>Import from CSV</h3>
        <p className="muted">Upload a CSV using the template, or the old Askmedi templates (DoctorTemplate.csv, MedicalTourismTemplate.csv and so on; their column names are recognised). Rows matching an existing listing (same type, name, suburb and postcode) are updated. Multiple values go in one cell separated by | or commas. Unknown specialties are created.</p>
        <div className="toolbar">
          <select value={kind} onChange={(e) => setKind(e.target.value)}>{kinds.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
          <a className="btn btn-sm btn-outline" href={`${API}/admin/import/${kind}/template`}>Download template</a>
          <input type="file" accept=".csv,text/csv" onChange={(e) => setFile(e.target.files?.[0] || null)} />
          <button className="btn btn-sm btn-outline" disabled={!file || busy} onClick={() => run(true)}>Check file</button>
          <button className="btn btn-sm" disabled={!file || busy} onClick={() => run(false)}>{busy ? 'Importing...' : 'Import'}</button>
        </div>
        {res && (
          <div className={`alert ${res.errors?.length ? 'warn' : 'ok'}`}>
            {res.rows !== undefined && <p>{res.dryRun ? 'Check only: ' : ''}{res.rows} rows read · {res.inserted} {res.dryRun ? 'would be imported' : 'added'} · {res.updated} updated · {res.skipped} skipped (no name)</p>}
            {res.errors?.length > 0 && <ul>{res.errors.slice(0, 30).map((e: any, i: number) => <li key={i}>Row {e.row}: {e.error}</li>)}</ul>}
          </div>
        )}
      </section>
      <section className="card">
        <h3>Export listings</h3>
        <div className="inline">{Object.entries(meta?.types || {}).map(([k, t]) => <a key={k} className="btn btn-sm btn-outline" href={`${API}/admin/export/${k}`}>{t.plural}</a>)}</div>
        <p className="small muted">Exports use the same columns as the import template, so you can edit in Excel and import again.</p>
      </section>
    </>
  );
}

function Users() {
  const { user: me, toast } = useApp();
  const [q, setQ] = useState('');
  const [items, setItems] = useState<any[]>([]);
  const load = () => api.get(`/admin/users${qs({ q })}`).then((r) => setItems(r.items));
  useEffect(() => { load(); }, []);
  const upd = async (id: number, body: any) => { try { await api.put(`/admin/users/${id}`, body); load(); } catch (e: any) { toast(e.message, 'err'); } };
  return (
    <>
      <h1>Users</h1>
      <form className="toolbar" onSubmit={(e) => { e.preventDefault(); load(); }}><input placeholder="Search name or email" value={q} onChange={(e) => setQ(e.target.value)} /><button className="btn btn-sm">Search</button></form>
      <div className="table-scroll"><table className="data">
        <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Reviews</th><th>Listings</th><th>Joined</th><th>Last sign-in</th><th>Active</th></tr></thead>
        <tbody>{items.map((u) => (
          <tr key={u.id}>
            <td>{u.name}</td><td>{u.email}{!u.emailVerified && <span className="badge">unconfirmed</span>}{u.twoFactor && <span className="badge ok">2-step</span>}</td>
            <td><select value={u.role} disabled={u.id === me!.id} onChange={(e) => upd(u.id, { role: e.target.value })}><option value="user">Member</option><option value="owner">Owner</option><option value="admin">Admin</option></select></td>
            <td>{u.reviews}</td><td>{u.listings}</td><td className="small">{fmtDate(u.createdAt)}</td><td className="small">{fmtDate(u.lastLoginAt)}</td>
            <td><input type="checkbox" checked={u.isActive} disabled={u.id === me!.id} onChange={(e) => upd(u.id, { is_active: e.target.checked })} /></td>
          </tr>
        ))}</tbody>
      </table></div>
    </>
  );
}

function Messages() {
  const [tab, setTab] = useState('contact');
  const [contact, setContact] = useState<any[]>([]);
  const [quotes, setQuotes] = useState<any[]>([]);
  const load = () => { api.get('/admin/contact').then((r) => setContact(r.items)); api.get('/admin/quotes').then((r) => setQuotes(r.items)); };
  useEffect(() => { load(); }, []);
  return (
    <>
      <h1>Messages</h1>
      <div className="seg mb"><button className={tab === 'contact' ? 'on' : ''} onClick={() => setTab('contact')}>Contact form ({contact.filter((c) => !c.handled).length})</button><button className={tab === 'quotes' ? 'on' : ''} onClick={() => setTab('quotes')}>Quote requests ({quotes.length})</button></div>
      {tab === 'contact' && (contact.length ? contact.map((m) => (
        <article key={m.id} className={`review ${m.handled ? 'dim' : ''}`}>
          <div className="row-between"><strong>{m.subject || '(no subject)'} · {m.name} &lt;<a href={`mailto:${m.email}`}>{m.email}</a>&gt;</strong><span className="small muted">{fmtDate(m.created_at)}</span></div>
          <p className="pre">{m.message}</p>
          <button className="link-btn" onClick={async () => { await api.post(`/admin/contact/${m.id}/handled`); load(); }}>{m.handled ? 'Mark as new' : 'Mark as handled'}</button>
        </article>
      )) : <Empty>No messages.</Empty>)}
      {tab === 'quotes' && (quotes.length ? quotes.map((q) => (
        <article key={q.id} className="review">
          <div className="row-between"><strong><Link to={`/admin/listings/${q.profile_id}`}>{q.profile_name}</Link> · {q.name} &lt;{q.email}&gt;</strong><span className="badge">{q.status}</span></div>
          <p className="small muted">{[q.country, q.treatment, q.travel_date].filter(Boolean).join(' · ')} · {fmtDate(q.created_at)}</p>
          {q.message && <p>{q.message}</p>}
        </article>
      )) : <Empty>No quote requests.</Empty>)}
    </>
  );
}

function Images() {
  const [items, setItems] = useState<any[]>([]);
  const load = () => api.get('/admin/images').then((r) => setItems(r.items));
  useEffect(() => { load(); }, []);
  return (
    <>
      <h1>Images</h1>
      <p className="muted">Photos and gallery images uploaded by owners and admins. Upload images for a listing from its owner page (admins can open any listing under My listings / Manage).</p>
      {items.length === 0 ? <Empty>No images uploaded.</Empty> : (
        <div className="gallery">{items.map((i) => (
          <div key={i.id} className="thumb">
            <img src={`${API}/images/${i.id}`} alt={i.filename} loading="lazy" />
            <div className="small"><Link to={`/admin/listings/${i.profile_id}`}>{i.profile_name}</Link>{i.is_photo && ' · profile photo'}</div>
            <div className="inline"><Link className="link-btn" to={`/my/listings/${i.profile_id}`}>Manage</Link><button className="link-btn danger" onClick={async () => { if (confirm('Delete image?')) { await api.del(`/admin/images/${i.id}`); load(); } }}>Delete</button></div>
          </div>
        ))}</div>
      )}
    </>
  );
}

const SETTING_GROUPS: [string, string, string[]][] = [
  ['AI (Groq)', 'Ask Medi, review summaries and profile drafting use Groq through LangChain. Create a key at console.groq.com (it starts with gsk_). Example models: llama-3.3-70b-versatile, llama-3.1-8b-instant.', ['groq.api_key', 'groq.model', 'groq.enabled']],
  ['Email (SMTP)', 'Needed for sign-up codes, password reset, two-step sign-in, review replies and receipts. Without it, codes are only written to the server log.', ['smtp.host', 'smtp.port', 'smtp.user', 'smtp.password', 'smtp.from']],
  ['Payments (PayPal)', 'Create a REST app at developer.paypal.com. Start with sandbox credentials and mode "sandbox"; switch to "live" when ready.', ['paypal.client_id', 'paypal.client_secret', 'paypal.mode']],
  ['Plans and moderation', '', ['plans.standard_price', 'plans.premium_price', 'claims.auto_approve', 'ratings.moderate']],
  ['Site', '', ['site.name', 'site.tagline', 'site.support_email', 'site.currency', 'maps.tile_url']],
];
const BOOL_SETTINGS = new Set(['groq.enabled', 'claims.auto_approve', 'ratings.moderate']);

function Settings() {
  const { reloadMeta, toast, user } = useApp();
  const [s, setS] = useState<any>(null);
  const [v, setV] = useState<Record<string, string>>({});
  const [test, setTest] = useState<Record<string, string>>({});
  useEffect(() => { api.get('/admin/settings').then((r) => setS(r.settings)); }, []);
  if (!s) return <p>Loading...</p>;
  const save = async (keys: string[]) => {
    const body = Object.fromEntries(keys.filter((k) => v[k] !== undefined).map((k) => [k, v[k]]));
    const r = await api.put('/admin/settings', body);
    setS(r.settings); setV({}); reloadMeta(); toast('Settings saved.');
  };
  const testAi = async () => { setTest({ ...test, ai: 'Testing...' }); const r = await api.post('/admin/settings/test-ai'); setTest({ ...test, ai: r.ok ? `Connected (${r.ms} ms).` : `Failed: ${r.error}` }); };
  const testMail = async () => { setTest({ ...test, mail: 'Sending...' }); const r = await api.post('/admin/settings/test-email', { to: user!.email }); setTest({ ...test, mail: r.ok ? `Test email sent to ${user!.email}.` : r.logged ? 'SMTP is not set; the email was written to the server log.' : `Failed: ${r.error}` }); };
  return (
    <>
      <h1>Settings</h1>
      {SETTING_GROUPS.map(([title, help, keys]) => (
        <section key={title} className="card">
          <h3>{title}</h3>
          {help && <p className="muted small">{help}</p>}
          <div className="grid2">
            {keys.map((k) => {
              const d = s[k];
              if (!d) return null;
              if (BOOL_SETTINGS.has(k)) {
                const cur = v[k] ?? d.value;
                return <label key={k} className="check"><input type="checkbox" checked={cur === 'true'} onChange={(e) => setV({ ...v, [k]: e.target.checked ? 'true' : 'false' })} /> {d.label}</label>;
              }
              return (
                <label key={k} className="field"><span>{d.label}{d.secret && <em className="small muted"> {d.isSet ? '(saved; leave blank to keep)' : '(not set)'}</em>}</span>
                  <input type={d.secret ? 'password' : 'text'} autoComplete="off" value={v[k] ?? (d.secret ? '' : d.value || '')} onChange={(e) => setV({ ...v, [k]: e.target.value })} placeholder={d.secret ? '••••••' : ''} />
                  {d.secret && d.isSet && <button type="button" className="link-btn small" onClick={() => setV({ ...v, [k]: '__clear__' })}>Remove saved value</button>}
                </label>
              );
            })}
          </div>
          <div className="inline mt">
            <button className="btn btn-sm" onClick={() => save(keys)}>Save</button>
            {title.startsWith('AI') && <><button className="btn btn-sm btn-outline" onClick={testAi}>Test connection</button><span className="small">{test.ai}</span></>}
            {title.startsWith('Email') && <><button className="btn btn-sm btn-outline" onClick={testMail}>Send a test email</button><span className="small">{test.mail}</span></>}
          </div>
        </section>
      ))}
    </>
  );
}

function Audit() {
  const [items, setItems] = useState<any[]>([]);
  useEffect(() => { api.get('/admin/audit').then((r) => setItems(r.items)); }, []);
  return (
    <>
      <h1>Audit log</h1>
      <div className="table-scroll"><table className="data">
        <thead><tr><th>When</th><th>Who</th><th>Action</th><th>Target</th><th>Details</th></tr></thead>
        <tbody>{items.map((a) => <tr key={a.id}><td className="small">{new Date(a.created_at).toLocaleString('en-AU')}</td><td className="small">{a.email || 'system'}</td><td>{a.action}</td><td className="small">{a.target}</td><td className="small mono">{JSON.stringify(a.details)}</td></tr>)}</tbody>
      </table></div>
    </>
  );
}
