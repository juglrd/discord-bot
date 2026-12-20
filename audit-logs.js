import fs from 'node:fs';
import { WebhookClient, EmbedBuilder, PermissionsBitField, AuditLogEvent } from 'discord.js';
import { recordDashboardEvent } from './dashboard-events.js';

const DATA_FILE = process.env.RAILWAY_VOLUME_MOUNT_PATH
  ? (process.env.RAILWAY_VOLUME_MOUNT_PATH.endsWith('/') ? process.env.RAILWAY_VOLUME_MOUNT_PATH.slice(0,-1) : process.env.RAILWAY_VOLUME_MOUNT_PATH) + '/settings.json'
  : './settings.json';
const webhookClients = new Map();
const C = { info: 0x8b929c, success: 0x6fba8b, warning: 0xd6a85c, danger: 0xd96c72 };
const clip = (value, limit=900) => {
  const s = String(value ?? '').replace(/\u0000/g, '').replace(/\r/g, '').trim();
  return s ? (s.length > limit ? s.slice(0, limit - 1) + '…' : s) : '—';
};
const field = (name, value, inline=false) => ({ name, value: clip(value, 1024), inline });
const stamp = value => value ? '<t:' + Math.floor(new Date(value).getTime()/1000) + ':F>' : 'Unknown';
const userLabel = user => user ? user.tag + ' · ' + user.id : 'Unknown';

function settings(guild) {
  const all = globalThis.__juglrdBotSettings;
  if (!all) return null;
  if (!all[guild.id]) all[guild.id] = {};
  return all[guild.id];
}
function saveSettings() {
  try { fs.writeFileSync(DATA_FILE, JSON.stringify(globalThis.__juglrdBotSettings, null, 2)); }
  catch (error) { console.error('[audit] settings save failed:', error?.message || error); }
}
export async function configureAuditWebhook(guild, channel) {
  const cfg = settings(guild);
  if (!cfg) throw new Error('Guild settings are unavailable.');
  if (!channel?.isTextBased() || !channel.guild) throw new Error('Choose a server text channel.');
  if (!channel.permissionsFor(guild.members.me)?.has(PermissionsBitField.Flags.ManageWebhooks)) throw new Error('Chug needs Manage Webhooks in that channel.');
  const old = cfg.auditWebhook;
  if (old?.id && old?.token && old.channelId === channel.id) {
    cfg.auditChannelId = channel.id; saveSettings();
    const client = new WebhookClient({ id: old.id, token: old.token });
    webhookClients.set(guild.id, client);
    return { webhook: client, reused: true };
  }
  if (old?.id && old?.token) {
    try { await new WebhookClient({ id: old.id, token: old.token }).delete('Replacing Chug audit webhook'); }
    catch (error) { console.warn('[audit] old webhook could not be removed:', error?.message || error); }
  }
  const webhook = await channel.createWebhook({ name: 'Chug Audit Logs', reason: 'Chug advanced audit logging' });
  cfg.auditChannelId = channel.id;
  cfg.auditWebhook = { id: webhook.id, token: webhook.token, channelId: channel.id };
  saveSettings();
  webhookClients.set(guild.id, new WebhookClient({ id: webhook.id, token: webhook.token }));
  return { webhook, reused: false };
}
export async function sendAuditLog(guild, embed) {
  const cfg = settings(guild);
  if (!cfg?.auditChannelId || !cfg.auditWebhook?.id || !cfg.auditWebhook?.token) return false;
  let webhook = webhookClients.get(guild.id);
  if (!webhook) {
    webhook = new WebhookClient({ id: cfg.auditWebhook.id, token: cfg.auditWebhook.token });
    webhookClients.set(guild.id, webhook);
  }
  try {
    await webhook.send({ username: 'Chug Audit Logs', avatarURL: guild.client.user.displayAvatarURL(), embeds: [embed], allowedMentions: { parse: [] } });
    return true;
  } catch (error) {
    console.error('[audit] webhook delivery failed:', error?.message || error);
    webhookClients.delete(guild.id);
    return false;
  }
}
function makeLog(guild, data) {
  const embed = new EmbedBuilder().setColor(data.color || C.info).setTitle(data.title)
    .setDescription(data.description || ' ')
    .addFields((data.fields || []).slice(0, 25))
    .setTimestamp()
    .setFooter({ text: data.footer || (guild.name + ' • Chug Audit') });
  if (data.author) embed.setAuthor({ name: data.author });
  return embed;
}
async function emit(guild, data) {
  if (!guild) return;
  recordDashboardEvent(guild.id, 'audit', data.title || 'Audit event', data.color === C.danger ? 'danger' : data.color === C.warning ? 'warning' : 'info', data.description || '', { author: data.author || '', fields: data.fields || [] });
  return sendAuditLog(guild, makeLog(guild, data));
}
async function findExecutor(guild, type, targetId) {
  try {
    const logs = await guild.fetchAuditLogs({ type, limit: 6 });
    const now = Date.now();
    const entry = [...logs.entries.values()].find(e => (!targetId || e.target?.id === targetId) && now - e.createdTimestamp < 12000);
    return entry ? { user: entry.executor, reason: entry.reason } : null;
  } catch { return null; }
}
function actorFields(actor) {
  return actor ? [field('Performed by', userLabel(actor.user), true), field('Reason', actor.reason || 'No reason recorded', true)] : [];
}
async function findMessageDeleteExecutor(guild, message) {
  if (!message.author?.id) return null;
  try {
    const logs = await guild.fetchAuditLogs({ type: AuditLogEvent.MessageDelete, limit: 8 });
    const now = Date.now();
    const entry = [...logs.entries.values()].find(e =>
      e.target?.id === message.author.id &&
      (!e.extra?.channel?.id || e.extra.channel.id === message.channelId) &&
      now - e.createdTimestamp < 12000
    );
    return entry ? { user: entry.executor, reason: entry.reason } : null;
  } catch { return null; }
}
function channelLabel(channel) {
  return channel ? '<#' + channel.id + '> · ' + channel.name + ' (' + channel.id + ')' : 'Unknown';
}

