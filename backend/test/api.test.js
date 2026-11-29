// End-to-end API tests against an in-memory embedded PostgreSQL. Run: npm test
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

process.env.PGLITE_DIR = 'memory';
process.env.LOAD_SAMPLE_DATA = 'true';
process.env.ADMIN_PASSWORD = 'admin12345';
process.env.WEB_DIR = '/nonexistent';
process.env.GROQ_API_KEY = '';

const here = path.dirname(fileURLToPath(import.meta.url));
const { connect, db } = await import('../src/db.js');
const { migrate } = await import('../src/migrate.js');
const { seedMasters, seedSamples } = await import('../src/seed.js');
const { ensureAdmin } = await import('../src/services/auth.js');
const { loadLocalities } = await import('../src/services/places.js');
const { createApp } = await import('../src/server.js');

let server; let base;
function client() {
  let cookie = '';
  const call = async (method, url, body, { form } = {}) => {
    const headers = { cookie };
    let payload;
    if (form) payload = form;
    else if (body !== undefined) { headers['content-type'] = 'application/json'; payload = JSON.stringify(body); }
    const res = await fetch(base + url, { method, headers, body: payload });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    const type = res.headers.get('content-type') || '';
    return { status: res.status, body: type.includes('json') ? await res.json() : await res.text() };
  };
  return { get: (u) => call('GET', u), post: (u, b, o) => call('POST', u, b, o), put: (u, b) => call('PUT', u, b), patch: (u, b) => call('PATCH', u, b), del: (u) => call('DELETE', u) };
}

before(async () => {
  await connect(); await migrate(); await loadLocalities(); await seedMasters(); await ensureAdmin(); await seedSamples();
  const app = await createApp();
  await new Promise((r) => { server = app.listen(0, r); });
  base = `http://127.0.0.1:${server.address().port}/api/v1`;
});
after(async () => { server?.close(); await db.close(); });

test('places: countries, suburbs, nearest, search by any Australian suburb', async () => {
  const c = client();
  const p = (await c.get('/places/countries')).body;
  assert.equal(p.countries[0], 'Australia');
  assert.ok(p.countries.includes('Thailand') && p.countries.length > 200);
  assert.equal(p.states.length, 8);
  const s = (await c.get('/places/suburbs?q=parram&state=NSW')).body.items;
  assert.equal(s[0].locality, 'Parramatta');
  assert.equal((await c.get('/places/suburbs?q=2150')).body.items[0].postcode, '2150');
  const vic = (await c.get('/places/suburbs?state=VIC')).body.items;
  assert.ok(vic.length > 2000 && vic.every((x) => x.state === 'VIC'), 'all VIC suburbs listed when no text typed');
  assert.equal((await c.get('/places/suburbs?q=')).body.items.length, 0);
  const n = (await c.get('/places/nearest?lat=-33.8136&lng=151.0034')).body.place;
  assert.equal(n.locality, 'Parramatta');
  // Westmead has no sample listing, but is a known suburb: distance search still works.
  const r = (await c.get('/search?location=Westmead%20NSW&radius=10')).body;
  assert.ok(r.center && r.total >= 1);
});

test('health and meta', async () => {
  const c = client();
  assert.equal((await c.get('/health')).body.ok, true);
  const meta = (await c.get('/meta')).body;
  assert.equal(Object.keys(meta.types).length, 5);
  assert.ok(meta.specialties.length > 20);
  assert.equal(meta.plans.standard.price, 150);
  assert.equal(meta.ai.available, false);
});

test('search by keyword, type, location and radius', async () => {
  const c = client();
  const all = (await c.get('/search')).body;
  assert.equal(all.total, 30);
  const cardio = (await c.get('/search?q=cardiology')).body;
  assert.ok(cardio.items.some((i) => i.name === 'Dr Rahul Menon'));
  const near = (await c.get('/search?types=doctor&location=Melbourne&radius=30&sort=distance')).body;
  assert.ok(near.total >= 2);
  assert.ok(near.items.every((i) => i.state === 'VIC'));
  assert.ok(near.items[0].distance <= near.items[near.items.length - 1].distance);
  const tourism = (await c.get('/search?types=tourism&country=India')).body;
  assert.equal(tourism.total, 1);
  const sugg = (await c.get('/suggest?q=har')).body;
  assert.ok(sugg.profiles.length >= 1);
  const loc = (await c.get('/locations?q=Par')).body;
  assert.equal(loc.items[0].suburb, 'Parramatta');
});

