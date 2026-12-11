import { config } from './config.js';

export class HttpError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export const nowIso = () => new Date().toISOString();

export function todayLocal(date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: config.timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

export const isDate = (s) =>
  typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + 'T00:00:00Z'));

/**
 * Tiny declarative validator. schema: { field: { t, req, nullable, max, min, values } }
 * Returns only the keys present in body (so it works for PATCH too).
 */
export function parseBody(schema, body, { partial = false } = {}) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new HttpError(400, 'Request body must be a JSON object');
  const out = {};
  const errors = [];
  for (const [key, rule] of Object.entries(schema)) {
    let v = body[key];
    if (v === undefined) {
      if (rule.req && !partial) errors.push(`${key} is required`);
      continue;
    }
    if (v === null || (v === '' && rule.t !== 'str')) {
      if (rule.nullable) { out[key] = null; continue; }
      if (v === null && rule.t === 'str') v = '';
      else { errors.push(`${key} cannot be null`); continue; }
    }
    switch (rule.t) {
      case 'str': {
        if (typeof v === 'number') v = String(v);
        if (typeof v !== 'string') { errors.push(`${key} must be a string`); break; }
        v = v.trim();
        if (rule.req && !v) { errors.push(`${key} cannot be empty`); break; }
        if (rule.nullable && v === '') { out[key] = null; break; }
        if (v.length > (rule.max || 5000)) { errors.push(`${key} is too long`); break; }
        out[key] = v;
        break;
      }
      case 'enum': {
        v = String(v).toLowerCase();
        if (!rule.values.includes(v)) errors.push(`${key} must be one of: ${rule.values.join(', ')}`);
        else out[key] = v;
        break;
      }
      case 'num': {
        const n = typeof v === 'string' ? Number(v.replace(/[$,%\s,]/g, '')) : v;
        if (typeof n !== 'number' || !Number.isFinite(n)) errors.push(`${key} must be a number`);
        else if (rule.min !== undefined && n < rule.min) errors.push(`${key} must be >= ${rule.min}`);
        else if (rule.max !== undefined && n > rule.max) errors.push(`${key} must be <= ${rule.max}`);
        else out[key] = n;
        break;
      }
      case 'date': {
        if (!isDate(v)) errors.push(`${key} must be a date formatted YYYY-MM-DD`);
        else out[key] = v;
        break;
      }
      case 'bool': {
        out[key] = v === true || v === 1 || v === 'true' || v === '1' ? 1 : 0;
        break;
      }
      case 'keydates': {
        if (!Array.isArray(v)) { errors.push(`${key} must be an array of {label, date}`); break; }
        const items = [];
        for (const k of v) {
          if (!k || typeof k !== 'object' || !isDate(k.date)) { errors.push(`${key} entries need a YYYY-MM-DD date`); break; }
          items.push({ label: String(k.label ?? '').slice(0, 100), date: k.date });
        }
        out[key] = JSON.stringify(items);
        break;
      }
      default:
        out[key] = v;
    }
  }
  if (errors.length) throw new HttpError(400, 'Validation failed', errors);
  return out;
}

export const asyncH = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

const DAY_NAMES = { sun: 'Sunday', mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday' };
const DAY_CODES = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

function fmtTime(t) {
  const [h, m] = t.split(':').map(Number);
  const ap = h >= 12 ? 'PM' : 'AM';
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${ap}`;
}

/** Validate a schedule and add a human description and cron expression. */
export function normalizeSchedule(input) {
  if (input === null) return null;
  if (typeof input !== 'object' || Array.isArray(input)) throw new HttpError(400, 'schedule must be an object or null');
  const frequency = String(input.frequency || '').toLowerCase();
  if (!['daily', 'weekly', 'monthly', 'yearly'].includes(frequency)) {
    throw new HttpError(400, 'schedule.frequency must be one of: daily, weekly, monthly, yearly');
  }
  const time = input.time ?? '08:00';
  if (typeof time !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new HttpError(400, 'schedule.time must be HH:MM (24-hour)');
  const [hh, mm] = time.split(':').map(Number);
  const s = { frequency, time, timezone: config.timezone };
  let cron;
  let desc;
  if (frequency === 'daily' || frequency === 'weekly') {
    let days = Array.isArray(input.days) ? input.days.map((d) => String(d).toLowerCase().slice(0, 3)) : [];
    days = [...new Set(days)].filter((d) => DAY_CODES.includes(d));
    if (!days.length) days = frequency === 'daily' ? [...DAY_CODES] : ['mon'];
    days.sort((a, b) => DAY_CODES.indexOf(a) - DAY_CODES.indexOf(b));
    s.days = days;
    const nums = days.map((d) => DAY_CODES.indexOf(d));
    const all = days.length === 7;
    cron = `${mm} ${hh} * * ${all ? '*' : nums.join(',')}`;
    const weekdays = days.join() === 'mon,tue,wed,thu,fri';
    const where = all ? 'Every day' : weekdays ? 'Weekdays' : days.map((d) => DAY_NAMES[d]).join(', ');
    desc = frequency === 'weekly' && days.length === 1 ? `Weekly on ${where}` : where;
  } else if (frequency === 'monthly') {
    const dom = input.day_of_month === 'last' ? 'last' : Number(input.day_of_month ?? 1);
    if (dom !== 'last' && !(Number.isInteger(dom) && dom >= 1 && dom <= 31)) throw new HttpError(400, 'schedule.day_of_month must be 1-31 or "last"');
    s.day_of_month = dom;
    cron = dom === 'last' ? `${mm} ${hh} L * *` : `${mm} ${hh} ${dom} * *`;
    desc = dom === 'last' ? 'Monthly on the last day' : `Monthly on day ${dom}`;
  } else {
    const month = Number(input.month ?? 1);
    const dom = Number(input.day_of_month ?? 1);
    if (!(Number.isInteger(month) && month >= 1 && month <= 12)) throw new HttpError(400, 'schedule.month must be 1-12');
    if (!(Number.isInteger(dom) && dom >= 1 && dom <= 31)) throw new HttpError(400, 'schedule.day_of_month must be 1-31');
    s.month = month;
    s.day_of_month = dom;
    cron = `${mm} ${hh} ${dom} ${month} *`;
    desc = `Yearly on ${MONTHS[month - 1]} ${dom}`;
  }
  s.cron = cron;
  s.description = `${desc} at ${fmtTime(time)} CT`;
  return s;
}
