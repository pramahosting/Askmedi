// Master data (always) and fictional sample listings (local evaluation only,
// LOAD_SAMPLE_DATA=true). Sample listings are flagged is_sample and can be
// removed from Admin Console > Listings (filter "sample").
import { pathToFileURL } from 'node:url';
import { db, connect } from './db.js';
import { config } from './config.js';
import { DEFAULT_LOOKUPS } from './catalog.js';
import { saveProfile, recomputeRatings } from './services/profiles.js';
import { hashPassword } from './services/auth.js';

const SPECIALTIES = [
  ['General Practice', ['doctor', 'facility']], ['Cardiology', ['doctor', 'facility', 'tourism']], ['Dermatology', ['doctor', 'facility']],
  ['Obstetrics and Gynaecology', ['doctor', 'facility', 'tourism']], ['Paediatrics', ['doctor', 'facility']], ['Orthopaedic Surgery', ['doctor', 'facility', 'tourism']],
  ['Psychiatry', ['doctor', 'facility']], ['Psychology', ['doctor', 'alt_practitioner']], ['Ophthalmology', ['doctor', 'facility', 'tourism']],
  ['Ear, Nose and Throat', ['doctor', 'facility']], ['Gastroenterology', ['doctor', 'facility']], ['Endocrinology', ['doctor']],
  ['Neurology', ['doctor', 'facility']], ['Oncology', ['doctor', 'facility', 'tourism']], ['Urology', ['doctor', 'facility']],
  ['Plastic and Cosmetic Surgery', ['doctor', 'facility', 'tourism']], ['Dentistry', ['doctor', 'facility', 'tourism']], ['Physiotherapy', ['alt_practitioner', 'alt_centre', 'doctor']],
  ['Emergency Medicine', ['facility', 'doctor']], ['Radiology', ['facility', 'doctor']], ['Sports Medicine', ['doctor']],
  ['IVF and Fertility', ['facility', 'tourism', 'doctor']], ['Bariatric Surgery', ['tourism', 'facility']], ['Organ Transplant', ['tourism', 'facility']],
  ['Massage Therapy', ['alt_practitioner', 'alt_centre']], ['Chiropractic', ['alt_practitioner', 'alt_centre']], ['Acupuncture', ['alt_practitioner', 'alt_centre']],
  ['Naturopathy', ['alt_practitioner', 'alt_centre']], ['Ayurveda', ['alt_practitioner', 'alt_centre', 'tourism']], ['Traditional Chinese Medicine', ['alt_practitioner', 'alt_centre']],
  ['Osteopathy', ['alt_practitioner', 'alt_centre']], ['Homeopathy', ['alt_practitioner', 'alt_centre']], ['Yoga Therapy', ['alt_practitioner', 'alt_centre']],
  ['Nutrition and Dietetics', ['alt_practitioner', 'doctor']], ['Podiatry', ['alt_practitioner', 'doctor']],
];
const CONDITIONS = [
  ['Asthma', 'C'], ['Diabetes', 'C'], ['High blood pressure', 'C'], ['Back pain', 'C'], ['Migraine', 'C'], ['Anxiety', 'C'], ['Depression', 'C'],
  ['Eczema', 'C'], ['Arthritis', 'C'], ['Pregnancy care', 'C'], ['Skin cancer', 'C'], ['Sports injury', 'C'], ['Infertility', 'C'],
  ['Knee replacement', 'P'], ['Hip replacement', 'P'], ['Cataract surgery', 'P'], ['LASIK', 'P'], ['Dental implants', 'P'], ['Skin check', 'P'],
  ['Colonoscopy', 'P'], ['Heart bypass', 'P'], ['Angioplasty', 'P'], ['IVF cycle', 'P'], ['Gastric sleeve', 'P'], ['Rhinoplasty', 'P'], ['Remedial massage', 'P'], ['Spinal adjustment', 'P'],
];