test('register, verify, review, vote, claim, pay (simulated), manage listing', async () => {
  const c = client();
  const reg = await c.post('/auth/register', { email: 'owner@example.com', password: 'Passw0rd!', name: 'Olive Owner' });
  assert.equal(reg.status, 201);
  assert.ok(reg.body.devCode);
  assert.equal((await c.post('/auth/verify-email', { code: reg.body.devCode })).body.user.emailVerified, true);

  const doc = (await c.get('/search?q=Amelia')).body.items[0];
  const prof = (await c.get(`/profiles/${doc.id}`)).body;
  assert.equal(prof.type, 'doctor');
  assert.ok(prof.hours.length >= 6);
  const scores = Object.fromEntries(prof.ratingCategories.map(([k]) => [k, 4]));
  assert.equal((await c.post(`/profiles/${doc.id}/ratings`, { scores, comment: 'Great GP' })).status, 201);
  const ratings = (await c.get(`/profiles/${doc.id}/ratings`)).body.items;
  const mine = ratings.find((r) => r.comment === 'Great GP');
  assert.ok(mine);
  assert.equal((await c.post(`/ratings/${mine.id}/vote`, { vote: 1 })).body.likes, 1);

  // Claim a different listing with the Standard plan.
  const fac = (await c.get('/search?q=Harbourside')).body.items[0];
  const claim = await c.post('/my/claims', { profile_id: fac.id, plan: 'standard' });
  assert.equal(claim.status, 201);
  assert.equal(claim.body.payment.amount, 150);
  const pay = await c.post(`/my/claims/${claim.body.claim.id}/pay`, {});
  assert.equal(pay.body.simulated, true);
  const me = (await c.get('/auth/me')).body.user;
  assert.equal(me.role, 'owner');
  const listings = (await c.get('/my/listings')).body.items;
  assert.equal(listings[0].plan, 'standard');

  const upd = await c.put(`/my/listings/${fac.id}`, { phone: '02 9999 0000', call_for_action_title: 'Book now', call_for_action_url: 'example.com/book', details: { facilities: ['Parking'] } });
  assert.equal(upd.status, 200);
  assert.equal(upd.body.call_for_action_url, 'https://example.com/book');
  assert.deepEqual(upd.body.details.facilities, ['Parking']);
  assert.equal(upd.body.details.primary_services, 'General practice, pathology, vaccinations');

  // Owner cannot rate own listing; others cannot edit it.
  assert.equal((await c.post(`/profiles/${fac.id}/ratings`, { scores: { cleanliness: 5, wait: 5, staff: 5 } })).status, 403);
  const other = client();
  await other.post('/auth/register', { email: 'x@example.com', password: 'Passw0rd!', name: 'X' });
  assert.equal((await other.put(`/my/listings/${fac.id}`, { phone: '1' })).status, 403);
  assert.equal((await other.post('/my/claims', { profile_id: fac.id, plan: 'basic' })).status, 409);

  // Image upload (gallery is a Standard feature).
  const png = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000000000200015e2f2b6a0000000049454e44ae426082', 'hex');
  const form = new FormData();
  form.append('files', new Blob([png], { type: 'image/png' }), 'a.png');
  const up = await c.post(`/my/listings/${fac.id}/images`, undefined, { form });
  assert.equal(up.status, 201);
  const img = await fetch(base + up.body.items[0].url.replace('/api/v1', ''));
  assert.equal(img.headers.get('content-type'), 'image/png');
});

test('password reset, lockout and two-step sign-in', async () => {
  const c = client();
  await c.post('/auth/register', { email: 'tf@example.com', password: 'Passw0rd!', name: 'Two Factor' });
  const fp = await c.post('/auth/forgot-password', { email: 'tf@example.com' });
  assert.equal((await c.post('/auth/reset-password', { email: 'tf@example.com', code: fp.body.devCode, password: 'NewPassw0rd' })).status, 200);
  assert.equal((await c.post('/auth/login', { email: 'tf@example.com', password: 'Passw0rd!' })).status, 401);
  const v = await c.post('/auth/verify-email/send');
  await c.post('/auth/verify-email', { code: v.body.devCode });
  assert.equal((await c.patch('/auth/me', { twoFactor: true })).body.user.twoFactor, true);
  await c.post('/auth/logout');
  const step1 = await c.post('/auth/login', { email: 'tf@example.com', password: 'NewPassw0rd' });
  assert.equal(step1.body.twoFactor, true);
  const step2 = await c.post('/auth/login/verify', { pending: step1.body.pending, code: step1.body.devCode });
  assert.equal(step2.body.user.email, 'tf@example.com');
});

