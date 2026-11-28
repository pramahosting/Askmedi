import { FormEvent, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { useApp, fmtDate } from '../store';
import { Stars, Empty } from '../components/ui';

export default function Account() {
  const { user, setUser, toast, meta } = useApp();
  const [name, setName] = useState(user!.name);
  const [phone, setPhone] = useState(user!.phone || '');
  const [pw, setPw] = useState({ current: '', password: '' });
  const [code, setCode] = useState('');
  const [devCode, setDevCode] = useState<string>();
  const [reviews, setReviews] = useState<any[]>([]);
  const [listings, setListings] = useState<any>(null);
  useEffect(() => {
    api.get('/my/reviews').then((r) => setReviews(r.items));
    api.get('/my/listings').then(setListings);
  }, []);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    try { setUser((await api.patch('/auth/me', { name, phone })).user); toast('Saved.'); } catch (err: any) { toast(err.message, 'err'); }
  };
  const changePw = async (e: FormEvent) => {
    e.preventDefault();
    try { await api.post('/auth/change-password', pw); setPw({ current: '', password: '' }); toast('Password changed.'); } catch (err: any) { toast(err.message, 'err'); }
  };
  const sendCode = async () => { const r = await api.post('/auth/verify-email/send'); setDevCode(r.devCode); toast('Code sent to your email.'); };
  const verify = async (e: FormEvent) => {
    e.preventDefault();
    try { setUser((await api.post('/auth/verify-email', { code })).user); toast('Email confirmed.'); } catch (err: any) { toast(err.message, 'err'); }
  };
  const toggle2fa = async () => {
    try { setUser((await api.patch('/auth/me', { twoFactor: !user!.twoFactor })).user); toast(user!.twoFactor ? 'Two-step sign-in turned off.' : 'Two-step sign-in turned on.'); } catch (err: any) { toast(err.message, 'err'); }
  };
  const delReview = async (id: number) => {
    if (!confirm('Delete this review?')) return;
    await api.del(`/ratings/${id}`); setReviews(reviews.filter((r) => r.id !== id));
  };

  return (
    <div className="wrap pad account">
      <h1>My account</h1>
      <div className="grid2 gap">
        <section className="card">
          <h2>Profile</h2>
          <form onSubmit={save}>
            <label className="field"><span>Name</span><input value={name} onChange={(e) => setName(e.target.value)} required /></label>
            <label className="field"><span>Email</span><input value={user!.email} disabled /></label>
            <label className="field"><span>Phone</span><input value={phone} onChange={(e) => setPhone(e.target.value)} /></label>
            <button className="btn btn-sm">Save</button>
          </form>
        </section>
        <section className="card">
          <h2>Security</h2>
          {!user!.emailVerified ? (
            <form onSubmit={verify} className="mb">
              <p><strong>Your email is not confirmed.</strong> Confirm it to claim listings and turn on two-step sign-in.</p>
              {devCode && <div className="alert info small">Email is not set up on this computer. Code: <strong>{devCode}</strong></div>}
              <div className="inline"><button type="button" className="btn btn-sm btn-outline" onClick={sendCode}>Send code</button><input placeholder="6-digit code" value={code} onChange={(e) => setCode(e.target.value)} /><button className="btn btn-sm">Confirm</button></div>
            </form>
          ) : <p className="muted">Email confirmed.</p>}
          <label className="check"><input type="checkbox" checked={user!.twoFactor} onChange={toggle2fa} /> Two-step sign-in (a code is emailed each time you sign in)</label>
          <form onSubmit={changePw} className="mt">
            <h3>Change password</h3>
            <label className="field"><span>Current password</span><input type="password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} required /></label>
            <label className="field"><span>New password</span><input type="password" minLength={8} value={pw.password} onChange={(e) => setPw({ ...pw, password: e.target.value })} required /></label>
            <button className="btn btn-sm">Change password</button>
          </form>
        </section>
      </div>

      <section className="card">
        <div className="row-between"><h2>My listings</h2><Link to="/add-listing" className="btn btn-sm btn-outline">Add a listing</Link></div>
        {listings?.items.length ? (
          <ul className="linked">{listings.items.map((l: any) => <li key={l.id}><Link to={`/my/listings/${l.id}`}>{l.name}</Link> <span className="muted small">{meta?.types[l.type]?.label} · {l.plan || 'no plan'}{l.claim_expires_at ? ` · renews ${fmtDate(l.claim_expires_at)}` : ''}</span></li>)}</ul>
        ) : <p className="muted">You don't manage any listings. Providers can <Link to="/pricing">claim their listing</Link>.</p>}
        {listings?.claims.filter((c: any) => c.status === 'pending').map((c: any) => <p key={c.id} className="small">Claim for <strong>{c.name}</strong> ({c.plan}) is pending.</p>)}
        {listings?.suggested.length > 0 && <><h3>Listings you suggested</h3><ul>{listings.suggested.map((s: any) => <li key={s.id}>{s.name} <span className="muted small">{s.is_pub ? 'published' : 'awaiting approval'}</span></li>)}</ul></>}
      </section>

      <section className="card">
        <h2>My reviews</h2>
        {reviews.length ? reviews.map((r) => (
          <div key={r.id} className="review">
            <div className="row-between"><div><Link to={`/p/${r.profile_id}`}><strong>{r.name}</strong></Link> <Stars value={r.overall} /></div><span className="small muted">{fmtDate(r.created_at)}{r.is_hld ? ' · awaiting approval' : ''}</span></div>
            {r.comment && <p>{r.comment}</p>}
            <button className="link-btn" onClick={() => delReview(r.id)}>Delete</button>
          </div>
        )) : <Empty>You haven't written any reviews yet.</Empty>}
      </section>
    </div>
  );
}
