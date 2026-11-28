// Owner dashboard: claimed listings, editing, photos, reviews with replies, quote requests and visit stats.
import { FormEvent, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Eye, MessageSquare, Image as ImageIcon, Pencil, BarChart3, Inbox } from 'lucide-react';
import { api } from '../api';
import { useApp, fmtDate } from '../store';
import ProfileForm from '../components/ProfileForm';
import { Stars, Empty, Bars } from '../components/ui';

export function MyListings() {
  const { meta } = useApp();
  const [d, setD] = useState<any>(null);
  useEffect(() => { api.get('/my/listings').then(setD); }, []);
  if (!d) return <div className="wrap pad">Loading...</div>;
  return (
    <div className="wrap pad">
      <div className="row-between"><h1>My listings</h1><Link className="btn btn-outline" to="/search">Find my listing to claim</Link></div>
      {d.items.length === 0 && <Empty><h3>No listings yet</h3><p>Search for your practice and choose "Claim this listing", or <Link to="/add-listing">add it</Link> if it is missing.</p></Empty>}
      <div className="owner-grid">
        {d.items.map((l: any) => (
          <Link key={l.id} to={`/my/listings/${l.id}`} className="card owner-card">
            <strong>{l.name}</strong>
            <span className="muted small">{meta?.types[l.type]?.label}{l.suburb ? ` · ${l.suburb}` : ''}</span>
            <span><span className={`badge ${l.plan === 'premium' ? 'gold' : ''}`}>{l.plan || 'no plan'}</span> {l.claim_expires_at && <span className="small muted">until {fmtDate(l.claim_expires_at)}</span>}</span>
            <Stars value={l.rating_avg} count={l.rating_count} />
            <span className="small"><Eye size={14} /> {l.visits_30d} views in 30 days{l.new_quotes ? ` · ${l.new_quotes} new quote requests` : ''}</span>
          </Link>
        ))}
      </div>
      {d.claims.length > 0 && (
        <section className="card mt">
          <h2>Claim history</h2>
          <table className="data"><thead><tr><th>Listing</th><th>Plan</th><th>Status</th><th>Requested</th><th>Expires</th></tr></thead>
            <tbody>{d.claims.map((c: any) => <tr key={c.id}><td>{c.name}</td><td>{c.plan}</td><td>{c.status}</td><td>{fmtDate(c.created_at)}</td><td>{fmtDate(c.expires_at)}</td></tr>)}</tbody></table>
        </section>
      )}
    </div>
  );
}

function Reviews({ id }: { id: number }) {
  const { toast } = useApp();
  const [items, setItems] = useState<any[]>([]);
  const [replyTo, setReplyTo] = useState<number | null>(null);
  const [msg, setMsg] = useState('');
  const [pub, setPub] = useState(true);
  const [email, setEmail] = useState(false);
  const load = () => api.get(`/my/listings/${id}/ratings`).then((r) => setItems(r.items));
  useEffect(() => { load(); }, [id]);
  const send = async (e: FormEvent) => {
    e.preventDefault();
    try { await api.post(`/my/ratings/${replyTo}/replies`, { message: msg, is_public: pub, email }); setReplyTo(null); setMsg(''); toast('Reply saved.'); load(); }
    catch (err: any) { toast(err.message, 'err'); }
  };
  if (!items.length) return <Empty>No reviews yet.</Empty>;
  return (
    <div className="reviews">
      {items.map((r) => (
        <article key={r.id} className="review">
          <div className="row-between"><div><Stars value={r.overall} /> <strong>{r.author}</strong> {r.is_hld && <span className="badge">awaiting approval</span>}</div><span className="small muted">{fmtDate(r.created_at)}</span></div>
          {r.comment && <p>{r.comment}</p>}
          {r.replies.map((x: any) => <div key={x.id} className="reply"><strong>Your reply</strong> <span className="small muted">{x.is_public ? 'public' : 'private'}</span><p>{x.message}</p></div>)}
          {replyTo === r.id ? (
            <form onSubmit={send} className="reply-form">
              <textarea rows={3} value={msg} onChange={(e) => setMsg(e.target.value)} required placeholder="Thank the reviewer or respond to their feedback. Do not share health information." />
              <label className="check"><input type="checkbox" checked={pub} onChange={(e) => setPub(e.target.checked)} /> Show publicly under the review</label>
              <label className="check"><input type="checkbox" checked={email} onChange={(e) => setEmail(e.target.checked)} /> Also email the reviewer privately</label>
              <div className="inline"><button className="btn btn-sm">Send reply</button><button type="button" className="link-btn" onClick={() => setReplyTo(null)}>Cancel</button></div>
            </form>
          ) : <button className="link-btn" onClick={() => setReplyTo(r.id)}><MessageSquare size={14} /> Reply</button>}
        </article>
      ))}
    </div>
  );
}

