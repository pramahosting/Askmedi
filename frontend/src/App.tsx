import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Link, NavLink, Route, Routes, useNavigate, Navigate, useLocation } from 'react-router-dom';
import { Menu, X, UserRound, LogOut, Shield, Building2, Sparkles, ChevronDown, ChevronUp } from 'lucide-react';
import { useApp } from './store';
import { api } from './api';
import Home from './pages/Home';
import Search from './pages/Search';
import Profile from './pages/Profile';
import { Login, Register, Forgot } from './pages/Auth';
import Account from './pages/Account';
import { MyListings, ManageListing } from './pages/Owner';
import Claim, { PaymentReturn } from './pages/Claim';
import AddListing from './pages/AddListing';
import { About, Faq, Privacy, Terms, Contact, Pricing } from './pages/Static';
import AskMedi from './components/AskMedi';

const Admin = lazy(() => import('./admin/Admin'));

function TypeLink({ types, children }: { types: string; children: any }) {
  const loc = useLocation();
  const active = loc.pathname === '/search' && new URLSearchParams(loc.search).get('types') === types;
  return <Link to={`/search?types=${types}`} className={active ? 'active' : ''}>{children}</Link>;
}

function Wordmark({ name }: { name?: string }) {
  const n = name || 'Askmedi';
  if (!/^askmedi$/i.test(n)) return <span className="wordmark">{n}</span>;
  return <span className="wordmark"><span className="wm-ask">Ask</span><span className="wm-medi">medi</span></span>;
}

