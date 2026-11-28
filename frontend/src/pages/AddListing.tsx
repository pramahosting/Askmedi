import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { useApp } from '../store';
import ProfileForm from '../components/ProfileForm';

export default function AddListing() {
  const { meta } = useApp();
  const [type, setType] = useState('doctor');
  const [done, setDone] = useState(false);
  if (!meta) return null;
  if (done) return (
    <div className="wrap pad narrow">
      <h1>Thank you</h1>
      <p>We will check the details and publish the listing. If it is your own practice, you can claim it once it is published.</p>
      <Link className="btn" to="/account">My account</Link>
    </div>
  );
  return (
    <div className="wrap pad">
      <h1>Add a listing</h1>
      <p className="muted">Know a doctor, clinic, therapist or medical tourism provider that is missing? Add the details you know. An administrator reviews every new listing before it is published.</p>
      <div className="seg big mb">
        {Object.entries(meta.types).map(([k, t]) => <button key={k} className={type === k ? 'on' : ''} onClick={() => setType(k)}>{t.label}</button>)}
      </div>
      <ProfileForm key={type} type={type} mode="suggest" submitLabel="Submit for review" onSubmit={async (data) => { await api.post('/listings/suggest', { ...data, type }); setDone(true); }} />
    </div>
  );
}
