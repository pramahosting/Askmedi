import { FormEvent, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { MapPin, Phone, Globe, Mail, Navigation, ThumbsUp, ThumbsDown, Sparkles, Video, UserPlus, ExternalLink, Pencil, Flag, Clock } from 'lucide-react';
import { api } from '../api';
import { useApp, fmtDate } from '../store';
import { Stars, StarInput, Badges, Modal, Empty, DAYS } from '../components/ui';
import { Avatar } from '../components/ResultCard';
import MapView, { directionsUrl } from '../components/MapView';

function DetailValue({ f, v }: { f: any; v: any }) {
  if (v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length)) return null;
  if (f.kind === 'bool') return v ? <span className="chip ok">Yes</span> : null;
  if (f.kind === 'table') {
    return (
      <div className="table-scroll"><table className="data">
        <thead><tr>{f.columns.map(([k, l]: any) => <th key={k}>{l}</th>)}</tr></thead>
        <tbody>{v.map((r: any, i: number) => <tr key={i}>{f.columns.map(([k]: any) => <td key={k}>{k === 'url' && r[k] ? <a href={r[k]} target="_blank" rel="noopener noreferrer">Website</a> : r[k]}</td>)}</tr>)}</tbody>
      </table></div>
    );
  }
  if (Array.isArray(v)) {
    if (f.key === 'media_links') return <div className="media-links">{v.map((u: string) => <a key={u} href={u} target="_blank" rel="noopener noreferrer">{u.replace(/^https?:\/\//, '').slice(0, 50)}</a>)}</div>;
    return <div className="chips">{v.map((x: string) => <span key={x} className="chip">{x}</span>)}</div>;
  }
  return <span className="pre">{String(v)}</span>;
}

function RateForm({ p, onDone, onClose }: { p: any; onDone: () => void; onClose: () => void }) {
  const { toast } = useApp();
  const [scores, setScores] = useState<Record<string, number>>(p.myRating?.scores || {});
  const [comment, setComment] = useState(p.myRating?.comment || '');
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true);
    try {
      const r = await api.post(`/profiles/${p.id}/ratings`, { scores, comment });
      toast(r.held ? 'Thank you. Your review will appear after a quick check.' : 'Thank you for your review.');
      onDone();
    } catch (err: any) { toast(err.message, 'err'); } finally { setBusy(false); }
  };
  return (
    <Modal title={`Rate ${p.name}`} onClose={onClose}>
      <form onSubmit={submit} className="rate-form">
        {p.ratingCategories.map(([k, l]: any) => (
          <div key={k} className="rate-row"><span>{l}</span><StarInput label={l} value={scores[k] || 0} onChange={(n) => setScores({ ...scores, [k]: n })} /></div>
        ))}
        <label className="field"><span>Your experience (optional)</span>
          <textarea rows={4} value={comment} onChange={(e) => setComment(e.target.value)} maxLength={4000} placeholder="What went well? What could be better? Please do not include private health details." />
        </label>
        <p className="small muted">Reviews must be about your own experience. See our <Link to="/terms">terms</Link>.</p>
        <div className="form-actions"><button className="btn" disabled={busy}>{busy ? 'Saving...' : p.myRating ? 'Update review' : 'Submit review'}</button></div>
      </form>
    </Modal>
  );
}

function QuoteForm({ p, onClose }: { p: any; onClose: () => void }) {
  const { user, toast } = useApp();
  const [v, setV] = useState<any>({ name: user?.name || '', email: user?.email || '' });
  const [busy, setBusy] = useState(false);
  const set = (k: string) => (e: any) => setV({ ...v, [k]: e.target.value });
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true);
    try { await api.post(`/profiles/${p.id}/quotes`, v); toast('Your request was sent. The provider will contact you.'); onClose(); }
    catch (err: any) { toast(err.message, 'err'); } finally { setBusy(false); }
  };
  return (
    <Modal title={`Request a quote from ${p.name}`} onClose={onClose}>
      <form onSubmit={submit}>
        <div className="grid2">
          <label className="field"><span>Name</span><input required value={v.name} onChange={set('name')} /></label>
          <label className="field"><span>Email</span><input required type="email" value={v.email} onChange={set('email')} /></label>
          <label className="field"><span>Phone</span><input value={v.phone || ''} onChange={set('phone')} /></label>
          <label className="field"><span>Your country</span><input value={v.country || ''} onChange={set('country')} /></label>
          <label className="field"><span>Treatment wanted</span><input value={v.treatment || ''} onChange={set('treatment')} list="procs" /></label>
          <label className="field"><span>Preferred travel date</span><input type="date" value={v.travel_date || ''} onChange={set('travel_date')} /></label>
        </div>
        <datalist id="procs">{(p.details.procedures_offered || []).map((x: string) => <option key={x} value={x} />)}</datalist>
        <label className="field"><span>Message</span><textarea rows={4} value={v.message || ''} onChange={set('message')} /></label>
        <div className="form-actions"><button className="btn" disabled={busy}>Send request</button></div>
      </form>
    </Modal>
  );
}

