import crypto from 'node:crypto';
import { config } from './config.js';

/** POSTs a JSON payload to the configured bot webhook. Never throws. */
export async function sendWebhook(payload) {
  if (!config.webhookUrl) return { ok: false, configured: false, error: 'BOT_WEBHOOK_URL is not configured' };
  const body = JSON.stringify(payload);
  const headers = { 'Content-Type': 'application/json', 'User-Agent': 'TWX-Command-Center/1.0' };
  if (config.webhookSecret) {
    headers[config.webhookHeader] = config.webhookSecret;
    headers['X-TWX-Signature'] = 'sha256=' + crypto.createHmac('sha256', config.webhookSecret).update(body).digest('hex');
  }
  try {
    const res = await fetch(config.webhookUrl, { method: 'POST', headers, body, signal: AbortSignal.timeout(10000) });
    if (!res.ok) {
      const text = (await res.text().catch(() => '')).slice(0, 300);
      return { ok: false, configured: true, error: `Webhook responded ${res.status}${text ? `: ${text}` : ''}` };
    }
    return { ok: true, configured: true };
  } catch (e) {
    return { ok: false, configured: true, error: `Webhook request failed: ${e.name === 'TimeoutError' ? 'timed out after 10s' : e.message}` };
  }
}
