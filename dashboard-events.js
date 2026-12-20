import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.env.RAILWAY_VOLUME_MOUNT_PATH || '.';
const STORE = path.join(ROOT, 'chug-log-store.jsonl');
const LEGACY = path.join(ROOT, 'dashboard-events.json');
let events = [];
let dashboardEventSink = null;

export function setDashboardEventSink(handler) {
  dashboardEventSink = typeof handler === 'function' ? handler : null;
}

function normalizeEvent(item) {
  if (!item || typeof item !== 'object') return null;
  return {
    id: String(item.id || Date.now().toString(36) + Math.random().toString(36).slice(2, 8)),
    guildId: String(item.guildId || ''),
    category: String(item.category || 'system').slice(0, 32),
    title: String(item.title || 'Event').slice(0, 100),
    severity: ['success', 'warning', 'danger', 'info'].includes(item.severity) ? item.severity : 'info',
    description: String(item.description || '').replace(/[\\r\\n]+/g, ' ').slice(0, 180),
    details: item.details && typeof item.details === 'object' ? {
      author: String(item.details.author || '').slice(0, 80),
      actorName: String(item.details.actorName || '').slice(0, 80),
      actorId: String(item.details.actorId || '').slice(0, 32),
      imageUrl: (() => {
        try {
          const url = new URL(String(item.details.imageUrl || ''));
          return url.protocol === 'https:' && ['cdn.discordapp.com', 'media.discordapp.net'].includes(url.hostname) ? url.toString() : '';
        } catch { return ''; }
      })(),
      fields: Array.isArray(item.details.fields) ? item.details.fields.slice(0, 20).map(field => ({
        name: String(field?.name || 'Detail').slice(0, 80),
        value: String(field?.value || '').slice(0, 1000),
        inline: Boolean(field?.inline)
      })) : []
    } : null,
    at: item.at && !Number.isNaN(Date.parse(item.at)) ? new Date(item.at).toISOString() : new Date().toISOString()
  };
}

function loadStore() {
  try {
    const raw = fs.readFileSync(STORE, 'utf8');
    events = raw.split('\\n').filter(Boolean).map(line => {
      try { return normalizeEvent(JSON.parse(line)); } catch { return null; }
    }).filter(Boolean);
    console.log('[dashboard] loaded ' + events.length + ' events from persistent log store');
    return;
  } catch (error) {
    if (error.code !== 'ENOENT') console.error('[dashboard] log store read failed:', error.message);
  }
  try {
    const legacy = JSON.parse(fs.readFileSync(LEGACY, 'utf8'));
    if (Array.isArray(legacy)) {
      events = legacy.map(normalizeEvent).filter(Boolean);
      fs.mkdirSync(path.dirname(STORE), { recursive: true });
      fs.writeFileSync(STORE, events.map(event => JSON.stringify(event)).join('\\n') + (events.length ? '\\n' : ''));
      console.log('[dashboard] migrated ' + events.length + ' legacy events into persistent log store');
    }
  } catch {}
}

loadStore();

export function recordDashboardEvent(guildId, category, title, severity = 'info', description = '', details = null) {
  const event = normalizeEvent({
    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 8),
    guildId, category, title, severity, description, details, at: new Date().toISOString()
  });
  events.push(event);
  globalThis.__chugDashboardEvents = events;
  const line = JSON.stringify(event) + '\\n';
  try {
    fs.mkdirSync(path.dirname(STORE), { recursive: true });
    fs.appendFileSync(STORE, line, 'utf8');
  } catch (error) {
    console.error('[dashboard] persistent log write failed:', error?.message || error);
  }
  if (dashboardEventSink) {
    Promise.resolve().then(() => dashboardEventSink(event)).catch(error => {
      console.error('[dashboard] Discord audit mirror failed:', error?.message || error);
    });
  }
  return event;
}

export function getDashboardEvents(guildId, limit = 100) {
  return events.filter(event => !guildId || event.guildId === String(guildId))
    .slice(-Math.max(1, Math.min(300, limit))).reverse();
}

export function queryDashboardEvents(guildId, { page = 1, limit = 50, category = '', severity = '', q = '', from = '', to = '' } = {}) {
  const safePage = Math.max(1, Math.min(100000, Number.parseInt(page, 10) || 1));
  const safeLimit = Math.max(10, Math.min(100, Number.parseInt(limit, 10) || 50));
  const needle = String(q || '').trim().toLowerCase().slice(0, 160);
  const start = from && !Number.isNaN(Date.parse(from)) ? Date.parse(from) : 0;
  const end = to && !Number.isNaN(Date.parse(to)) ? Date.parse(to) + 86400000 : Infinity;
  const filtered = events.filter(event => {
    if (guildId && event.guildId !== String(guildId)) return false;
    if (category && event.category !== category) return false;
    if (severity && event.severity !== severity) return false;
    const time = Date.parse(event.at);
    if (time < start || time >= end) return false;
    if (needle) {
      const searchable = [event.title, event.category, event.severity, event.description, event.details?.author,
        ...(event.details?.fields || []).flatMap(field => [field.name, field.value])].join(' ').toLowerCase();
      if (!searchable.includes(needle)) return false;
    }
    return true;
  });
  const total = filtered.length;
  const pages = Math.max(1, Math.ceil(total / safeLimit));
  const currentPage = Math.min(safePage, pages);
  const startIndex = (currentPage - 1) * safeLimit;
  return { events: filtered.slice().reverse().slice(startIndex, startIndex + safeLimit), page: currentPage, limit: safeLimit, total, archiveTotal: events.filter(event => !guildId || event.guildId === String(guildId)).length, pages };
}

export function exportDashboardEvents(guildId) {
  return events.filter(event => !guildId || event.guildId === String(guildId)).slice();
}
