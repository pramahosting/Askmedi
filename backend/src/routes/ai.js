import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { db } from '../db.js';
import { PROFILE_TYPES } from '../catalog.js';
import { HttpError } from '../services/auth.js';
import { searchProfiles } from '../services/profiles.js';
import { planAssistantReply, summariseReviews, aiStatus } from '../ai/groq.js';

const r = Router();
const aiLimiter = rateLimit({ windowMs: 60_000, limit: 20, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many AI requests. Please wait a minute.' } });

r.get('/status', async (_req, res) => {
  const s = await aiStatus();
  res.json({ available: s.configured && s.enabled });
});

// Ask Medi: plain-language need -> suggested provider type, specialty and a live directory search.
r.post('/ask', aiLimiter, async (req, res) => {
  const b = z.object({
    messages: z.array(z.object({ role: z.enum(['user', 'assistant']), content: z.string().max(4000) })).min(1).max(20),
    location: z.string().max(120).optional(),
    lat: z.number().optional(), lng: z.number().optional(),
  }).parse(req.body);
  const specs = await db.many('SELECT id, name FROM specialties WHERE NOT is_del AND is_pub ORDER BY name');
  const plan = await planAssistantReply({ history: b.messages, specialties: specs.map((s) => s.name), locationHint: b.location });
  let results = null;
  let search = null;
  if (plan.intent === 'search' || (plan.intent === 'emergency' && plan.profile_types.length)) {
    const spec = specs.find((s) => s.name.toLowerCase() === (plan.specialty || '').toLowerCase());
    search = {
      types: plan.profile_types.join(','),
      specialty_id: spec?.id || '',
      q: spec ? '' : plan.keywords || '',
      location: plan.location || b.location || '',
      lat: !plan.location && b.lat != null ? b.lat : '',
      lng: !plan.location && b.lng != null ? b.lng : '',
    };
    results = await searchProfiles({ ...search, page_size: 5 });
    if (!results.total && search.q && spec == null && plan.specialty) {
      search.q = plan.specialty; results = await searchProfiles({ ...search, page_size: 5 });
    }
    if (!results.total && search.location) { search.location = ''; search.lat = ''; search.lng = ''; results = await searchProfiles({ ...search, page_size: 5 }); search.widened = true; }
  }
  res.json({
    intent: plan.intent,
    reply: plan.reply,
    emergency: plan.intent === 'emergency',
    suggestion: { types: plan.profile_types, specialty: plan.specialty, keywords: plan.keywords, location: plan.location },
    search,
    results: results ? { total: results.total, items: results.items } : null,
    disclaimer: 'Ask Medi gives general information, not medical advice. In an emergency call 000.',
  });
});

r.post('/profiles/:id/summary', aiLimiter, async (req, res) => {
  const id = Number(req.params.id);
  const p = await db.one('SELECT id, type, name, rating_scores, ai_summary, ai_summary_at FROM profiles WHERE id=$1 AND NOT is_del AND is_pub', [id]);
  if (!p) throw new HttpError(404, 'Listing not found.');
  if (p.ai_summary && Date.now() - new Date(p.ai_summary_at).getTime() < 7 * 86400_000) return res.json({ summary: p.ai_summary, cached: true });
  const reviews = await db.many('SELECT overall, comment FROM ratings WHERE profile_id=$1 AND is_pub AND NOT is_hld AND NOT is_del ORDER BY created_at DESC LIMIT 60', [id]);
  if (reviews.length < 2) throw new HttpError(400, 'A summary needs at least two reviews.');
  const labels = Object.fromEntries(PROFILE_TYPES[p.type].ratings);
  const scores = Object.entries(p.rating_scores || {}).filter(([, v]) => v != null).map(([k, v]) => `${labels[k] || k}: ${v}`).join(', ');
  const summary = await summariseReviews({ name: p.name, typeLabel: PROFILE_TYPES[p.type].label, scores, reviews });
  await db.query('UPDATE profiles SET ai_summary=$2, ai_summary_at=now() WHERE id=$1', [id, summary]);
  res.json({ summary, cached: false });
});

export default r;
