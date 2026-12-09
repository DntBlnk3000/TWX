import crypto from 'node:crypto';
import { config } from './config.js';
import { HttpError } from './util.js';

const COOKIE = 'twx_session';
const MAX_AGE_S = 60 * 60 * 24 * 365; // one year, refreshed while in use
const secret = crypto
  .createHash('sha256')
  .update('twx-session:' + (config.sessionSecret || config.ownerPassword))
  .digest();

const b64u = (b) => Buffer.from(b).toString('base64url');
const sign = (data) => crypto.createHmac('sha256', secret).update(data).digest('base64url');

function safeEqual(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

function makeToken() {
  const body = b64u(JSON.stringify({ iat: Date.now(), exp: Date.now() + MAX_AGE_S * 1000 }));
  return `${body}.${sign(body)}`;
}

function readCookie(req, name) {
  const h = req.headers.cookie;
  if (!h) return null;
  for (const part of h.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return null;
}

function verifyToken(tok) {
  if (!tok || !config.ownerPassword) return null;
  const [body, sig] = tok.split('.');
  if (!body || !sig || !safeEqual(sig, sign(body))) return null;
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString());
    return p.exp > Date.now() ? p : null;
  } catch {
    return null;
  }
}

function setCookie(req, res, token) {
  const secure = req.secure || req.headers['x-forwarded-proto'] === 'https';
  res.append(
    'Set-Cookie',
    `${COOKIE}=${encodeURIComponent(token)}; Path=/; Max-Age=${MAX_AGE_S}; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`,
  );
}

export function clearCookie(res) {
  res.append('Set-Cookie', `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax`);
}

const attempts = new Map();
function throttled(ip) {
  const now = Date.now();
  const rec = (attempts.get(ip) || []).filter((t) => now - t < 15 * 60 * 1000);
  attempts.set(ip, rec);
  return rec.length >= 10;
}

export function login(req, res) {
  const ip = req.ip || 'unknown';
  if (!config.ownerPassword) throw new HttpError(503, 'OWNER_PASSWORD is not configured on the server');
  if (throttled(ip)) throw new HttpError(429, 'Too many attempts. Try again in a few minutes.');
  const pw = req.body?.password;
  if (typeof pw !== 'string' || !safeEqual(pw, config.ownerPassword)) {
    attempts.get(ip).push(Date.now());
    throw new HttpError(401, 'Incorrect password');
  }
  setCookie(req, res, makeToken());
  return { ok: true };
}

/** Sets req.actor = { type: 'owner'|'bot', name } or rejects. */
export function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const m = /^Bearer\s+(.+)$/i.exec(header);
  if (m) {
    const presented = m[1].trim();
    let found = null;
    for (const t of config.apiTokens) if (safeEqual(presented, t.token) && !found) found = t;
    if (found) {
      req.actor = { type: 'bot', name: found.name };
      return next();
    }
    return next(new HttpError(401, 'Invalid bearer token'));
  }
  const session = verifyToken(readCookie(req, COOKIE));
  if (session) {
    req.actor = { type: 'owner', name: config.ownerName };
    if (Date.now() - session.iat > 24 * 3600 * 1000) setCookie(req, res, makeToken());
    return next();
  }
  next(new HttpError(401, 'Authentication required. Send "Authorization: Bearer <token>" or sign in.'));
}

export function sessionStatus(req) {
  return { authenticated: !!verifyToken(readCookie(req, COOKIE)), owner: config.ownerName, timezone: config.timezone };
}
