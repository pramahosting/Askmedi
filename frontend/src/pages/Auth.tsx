import { FormEvent, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { useApp } from '../store';

function useNext() {
  const [sp] = useSearchParams();
  const n = sp.get('next') || '/';
  return n.startsWith('/') && !n.startsWith('//') ? n : '/';
}

function DevCode({ code }: { code?: string }) {
  if (!code) return null;
  return <div className="alert info small">Email is not set up on this computer, so here is the code that would have been emailed: <strong>{code}</strong></div>;
}

export function Login() {
  const { setUser, toast } = useApp();
  const nav = useNavigate();
  const next = useNext();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [pending, setPending] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [devCode, setDevCode] = useState<string>();
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setErr(''); setBusy(true);
    try {
      if (pending) {
        const r = await api.post('/auth/login/verify', { pending, code });
        setUser(r.user); nav(next);
      } else {
        const r = await api.post('/auth/login', { email, password });
        if (r.twoFactor) { setPending(r.pending); setDevCode(r.devCode); toast('We emailed you a sign-in code.'); }
        else { setUser(r.user); nav(next); }
      }
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };
  return (
    <div className="auth-page">
      <form className="auth-card" onSubmit={submit}>
        <h1>{pending ? 'Enter your code' : 'Sign in'}</h1>
        {err && <div className="alert err">{err}</div>}
        {pending ? (
          <>
            <p>We sent a 6-digit code to your email.</p>
            <DevCode code={devCode} />
            <label className="field"><span>Code</span><input inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} required autoFocus /></label>
          </>
        ) : (
          <>
            <label className="field"><span>Email (or admin username)</span><input type="text" inputMode="email" autoCapitalize="none" autoCorrect="off" spellCheck={false} autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus /></label>
            <label className="field"><span>Password</span><input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required /></label>
          </>
        )}
        <button className="btn btn-block" disabled={busy}>{busy ? 'Please wait...' : pending ? 'Verify' : 'Sign in'}</button>
        <div className="auth-links"><Link to="/forgot-password">Forgot password?</Link><Link to={`/register?next=${encodeURIComponent(next)}`}>Create an account</Link></div>
      </form>
    </div>
  );
}

export function Register() {
  const { setUser } = useApp();
  const nav = useNavigate();
  const next = useNext();
  const [v, setV] = useState({ name: '', email: '', password: '' });
  const [stage, setStage] = useState<'form' | 'verify'>('form');
  const [devCode, setDevCode] = useState<string>();
  const [code, setCode] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setErr(''); setBusy(true);
    try {
      if (stage === 'form') {
        const r = await api.post('/auth/register', v);
        setUser(r.user); setDevCode(r.devCode); setStage('verify');
      } else {
        const r = await api.post('/auth/verify-email', { code });
        setUser(r.user); nav(next);
      }
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };
  return (
    <div className="auth-page">
      <form className="auth-card" onSubmit={submit}>
        <h1>{stage === 'form' ? 'Create your account' : 'Confirm your email'}</h1>
        {err && <div className="alert err">{err}</div>}
        {stage === 'form' ? (
          <>
            <label className="field"><span>Your name</span><input value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} required autoFocus /></label>
            <label className="field"><span>Email</span><input type="email" autoComplete="email" value={v.email} onChange={(e) => setV({ ...v, email: e.target.value })} required /></label>
            <label className="field"><span>Password</span><input type="password" autoComplete="new-password" minLength={8} value={v.password} onChange={(e) => setV({ ...v, password: e.target.value })} required />
              <small className="muted">At least 8 characters with letters and numbers.</small></label>
            <p className="small muted">By joining you agree to the <Link to="/terms">terms</Link> and <Link to="/privacy">privacy policy</Link>.</p>
          </>
        ) : (
          <>
            <p>We sent a 6-digit code to <strong>{v.email}</strong>. You can also do this later from My account.</p>
            <DevCode code={devCode} />
            <label className="field"><span>Code</span><input inputMode="numeric" value={code} onChange={(e) => setCode(e.target.value)} required autoFocus /></label>
          </>
        )}
        <button className="btn btn-block" disabled={busy}>{stage === 'form' ? 'Create account' : 'Confirm'}</button>
        {stage === 'verify' && <button type="button" className="link-btn" onClick={() => nav(next)}>Skip for now</button>}
        {stage === 'form' && <div className="auth-links"><span>Already a member?</span><Link to="/login">Sign in</Link></div>}
      </form>
    </div>
  );
}

export function Forgot() {
  const nav = useNavigate();
  const { toast } = useApp();
  const [email, setEmail] = useState('');
  const [stage, setStage] = useState<'email' | 'reset'>('email');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [devCode, setDevCode] = useState<string>();
  const [err, setErr] = useState('');
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setErr('');
    try {
      if (stage === 'email') { const r = await api.post('/auth/forgot-password', { email }); setDevCode(r.devCode); setStage('reset'); }
      else { await api.post('/auth/reset-password', { email, code, password }); toast('Password changed. Please sign in.'); nav('/login'); }
    } catch (e: any) { setErr(e.message); }
  };
  return (
    <div className="auth-page">
      <form className="auth-card" onSubmit={submit}>
        <h1>Reset your password</h1>
        {err && <div className="alert err">{err}</div>}
        {stage === 'email' ? (
          <label className="field"><span>Email</span><input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus /></label>
        ) : (
          <>
            <p>If an account exists for {email}, we emailed it a code.</p>
            <DevCode code={devCode} />
            <label className="field"><span>Code</span><input inputMode="numeric" value={code} onChange={(e) => setCode(e.target.value)} required /></label>
            <label className="field"><span>New password</span><input type="password" autoComplete="new-password" minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} required /></label>
          </>
        )}
        <button className="btn btn-block">{stage === 'email' ? 'Send code' : 'Change password'}</button>
        <div className="auth-links"><Link to="/login">Back to sign in</Link></div>
      </form>
    </div>
  );
}
