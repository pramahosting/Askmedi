import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Stethoscope, Hospital, Leaf, HandHeart, Plane, Sparkles, Search, Star, BadgeCheck } from 'lucide-react';
import { api } from '../api';
import { useApp } from '../store';
import SearchBar from '../components/SearchBar';
import { Stars, Badges } from '../components/ui';
import { Avatar } from '../components/ResultCard';

const ICONS: Record<string, any> = { doctor: Stethoscope, facility: Hospital, alt_centre: Leaf, alt_practitioner: HandHeart, tourism: Plane };

export default function Home({ onAsk }: { onAsk: () => void }) {
  const { meta } = useApp();
  const [stats, setStats] = useState<any>(null);
  const [featured, setFeatured] = useState<any[]>([]);
  useEffect(() => {
    api.get('/stats').then(setStats).catch(() => {});
    api.get('/featured').then((r) => setFeatured(r.items)).catch(() => {});
  }, []);
  const popular = ['General Practice', 'Dermatology', 'Physiotherapy', 'Paediatrics', 'Dentistry', 'Chiropractic', 'Massage Therapy', 'Cardiology'];
  return (
    <>
      <section className="hero">
        <video className="hero-media" autoPlay muted loop playsInline preload="metadata" poster="/brand/hero-poster.jpg" aria-hidden="true">
          <source src="/brand/hero.mp4" type="video/mp4" />
        </video>
        <div className="hero-shade" aria-hidden="true" />
        <div className="wrap hero-inner">
          <h1>{meta?.site.tagline || 'Find healthcare you can trust'}</h1>
          <p className="lead">Search doctors, hospitals, clinics, alternative therapists and medical tourism providers. Read honest patient ratings and compare.</p>
          <SearchBar autoDetect />
          <div className="popular">
            <span className="muted">Popular:</span>
            {popular.map((p) => <Link key={p} to={`/search?q=${encodeURIComponent(p)}`} className="chip">{p}</Link>)}
          </div>
          {meta?.ai.available && (
            <button className="ask-banner" onClick={onAsk}>
              <Sparkles size={20} /> <span><strong>Not sure who to see?</strong> Describe your symptoms to Ask Medi and it will suggest the right kind of provider.</span>
            </button>
          )}
        </div>
      </section>

      <section className="wrap section">
        <h2>Browse by type</h2>
        <div className="type-tiles">
          {meta && Object.entries(meta.types).map(([k, t]) => {
            const Icon = ICONS[k];
            return (
              <Link key={k} to={`/search?types=${k}`} className={`type-tile t-${k}`}>
                <Icon size={28} />
                <strong>{t.plural}</strong>
                <span className="muted small">{t.blurb}</span>
                {stats && <span className="small">{stats.byType[k] || 0} listed</span>}
              </Link>
            );
          })}
        </div>
      </section>

      <section className="how">
        <div className="wrap">
          <h2 className="how-title">How Askmedi works</h2>
          <img src="/brand/how-askmedi.png" alt="Search for a provider, compare patient ratings, then choose and book" className="how-banner" loading="lazy" />
        </div>
        <div className="wrap how-grid">
          <div><Search size={26} /><h3>Search</h3><p>By name, specialty, condition or procedure, near you or anywhere in the world.</p></div>
          <div><Star size={26} /><h3>Compare ratings</h3><p>Patients score each provider on what matters: knowledge, communication, wait time, cleanliness and more.</p></div>
          <div><BadgeCheck size={26} /><h3>Choose with confidence</h3><p>Verified providers keep their details up to date and reply to patient feedback.</p></div>
        </div>
      </section>

      {featured.length > 0 && (
        <section className="wrap section">
          <h2>Highly rated</h2>
          <div className="featured">
            {featured.map((p) => (
              <Link key={p.id} to={`/p/${p.id}`} className="feat-card">
                <Avatar p={p} size={52} />
                <div>
                  <strong>{p.name}</strong> <Badges p={p} />
                  <div className="muted small">{[p.specialty || meta?.types[p.type]?.label, p.suburb || p.country].filter(Boolean).join(' · ')}</div>
                  <Stars value={p.rating_avg} count={p.rating_count} size={13} />
                </div>
              </Link>
            ))}
          </div>
        </section>
      )}

      <section className="cta-band">
        <div className="wrap cta-row">
          <div>
            <h2>Are you a healthcare provider?</h2>
            <p>Claim your free listing, keep your details current, reply to reviews and reach more patients.</p>
          </div>
          <div className="cta-actions">
            <Link to="/pricing" className="btn btn-light">Claim your listing</Link>
            <Link to="/add-listing" className="btn btn-outline-light">Add a missing listing</Link>
          </div>
        </div>
      </section>
    </>
  );
}