function Photos({ p, reload }: { p: any; reload: () => void }) {
  const { toast } = useApp();
  const upload = async (files: FileList | null, photo = false) => {
    if (!files?.length) return;
    const fd = new FormData();
    Array.from(files).forEach((f) => fd.append('files', f));
    if (photo) fd.append('photo', 'true');
    try { await api.post(`/my/listings/${p.id}/images`, fd); toast('Uploaded.'); reload(); } catch (e: any) { toast(e.message, 'err'); }
  };
  const del = async (imgId: number) => { await api.del(`/my/listings/${p.id}/images/${imgId}`); reload(); };
  const gallery = p.images.filter((i: any) => !i.is_photo);
  const paid = ['standard', 'premium'].includes(p.plan);
  return (
    <div>
      <h3>Profile photo or logo</h3>
      <div className="inline">{p.photo_url && <img src={p.photo_url} className="avatar" style={{ width: 72, height: 72 }} alt="" />}<input type="file" accept="image/*" onChange={(e) => upload(e.target.files, true)} /></div>
      <h3 className="mt">Gallery</h3>
      {!paid && <p className="muted">The photo gallery is included in the Standard and Premium plans. <Link to={`/claim/${p.id}?upgrade=1`}>Upgrade</Link></p>}
      {paid && <input type="file" accept="image/*" multiple onChange={(e) => upload(e.target.files)} />}
      <div className="gallery mt">{gallery.map((i: any) => <div key={i.id} className="thumb"><img src={i.url} alt={i.filename} /><button className="link-btn" onClick={() => del(i.id)}>Remove</button></div>)}</div>
      <p className="small muted">PNG, JPEG, WebP or GIF up to 4 MB each.</p>
    </div>
  );
}

function Quotes({ id }: { id: number }) {
  const { toast } = useApp();
  const [items, setItems] = useState<any[]>([]);
  const [open, setOpen] = useState<number | null>(null);
  const [msg, setMsg] = useState('');
  const load = () => api.get(`/my/listings/${id}/quotes`).then((r) => setItems(r.items));
  useEffect(() => { load(); }, [id]);
  const reply = async (e: FormEvent) => {
    e.preventDefault();
    try { await api.post(`/my/quotes/${open}/reply`, { message: msg }); toast('Reply emailed.'); setOpen(null); setMsg(''); load(); } catch (err: any) { toast(err.message, 'err'); }
  };
  if (!items.length) return <Empty>No quote requests yet.</Empty>;
  return (
    <div className="reviews">
      {items.map((q) => (
        <article key={q.id} className="review">
          <div className="row-between"><strong>{q.name} · {q.email}{q.phone ? ` · ${q.phone}` : ''}</strong><span className="badge">{q.status}</span></div>
          <p className="small muted">{[q.country, q.treatment, q.travel_date && `travel ${q.travel_date}`].filter(Boolean).join(' · ')} · {fmtDate(q.created_at)}</p>
          {q.message && <p>{q.message}</p>}
          {q.reply && <div className="reply"><strong>Your reply</strong><p>{q.reply}</p></div>}
          {open === q.id ? (
            <form onSubmit={reply}><textarea rows={4} value={msg} onChange={(e) => setMsg(e.target.value)} required /><div className="inline"><button className="btn btn-sm">Email reply</button><button type="button" className="link-btn" onClick={() => setOpen(null)}>Cancel</button></div></form>
          ) : <button className="link-btn" onClick={() => setOpen(q.id)}>Reply</button>}
        </article>
      ))}
    </div>
  );
}

export function ManageListing() {
  const { id } = useParams();
  const { meta, toast } = useApp();
  const [p, setP] = useState<any>(null);
  const [tab, setTab] = useState('edit');
  const [visits, setVisits] = useState<any>(null);
  const [err, setErr] = useState('');
  const load = () => api.get(`/my/listings/${id}`).then(setP).catch((e) => setErr(e.message));
  useEffect(() => { load(); api.get(`/my/listings/${id}/visits`).then(setVisits).catch(() => {}); }, [id]);
  if (err) return <div className="wrap pad"><h2>{err}</h2></div>;
  if (!p || !meta) return <div className="wrap pad">Loading...</div>;
  const tabs: [string, string, any][] = [['edit', 'Edit details', Pencil], ['photos', 'Photos', ImageIcon], ['reviews', 'Reviews', MessageSquare], ['stats', 'Visits', BarChart3]];
  if (p.type === 'tourism') tabs.push(['quotes', 'Quote requests', Inbox]);
  return (
    <div className="wrap pad">
      <div className="row-between">
        <div><h1>{p.name}</h1><p className="muted">{meta.types[p.type].label} · plan: <strong>{p.plan || 'none'}</strong>{p.claim_expires_at && <> · renews {fmtDate(p.claim_expires_at)}</>}</p></div>
        <div className="inline"><Link className="btn btn-outline" to={`/p/${p.id}`}>View public page</Link><Link className="btn" to={`/claim/${p.id}?upgrade=1`}>{p.plan === 'premium' ? 'Renew' : 'Upgrade or renew'}</Link></div>
      </div>
      <div className="tabs">{tabs.map(([k, l, Icon]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}><Icon size={15} /> {l}</button>)}</div>
      {tab === 'edit' && <ProfileForm key={p.updated_at} type={p.type} initial={p} mode="owner" onSubmit={async (data) => { setP(await api.put(`/my/listings/${p.id}`, data)); toast('Listing saved.'); }} />}
      {tab === 'photos' && <section className="card"><Photos p={p} reload={load} /></section>}
      {tab === 'reviews' && <section className="card"><Reviews id={p.id} /></section>}
      {tab === 'quotes' && <section className="card"><Quotes id={p.id} /></section>}
      {tab === 'stats' && <section className="card">{visits && <><Bars data={visits.days} label="profile views" /><p className="muted">{visits.total} views in total.</p></>}</section>}
    </div>
  );
}
