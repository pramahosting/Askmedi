import { FormEvent, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check } from 'lucide-react';
import { api } from '../api';
import { useApp, money } from '../store';

const Page = ({ title, children }: { title: string; children: any }) => <div className="wrap pad narrow prose"><h1>{title}</h1>{children}</div>;

export function About() {
  const { meta } = useApp();
  return (
    <Page title={`About ${meta?.site.name || 'Askmedi'}`}>
      <p>Askmedi helps people find and compare healthcare. Search doctors and specialists, hospitals and medical centres, alternative treatment centres and practitioners, and medical tourism providers, then read ratings from other patients.</p>
      <h2>How ratings work</h2>
      <p>Signed-in members score a provider on the things that matter for that kind of care. For doctors that is knowledge, how well they explain, how well they listen, time spent, staff, cleanliness and wait time. Facilities and medical tourism providers have their own categories. The overall rating is the average of all published reviews.</p>
      <h2>For providers</h2>
      <p>Providers can claim their listing to keep details up to date, set opening hours, reply to reviews, add photos and a booking button. See <Link to="/pricing">plans</Link>.</p>
      <h2>Ask Medi</h2>
      <p>Ask Medi is an AI assistant that helps you work out what kind of provider to see and finds them in the directory. It gives general information only and is not a substitute for advice from a health professional.</p>
    </Page>
  );
}

const FAQS: [string, string][] = [
  ['Is Askmedi free?', 'Yes. Searching, reading and writing reviews is free for everyone. Providers can claim a free Basic listing or choose a paid plan with extra features.'],
  ['Who can write a review?', 'Anyone with an account can rate a provider once; you can edit or delete your own review at any time. Providers cannot rate their own listings.'],
  ['How do I claim my listing?', 'Find your listing, open it and choose "Claim this listing". Confirm your email first. Basic claims are checked by our team; paid plans become active after payment.'],
  ['My practice is not listed.', 'Use "Add a listing". We check every new listing before it is published.'],
  ['Can I remove a review I disagree with?', 'Reviews are removed only if they break our terms (for example false, abusive or not based on a real experience). Reply publicly instead, or contact us to report a review.'],
  ['Is Ask Medi giving medical advice?', 'No. It only suggests the type of provider and searches the directory. In an emergency call 000.'],
  ['How is my data used?', 'See the privacy policy. We never show your email to providers, and reviews show only your first name.'],
];
export function Faq() {
  return <Page title="Frequently asked questions">{FAQS.map(([q, a]) => <details key={q} className="faq"><summary>{q}</summary><p>{a}</p></details>)}</Page>;
}

export function Privacy() {
  return (
    <Page title="Privacy policy">
      <p className="muted">Template wording. Have it reviewed by your lawyer before going live.</p>
      <h2>What we collect</h2><p>Account details (name, email, optional phone), reviews you write, quote and contact requests you send, and basic usage data such as listing views (with IP address) used for statistics and abuse prevention.</p>
      <h2>How we use it</h2><p>To run the directory, show reviews (first name only), send account emails and codes, process provider payments through PayPal, and improve the service. AI features send the text you type, or published review text, to our AI provider (Groq) to generate a reply or summary.</p>
      <h2>Sharing</h2><p>Quote requests are sent to the provider you contact. Payment details are handled by PayPal and never stored by us. We do not sell personal information.</p>
      <h2>Your choices</h2><p>You can edit your profile, delete your reviews, and ask us to delete your account via the contact page.</p>
    </Page>
  );
}

export function Terms() {
  return (
    <Page title="Terms of use">
      <p className="muted">Template wording. Have it reviewed by your lawyer before going live.</p>
      <h2>Not medical advice</h2><p>Information on Askmedi, including Ask Medi AI answers, is general information only. Always seek advice from a qualified health professional. In an emergency call 000.</p>
      <h2>Reviews</h2><p>Reviews must describe your own genuine experience, must not be abusive, defamatory or include anyone's private health information, and must not be written by or on behalf of the provider. We may hold or remove reviews that break these rules.</p>
      <h2>Provider listings</h2><p>Providers claiming a listing confirm they are authorised to do so and that the information they publish is accurate. Paid plans run for the period shown and can be renewed; fees are not refundable except where required by law.</p>
      <h2>Liability</h2><p>Listings come from providers and public sources and may be out of date. We are not responsible for the services of any provider listed.</p>
    </Page>
  );
}

export function Contact() {
  const { user, toast } = useApp();
  const [v, setV] = useState({ name: user?.name || '', email: user?.email || '', subject: '', message: '' });
  const [sent, setSent] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    try { await api.post('/contact', v); setSent(true); } catch (err: any) { toast(err.message, 'err'); }
  };
  if (sent) return <Page title="Thank you"><p>Your message was sent. We usually reply within two business days.</p></Page>;
  return (
    <Page title="Contact us">
      <form onSubmit={submit}>
        <div className="grid2">
          <label className="field"><span>Name</span><input required value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} /></label>
          <label className="field"><span>Email</span><input required type="email" value={v.email} onChange={(e) => setV({ ...v, email: e.target.value })} /></label>
        </div>
        <label className="field"><span>Subject</span><input value={v.subject} onChange={(e) => setV({ ...v, subject: e.target.value })} /></label>
        <label className="field"><span>Message</span><textarea required rows={6} value={v.message} onChange={(e) => setV({ ...v, message: e.target.value })} /></label>
        <button className="btn">Send</button>
      </form>
    </Page>
  );
}

export function Pricing() {
  const { meta } = useApp();
  if (!meta) return null;
  return (
    <div className="wrap pad">
      <h1>For healthcare providers</h1>
      <p className="lead-sm">Claim your listing to keep your details accurate, reply to patients and stand out in search. Find your listing, open it and choose <strong>Claim this listing</strong>.</p>
      <div className="plans">
        {Object.entries(meta.plans).map(([k, pl]) => (
          <div key={k} className={`plan ${k === 'premium' ? 'featured-plan' : ''}`}>
            <strong>{pl.label}</strong>
            <span className="price">{pl.price ? money(meta, pl.price) : 'Free'}<small>{pl.price ? ` / ${pl.months} months` : ''}</small></span>
            <ul>{pl.features.map((f) => <li key={f}><Check size={14} /> {f}</li>)}</ul>
          </div>
        ))}
      </div>
      <div className="inline mt"><Link className="btn" to="/search">Find my listing</Link><Link className="btn btn-outline" to="/add-listing">My practice is not listed</Link></div>
    </div>
  );
}
