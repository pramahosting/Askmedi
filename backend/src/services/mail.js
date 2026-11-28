// Outgoing email via SMTP (Admin Console > Email). When SMTP is not set up the
// message is written to the server log instead, so local testing still works.
import nodemailer from 'nodemailer';
import { getSettings } from './settings.js';

export async function mailConfigured() {
  const s = await getSettings(['smtp.host', 'smtp.from']);
  return !!(s['smtp.host'] && s['smtp.from']);
}

export async function sendMail({ to, subject, text, html, replyTo }) {
  const s = await getSettings(['smtp.host', 'smtp.port', 'smtp.user', 'smtp.password', 'smtp.from', 'site.name']);
  if (!s['smtp.host'] || !s['smtp.from']) {
    console.log(`[mail:not-configured] to=${to} subject="${subject}"\n${text}`);
    return { delivered: false, logged: true };
  }
  const port = Number(s['smtp.port']) || 587;
  const transport = nodemailer.createTransport({
    host: s['smtp.host'], port, secure: port === 465,
    auth: s['smtp.user'] ? { user: s['smtp.user'], pass: s['smtp.password'] } : undefined,
  });
  await transport.sendMail({ from: `${s['site.name']} <${s['smtp.from']}>`, to, subject, text, html, replyTo });
  return { delivered: true };
}