export default function Profile() {
  const { id } = useParams();
  const { meta, user, toast } = useApp();
  const nav = useNavigate();
  const [p, setP] = useState<any>(null);
  const [err, setErr] = useState('');
  const [reviews, setReviews] = useState<any>(null);
  const [sort, setSort] = useState('newest');
  const [rating, setRating] = useState(false);
  const [quote, setQuote] = useState(false);
  const [summary, setSummary] = useState<string | null>(null);
  const [sumBusy, setSumBusy] = useState(false);

  const load = () => api.get(`/profiles/${id}`).then((x) => { setP(x); document.title = `${x.name} | ${meta?.site.name || 'Askmedi'}`; }).catch((e) => setErr(e.message));
  const loadReviews = () => api.get(`/profiles/${id}/ratings?sort=${sort}`).then((r) => { setReviews(r); setSummary(r.aiSummary); });
  useEffect(() => { setP(null); load(); }, [id]);
  useEffect(() => { loadReviews(); }, [id, sort]);

  if (err) return <div className="wrap pad"><h2>{err}</h2><Link to="/search">Back to search</Link></div>;
  if (!p || !meta) return <div className="wrap pad">Loading...</div>;
  const t = meta.types[p.type];
  const paid = p.plan === 'standard' || p.plan === 'premium';
  const vote = async (rid: number, v: number) => {
    if (!user) return nav(`/login?next=/p/${id}`);
    try { await api.post(`/ratings/${rid}/vote`, { vote: v }); loadReviews(); } catch (e: any) { toast(e.message, 'err'); }
  };
  const getSummary = async () => {
    setSumBusy(true);
    try { setSummary((await api.post(`/ai/profiles/${id}/summary`)).summary); } catch (e: any) { toast(e.message, 'err'); } finally { setSumBusy(false); }
  };
  const startRate = () => (user ? setRating(true) : nav(`/login?next=/p/${id}`));
  const details = t.fields.filter((f) => !f.private || p.canManage);
  const linkedLabel = p.type === 'doctor' || p.type === 'alt_practitioner' ? 'Works at' : p.type === 'tourism' ? 'Partner doctors and hospitals' : 'Practitioners here';
  const today = new Date().getDay();

  return (
    <div className="profile-page">
      {!p.is_pub || p.is_hld || p.is_del ? <div className="alert warn wrap">This listing is not public right now{p.is_hld ? ' (on hold)' : !p.is_pub ? ' (awaiting approval)' : ''}. Only you can see it.</div> : null}
      <section className="profile-head">
        <div className="wrap profile-head-row">
          <Avatar p={p} size={112} />
          <div className="ph-main">
            <div className="muted small">{t.label}</div>
            <h1>{p.name} <Badges p={p} /></h1>
            <div className="ph-sub">{[p.specialty || p.primary_practice, ...(p.other_specialties || []).slice(0, 3).map((s: any) => s.name)].filter(Boolean).join(' · ')}</div>
            <div className="ph-rating"><Stars value={p.rating_avg} size={20} /> <strong>{p.rating_avg ? Number(p.rating_avg).toFixed(1) : 'No ratings yet'}</strong> <a href="#reviews">{p.rating_count} review{p.rating_count === 1 ? '' : 's'}</a></div>
            <div className="ph-chips">
              {p.accepting_new_patients && <span className="chip ok"><UserPlus size={13} /> Accepting new patients</span>}
              {p.telehealth && <span className="chip"><Video size={13} /> Telehealth</span>}
              {p.gender && <span className="chip">{p.gender}</span>}
              {p.details.languages?.length > 0 && <span className="chip">Speaks {p.details.languages.join(', ')}</span>}
            </div>
          </div>
          <div className="ph-actions">
            {paid && p.call_for_action_url && <a className="btn" href={p.call_for_action_url} target="_blank" rel="noopener noreferrer">{p.call_for_action_title || 'Book now'} <ExternalLink size={14} /></a>}
            {p.type === 'tourism' && <button className="btn" onClick={() => setQuote(true)}>Request a quote</button>}
            <button className="btn btn-outline" onClick={startRate}><Pencil size={15} /> {p.myRating ? 'Edit my review' : 'Write a review'}</button>
            {p.canManage ? <Link className="btn btn-outline" to={user?.role === 'admin' && p.claimed_by !== user.id ? `/admin/listings/${p.id}` : `/my/listings/${p.id}`}>Manage listing</Link>
              : !p.is_claimed && <Link className="link-btn" to={`/claim/${p.id}`}><Flag size={14} /> Is this you? Claim this listing</Link>}
            {p.myClaim?.status === 'pending' && <span className="small muted">Your claim is being reviewed.</span>}
          </div>
        </div>
      </section>

      <div className="wrap profile-body">
        <div className="profile-main">
          {(p.summary || p.biography) && (
            <section className="card"><h2>About</h2>{p.summary && <p className="lead-sm">{p.summary}</p>}{p.biography && <p className="pre">{p.biography}</p>}</section>
          )}
          {(p.other_specialties.length > 0 || p.conditions.length > 0) && (
            <section className="card">
              <h2>Specialties, procedures and conditions</h2>
              <div className="chips">
                {p.specialty && <Link className="chip strong" to={`/search?specialty_id=${p.specialty_id}`}>{p.specialty}</Link>}
                {p.other_specialties.map((s: any) => <Link key={s.id} className="chip" to={`/search?specialty_id=${s.id}`}>{s.name}</Link>)}
              </div>
              {p.conditions.length > 0 && <div className="chips mt">{p.conditions.map((c: any) => <Link key={c.id} className="chip" to={`/search?condition_id=${c.id}`}>{c.name}</Link>)}</div>}
            </section>
          )}
          {details.some((f) => { const v = p.details[f.key]; return v !== undefined && v !== null && v !== '' && v !== false && !(Array.isArray(v) && !v.length); }) && (
            <section className="card">
              <h2>{p.type === 'tourism' ? 'Services for international patients' : 'Credentials and services'}</h2>
              <dl className="details">
                {details.map((f) => {
                  const node = <DetailValue f={f} v={p.details[f.key]} />;
                  if (!node || p.details[f.key] === false) return null;
                  const v = p.details[f.key];
                  if (v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length)) return null;
                  return <div key={f.key} className={f.kind === 'table' ? 'wide' : ''}><dt>{f.label}</dt><dd>{node}</dd></div>;
                })}
              </dl>
            </section>
          )}
          {p.images.filter((i: any) => !i.is_photo).length > 0 && (
            <section className="card"><h2>Photos</h2>
              <div className="gallery">{p.images.filter((i: any) => !i.is_photo).map((i: any) => <a key={i.id} href={i.url} target="_blank" rel="noopener noreferrer"><img src={i.url} alt={i.filename} loading="lazy" /></a>)}</div>
            </section>
          )}
          {p.linked.length > 0 && (
            <section className="card"><h2>{linkedLabel}</h2>
              <ul className="linked">{p.linked.map((l: any) => (
                <li key={l.id}><Link to={`/p/${l.id}`}>{l.name}</Link> <span className="muted small">{[l.specialty || meta.types[l.type]?.label, l.suburb].filter(Boolean).join(' · ')}</span> <Stars value={l.rating_avg} count={l.rating_count} size={12} /></li>
              ))}</ul>
            </section>
          )}

          <section className="card" id="reviews">
            <div className="row-between"><h2>Ratings and reviews</h2><button className="btn btn-sm" onClick={startRate}>{p.myRating ? 'Edit my review' : 'Write a review'}</button></div>
            {p.rating_count > 0 ? (
              <div className="cat-scores">
                {p.ratingCategories.map(([k, l]: any) => {
                  const v = p.rating_scores?.[k];
                  return <div key={k} className="cat"><span>{l}</span><div className="meter"><div style={{ width: `${((v || 0) / 5) * 100}%` }} /></div><strong>{v ? Number(v).toFixed(1) : '-'}</strong></div>;
                })}
              </div>
            ) : <p className="muted">No ratings yet. Be the first to share your experience.</p>}
            {meta.ai.available && reviews?.items.length >= 2 && (
              <div className="ai-summary">
                <div className="row-between"><strong><Sparkles size={16} /> AI summary of reviews</strong>{!summary && <button className="btn btn-sm btn-outline" disabled={sumBusy} onClick={getSummary}>{sumBusy ? 'Summarising...' : 'Summarise reviews'}</button>}</div>
                {summary && <p>{summary}</p>}
                {summary && <p className="small muted">Generated by AI from patient reviews; may be imperfect.</p>}
              </div>
            )}
            {reviews?.items.length > 0 && (
              <div className="row-between mt"><span className="muted small">{reviews.items.length} written review{reviews.items.length === 1 ? '' : 's'}</span>
                <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort reviews"><option value="newest">Newest</option><option value="helpful">Most helpful</option><option value="highest">Highest</option><option value="lowest">Lowest</option></select>
              </div>
            )}
            <div className="reviews">
              {reviews?.items.map((r: any) => (
                <article key={r.id} className="review">
                  <div className="row-between"><div><Stars value={r.overall} /> <strong>{r.author}</strong></div><span className="muted small">{fmtDate(r.created_at)}</span></div>
                  {r.comment && <p className="pre">{r.comment}</p>}
                  <div className="review-actions">
                    <button className={`link-btn ${r.my_vote === 1 ? 'on' : ''}`} onClick={() => vote(r.id, r.my_vote === 1 ? 0 : 1)}><ThumbsUp size={14} /> Helpful {r.likes || ''}</button>
                    <button className={`link-btn ${r.my_vote === -1 ? 'on' : ''}`} onClick={() => vote(r.id, r.my_vote === -1 ? 0 : -1)}><ThumbsDown size={14} /> {r.dislikes || ''}</button>
                  </div>
                  {r.replies.map((x: any) => <div key={x.id} className="reply"><strong>Response from {p.name}</strong><p className="pre">{x.message}</p></div>)}
                </article>
              ))}
              {reviews && !reviews.items.length && p.rating_count > 0 && <Empty>Ratings without written comments only.</Empty>}
            </div>
          </section>
        </div>

        <aside className="profile-side">
          <section className="card">
            <h3>Contact</h3>
            <ul className="contact">
              {p.address && <li><MapPin size={16} /> <span>{p.address}</span></li>}
              {p.phone && <li><Phone size={16} /> <a href={`tel:${p.phone}`}>{p.phone}</a>{p.phone2 && <>, <a href={`tel:${p.phone2}`}>{p.phone2}</a></>}</li>}
              {p.email && <li><Mail size={16} /> <a href={`mailto:${p.email}`}>{p.email}</a></li>}
              {p.website && <li><Globe size={16} /> <a href={p.website} target="_blank" rel="noopener noreferrer">{p.website.replace(/^https?:\/\//, '').replace(/\/$/, '')}</a></li>}
              {(p.facebook || p.twitter) && <li className="socials">{p.facebook && <a href={p.facebook} target="_blank" rel="noopener noreferrer">Facebook</a>}{p.twitter && <a href={p.twitter} target="_blank" rel="noopener noreferrer">X / Twitter</a>}</li>}
            </ul>
            {(p.lat != null || p.address) && <a className="btn btn-outline btn-block" href={directionsUrl(p)} target="_blank" rel="noopener noreferrer"><Navigation size={15} /> Get directions</a>}
          </section>
          {p.lat != null && <section className="card pad0"><MapView items={[p]} height={260} /></section>}
          {p.hours.length > 0 && (
            <section className="card">
              <h3><Clock size={16} /> Opening hours</h3>
              <table className="hours">
                <tbody>{[1, 2, 3, 4, 5, 6, 0].map((d) => {
                  const h = p.hours.find((x: any) => x.weekday === d);
                  return <tr key={d} className={d === today ? 'today' : ''}><td>{DAYS[d]}</td><td>{!h ? <span className="muted">-</span> : h.is_holiday ? 'Closed' : `${h.start_time} - ${h.end_time}`}</td></tr>;
                })}</tbody>
              </table>
            </section>
          )}
          {p.mailing && Object.values(p.mailing).some(Boolean) && (
            <section className="card"><h3>Mailing address</h3><p>{[p.mailing.po_box, p.mailing.building, [p.mailing.street_number, p.mailing.street].filter(Boolean).join(' '), p.mailing.suburb, [p.mailing.state, p.mailing.postcode].filter(Boolean).join(' '), p.mailing.country].filter(Boolean).join(', ')}</p></section>
          )}
          <p className="small muted side-note">Information is provided by the provider or by Askmedi from public sources and may change. Always confirm details before your visit. Last updated {fmtDate(p.updated_at)}.</p>
        </aside>
      </div>
      {rating && <RateForm p={p} onClose={() => setRating(false)} onDone={() => { setRating(false); load(); loadReviews(); }} />}
      {quote && <QuoteForm p={p} onClose={() => setQuote(false)} />}
    </div>
  );
}