export async function seedMasters() {
  const have = await db.one('SELECT count(*)::int AS n FROM specialties');
  if (have.n === 0) {
    for (const [i, [name, groups]] of SPECIALTIES.entries()) {
      await db.query('INSERT INTO specialties(name, group_types, sort) VALUES ($1,$2,$3) ON CONFLICT (name) DO NOTHING', [name, groups, i]);
    }
    for (const [name, kind] of CONDITIONS) await db.query('INSERT INTO conditions(name, kind) VALUES ($1,$2) ON CONFLICT DO NOTHING', [name, kind]);
  }
  const lk = await db.one('SELECT count(*)::int AS n FROM lookups');
  if (lk.n === 0) {
    for (const [group, values] of Object.entries(DEFAULT_LOOKUPS)) {
      for (const [i, v] of values.entries()) await db.query('INSERT INTO lookups(group_key, value, label, sort) VALUES ($1,$2,$2,$3) ON CONFLICT DO NOTHING', [group, v, i]);
    }
  }
}

const CITIES = {
  sydney: { suburb: 'Sydney', state: 'NSW', postcode: '2000', lat: -33.8688, lng: 151.2093 },
  parramatta: { suburb: 'Parramatta', state: 'NSW', postcode: '2150', lat: -33.8150, lng: 151.0011 },
  bondi: { suburb: 'Bondi Junction', state: 'NSW', postcode: '2022', lat: -33.8917, lng: 151.2500 },
  melbourne: { suburb: 'Melbourne', state: 'VIC', postcode: '3000', lat: -37.8136, lng: 144.9631 },
  carlton: { suburb: 'Carlton', state: 'VIC', postcode: '3053', lat: -37.8001, lng: 144.9671 },
  ferntree: { suburb: 'Ferntree Gully', state: 'VIC', postcode: '3156', lat: -37.8955, lng: 145.2831 },
  brisbane: { suburb: 'Brisbane City', state: 'QLD', postcode: '4000', lat: -27.4698, lng: 153.0251 },
  southport: { suburb: 'Southport', state: 'QLD', postcode: '4215', lat: -27.9670, lng: 153.4000 },
  perth: { suburb: 'Perth', state: 'WA', postcode: '6000', lat: -31.9505, lng: 115.8605 },
  adelaide: { suburb: 'Adelaide', state: 'SA', postcode: '5000', lat: -34.9285, lng: 138.6007 },
  hobart: { suburb: 'Hobart', state: 'TAS', postcode: '7000', lat: -42.8821, lng: 147.3272 },
  canberra: { suburb: 'Canberra', state: 'ACT', postcode: '2601', lat: -35.2809, lng: 149.1300 },
};
const jitter = (n) => Math.round((n + (Math.random() - 0.5) * 0.02) * 1e6) / 1e6;
const at = (c, street) => ({ ...CITIES[c], lat: jitter(CITIES[c].lat), lng: jitter(CITIES[c].lng), street, country: 'Australia' });

