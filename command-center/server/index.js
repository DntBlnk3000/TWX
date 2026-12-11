import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { config } from './config.js';
import { db } from './db.js';
import { login, clearCookie, requireAuth, sessionStatus } from './auth.js';
import { api } from './api.js';
import { HttpError } from './util.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');

if (!config.ownerPassword) {
  const msg = 'OWNER_PASSWORD is not set. The UI login is disabled until you set it.';
  if (config.isProd) console.error(`ERROR: ${msg}`);
  else console.warn(`WARNING: ${msg} (set OWNER_PASSWORD in .env or your shell)`);
}
if (!config.apiTokens.length) console.warn('WARNING: API_TOKENS is not set. Bots cannot use the API until you set it.');
if (!config.webhookUrl) console.warn('NOTE: BOT_WEBHOOK_URL is not set. Run now / schedule changes will be recorded as "not_configured".');

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'same-origin',
  });
  if (req.headers['x-forwarded-proto'] === 'https') res.set('Strict-Transport-Security', 'max-age=31536000');
  next();
});
app.use(express.json({ limit: '5mb' }));

app.get('/healthz', (req, res) => res.json({ ok: true }));
app.get('/api/health', (req, res) => res.json({ ok: true, time: new Date().toISOString() }));

app.get('/api/session', (req, res) => res.json(sessionStatus(req)));
app.post('/api/login', (req, res) => res.json(login(req, res)));
app.post('/api/logout', (req, res) => {
  clearCookie(res);
  res.json({ ok: true });
});

const docsMd = () => fs.readFileSync(path.join(root, 'API.md'), 'utf8');
app.get('/api/docs.md', (req, res) => res.type('text/markdown; charset=utf-8').send(docsMd()));
app.get(['/api/docs', '/api/docs/'], (req, res) => res.sendFile(path.join(root, 'public', 'docs.html')));

app.use('/api', requireAuth, api);
app.use('/api', (req, res) => res.status(404).json({ error: `No such endpoint: ${req.method} ${req.originalUrl}` }));

app.use(
  express.static(path.join(root, 'public'), {
    maxAge: 0,
    etag: true,
    setHeaders(res, file) {
      if (/\.(png|svg|ico)$/.test(file)) res.set('Cache-Control', 'public, max-age=86400');
    },
  }),
);
app.get('*', (req, res) => res.sendFile(path.join(root, 'public', 'index.html')));

app.use((err, req, res, next) => {
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message, ...(err.details ? { details: err.details } : {}) });
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON body' });
  if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Request body too large' });
  console.error(err);
  res.status(500).json({ error: 'Internal server error' });
});

const server = app.listen(config.port, () => {
  console.log(`TWX Command Center listening on :${config.port} (data: ${config.dataDir})`);
});

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    server.close(() => {
      try { db.close(); } catch {}
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 3000).unref();
  });
}
