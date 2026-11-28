import { FormEvent, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Check } from 'lucide-react';
import { api } from '../api';
import { useApp, money } from '../store';

export default function Claim() {
  const { id } = useParams();
  const [sp] = useSearchParams();
  const { meta, user, toast } = useApp();
  const nav = useNavigate();
  const [p, setP] = useState<any>(null);
  const [plan, setPlan] = useState(sp.get('plan') || 'standard');
  const [note, setNote] = useState('');
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  useEffect(() => { api.get(`/profiles/${id}`).then(setP).catch((e) => toast(e.message, 'err')); }, [id]);
  if (!p || !meta) return <div className="wrap pad">Loading...</div>;
  const renewal = p.canManage && p.is_claimed;

  const submit = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true);
    try {
      const r = await api.post('/my/claims', { profile_id: p.id, plan, note, renewal });
      if (r.awaitingApproval) { setDone('Thanks. We will check your claim and email you when it is approved, usually within two business days.'); return; }
      if (r.claim.status === 'active') { toast('Your listing is ready to manage.'); nav(`/my/listings/${p.id}`); return; }
      const pay = await api.post(`/my/claims/${r.claim.id}/pay`, {});
      if (pay.simulated) { toast('Payment simulated (PayPal is not set up on this computer). Plan is active.'); nav(`/my/listings/${p.id}`); return; }
      window.location.href = pay.approveUrl;
    } catch (err: any) { toast(err.message, 'err'); } finally { setBusy(false); }
  };

  if (done) return <div className="wrap pad narrow"><h1>Claim received</h1><p>{done}</p><Link to="/account" className="btn">Go to my account</Link></div>;
  return (
    <div className="wrap pad">
      <h1>{renewal ? 'Renew or upgrade' : 'Claim'} {p.name}</h1>
      {!user!.emailVerified && <div className="alert warn">Please <Link to="/account">confirm your email address</Link> before claiming.</div>}
      {p.is_claimed && !p.canManage && <div className="alert err">This listing has already been claimed. <Link to="/contact">Contact us</Link> if this is wrong.</div>}
      <form onSubmit={submit}>
        <div className="plans">
          {Object.entries(meta.plans).map(([k, pl]) => (
            <label key={k} className={`plan ${plan === k ? 'on' : ''} ${k === 'premium' ? 'featured-plan' : ''}`}>
              <input type="radio" name="plan" value={k} checked={plan === k} onChange={() => setPlan(k)} />
              <strong>{pl.label}</strong>
              <span className="price">{pl.price ? money(meta, pl.price) : 'Free'}<small>{pl.price ? ` / ${pl.months} months` : ''}</small></span>
              <ul>{pl.features.map((f) => <li key={f}><Check size={14} /> {f}</li>)}</ul>
            </label>
          ))}
        </div>
        {!renewal && (
          <label className="field"><span>How are you connected to this listing? (helps us verify you)</span>
            <textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. I am the practice manager. AHPRA registration number..." />
          </label>
        )}
        <label className="check"><input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} required /> I am authorised to manage this listing and I agree to the <Link to="/terms">terms</Link>.</label>
        <div className="form-actions">
          <button className="btn" disabled={busy || !agree || (p.is_claimed && !p.canManage)}>
            {busy ? 'Please wait...' : meta.plans[plan].price ? `Pay ${money(meta, meta.plans[plan].price)} with PayPal` : renewal ? 'Renew free plan' : 'Submit claim'}
          </button>
        </div>
        {meta.plans[plan].price > 0 && !meta.payments.paypal && <p className="small muted">PayPal is not set up yet. On a local computer the payment is simulated so you can try the flow.</p>}
      </form>
    </div>
  );
}

export function PaymentReturn() {
  const { result } = useParams();
  const [sp] = useSearchParams();
  const { setUser } = useApp();
  const [state, setState] = useState<'working' | 'ok' | 'err' | 'cancelled'>('working');
  const [msg, setMsg] = useState('');
  const once = useRef(false);
  useEffect(() => {
    if (once.current) return; once.current = true;
    const pid = sp.get('payment');
    if (result === 'cancel') { api.post(`/my/payments/${pid}/cancel`).catch(() => {}); setState('cancelled'); return; }
    api.post(`/my/payments/${pid}/capture`, { token: sp.get('token') })
      .then(async () => { setState('ok'); setUser((await api.get('/auth/me')).user); })
      .catch((e) => { setState('err'); setMsg(e.message); });
  }, []);
  return (
    <div className="wrap pad narrow">
      {state === 'working' && <h1>Confirming your payment...</h1>}
      {state === 'ok' && <><h1>Payment received</h1><p>Your plan is active. A receipt has been emailed to you.</p><Link className="btn" to="/my/listings">Manage my listings</Link></>}
      {state === 'cancelled' && <><h1>Payment cancelled</h1><p>No money was taken. You can try again at any time.</p><Link className="btn" to="/my/listings">Back</Link></>}
      {state === 'err' && <><h1>Payment not completed</h1><p>{msg}</p><Link className="btn" to="/contact">Contact us</Link></>}
    </div>
  );
}