const SAMPLE = [
  ['doctor', 'Dr Amelia Hart', 'General Practice', 'sydney', '120 George St', { gender: 'Female', accepting_new_patients: true, telehealth: true, details: { languages: ['English', 'French'], areas_of_expertise: ["Women's health", 'Preventive care'] } }],
  ['doctor', 'Dr Rahul Menon', 'Cardiology', 'parramatta', '45 Church St', { gender: 'Male', accepting_new_patients: true, details: { languages: ['English', 'Hindi', 'Malayalam'], procedures_performed: ['Echocardiogram', 'Stress test'] } }],
  ['doctor', 'Dr Sophie Nguyen', 'Dermatology', 'bondi', '500 Oxford St', { gender: 'Female', accepting_new_patients: false, details: { languages: ['English', 'Vietnamese'], procedures_performed: ['Skin check', 'Mole removal'] } }],
  ['doctor', 'Dr James O\'Connor', 'Orthopaedic Surgery', 'melbourne', '88 Collins St', { gender: 'Male', accepting_new_patients: true, details: { procedures_performed: ['Knee replacement', 'Hip replacement', 'Arthroscopy'] } }],
  ['doctor', 'Dr Priya Shah', 'Paediatrics', 'carlton', '12 Lygon St', { gender: 'Female', accepting_new_patients: true, telehealth: true, details: { languages: ['English', 'Gujarati'] } }],
  ['doctor', 'Dr Michael Chen', 'General Practice', 'ferntree', '89 Blackwood Park Rd', { gender: 'Male', accepting_new_patients: true, details: { languages: ['English', 'Mandarin'] } }],
  ['doctor', 'Dr Hannah Brooks', 'Obstetrics and Gynaecology', 'brisbane', '200 Adelaide St', { gender: 'Female', accepting_new_patients: true } ],
  ['doctor', 'Dr Liam Walker', 'Psychiatry', 'perth', '15 St Georges Tce', { gender: 'Male', telehealth: true, accepting_new_patients: true }],
  ['doctor', 'Dr Grace Kim', 'Ophthalmology', 'adelaide', '70 North Tce', { gender: 'Female', details: { procedures_performed: ['Cataract surgery', 'LASIK'] } }],
  ['doctor', 'Dr Ethan Wright', 'Sports Medicine', 'southport', '3 Scarborough St', { gender: 'Male', accepting_new_patients: true }],
  ['doctor', 'Dr Olivia Taylor', 'Endocrinology', 'hobart', '40 Elizabeth St', { gender: 'Female', telehealth: true }],
  ['doctor', 'Dr Noah Patel', 'General Practice', 'canberra', '1 Northbourne Ave', { gender: 'Male', accepting_new_patients: true }],
  ['facility', 'Harbourside Medical Centre', 'General Practice', 'sydney', '1 Circular Quay', { telehealth: true, details: { primary_services: 'General practice, pathology, vaccinations', facility_type: 'Medical centre', billing_options: ['Bulk billing', 'Mixed billing'], appointments: ['Walk-ins welcome', 'Online booking'], facilities: ['Pathology on site', 'Wheelchair access', 'Pharmacy on site'] } }],
  ['facility', 'Westmead Day Surgery', 'Orthopaedic Surgery', 'parramatta', '10 Hawkesbury Rd', { details: { primary_services: 'Day surgery, orthopaedics, endoscopy', facility_type: 'Day surgery', beds_available: true, beds: 24, operating_rooms: 4, billing_options: ['Private billing', 'Health fund gap cover'] } }],
  ['facility', 'Yarra Valley Private Hospital', 'Cardiology', 'melbourne', '300 Victoria Pde', { details: { primary_services: 'Cardiac, oncology, maternity', facility_type: 'Private hospital', beds_available: true, beds: 180, icu_beds: 16, operating_rooms: 9, facilities: ['Emergency department', 'Parking', 'Cafe', 'Interpreter services'] } }],
  ['facility', 'Riverside Imaging', 'Radiology', 'brisbane', '55 Eagle St', { details: { primary_services: 'X-ray, ultrasound, CT, MRI', facility_type: 'Diagnostic / imaging', billing_options: ['Bulk billing'], appointments: ['Same-day appointments'] } }],
  ['facility', 'Swan River Family Clinic', 'General Practice', 'perth', '99 Hay St', { telehealth: true, details: { primary_services: 'Family medicine, skin checks, travel vaccines', facility_type: 'Medical centre', billing_options: ['Mixed billing'] } }],
  ['facility', 'Adelaide Fertility Clinic', 'IVF and Fertility', 'adelaide', '20 King William St', { details: { primary_services: 'IVF, egg freezing, fertility testing', facility_type: 'Specialist clinic' } }],
  ['alt_centre', 'Lotus Ayurveda Wellness', 'Ayurveda', 'carlton', '30 Rathdowne St', { details: { primary_services: 'Ayurvedic consultations, Panchakarma, yoga', facility_type: 'Wellness centre', facilities: ['Wi-Fi', 'Public transport nearby'] } }],
  ['alt_centre', 'Eastern Harmony TCM Clinic', 'Traditional Chinese Medicine', 'sydney', '8 Dixon St', { details: { primary_services: 'Acupuncture, herbal medicine, cupping', facility_type: 'Allied health clinic' } }],
  ['alt_centre', 'Coastal Chiropractic & Physio', 'Chiropractic', 'southport', '18 Nerang St', { details: { primary_services: 'Chiropractic, physiotherapy, remedial massage', facility_type: 'Allied health clinic', billing_options: ['Health fund gap cover'] } }],
  ['alt_practitioner', 'Julia Andrews', 'Massage Therapy', 'melbourne', '210 Bourke St', { gender: 'Female', accepting_new_patients: true, details: { areas_of_expertise: ['Remedial massage', 'Pregnancy massage'] } }],
  ['alt_practitioner', 'Daniel Rossi', 'Chiropractic', 'bondi', '77 Spring St', { gender: 'Male', accepting_new_patients: true }],
  ['alt_practitioner', 'Mei Lin Wong', 'Acupuncture', 'brisbane', '14 Wickham St', { gender: 'Female', details: { languages: ['English', 'Cantonese'] } }],
  ['alt_practitioner', 'Sarah Fitzgerald', 'Naturopathy', 'hobart', '5 Salamanca Pl', { gender: 'Female', telehealth: true }],
  ['alt_practitioner', 'Arjun Rao', 'Yoga Therapy', 'perth', '60 Beaufort St', { gender: 'Male', telehealth: true }],
];
const TOURISM = [
  ['Siam Care International Hospital', 'Bangkok', 'Thailand', 13.7563, 100.5018, { is_agent: false, primary_services: 'Orthopaedics, cardiac surgery, cosmetic surgery', procedures_offered: ['Knee replacement', 'Heart bypass', 'Rhinoplasty'], destination_countries: ['Thailand'], languages: ['English', 'Thai', 'Arabic'], has_hospital: true, beds: 400, international_desk: true, visa_assistance: true, travel_desk: true, video_consult: true, accreditation: true, accreditation_details: 'International accreditation (sample data)', hotels_nearby: [{ name: 'Riverside Residence', class: '4 star', price: 'AUD 120', distance: '0.5 km' }], sightseeing: [{ place: 'Grand Palace', distance: '6 km', transport: 'Taxi, river boat' }], connectivity: [{ mode: 'Airport', name: 'Suvarnabhumi', distance: '30 km' }] }],
  ['Malaya MedTravel', 'Kuala Lumpur', 'Malaysia', 3.1390, 101.6869, { is_agent: true, primary_services: 'Treatment packages, hospital matching, travel arrangements', procedures_offered: ['IVF cycle', 'Dental implants', 'Health screening'], destination_countries: ['Malaysia', 'Singapore'], languages: ['English', 'Malay', 'Mandarin'], visa_assistance: true, travel_desk: true, appointment_booking: true }],
  ['Chennai Heart & Spine Institute', 'Chennai', 'India', 13.0827, 80.2707, { primary_services: 'Cardiac surgery, spine surgery, transplants', procedures_offered: ['Angioplasty', 'Heart bypass', 'Spinal fusion', 'Kidney transplant'], destination_countries: ['India'], languages: ['English', 'Tamil', 'Hindi'], has_hospital: true, beds: 650, icu_beds: 80, operating_rooms: 22, international_desk: true, international_cuisine: true, telemedicine: true, finance_tieups: [{ name: 'Sample Health Finance', area: 'Chennai' }] }],
  ['Bohemia Aesthetic Clinic', 'Prague', 'Czech Republic', 50.0755, 14.4378, { primary_services: 'Cosmetic and plastic surgery', procedures_offered: ['Rhinoplasty', 'Breast surgery', 'Blepharoplasty'], destination_countries: ['Czech Republic'], languages: ['English', 'Czech', 'German'], has_hospital: true, beds: 10 }],
];
const REVIEWS = [
  [5, 'Very thorough and took the time to explain everything. Booking was easy.'],
  [4, 'Good experience overall, a bit of a wait but the staff were friendly.'],
  [5, 'Highly professional and caring. Clean, modern rooms.'],
  [3, 'Knowledgeable but the appointment felt rushed and the wait was long.'],
  [4, 'Helpful reception team and clear follow-up after my visit.'],
];

