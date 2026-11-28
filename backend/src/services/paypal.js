// PayPal Checkout (Orders v2 REST API). Credentials from Admin Console > Payments.
import { getSettings } from './settings.js';
import { HttpError } from './auth.js';

async function creds() {
  const s = await getSettings(['paypal.client_id', 'paypal.client_secret', 'paypal.mode']);
  const base = s['paypal.mode'] === 'live' ? 'https://api-m.paypal.com' : 'https://api-m.sandbox.paypal.com';
  return { id: s['paypal.client_id'], secret: s['paypal.client_secret'], base, mode: s['paypal.mode'] || 'sandbox' };
}

export async function paypalConfigured() {
  const c = await creds();
  return { configured: !!(c.id && c.secret), mode: c.mode, clientId: c.id || null };
}

async function token(c) {
  const r = await fetch(`${c.base}/v1/oauth2/token`, {
    method: 'POST',
    headers: { Authorization: 'Basic ' + Buffer.from(`${c.id}:${c.secret}`).toString('base64'), 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=client_credentials',
  });
  if (!r.ok) throw new HttpError(502, `PayPal sign-in failed (${r.status}). Check the client ID and secret in Admin Console.`);
  return (await r.json()).access_token;
}

export async function createOrder({ amount, currency, description, reference, returnUrl, cancelUrl }) {
  const c = await creds();
  if (!c.id || !c.secret) throw new HttpError(503, 'Online payments are not set up yet.');
  const r = await fetch(`${c.base}/v2/checkout/orders`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${await token(c)}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      intent: 'CAPTURE',
      purchase_units: [{ reference_id: reference, description, amount: { currency_code: currency, value: Number(amount).toFixed(2) } }],
      application_context: { return_url: returnUrl, cancel_url: cancelUrl, user_action: 'PAY_NOW', shipping_preference: 'NO_SHIPPING' },
    }),
  });
  const body = await r.json();
  if (!r.ok) throw new HttpError(502, `PayPal could not create the order: ${body.message || r.status}`);
  return { id: body.id, approveUrl: body.links?.find((l) => l.rel === 'approve' || l.rel === 'payer-action')?.href };
}

export async function captureOrder(orderId) {
  const c = await creds();
  const r = await fetch(`${c.base}/v2/checkout/orders/${encodeURIComponent(orderId)}/capture`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${await token(c)}`, 'Content-Type': 'application/json' },
  });
  const body = await r.json();
  return { ok: r.ok && body.status === 'COMPLETED', status: body.status || `HTTP ${r.status}`, body };
}
