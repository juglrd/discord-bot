import fs from 'node:fs';
import path from 'node:path';
import { AuditLogEvent, ChannelType, EmbedBuilder, PermissionsBitField, SlashCommandBuilder } from 'discord.js';
import { recordDashboardEvent } from './dashboard-events.js';

const DATA_FILE = process.env.RAILWAY_VOLUME_MOUNT_PATH
  ? path.join(process.env.RAILWAY_VOLUME_MOUNT_PATH, 'anti-nuke.json')
  : './anti-nuke.json';
const MAIN_SETTINGS_FILE = process.env.RAILWAY_VOLUME_MOUNT_PATH ? path.join(process.env.RAILWAY_VOLUME_MOUNT_PATH, 'settings.json') : './settings.json';
let mainSettings = {};
try { mainSettings = JSON.parse(fs.readFileSync(MAIN_SETTINGS_FILE, 'utf8')); } catch {}
const WINDOW_MS = 10_000;
const DEFAULT_THRESHOLDS = { ban: 5, kick: 5, channelDelete: 3, channelCreate: 5, roleCreate: 4, roleDelete: 4, roleUpdate: 6, channelPermissionUpdate: 5 };
const DEFAULTS = { enabled: false, logChannelId: null, trustedUserIds: [], thresholds: DEFAULT_THRESHOLDS };
let settings = {};
try { settings = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')); } catch {}
const guildSettings = new Map();
const channelSnapshots = new Map();
const roleSnapshots = new Map();
const buckets = new Map();
const recentActions = new Set();
const joinBuckets = new Map();
const SNAPSHOT_FILE = process.env.RAILWAY_VOLUME_MOUNT_PATH
  ? path.join(process.env.RAILWAY_VOLUME_MOUNT_PATH, 'anti-nuke-snapshots.json')
  : './anti-nuke-snapshots.json';
try {
  const saved = JSON.parse(fs.readFileSync(SNAPSHOT_FILE, 'utf8'));
  for (const [key, value] of Object.entries(saved.channels || {})) channelSnapshots.set(key, value);
  for (const [key, value] of Object.entries(saved.roles || {})) roleSnapshots.set(key, value);
} catch {}
function saveSnapshots() {
  try {
    fs.writeFileSync(SNAPSHOT_FILE, JSON.stringify({
      channels: Object.fromEntries(channelSnapshots),
      roles: Object.fromEntries(roleSnapshots)
    }));
  } catch (error) {
    console.error('[anti-nuke] snapshot save failed:', error?.message || error);
  }
}

function save() {
  try { fs.writeFileSync(DATA_FILE, JSON.stringify(Object.fromEntries(guildSettings), null, 2)); }
  catch (e) { console.error('[anti-nuke] settings save failed:', e.message); }
}
function cfg(guildId) {
  if (!guildSettings.has(guildId)) guildSettings.set(guildId, { ...DEFAULTS, logChannelId: settings[guildId]?.logChannelId || mainSettings[guildId]?.auditChannelId || null, ...settings[guildId], thresholds: { ...DEFAULT_THRESHOLDS, ...(settings[guildId]?.thresholds || {}) }, trustedUserIds: [...(settings[guildId]?.trustedUserIds || [])] });
  return guildSettings.get(guildId);
}
function logEmbed(title, description, color = 0x8b929c) {
  return new EmbedBuilder().setColor(color).setTitle(title).setDescription(description).setTimestamp().setFooter({ text: 'Chug • Anti-nuke' });
}
async function log(guild, title, description, color) {
  const c = cfg(guild.id);
  recordDashboardEvent(guild.id, 'anti-nuke', title, title.includes('triggered') ? 'danger' : 'warning', description, { author: 'ANTI-NUKE / PROTECTION', fields: [{ name: 'Detection and response details', value: String(description || '').slice(0, 1000) }] });
  if (!c.logChannelId) return;
  const channel = await guild.channels.fetch(c.logChannelId).catch(() => null);
  if (channel?.isTextBased()) await channel.send({ embeds: [logEmbed(title, description, color)], allowedMentions: { parse: [] } }).catch(() => {});
}
function rememberChannel(channel) {
  if (!channel?.guild || !channel.id) return;
  const snap = {
    name: channel.name, type: channel.type, parentId: channel.parentId || null,
    topic: channel.topic ?? null, nsfw: Boolean(channel.nsfw),
    rateLimitPerUser: channel.rateLimitPerUser || 0,
    bitrate: channel.bitrate, userLimit: channel.userLimit,
    position: channel.rawPosition || 0,
    permissionOverwrites: channel.permissionOverwrites?.cache?.map(x => ({ id: x.id, type: x.type, allow: x.allow.bitfield.toString(), deny: x.deny.bitfield.toString() })) || []
  };
  channelSnapshots.set(channel.guild.id + ':' + channel.id, snap);
  saveSnapshots();
}
function rememberRole(role) {
  if (!role?.guild || !role.id || role.id === role.guild.id || role.managed) return;
  roleSnapshots.set(role.guild.id + ':' + role.id, {
    name: role.name,
    color: role.color,
    hoist: role.hoist,
    mentionable: role.mentionable,
    permissions: role.permissions.bitfield.toString(),
    position: role.position
  });
  saveSnapshots();
}
async function restoreRole(guild, roleId) {
  const snap = roleSnapshots.get(guild.id + ':' + roleId);
  if (!snap) return 'No saved role snapshot was available';
  const role = await guild.roles.create({
    name: snap.name,
    color: snap.color,
    hoist: snap.hoist,
    mentionable: snap.mentionable,
    permissions: BigInt(snap.permissions),
    reason: 'Chug anti-nuke: restore deleted role'
  });
  if (Number.isFinite(snap.position)) await role.setPosition(snap.position).catch(() => {});
  return 'Recreated role **' + role.name + '**. Previous member assignments cannot be restored automatically.';
}
async function restoreChannel(guild, channelId) {
  const snap = channelSnapshots.get(guild.id + ':' + channelId);
  if (!snap) return 'No cached snapshot was available';
  const parent = snap.parentId && guild.channels.cache.has(snap.parentId) ? snap.parentId : null;
  const options = {
    name: snap.name, type: snap.type, parent,
    permissionOverwrites: snap.permissionOverwrites,
    reason: 'Chug anti-nuke: restore deleted channel'
  };
  if (snap.type === ChannelType.GuildText || snap.type === ChannelType.GuildAnnouncement) {
    options.topic = snap.topic; options.nsfw = snap.nsfw; options.rateLimitPerUser = snap.rateLimitPerUser;
  }
  if (snap.type === ChannelType.GuildVoice || snap.type === ChannelType.GuildStageVoice) {
    if (snap.bitrate) options.bitrate = snap.bitrate;
    if (snap.userLimit) options.userLimit = snap.userLimit;
  }
  const created = await guild.channels.create(options);
  return 'Recreated ' + created.name + ' (' + created.id + ')';
}
async function findExecutor(guild, type, targetId) {
  const logs = await guild.fetchAuditLogs({ type, limit: 8 }).catch(() => null);
  if (!logs) return null;
  const now = Date.now();
  // Never guess an executor from an unrelated audit entry.
  return [...logs.entries.values()].find(entry =>
    (entry.target?.id === targetId || entry.extra?.channel?.id === targetId) &&
    now - entry.createdTimestamp >= 0 &&
    now - entry.createdTimestamp < 15_000
  ) || null;
}
async function stripActor(guild, executor, reason) {
  if (!executor || executor.id === guild.ownerId || executor.id === guild.client.user.id) return 'Protected account; no roles removed';
  if (cfg(guild.id).trustedUserIds.includes(executor.id)) return 'Trusted user; no roles removed';
  const member = await guild.members.fetch(executor.id).catch(() => null);
  if (!member) return 'Could not fetch the responsible member';
  if (member.id === guild.ownerId || !member.manageable) return 'Member is above Chug or is the server owner';
  const roles = member.roles.cache.filter(role => role.id !== guild.id && !role.managed && role.editable);
  if (!roles.size) return 'No removable roles were found';
  try {
    await member.roles.remove([...roles.keys()], reason);
    return 'Removed ' + roles.size + ' role(s) from ' + member.user.tag;
  } catch (error) {
    return 'Role removal failed for ' + member.user.tag + ': ' + (error?.message || 'permission/API error');
  }
}
async function containExecutor(guild, executor, reason) {
  if (!executor || executor.id === guild.ownerId || executor.id === guild.client.user.id) return 'No punishable executor identified';
  if (cfg(guild.id).trustedUserIds.includes(executor.id)) return 'Executor is trusted; no action taken';
  if (executor.bot) {
    const member = await guild.members.fetch(executor.id).catch(() => null);
    if (member?.kickable) {
      try { await member.kick(reason); return 'Kicked suspected bot ' + executor.tag; }
      catch (error) { return 'Could not kick suspected bot ' + executor.tag + ': ' + (error?.message || 'permission/API error'); }
    }
    return 'Suspected bot could not be kicked (check Chug permissions and role position)';
  }
  return stripActor(guild, executor, reason);
}
async function track(guild, action, executor, details, affected = []) {
  if (!executor) {
    if (action !== 'kick') await log(guild, 'Anti-nuke detection', details + '\nExecutor could not be verified from audit logs.', 0xe0a33a);
    return;
  }
  const c = cfg(guild.id);
  if (!c.enabled) return;
  if (executor.id === guild.ownerId || executor.id === guild.client.user.id || c.trustedUserIds.includes(executor.id)) {
    await log(guild, 'Protected activity logged', details + '\nActor: <@' + executor.id + '> (trusted/owner)', 0x92979f);
    return;
  }
  const key = guild.id + ':' + executor.id + ':' + action;
  const now = Date.now();
  const recent = (buckets.get(key) || []).filter(x => now - x.at <= WINDOW_MS);
  recent.push({ at: now, item: affected.at(-1) || null });
  buckets.set(key, recent);
  const threshold = c.thresholds[action];
  await log(guild, 'Anti-nuke activity detected', details + '\nActor: <@' + executor.id + '>\nCount: **' + recent.length + '** / ' + (threshold || 'log only'), 0xe0a33a);
  if (!threshold || recent.length < threshold) return;
  buckets.delete(key);
  const outcome = await containExecutor(guild, executor, 'Chug anti-nuke: ' + action + ' threshold exceeded');
  await log(guild, '🚨 Anti-nuke response triggered', '**Action:** ' + action + '\n**Actor:** <@' + executor.id + '>\n**Threshold:** ' + threshold + ' actions in 10 seconds\n**Response:** ' + outcome, 0xed4245);
  if (action === 'channelDelete') {
    const ids = recent.map(x => x.item).filter(Boolean);
    for (const id of [...new Set(ids)]) {
      const result = await restoreChannel(guild, id).catch(e => 'Restore failed: ' + e.message);
      await log(guild, 'Channel recovery', result, 0x57b77a);
    }
  }
  if (action === 'channelPermissionUpdate') {
    for (const id of [...new Set(recent.map(x => x.item).filter(Boolean))]) {
      const snap = channelSnapshots.get(guild.id + ':' + id);
      const channel = await guild.channels.fetch(id).catch(() => null);
      if (!snap || !channel?.permissionOverwrites) continue;
      const overwrites = snap.permissionOverwrites.map(item => ({
        id: item.id, type: item.type, allow: BigInt(item.allow), deny: BigInt(item.deny)
      }));
      await channel.permissionOverwrites.set(overwrites, 'Chug anti-nuke: restore previous channel permissions')
        .catch(error => log(guild, 'Channel permission recovery failed', error?.message || 'Could not restore overwrites', 0xed4245));
    }
  }
  if (action === 'channelCreate') {
    for (const channel of recent.map(x => x.item).filter(Boolean)) {
      if (channel?.deletable) await channel.delete('Chug anti-nuke: mass channel creation').catch(() => {});
    }
  }
  if (action === 'roleCreate') {
    for (const role of recent.map(x => x.item).filter(Boolean)) {
      if (role?.editable && role.id !== guild.id) await role.delete('Chug anti-nuke: mass role creation').catch(() => {});
    }
  }
  if (action === 'roleDelete') {
    for (const id of [...new Set(recent.map(x => x.item).filter(Boolean))]) {
      const result = await restoreRole(guild, id).catch(error => 'Role restore failed: ' + (error?.message || error));
      await log(guild, 'Role recovery', result, 0x57b77a);
    }
  }
  if (action === 'roleUpdate') {
    for (const id of [...new Set(recent.map(x => x.item).filter(Boolean))]) {
      const snap = roleSnapshots.get(guild.id + ':' + id);
      const role = await guild.roles.fetch(id).catch(() => null);
      if (!snap || !role?.editable) continue;
      await role.edit({
        name: snap.name, color: snap.color, hoist: snap.hoist,
        mentionable: snap.mentionable, permissions: BigInt(snap.permissions),
        reason: 'Chug anti-nuke: restore previous role settings'
      }).catch(error => log(guild, 'Role recovery failed', error?.message || 'Could not restore role', 0xed4245));
    }
  }
}
async function auditAndTrack(guild, action, auditType, targetId, details, affected = []) {
  const entry = await findExecutor(guild, auditType, targetId);
  const executor = entry?.executor || null;
  const dedupe = guild.id + ':' + action + ':' + (entry?.id || targetId);
  if (recentActions.has(dedupe)) return;
  recentActions.add(dedupe);
  setTimeout(() => recentActions.delete(dedupe), 15_000);
  await track(guild, action, executor, details, affected);
}
export function setAntiNukeLogChannel(guildId, channelId) {
  const c = cfg(guildId); c.logChannelId = channelId; save();
}
export function antiNukeCommand() {
  return new SlashCommandBuilder().setName('nuke').setDescription('Configure Chug anti-nuke protection')
    .setDefaultMemberPermissions(PermissionsBitField.Flags.ManageGuild)
    .addSubcommand(s => s.setName('on').setDescription('Enable anti-nuke protection'))
    .addSubcommand(s => s.setName('off').setDescription('Disable anti-nuke protection'))
    .addSubcommand(s => s.setName('status').setDescription('View anti-nuke settings'));
}
export async function handleAntiNukeCommand(i) {
  const c = cfg(i.guild.id);
  if (!i.memberPermissions?.has(PermissionsBitField.Flags.ManageGuild)) return i.reply({ content: 'You need Manage Server to configure anti-nuke.', ephemeral: true });
  const action = i.options.getSubcommand();
  if (action === 'on') {
    if (c.enabled) return i.reply({ content: '🛡️ Chug anti-nuke is already enabled.', ephemeral: true });
    if (!c.logChannelId) return i.reply({ content: 'Set the audit log channel with /logs before enabling anti-nuke.', ephemeral: true });
    const channel = await i.guild.channels.fetch(c.logChannelId).catch(() => null);
    if (!channel?.isTextBased() || !channel.send) {
      return i.reply({ content: 'The configured audit channel is missing or is not a text channel. Set it again with /logs.', ephemeral: true });
    }
    try {
      await channel.send({
        content: '**Chug Anti-Nuke is being enabled.** Protection events will be logged here.',
        allowedMentions: { parse: [] }
      });
    } catch (error) {
      return i.reply({
        content: 'I could not send to the audit channel, so anti-nuke was not enabled. Check Chug has View Channel and Send Messages permissions. (' + (error?.message || 'send failed') + ')',
        ephemeral: true
      });
    }
    c.enabled = true;
    save();
    await log(i.guild, 'Anti-nuke enabled', 'Protection is active. Ban/kick, channel, and role thresholds are shown in /nuke status. Join bursts and webhook changes are logged for review.', 0x57b77a);
    return i.reply({ content: '🛡️ Chug anti-nuke is now enabled. The audit channel was checked successfully.', ephemeral: true });
  }
  if (action === 'off') {
    c.enabled = false; save();
    await log(i.guild, 'Anti-nuke disabled', 'Protection has been turned off.', 0xe0a33a);
    return i.reply({ content: 'Anti-nuke protection disabled.', ephemeral: true });
  }
  const thresholdLines = Object.entries(c.thresholds || DEFAULT_THRESHOLDS)
    .map(([name, value]) => '**' + name + ':** ' + value + ' actions / 10s')
    .join('\n');
  return i.reply({
    embeds: [logEmbed('Anti-nuke status',
      '**Status:** ' + (c.enabled ? 'Enabled' : 'Disabled') +
      '\n**Audit channel:** ' + (c.logChannelId ? '<#' + c.logChannelId + '>' : 'Not set') +
      '\n\n**Configured thresholds**\n' + thresholdLines +
      '\n\nRecovery: channels and role settings use persistent snapshots. Deleted role member assignments and channel message history cannot be restored. Join bursts and webhook changes generate alerts; they do not trigger automatic kicks/deletions.'
    )],
    ephemeral: true
  });
}
export function installAntiNuke(client) {
  const snapshotGuild = guild => {
    for (const channel of guild.channels.cache.values()) rememberChannel(channel);
    for (const role of guild.roles.cache.values()) rememberRole(role);
  };
  // This installer runs before login; populate snapshots once Discord is ready.
  client.once('ready', () => {
    for (const guild of client.guilds.cache.values()) snapshotGuild(guild);
  });
  for (const guild of client.guilds.cache.values()) snapshotGuild(guild);
  client.on('channelCreate', channel => { rememberChannel(channel); const guild = channel.guild; if (cfg(guild.id).enabled) auditAndTrack(guild, 'channelCreate', AuditLogEvent.ChannelCreate, channel.id, 'Channel created: **' + channel.name + '**', [channel]).catch(() => {}); });
  client.on('channelUpdate', (oldChannel, channel) => {
    if (cfg(channel.guild.id).enabled) {
      const before = oldChannel.permissionOverwrites?.cache?.map(x => x.id + ':' + x.allow.bitfield + ':' + x.deny.bitfield).sort().join('|') || '';
      const after = channel.permissionOverwrites?.cache?.map(x => x.id + ':' + x.allow.bitfield + ':' + x.deny.bitfield).sort().join('|') || '';
      if (before !== after) {
        // Preserve the last known-good overwrite snapshot before updating other channel metadata.
        const key = channel.guild.id + ':' + channel.id;
        const previous = channelSnapshots.get(key);
        if (previous) {
          previous.permissionOverwrites = oldChannel.permissionOverwrites?.cache?.map(x => ({
            id: x.id, type: x.type, allow: x.allow.bitfield.toString(), deny: x.deny.bitfield.toString()
          })) || previous.permissionOverwrites;
          channelSnapshots.set(key, previous);
          saveSnapshots();
        } else {
          rememberChannel(oldChannel);
        }
        auditAndTrack(channel.guild, 'channelPermissionUpdate', AuditLogEvent.ChannelOverwriteUpdate, channel.id,
          'Channel permission overwrites changed: **' + channel.name + '**', [channel.id]).catch(() => {});
      }
    }
    rememberChannel(channel);
    if (oldChannel.permissionOverwrites?.cache?.map(x => x.id + ':' + x.allow.bitfield + ':' + x.deny.bitfield).sort().join('|') !== channel.permissionOverwrites?.cache?.map(x => x.id + ':' + x.allow.bitfield + ':' + x.deny.bitfield).sort().join('|')) {
      const snap = channelSnapshots.get(channel.guild.id + ':' + channel.id);
      if (snap) {
        snap.permissionOverwrites = oldChannel.permissionOverwrites?.cache?.map(x => ({
          id: x.id, type: x.type, allow: x.allow.bitfield.toString(), deny: x.deny.bitfield.toString()
        })) || [];
        channelSnapshots.set(channel.guild.id + ':' + channel.id, snap);
        saveSnapshots();
      }
    }
  });
  client.on('channelDelete', channel => {
    const guild = channel.guild;
    if (cfg(guild.id).enabled) auditAndTrack(guild, 'channelDelete', AuditLogEvent.ChannelDelete, channel.id, 'Channel deleted: **' + channel.name + '**', [channel.id]).catch(() => {});
  });
  client.on('guildBanAdd', ban => { if (cfg(ban.guild.id).enabled) auditAndTrack(ban.guild, 'ban', AuditLogEvent.MemberBanAdd, ban.user.id, 'Member banned: <@' + ban.user.id + '>').catch(() => {}); });
  client.on('guildMemberRemove', member => { if (cfg(member.guild.id).enabled) auditAndTrack(member.guild, 'kick', AuditLogEvent.MemberKick, member.id, 'Member removed (possible kick): <@' + member.id + '>').catch(() => {}); });
  client.on('roleCreate', role => {
    if (cfg(role.guild.id).enabled) auditAndTrack(role.guild, 'roleCreate', AuditLogEvent.RoleCreate, role.id, 'Role created: **' + role.name + '**', [role]).catch(() => {});
    rememberRole(role);
  });
  client.on('roleDelete', role => {
    if (cfg(role.guild.id).enabled) auditAndTrack(role.guild, 'roleDelete', AuditLogEvent.RoleDelete, role.id, 'Role deleted: **' + role.name + '**', [role.id]).catch(() => {});
  });
  client.on('roleUpdate', (oldRole, role) => {
    if (cfg(role.guild.id).enabled) auditAndTrack(role.guild, 'roleUpdate', AuditLogEvent.RoleUpdate, role.id, 'Role or role permissions changed: **' + role.name + '**', [role.id]).catch(() => {});
    rememberRole(oldRole);
  });
  client.on('guildMemberUpdate', (oldMember, member) => {
    if (!cfg(member.guild.id).enabled) return;
    const before = oldMember.roles.cache.map(r => r.id).sort().join(',');
    const after = member.roles.cache.map(r => r.id).sort().join(',');
    if (before !== after) log(member.guild, 'Member role assignment changed', 'Member: <@' + member.id + '>\nRole assignments changed. This is logged separately and does not count towards the server-role anti-nuke threshold.', 0x92979f).catch(() => {});
  });
  client.on('guildMemberAdd', member => {
    if (!cfg(member.guild.id).enabled) return;
    if (member.user.bot) {
      auditAndTrack(member.guild, 'botAdd', AuditLogEvent.BotAdd, member.id,
        'Bot added: <@' + member.id + '>. Review whether this bot was authorised.').catch(() => {});
    }
    const now = Date.now();
    const recent = (joinBuckets.get(member.guild.id) || []).filter(item => now - item.at <= 15_000);
    recent.push({ at: now, id: member.id, createdAt: member.user.createdTimestamp });
    joinBuckets.set(member.guild.id, recent);
    if (recent.length === 8) {
      const oldestAccount = Math.min(...recent.map(item => item.createdAt));
      const youngestDays = Math.max(0, Math.floor((now - oldestAccount) / 86_400_000));
      log(member.guild, '🚨 Possible join raid',
        '**8 members joined within 15 seconds.**\nYoungest account in this burst: **' + youngestDays + ' day(s)**.\n**Response:** Alert only. No members were automatically kicked or banned.',
        0xe0a33a).catch(() => {});
    }
  });
  client.on('webhookUpdate', async channel => {
    if (!cfg(channel.guild.id).enabled) return;
    const types = [AuditLogEvent.WebhookCreate, AuditLogEvent.WebhookDelete, AuditLogEvent.WebhookUpdate];
    const entries = [];
    for (const type of types) {
      const logs = await channel.guild.fetchAuditLogs({ type, limit: 6 }).catch(() => null);
      const match = [...(logs?.entries?.values() || [])].find(entry =>
        (entry.extra?.channel?.id === channel.id || entry.target?.channelId === channel.id) &&
        Date.now() - entry.createdTimestamp >= 0 && Date.now() - entry.createdTimestamp < 15_000
      );
      if (match) { entries.push(match); break; }
    }
    const entry = entries[0];
    const actor = entry?.executor ? '<@' + entry.executor.id + '>' : 'Could not verify from audit logs';
    await log(channel.guild, 'Webhook configuration changed',
      '**Channel:** <#' + channel.id + '>\n**Actor:** ' + actor +
      '\n**Action:** ' + (entry?.action === AuditLogEvent.WebhookCreate ? 'Created' : entry?.action === AuditLogEvent.WebhookDelete ? 'Deleted' : entry ? 'Updated' : 'Unknown') +
      '\n**Response:** Logged for staff review. Webhooks are not automatically deleted because Discord may not expose the exact affected webhook safely.',
      0xe0a33a);
  });
  console.log('[anti-nuke] protection listeners installed');
}