export async function seedSamples() {
  if (!config.loadSampleData) return;
  const any = await db.one('SELECT count(*)::int AS n FROM profiles');
  if (any.n > 0) return;
  const specs = new Map((await db.many('SELECT id, name FROM specialties')).map((s) => [s.name, s.id]));
  const ids = [];
  for (const [type, name, spec, city, street, extra] of SAMPLE) {
    const id = await saveProfile({
      type,
      input: {
        name, ...at(city, street), specialty_id: specs.get(spec), primary_practice: spec,
        phone: '(02) 5550 ' + String(1000 + ids.length).slice(-4), email: `hello+${ids.length}@example.com`, website: 'https://example.com',
        summary: `${name} is a sample listing for trying out Askmedi. Replace or delete sample data from Admin Console.`,
        hours: [1, 2, 3, 4, 5].map((d) => ({ weekday: d, start_time: '08:30', end_time: '17:30' })).concat([{ weekday: 6, start_time: '09:00', end_time: '12:00' }, { weekday: 0, is_holiday: true }]),
        ...extra,
      },
      adminFields: { is_sample: true, is_verified: ids.length % 3 === 0 },
    });
    ids.push({ id, type });
  }
  for (const [name, suburb, country, lat, lng, details] of TOURISM) {
    const id = await saveProfile({
      type: 'tourism',
      input: { name, suburb, country, lat, lng, summary: `${name} is a sample medical tourism listing.`, specialty_id: specs.get('Orthopaedic Surgery'), details, website: 'https://example.com' },
      adminFields: { is_sample: true },
    });
    ids.push({ id, type: 'tourism' });
  }
  // Link doctors to facilities in the same city.
  const all = await db.many('SELECT id, type, suburb, state FROM profiles');
  for (const d of all.filter((p) => p.type === 'doctor')) {
    const f = all.find((p) => p.type === 'facility' && p.state === d.state);
    if (f) await db.query('INSERT INTO profile_links SELECT LEAST($1::int,$2::int), GREATEST($1::int,$2::int) ON CONFLICT DO NOTHING', [d.id, f.id]);
  }
  // A few sample reviewers and reviews.
  const pw = await hashPassword('Sample12345');
  const users = [];
  for (const n of ['Alex Sample', 'Jordan Sample', 'Sam Sample']) {
    users.push(await db.one(`INSERT INTO users(email, name, password_hash, email_verified) VALUES ($1,$2,$3,true) ON CONFLICT (email) DO UPDATE SET name=EXCLUDED.name RETURNING id`,
      [`${n.split(' ')[0].toLowerCase()}@sample.askmedi.local`, n, pw]));
  }
  const { ratingCategories } = await import('./catalog.js');
  for (const [i, p] of ids.entries()) {
    const n = i % 4;
    for (let k = 0; k < n; k++) {
      const [stars, comment] = REVIEWS[(i + k) % REVIEWS.length];
      const scores = Object.fromEntries(ratingCategories(p.type).map(([c], j) => [c, Math.max(1, Math.min(5, stars - ((j + k) % 3 === 0 ? 1 : 0)))]));
      const vals = Object.values(scores);
      await db.query('INSERT INTO ratings(profile_id, user_id, scores, overall, comment) VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING',
        [p.id, users[k].id, JSON.stringify(scores), Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 100) / 100, comment]);
    }
    await recomputeRatings(p.id);
  }
  console.log(`[seed] loaded ${ids.length} sample listings`);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  await connect();
  const { migrate } = await import('./migrate.js');
  await migrate();
  await seedMasters();
  await seedSamples();
  await db.close();
}