export async function installAdvancedAuditLogs(client) {
  if (client.__advancedAuditLogsInstalled) return;
  client.__advancedAuditLogsInstalled = true;

  client.on('messageDelete', async message => {
    try {
      if (message.partial) await message.fetch().catch(() => null);
      if (!message.guild || message.author?.bot) return;
      const actor = await findMessageDeleteExecutor(message.guild, message);
      const attachments = [...(message.attachments?.values?.() || [])];
      const files = attachments.slice(0, 5).map(a => (a.name || 'Attachment') + (a.url ? ': ' + a.url : '')).join('\n') || 'None';
      await emit(message.guild, { title: 'Message deleted', color: C.danger, author: 'MESSAGE EVENT', description: 'A message was deleted.', fields: [
        field('Author', userLabel(message.author), true), field('Channel', channelLabel(message.channel), true),
        ...actorFields(actor), field('Message ID', message.id, true),
        field('Message content', message.content || (attachments.length ? 'No text content.' : 'Content unavailable (not cached).')),
        field('Attachments', files)
      ]});
    } catch (e) { console.error('[audit] messageDelete:', e?.message || e); }
  });

  client.on('messageUpdate', async (oldMessage, newMessage) => {
    try {
      if (newMessage.partial) await newMessage.fetch().catch(() => null);
      if (!newMessage.guild || newMessage.author?.bot || (oldMessage.partial && !oldMessage.content)) return;
      const contentChanged = oldMessage.content !== newMessage.content;
      const pinChanged = oldMessage.pinned !== newMessage.pinned;
      if (!contentChanged && !pinChanged) return;
      if (pinChanged && !contentChanged) {
        await emit(newMessage.guild, { title: newMessage.pinned ? 'Message pinned' : 'Message unpinned',
          color: newMessage.pinned ? C.success : C.warning, author: 'MESSAGE EVENT',
          description: newMessage.pinned ? 'A message was pinned in a channel.' : 'A pinned message was removed.',
          fields: [field('Author', userLabel(newMessage.author), true), field('Channel', channelLabel(newMessage.channel), true),
            field('Message', '[Jump to message](https://discord.com/channels/' + newMessage.guild.id + '/' + newMessage.channelId + '/' + newMessage.id + ')')]
        });
        return;
      }
      await emit(newMessage.guild, { title: 'Message edited', color: C.warning, author: 'MESSAGE EVENT', description: 'A member edited a message.', fields: [
        field('Author', userLabel(newMessage.author), true), field('Channel', channelLabel(newMessage.channel), true),
        field('Edited message', '[Jump to message](https://discord.com/channels/' + newMessage.guild.id + '/' + newMessage.channelId + '/' + newMessage.id + ')', true),
        field('Before', oldMessage.content || 'No previous text available.'), field('After', newMessage.content || 'Message content was cleared.')
      ]});
    } catch (e) { console.error('[audit] messageUpdate:', e?.message || e); }
  });

  client.on('messageDeleteBulk', async messages => {
    try {
      const first = messages.first();
      if (!first?.guild) return;
      await emit(first.guild, { title: 'Messages bulk deleted', color: C.danger, author: 'MESSAGE EVENT', description: 'Multiple messages were removed in one action.', fields: [
        field('Channel', channelLabel(first.channel), true), field('Messages removed', String(messages.size), true),
        field('Content availability', 'Discord does not provide message contents for bulk-delete events.')
      ]});
    } catch (e) { console.error('[audit] messageDeleteBulk:', e?.message || e); }
  });

  client.on('guildMemberAdd', async member => {
    try {
      await emit(member.guild, { title: 'Member joined', color: C.success, author: 'MEMBER EVENT', description: member.user.toString() + ' joined the server.', fields: [
        field('Member', userLabel(member.user), true), field('Account created', stamp(member.user.createdAt), true),
        field('Member count', String(member.guild.memberCount), true), field('User ID', member.id)
      ]});
    } catch (e) { console.error('[audit] guildMemberAdd:', e?.message || e); }
  });

  client.on('guildMemberRemove', async member => {
    try {
      const actor = await findExecutor(member.guild, AuditLogEvent.MemberKick, member.id);
      await emit(member.guild, { title: actor ? 'Member kicked' : 'Member left', color: actor ? C.danger : C.warning, author: 'MEMBER EVENT',
        description: actor ? 'A moderator kicked a member.' : 'A member left the server.', fields: [
          field('Member', userLabel(member.user), true), field('Joined server', stamp(member.joinedAt), true),
          field('Account created', stamp(member.user?.createdAt), true), ...actorFields(actor), field('User ID', member.id)
        ]});
    } catch (e) { console.error('[audit] guildMemberRemove:', e?.message || e); }
  });

  client.on('guildMemberUpdate', async (oldMember, newMember) => {
    try {
      const changes = [];
      if (oldMember.nickname !== newMember.nickname) changes.push(field('Nickname', (oldMember.nickname || oldMember.user.username) + ' → ' + (newMember.nickname || newMember.user.username)));
      const added = newMember.roles.cache.filter(r => !oldMember.roles.cache.has(r.id));
      const removed = oldMember.roles.cache.filter(r => !newMember.roles.cache.has(r.id));
      if (added.size) changes.push(field('Roles added', added.map(r => r.name + ' (' + r.id + ')').join('\n')));
      if (removed.size) changes.push(field('Roles removed', removed.map(r => r.name + ' (' + r.id + ')').join('\n')));
      if (oldMember.communicationDisabledUntilTimestamp !== newMember.communicationDisabledUntilTimestamp) {
        changes.push(field('Timeout', newMember.communicationDisabledUntil ? 'Active until ' + stamp(newMember.communicationDisabledUntil) : 'Removed or expired'));
      }
      if (!changes.length) return;
      const actor = await findExecutor(newMember.guild, AuditLogEvent.MemberUpdate, newMember.id);
      await emit(newMember.guild, { title: 'Member updated', color: C.warning, author: 'MEMBER EVENT',
        description: newMember.user.toString() + ' had their server profile or permissions changed.',
        fields: [field('Member', userLabel(newMember.user), true), ...actorFields(actor), ...changes]});
    } catch (e) { console.error('[audit] guildMemberUpdate:', e?.message || e); }
  });

  client.on('guildBanAdd', async ban => {
    try {
      const actor = await findExecutor(ban.guild, AuditLogEvent.MemberBanAdd, ban.user.id);
      await emit(ban.guild, { title: 'Member banned', color: C.danger, author: 'MODERATION EVENT',
        description: ban.user.toString() + ' was banned from the server.',
        fields: [field('Member', userLabel(ban.user), true), ...actorFields(actor), field('Ban reason', ban.reason || actor?.reason || 'No reason recorded')]});
    } catch (e) { console.error('[audit] guildBanAdd:', e?.message || e); }
  });
  client.on('guildBanRemove', async ban => {
    try {
      const actor = await findExecutor(ban.guild, AuditLogEvent.MemberBanRemove, ban.user.id);
      await emit(ban.guild, { title: 'Member unbanned', color: C.success, author: 'MODERATION EVENT',
        description: ban.user.toString() + ' was unbanned.', fields: [field('Member', userLabel(ban.user), true), ...actorFields(actor)]});
    } catch (e) { console.error('[audit] guildBanRemove:', e?.message || e); }
  });

  client.on('roleCreate', async role => {
    try {
      const actor = await findExecutor(role.guild, AuditLogEvent.RoleCreate, role.id);
      await emit(role.guild, { title: 'Role created', color: C.success, author: 'ROLE EVENT', description: 'A new role was added.',
        fields: [field('Role', role.name + ' (' + role.id + ')'), field('Colour', role.hexColor, true),
          field('Position', String(role.position), true), field('Permissions', role.permissions.toArray().join(', ') || 'None'), ...actorFields(actor)]});
    } catch (e) { console.error('[audit] roleCreate:', e?.message || e); }
  });
  client.on('roleDelete', async role => {
    try {
      const actor = await findExecutor(role.guild, AuditLogEvent.RoleDelete, role.id);
      await emit(role.guild, { title: 'Role deleted', color: C.danger, author: 'ROLE EVENT', description: 'A role was removed.',
        fields: [field('Role', role.name + ' (' + role.id + ')'), field('Colour', role.hexColor, true),
          field('Permissions before deletion', role.permissions.toArray().join(', ') || 'None'), ...actorFields(actor)]});
    } catch (e) { console.error('[audit] roleDelete:', e?.message || e); }
  });
  client.on('roleUpdate', async (oldRole, newRole) => {
    try {
      const changes = [];
      if (oldRole.name !== newRole.name) changes.push(field('Name', oldRole.name + ' → ' + newRole.name));
      if (oldRole.hexColor !== newRole.hexColor) changes.push(field('Colour', oldRole.hexColor + ' → ' + newRole.hexColor, true));
      if (oldRole.hoist !== newRole.hoist) changes.push(field('Displayed separately', oldRole.hoist + ' → ' + newRole.hoist, true));
      if (oldRole.mentionable !== newRole.mentionable) changes.push(field('Mentionable', oldRole.mentionable + ' → ' + newRole.mentionable, true));
      if (!oldRole.permissions.equals(newRole.permissions)) changes.push(field('Permissions', 'Updated. Current: ' + (newRole.permissions.toArray().join(', ') || 'None')));
      if (!changes.length) return;
      const actor = await findExecutor(newRole.guild, AuditLogEvent.RoleUpdate, newRole.id);
      await emit(newRole.guild, { title: 'Role updated', color: C.warning, author: 'ROLE EVENT', description: 'A role configuration changed.',
        fields: [field('Role', newRole.name + ' (' + newRole.id + ')'), ...actorFields(actor), ...changes]});
    } catch (e) { console.error('[audit] roleUpdate:', e?.message || e); }
  });

  client.on('channelCreate', async channel => {
    try {
      if (!channel.guild) return;
      const actor = await findExecutor(channel.guild, AuditLogEvent.ChannelCreate, channel.id);
      await emit(channel.guild, { title: 'Channel created', color: C.success, author: 'CHANNEL EVENT', description: 'A new channel was created.',
        fields: [field('Channel', channelLabel(channel)), field('Type', String(channel.type), true),
          field('Category', channel.parent?.name || 'None', true), ...actorFields(actor)]});
    } catch (e) { console.error('[audit] channelCreate:', e?.message || e); }
  });
  client.on('channelDelete', async channel => {
    try {
      if (!channel.guild) return;
      const actor = await findExecutor(channel.guild, AuditLogEvent.ChannelDelete, channel.id);
      await emit(channel.guild, { title: 'Channel deleted', color: C.danger, author: 'CHANNEL EVENT', description: 'A channel was deleted.',
        fields: [field('Channel', channel.name + ' (' + channel.id + ')'), field('Type', String(channel.type), true),
          field('Category before deletion', channel.parent?.name || 'None', true), ...actorFields(actor)]});
    } catch (e) { console.error('[audit] channelDelete:', e?.message || e); }
  });
  client.on('channelUpdate', async (oldChannel, newChannel) => {
    try {
      if (!newChannel.guild) return;
      const changes = [];
      if (oldChannel.name !== newChannel.name) changes.push(field('Name', oldChannel.name + ' → ' + newChannel.name));
      if (oldChannel.topic !== newChannel.topic) changes.push(field('Topic', (oldChannel.topic || 'None') + ' → ' + (newChannel.topic || 'None')));
      if (oldChannel.parentId !== newChannel.parentId) changes.push(field('Category', (oldChannel.parent?.name || 'None') + ' → ' + (newChannel.parent?.name || 'None')));
      if (oldChannel.rateLimitPerUser !== newChannel.rateLimitPerUser) changes.push(field('Slowmode', (oldChannel.rateLimitPerUser || 0) + 's → ' + (newChannel.rateLimitPerUser || 0) + 's', true));
      if (oldChannel.nsfw !== newChannel.nsfw) changes.push(field('Age restricted', (oldChannel.nsfw ? 'On' : 'Off') + ' → ' + (newChannel.nsfw ? 'On' : 'Off'), true));
      if (!changes.length) return;
      const actor = await findExecutor(newChannel.guild, AuditLogEvent.ChannelUpdate, newChannel.id);
      await emit(newChannel.guild, { title: 'Channel updated', color: C.warning, author: 'CHANNEL EVENT', description: 'A channel setting changed.',
        fields: [field('Channel', channelLabel(newChannel)), ...actorFields(actor), ...changes]});
    } catch (e) { console.error('[audit] channelUpdate:', e?.message || e); }
  });

  client.on('threadCreate', async thread => {
    try {
      const actor = await findExecutor(thread.guild, AuditLogEvent.ThreadCreate, thread.id);
      await emit(thread.guild, { title: 'Thread created', color: C.success, author: 'THREAD EVENT',
        description: 'A new thread was created.', fields: [
          field('Thread', channelLabel(thread)), field('Parent channel', thread.parent ? channelLabel(thread.parent) : 'Unknown', true),
          field('Created by', userLabel(thread.ownerId ? await thread.guild.client.users.fetch(thread.ownerId).catch(() => null) : null), true),
          ...actorFields(actor)
        ]});
    } catch (e) { console.error('[audit] threadCreate:', e?.message || e); }
  });
  client.on('threadDelete', async thread => {
    try {
      const actor = await findExecutor(thread.guild, AuditLogEvent.ThreadDelete, thread.id);
      await emit(thread.guild, { title: 'Thread deleted', color: C.danger, author: 'THREAD EVENT',
        description: 'A thread was deleted or archived permanently.', fields: [
          field('Thread', thread.name + ' (' + thread.id + ')'), field('Parent channel', thread.parent ? channelLabel(thread.parent) : 'Unknown', true),
          ...actorFields(actor)
        ]});
    } catch (e) { console.error('[audit] threadDelete:', e?.message || e); }
  });

  for (const guild of client.guilds.cache.values()) {
    const cfg = settings(guild);
    if (cfg?.auditChannelId && !cfg.auditWebhook) {
      const channel = await guild.channels.fetch(cfg.auditChannelId).catch(() => null);
      if (channel?.isTextBased()) {
        try { await configureAuditWebhook(guild, channel); console.log('[audit] migrated existing log channel:', guild.id); }
        catch (e) { console.warn('[audit] could not migrate log channel:', guild.id, e?.message || e); }
      }
    }
  }
  console.log('[audit] advanced webhook logs installed');
}