function UserMenu({ user, onLogout }: { user: any; onLogout: () => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const loc = useLocation();
  useEffect(() => setOpen(false), [loc.pathname]);
  useEffect(() => {
    const h = (e: MouseEvent | TouchEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', h); document.addEventListener('touchstart', h);
    return () => { document.removeEventListener('mousedown', h); document.removeEventListener('touchstart', h); };
  }, []);
  return (
    <div className={`user-menu ${open ? 'open' : ''}`} ref={ref}>
      <button type="button" className="link-btn user-btn" aria-haspopup="menu" aria-expanded={open} onClick={(e) => { e.stopPropagation(); setOpen(!open); }}>
        <UserRound size={16} /> <span className="user-name">{user.name}</span> {open ? <ChevronUp size={16} className="chev" /> : <ChevronDown size={16} className="chev" />}
      </button>
      {open && (
        <div className="user-dropdown" role="menu">
          {user.role === 'admin' && <Link to="/admin" role="menuitem"><Shield size={16} /> Admin console</Link>}
          {(user.role === 'owner' || user.role === 'admin') && <Link to="/my/listings" role="menuitem"><Building2 size={16} /> My listings</Link>}
          <Link to="/account" role="menuitem"><UserRound size={16} /> My account</Link>
          <button type="button" className="link-btn" role="menuitem" onClick={onLogout}><LogOut size={16} /> Sign out</button>
        </div>
      )}
    </div>
  );
}

function Header() {
  const { user, setUser, meta } = useApp();
  const [open, setOpen] = useState(false);
  const nav = useNavigate();
  const logout = async () => { await api.post('/auth/logout'); setUser(null); nav('/'); };
  const close = () => setOpen(false);
  return (
    <header className="site-header">
      <div className="wrap header-row">
        <Link to="/" className="brand" onClick={close}>
          <img src="/brand/askmedi-logo.png" alt="" className="brand-logo" width="73" height="40" /><Wordmark name={meta?.site.name} />
        </Link>
        <button className="icon-btn menu-btn" aria-label="Menu" onClick={() => setOpen(!open)}>{open ? <X /> : <Menu />}</button>
        <nav className={`main-nav ${open ? 'open' : ''}`} onClick={close}>
          <TypeLink types="doctor">Doctors</TypeLink>
          <TypeLink types="facility">Facilities</TypeLink>
          <TypeLink types="alt_centre,alt_practitioner">Alternative</TypeLink>
          <TypeLink types="tourism">Medical tourism</TypeLink>
          <NavLink to="/pricing">For providers</NavLink>
          <span className="nav-sep" />
          {user ? (
            <UserMenu user={user} onLogout={logout} />
          ) : (
            <>
              <NavLink to="/login">Sign in</NavLink>
              <Link to="/register" className="btn btn-sm">Join free</Link>
            </>
          )}
        </nav>
      </div>
    </header>
  );
}

function Footer() {
  const { meta } = useApp();
  return (
    <footer className="site-footer">
      <div className="wrap footer-grid">
        <div>
          <div className="brand"><img src="/brand/askmedi-logo.png" alt="" className="brand-logo" width="73" height="40" /><Wordmark name={meta?.site.name} /></div>
          <p className="muted">{meta?.site.tagline}</p>
          <p className="muted small">Askmedi gives general information only and is not a substitute for professional medical advice. In an emergency call 000.</p>
        </div>
        <div>
          <h4>Find care</h4>
          <Link to="/search?types=doctor">Doctors</Link>
          <Link to="/search?types=facility">Medical facilities</Link>
          <Link to="/search?types=alt_centre,alt_practitioner">Alternative treatment</Link>
          <Link to="/search?types=tourism">Medical tourism</Link>
        </div>
        <div>
          <h4>Providers</h4>
          <Link to="/pricing">Claim your listing</Link>
          <Link to="/add-listing">Add a listing</Link>
          <Link to="/my/listings">My listings</Link>
        </div>
        <div>
          <h4>Askmedi</h4>
          <Link to="/about">About</Link>
          <Link to="/faq">FAQ</Link>
          <Link to="/contact">Contact</Link>
          <Link to="/privacy">Privacy</Link>
          <Link to="/terms">Terms</Link>
        </div>
      </div>
      <div className="wrap small muted copyright">© {new Date().getFullYear()} {meta?.site.name || 'Askmedi'}</div>
    </footer>
  );
}

function RequireRole({ role, children }: { role?: 'admin' | 'owner'; children: any }) {
  const { user, ready } = useApp();
  if (!ready) return <div className="wrap pad">Loading...</div>;
  if (!user) return <Navigate to={`/login?next=${encodeURIComponent(location.pathname + location.search)}`} replace />;
  if (role === 'admin' && user.role !== 'admin') return <div className="wrap pad"><h2>Administrators only</h2></div>;
  return children;
}

export default function App() {
  const { meta, ready } = useApp();
  const [askOpen, setAskOpen] = useState(false);
  if (ready && !meta) return <div className="wrap pad"><h2>Askmedi is starting</h2><p>The server is not reachable yet. Refresh in a few seconds.</p></div>;
  return (
    <div className="app">
      <Header />
      <main>
        <Routes>
          <Route path="/" element={<Home onAsk={() => setAskOpen(true)} />} />
          <Route path="/search" element={<Search />} />
          <Route path="/p/:id/*" element={<Profile />} />
          <Route path="/login" element={<Login />} />
          <Route path="/register" element={<Register />} />
          <Route path="/forgot-password" element={<Forgot />} />
          <Route path="/account" element={<RequireRole><Account /></RequireRole>} />
          <Route path="/my/listings" element={<RequireRole><MyListings /></RequireRole>} />
          <Route path="/my/listings/:id" element={<RequireRole><ManageListing /></RequireRole>} />
          <Route path="/claim/:id" element={<RequireRole><Claim /></RequireRole>} />
          <Route path="/payment/:result" element={<RequireRole><PaymentReturn /></RequireRole>} />
          <Route path="/add-listing" element={<RequireRole><AddListing /></RequireRole>} />
          <Route path="/admin/*" element={<RequireRole role="admin"><Suspense fallback={<div className="wrap pad">Loading...</div>}><Admin /></Suspense></RequireRole>} />
          <Route path="/about" element={<About />} />
          <Route path="/faq" element={<Faq />} />
          <Route path="/privacy" element={<Privacy />} />
          <Route path="/terms" element={<Terms />} />
          <Route path="/contact" element={<Contact />} />
          <Route path="/pricing" element={<Pricing />} />
          <Route path="*" element={<div className="wrap pad"><h2>Page not found</h2><Link to="/">Go home</Link></div>} />
        </Routes>
      </main>
      <Footer />
      {meta?.ai.available && !askOpen && (
        <button className="ask-fab" onClick={() => setAskOpen(true)} aria-label="Ask Medi assistant"><Sparkles size={20} /> Ask</button>
      )}
      {askOpen && <AskMedi onClose={() => setAskOpen(false)} />}
    </div>
  );
}
