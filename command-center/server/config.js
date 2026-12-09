import path from 'node:path';

const env = process.env;

function parseTokens() {
  const raw = [env.API_TOKENS, env.API_TOKEN].filter(Boolean).join(',');
  const tokens = [];
  for (const part of raw.split(/[,\n]/)) {
    const s = part.trim();
    if (!s) continue;
    const i = s.indexOf(':');
    if (i > 0) tokens.push({ name: s.slice(0, i).trim(), token: s.slice(i + 1).trim() });
    else tokens.push({ name: `bot${tokens.length + 1}`, token: s });
  }
  return tokens.filter((t) => t.token);
}

export const config = {
  port: Number(env.PORT) || 3000,
  dataDir: env.DATA_DIR ? path.resolve(env.DATA_DIR) : path.resolve('data'),
  isProd: env.NODE_ENV === 'production',
  ownerPassword: env.OWNER_PASSWORD || '',
  sessionSecret: env.SESSION_SECRET || '',
  apiTokens: parseTokens(),
  webhookUrl: env.BOT_WEBHOOK_URL || '',
  webhookSecret: env.BOT_WEBHOOK_SECRET || '',
  webhookHeader: env.BOT_WEBHOOK_SECRET_HEADER || 'X-TWX-Secret',
  publicBaseUrl: (env.PUBLIC_BASE_URL || '').replace(/\/+$/, ''),
  seedFile: env.SEED_FILE || '',
  timezone: 'America/Chicago',
  ownerName: env.OWNER_NAME || 'Micah',
};