test('admin: dashboard, moderation, masters, CSV import (legacy columns), export, settings', async () => {
  const a = client();
  assert.equal((await a.post('/auth/login', { email: 'admin@askmedi.local', password: 'admin12345' })).status, 200);
  const dash = (await a.get('/admin/dashboard')).body;
  assert.ok(dash.byType.length === 5);

  const csvPath = path.resolve(here, '../../docs/legacy-csv-templates/DoctorTemplate.csv');
  const form = new FormData();
  form.append('file', new Blob([fs.readFileSync(csvPath)], { type: 'text/csv' }), 'DoctorTemplate.csv');
  const imp = (await a.post('/admin/import/doctor', undefined, { form })).body;
  assert.equal(imp.inserted, 1, JSON.stringify(imp));
  const found = (await a.get('/admin/profiles?q=Abraham')).body.items[0];
  assert.equal(found.suburb, 'Ferntree Gully');
  assert.equal(found.specialty, 'General Practice');

  const tForm = new FormData();
  tForm.append('file', new Blob([fs.readFileSync(path.resolve(here, '../../docs/legacy-csv-templates/MedicalTourismTemplate.csv'))]), 't.csv');
  const tImp = (await a.post('/admin/import/tourism', undefined, { form: tForm })).body;
  assert.equal(tImp.inserted, 1, JSON.stringify(tImp));

  const sForm = new FormData();
  sForm.append('file', new Blob([fs.readFileSync(path.resolve(here, '../../docs/legacy-csv-templates/specialties.csv'))]), 's.csv');
  const sImp = (await a.post('/admin/import/specialties', undefined, { form: sForm })).body;
  assert.ok(sImp.inserted + sImp.updated >= 2);

  const exp = await a.get('/admin/export/doctor');
  assert.match(exp.body, /Abraham/);

  // hold -> hidden publicly, delete -> purge
  assert.equal((await a.post('/admin/profiles/bulk', { ids: [found.id], action: 'hold' })).body.affected, 1);
  assert.equal((await client().get(`/profiles/${found.id}`)).status, 404);
  assert.equal((await a.del(`/admin/profiles/${found.id}`)).status, 400);
  await a.post('/admin/profiles/bulk', { ids: [found.id], action: 'delete', reason: 'test' });
  assert.equal((await a.del(`/admin/profiles/${found.id}`)).status, 200);

  const spec = await a.post('/admin/specialties', { name: 'Test Specialty', group_types: ['doctor'] });
  assert.equal(spec.status, 201);
  assert.equal((await a.post('/admin/specialties', { name: 'Test Specialty' })).status, 409);

  const ratings = (await a.get('/admin/ratings')).body.items;
  assert.ok(ratings.length > 0);
  assert.equal((await a.post(`/admin/ratings/${ratings[0].id}/hold`)).status, 200);

  const s = await a.put('/admin/settings', { 'groq.model': 'llama-3.1-8b-instant', 'groq.api_key': 'gsk_test' });
  assert.equal(s.body.settings['groq.model'].value, 'llama-3.1-8b-instant');
  assert.equal(s.body.settings['groq.api_key'].isSet, true);
  assert.equal(s.body.settings['groq.api_key'].value, undefined);
  await a.put('/admin/settings', { 'groq.api_key': '__clear__' });

  const users = (await a.get('/admin/users')).body.items;
  assert.ok(users.find((u) => u.email === 'owner@example.com'));
  assert.equal((await client().get('/admin/dashboard')).status, 401);
});

test('AI endpoints report clearly when Groq is not configured', async () => {
  const c = client();
  const r = await c.post('/ai/ask', { messages: [{ role: 'user', content: 'I need a skin check in Bondi' }] });
  assert.equal(r.status, 503);
  assert.match(r.body.error, /Groq API key/);
});

