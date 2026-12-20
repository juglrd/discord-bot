import fs from 'node:fs';
import path from 'node:path';

const FILE = process.env.RAILWAY_VOLUME_MOUNT_PATH
  ? path.join(process.env.RAILWAY_VOLUME_MOUNT_PATH, 'dashboard-events.json')
  : './dashboard-events.json';
let events = [];
try {
  const saved = JSON.parse(fs.readFileSync(FILE, 'utf8'));
  if (Array.isArray(saved)) events = saved.slice(-600);
} catch {}
globalThis.__chugDashboardEvents = events;

export function recordDashboardEvent(guildId, category, title, severity = 'info', description = '', details = null) {
  const event = {
    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
    guildId: String(guildId || ''),
    category: String(category || 'system').slice(0, 32),
    title: String(title || 'Event').slice(0, 100),
    severity: ['success', 'warning', 'danger', 'info'].includes(severity) ? severity : 'info',
    description: String(description || '').replace(/[\r\n]+/g, ' ').slice(0, 180),
    details: details && typeof details === 'object' ? {
      author: String(details.author || '').slice(0, 80),
      fields: Array.isArray(details.fields) ? details.fields.slice(0, 20).map(item => ({ name: String(item?.name || 'Detail').slice(0, 80), value: String(item?.value || '').slice(0, 1000), inline: Boolean(item?.inline) })) : []
    } : null,
    at: new Date().toISOString()
  };
  events.push(event);
  if (events.length > 600) events = events.slice(-600);
  globalThis.__chugDashboardEvents = events;
  try { fs.writeFileSync(FILE, JSON.stringify(events)); }
  catch (error) { console.error('[dashboard] event persistence failed:', error?.message || error); }
  return event;
}

export function getDashboardEvents(guildId, limit = 100) {
  return events.filter(event => !guildId || event.guildId === String(guildId)).slice(-Math.max(1, Math.min(300, limit))).reverse();
}
