// Groq models through LangChain JS. The key and model come from Admin Console
// (or GROQ_API_KEY / GROQ_MODEL), so no restart is needed after changing them.
import { ChatGroq } from '@langchain/groq';
import { ChatPromptTemplate } from '@langchain/core/prompts';
import { StringOutputParser } from '@langchain/core/output_parsers';
import { HumanMessage, AIMessage, SystemMessage } from '@langchain/core/messages';
import { z } from 'zod';
import { getSetting } from '../services/settings.js';
import { HttpError } from '../services/auth.js';

export async function aiStatus() {
  const [key, model, enabled] = await Promise.all([getSetting('groq.api_key'), getSetting('groq.model'), getSetting('groq.enabled')]);
  return { configured: !!key, enabled: enabled !== 'false', model };
}

export async function getModel({ temperature = 0.2, maxTokens = 900 } = {}) {
  const st = await aiStatus();
  if (!st.enabled) throw new HttpError(503, 'AI features are switched off in Admin Console.');
  if (!st.configured) throw new HttpError(503, 'AI is not set up yet. An administrator can add a Groq API key in Admin Console > AI (Groq).');
  return new ChatGroq({ apiKey: await getSetting('groq.api_key'), model: st.model, temperature, maxTokens, maxRetries: 1 });
}

export async function testConnection() {
  const model = await getModel({ maxTokens: 10 });
  const t0 = Date.now();
  const r = await model.invoke('Reply with the single word: ok');
  return { ok: true, reply: String(r.content).slice(0, 50), ms: Date.now() - t0 };
}

// ---------- Ask Medi assistant ----------

const RED_FLAGS = /(chest pain|can'?t breathe|cannot breathe|difficulty breathing|stroke|face droop|unconscious|severe bleeding|suicid|kill myself|overdose|anaphyla|seizure|heart attack)/i;

export const AssistantPlan = z.object({
  intent: z.enum(['search', 'information', 'emergency', 'other']).describe('search = the user wants to find a provider; information = general health or site question; emergency = possible emergency'),
  profile_types: z.array(z.enum(['doctor', 'facility', 'alt_centre', 'alt_practitioner', 'tourism'])).describe('Listing types to search; empty if not a search'),
  specialty: z.string().describe('Exactly one name from the specialty list that best fits, or empty string'),
  keywords: z.string().describe('Short search keywords (condition, procedure or provider name), or empty string'),
  location: z.string().describe('Suburb, postcode, city or country the user mentioned, or empty string'),
  reply: z.string().describe('Friendly answer to the user in 2-5 sentences. Never diagnose. Suggest the kind of provider to see and why.'),
});

export async function planAssistantReply({ history, specialties, locationHint }) {
  const last = history[history.length - 1]?.content || '';
  const emergency = RED_FLAGS.test(last);
  const model = await getModel({ temperature: 0.2 });
  const structured = model.withStructuredOutput(AssistantPlan, { name: 'askmedi_plan' });
  const system = new SystemMessage(
    `You are "Ask Medi", the assistant of Askmedi, a directory where people find and rate doctors, medical facilities, ` +
    `alternative treatment centres and practitioners, and medical tourism providers (mainly in Australia).\n` +
    `Help the person work out what kind of provider to look for and turn their need into a search. ` +
    `You give general information only: never diagnose, never prescribe, and say to see a doctor for personal advice. ` +
    `If anything sounds like an emergency, set intent to emergency and tell them to call 000 (Australia) or their local emergency number now.\n` +
    `Listing types: doctor (GPs and specialists), facility (hospitals, clinics, medical centres), alt_centre (alternative treatment centres), ` +
    `alt_practitioner (massage, chiropractic, naturopathy, acupuncture...), tourism (treatment abroad).\n` +
    `Specialty list (pick one exactly or leave empty): ${specialties.join('; ')}\n` +
    (locationHint ? `The person's current search location is: ${locationHint}. Use it if they do not name another place.\n` : '') +
    `Site help: anyone can search; sign in to rate a provider; providers can claim their listing (Basic free, Standard and Premium paid).`,
  );
  const msgs = [system, ...history.slice(-10).map((m) => (m.role === 'assistant' ? new AIMessage(m.content) : new HumanMessage(m.content)))];
  const plan = await structured.invoke(msgs);
  if (emergency) plan.intent = 'emergency';
  return plan;
}

// ---------- Review summary ----------

const summaryPrompt = ChatPromptTemplate.fromMessages([
  ['system', 'You summarise patient reviews for a healthcare directory. Write 2-4 neutral sentences: what reviewers praise, what they criticise, and any pattern in the category scores. Do not invent facts, do not give medical advice, do not name reviewers. If there are fewer than 2 reviews say the summary is based on limited feedback.'],
  ['human', 'Provider: {name} ({type})\nAverage category scores (1-5): {scores}\nReviews:\n{reviews}'],
]);

export async function summariseReviews({ name, typeLabel, scores, reviews }) {
  const model = await getModel({ temperature: 0.3, maxTokens: 300 });
  const chain = summaryPrompt.pipe(model).pipe(new StringOutputParser());
  return (await chain.invoke({
    name, type: typeLabel,
    scores: scores || 'n/a',
    reviews: reviews.map((r, i) => `${i + 1}. (${r.overall}/5) ${r.comment || '(no comment)'}`).join('\n').slice(0, 12000),
  })).trim();
}

// ---------- Profile writing helper (owners / admins) ----------

const bioPrompt = ChatPromptTemplate.fromMessages([
  ['system', 'You write short, factual profile descriptions for a healthcare directory. Use only the facts given. 80-140 words, plain English, third person, no claims of outcomes, no superlatives like "best".'],
  ['human', 'Listing type: {type}\nFacts:\n{facts}'],
]);

export async function draftBiography({ typeLabel, facts }) {
  const model = await getModel({ temperature: 0.5, maxTokens: 400 });
  return (await bioPrompt.pipe(model).pipe(new StringOutputParser()).invoke({ type: typeLabel, facts })).trim();
}