test('AI: Ask Medi and review summary through LangChain + Groq (mock Groq server)', async () => {
  const http = await import('node:http');
  const calls = [];
  const mock = http.createServer((req, res) => {
    let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => {
      const body = JSON.parse(b);
      calls.push(body);
      const plan = { intent: 'search', profile_types: ['doctor'], specialty: 'Dermatology', keywords: 'skin check', location: 'Bondi Junction', reply: 'A dermatologist can help.' };
      const message = body.tools?.length
        ? { role: 'assistant', content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name: body.tools[0].function.name, arguments: JSON.stringify(plan) } }] }
        : { role: 'assistant', content: 'Reviewers like the care.' };
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ id: 'x', object: 'chat.completion', created: 1, model: body.model, choices: [{ index: 0, message, finish_reason: 'stop' }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } }));
    });
  });
  await new Promise((r) => mock.listen(0, r));
  process.env.GROQ_BASE_URL = `http://127.0.0.1:${mock.address().port}`;
  const a = client();
  await a.post('/auth/login', { email: 'admin@askmedi.local', password: 'admin12345' });
  await a.put('/admin/settings', { 'groq.api_key': 'gsk_test', 'groq.model': 'llama-3.3-70b-versatile' });
  try {
    const c = client();
    const r = await c.post('/ai/ask', { messages: [{ role: 'user', content: 'I need a skin check in Bondi' }] });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.intent, 'search');
    assert.equal(r.body.results.items[0].name, 'Dr Sophie Nguyen');
    assert.equal(calls[0].tools[0].function.name, 'askmedi_plan');
    const emergency = await c.post('/ai/ask', { messages: [{ role: 'user', content: 'I have crushing chest pain' }] });
    assert.equal(emergency.body.emergency, true);
    const top = (await c.get('/search?sort=reviews&page_size=1')).body.items[0];
    const s = await c.post(`/ai/profiles/${top.id}/summary`);
    assert.equal(s.body.summary, 'Reviewers like the care.');
    const again = await c.post(`/ai/profiles/${top.id}/summary`);
    assert.equal(again.body.cached, true);
  } finally {
    await a.put('/admin/settings', { 'groq.api_key': '__clear__' });
    delete process.env.GROQ_BASE_URL;
    mock.close();
  }
});

test('admin username login from ADMIN_EMAIL / ADMIN_PASSWORD, demo admin switched off', async () => {
  const { config } = await import('../src/config.js');
  const saved = { email: config.adminEmail, pw: config.adminPassword };
  try {
    config.adminEmail = 'admin'; config.adminPassword = 'Pks9948$1';
    await ensureAdmin();
    const c = client();
    const ok = await c.post('/auth/login', { email: 'Admin', password: 'Pks9948$1' });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.equal((await c.get('/admin/dashboard')).status, 200);
    assert.equal((await client().post('/auth/login', { email: 'admin@askmedi.local', password: 'admin12345' })).status, 401);
    config.adminPassword = 'Newpass123';
    await ensureAdmin({ reset: true });
    assert.equal((await client().post('/auth/login', { email: 'admin', password: 'Newpass123' })).status, 200);
  } finally {
    config.adminEmail = saved.email; config.adminPassword = saved.pw;
    await db.query(`UPDATE users SET is_active=true WHERE email='admin@askmedi.local'`);
  }
});

test('admin console is for administrators only: anonymous 401, patient and provider 403 on every admin API', async () => {
  await db.query(`UPDATE users SET role='owner' WHERE email='jordan@sample.askmedi.local'`);
  const paths = ['/admin/dashboard', '/admin/profiles', '/admin/users', '/admin/settings', '/admin/claims', '/admin/payments', '/admin/audit', '/admin/export/profiles'];
  const anon = client();
  for (const p of paths) assert.equal((await anon.get(p)).status, 401, p);
  for (const email of ['alex@sample.askmedi.local', 'jordan@sample.askmedi.local']) {
    const c = client();
    assert.equal((await c.post('/auth/login', { email, password: 'Sample12345' })).status, 200);
    for (const p of paths) assert.equal((await c.get(p)).status, 403, `${email} ${p}`);
    assert.equal((await c.put('/admin/users/1', { role: 'admin' })).status, 403);
    assert.equal((await c.post('/admin/profiles/bulk', { ids: [1], action: 'delete' })).status, 403);
  }
});
