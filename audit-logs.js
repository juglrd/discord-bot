import fs from 'node:fs';
import { WebhookClient, EmbedBuilder, PermissionsBitField } from 'discord.js';

const DATA_FILE = process.env.RAILWAY_VOLUME_MOUNT_PATH
  ? (process.env.RAILWAY_VOLUME_MOUNT_PATH.endsWith('/') ? process.env.RAILWAY_VOLUME_MOUNT_PATH.slice(0,-1) : process.env.RAILWAY_VOLUME_MOUNT_PATH) + '/settings.json'
  : './settings.json';

const webhookClients = new Map();
const preview = (value, limit=900) => String(value || '').replace(/\u0000/g, '').replace(/\r?\n/g, ' ').replace(/\x60/g, 'ˋ').slice(0, limit);
const clip = (value, limit=900) => preview(value, limit) || '—';

function settings(guild) {
  const all = globalThis.__juglrdBotSettings;
  if (!all) return null;
  if (!all[guild.id]) all[guild.id] = {};
  return all[guild.id];
}
function saveSettings() {
  // The main process owns persistence; this updates the same shared settings object.
  try { fs.writeFileSync(DATA_FILE, JSON.stringify(globalThis.__juglrdBotSettings, null, 2)); }
  catch (error) { console.error('[audit] settings save failed:', error?.message || error); }
}

export async function configureAuditWebhook(guild, channel) {
  const cfg = settings(guild);
  if (!cfg) throw new Error('Guild settings are unavailable.');
  if (!channel?.isTextBased() || !channel.guild) throw new Error('Choose a server text channel.');
  if (!channel.permissionsFor(guild.members.me)?.has(PermissionsBitField.Flags.ManageWebhooks)) {
    throw new Error('SUM needs the Manage Webhooks permission in that channel.');
  }
  const old = cfg.auditWebhook;
  if (old?.id && old?.token && old.channelId === channel.id) {
    cfg.auditChannelId = channel.id;
    saveSettings();
    return { webhook: new WebhookClient({ id: old.id, token: old.token }), reused: true };
  }
  if (old?.id && old?.token) {
    try { await new WebhookClient({ id: old.id, token: old.token }).delete('Replacing SUM audit webhook'); }
    catch (error) { console.warn('[audit] old webhook could not be removed:', error?.message || error); }
  }
  const webhook = await channel.createWebhook({
    name: 'SUM Audit Logs',
    avatar: guild.client.user.displayAvatarURL({ extension: 'png', size: 256 }),
    reason: 'SUM advanced audit logging'
  });
  cfg.auditChannelId = channel.id;
  cfg.auditWebhook = { id: webhook.id, token: webhook.token, channelId: channel.id };
  saveSettings();
  webhookClients.set(guild.id, new WebhookClient({ id: webhook.id, token: webhook.token }));
  return { webhook, reused: false };
}

export async function sendAuditLog(guild, embed) {
  const cfg = settings(guild);
  if (!cfg?.auditChannelId) return false;
  const stored = cfg.auditWebhook;
  if (stored?.id && stored?.token) {
    let webhook = webhookClients.get(guild.id);
    if (!webhook) {
      webhook = new WebhookClient({ id: stored.id, token: stored.token });
      webhookClients.set(guild.id, webhook);
    }
    try {
      await webhook.send({
        username: 'SUM Audit Logs',
        avatarURL: guild.client.user.displayAvatarURL(),
        embeds: [embed],
        allowedMentions: { parse: [] }
      });
      return true;
    } catch (error) {
      console.error('[audit] webhook delivery failed:', error?.message || error);
      return false;
    }
  }
  return false;
}

function eventEmbed(title, description, color=0x747f8d) {
  return new EmbedBuilder().setTitle(title).setDescription(description.slice(0, 3900)).setColor(color).setTimestamp();
}

export async function installAdvancedAuditLogs(client) {
  if (client.__advancedAuditLogsInstalled) return;
  client.__advancedAuditLogsInstalled = true;

  client.on('messageDelete', async message => {
    try {
      if (message.partial) await message.fetch().catch(() => null);
      if (!message.guild || message.author?.bot) return;
      await sendAuditLog(message.guild, eventEmbed('Message deleted',
        '**Author:** ' + (message.author ? message.author.tag + ' (' + message.author.id + ')' : 'Unknown') +
        '\n**Channel:** <#' + message.channelId + '>' +
        '\n**Message ID:** ' + message.id +
        '\n**Content:** ' + clip(message.content, 1200) +
        '\n**Attachments:** ' + (message.attachments?.size ? [...message.attachments.values()].slice(0, 5).map(a => a.name || 'attachment').join(', ') : 'None'),
        0xed6a6a));
    } catch (error) { console.error('[audit] messageDelete:', error?.message || error); }
  });

  client.on('messageUpdate', async (oldMessage, newMessage) => {
    try {
      if (newMessage.partial) await newMessage.fetch().catch(() => null);
      if (!newMessage.guild || newMessage.author?.bot) return;
      if (oldMessage.partial && !oldMessage.content) return;
      if (oldMessage.content === newMessage.content) return;
      await sendAuditLog(newMessage.guild, eventEmbed('Message edited',
        '**Author:** ' + (newMessage.author?.tag || 'Unknown') + ' (' + newMessage.authorId + ')' +
        '\n**Channel:** <#' + newMessage.channelId + '>' +
        '\n**Message:** https://discord.com/channels/' + newMessage.guild.id + '/' + newMessage.channelId + '/' + newMessage.id +
        '\n**Before:** ' + clip(oldMessage.content, 900) +
        '\n**After:** ' + clip(newMessage.content, 900),
        0xe5b85c));
    } catch (error) { console.error('[audit] messageUpdate:', error?.message || error); }
  });

  client.on('guildMemberAdd', member => sendAuditLog(member.guild, eventEmbed('Member joined',
    '**Member:** ' + member.user.tag + ' (' + member.id + ')' +
    '\n**Account created:** <t:' + Math.floor(member.user.createdTimestamp / 1000) + ':R>' +
    '\n**Member count:** ' + member.guild.memberCount, 0x57b879)).catch(() => {}));

  client.on('guildMemberRemove', member => sendAuditLog(member.guild, eventEmbed('Member left',
    '**Member:** ' + (member.user?.tag || 'Unknown') + ' (' + member.id + ')' +
    '\n**Joined:** ' + (member.joinedTimestamp ? '<t:' + Math.floor(member.joinedTimestamp / 1000) + ':R>' : 'Unknown'),
    0xe5b85c)).catch(() => {}));

  client.on('guildMemberUpdate', (oldMember, newMember) => {
    const changes = [];
    if (oldMember.nickname !== newMember.nickname) changes.push('**Nickname:** ' + clip(oldMember.nickname || oldMember.user.username, 100) + ' → ' + clip(newMember.nickname || newMember.user.username, 100));
    const added = newMember.roles.cache.filter(role => !oldMember.roles.cache.has(role.id)).map(role => role.name);
    const removed = oldMember.roles.cache.filter(role => !newMember.roles.cache.has(role.id)).map(role => role.name);
    if (added.length) changes.push('**Roles added:** ' + added.slice(0, 15).join(', '));
    if (removed.length) changes.push('**Roles removed:** ' + removed.slice(0, 15).join(', '));
    if (oldMember.communicationDisabledUntilTimestamp !== newMember.communicationDisabledUntilTimestamp) {
      const until = newMember.communicationDisabledUntilTimestamp;
      changes.push('**Timeout:** ' + (until ? 'active until <t:' + Math.floor(until / 1000) + ':F>' : 'removed / expired'));
    }
    if (changes.length) sendAuditLog(newMember.guild, eventEmbed('Member updated',
      '**Member:** ' + newMember.user.tag + ' (' + newMember.id + ')\\n' + changes.join('\\n'),
      0xe5b85c)).catch(() => {});
  });

  client.on('messageDeleteBulk', messages => {
    const first = messages.first();
    const guild = first?.guild;
    if (!guild) return;
    sendAuditLog(guild, eventEmbed('Messages bulk deleted',
      '**Channel:** <#' + first.channelId + '>\\n**Messages:** ' + messages.size +
      '\\n**Note:** Discord does not provide message content for bulk-delete events.',
      0xed6a6a)).catch(() => {});
  });

  client.on('guildBanAdd', ban => sendAuditLog(ban.guild, eventEmbed('Member banned',
    '**Member:** ' + (ban.user?.tag || 'Unknown') + ' (' + ban.user.id + ')' +
    '\n**Reason:** ' + clip(ban.reason || 'No reason supplied'),
    0xed6a6a)).catch(() => {}));

  client.on('guildBanRemove', ban => sendAuditLog(ban.guild, eventEmbed('Member unbanned',
    '**Member:** ' + (ban.user?.tag || 'Unknown') + ' (' + ban.user.id + ')',
    0x57b879)).catch(() => {}));

  client.on('roleCreate', role => sendAuditLog(role.guild, eventEmbed('Role created',
    '**Role:** ' + role.name + ' (' + role.id + ')' +
    '\n**Colour:** ' + role.hexColor +
    '\n**Position:** ' + role.position,
    0x57b879)).catch(() => {}));

  client.on('roleDelete', role => sendAuditLog(role.guild, eventEmbed('Role deleted',
    '**Role:** ' + role.name + ' (' + role.id + ')',
    0xed6a6a)).catch(() => {}));

  client.on('roleUpdate', (oldRole, newRole) => {
    const changes = [];
    if (oldRole.name !== newRole.name) changes.push('**Name:** ' + clip(oldRole.name, 100) + ' → ' + clip(newRole.name, 100));
    if (oldRole.hexColor !== newRole.hexColor) changes.push('**Colour:** ' + oldRole.hexColor + ' → ' + newRole.hexColor);
    if (oldRole.hoist !== newRole.hoist) changes.push('**Displayed separately:** ' + oldRole.hoist + ' → ' + newRole.hoist);
    if (oldRole.mentionable !== newRole.mentionable) changes.push('**Mentionable:** ' + oldRole.mentionable + ' → ' + newRole.mentionable);
    if (changes.length) sendAuditLog(newRole.guild, eventEmbed('Role updated', '**Role:** ' + newRole.name + ' (' + newRole.id + ')\n' + changes.join('\n'), 0xe5b85c)).catch(() => {});
  });

  client.on('channelCreate', channel => {
    if (channel.guild) sendAuditLog(channel.guild, eventEmbed('Channel created',
      '**Channel:** ' + channel.name + ' (' + channel.id + ')' +
      '\n**Type:** ' + channel.type +
      (channel.parent ? '\n**Category:** ' + channel.parent.name : ''),
      0x57b879)).catch(() => {});
  });

  client.on('channelDelete', channel => {
    if (channel.guild) sendAuditLog(channel.guild, eventEmbed('Channel deleted',
      '**Channel:** ' + channel.name + ' (' + channel.id + ')' +
      '\n**Type:** ' + channel.type,
      0xed6a6a)).catch(() => {});
  });

  client.on('channelUpdate', (oldChannel, newChannel) => {
    if (!newChannel.guild) return;
    const changes = [];
    if (oldChannel.name !== newChannel.name) changes.push('**Name:** ' + clip(oldChannel.name, 100) + ' → ' + clip(newChannel.name, 100));
    if (oldChannel.topic !== newChannel.topic) changes.push('**Topic:** ' + clip(oldChannel.topic, 300) + ' → ' + clip(newChannel.topic, 300));
    if (oldChannel.parentId !== newChannel.parentId) changes.push('**Category:** ' + (oldChannel.parent?.name || 'None') + ' → ' + (newChannel.parent?.name || 'None'));
    if (oldChannel.rateLimitPerUser !== newChannel.rateLimitPerUser) changes.push('**Slowmode:** ' + (oldChannel.rateLimitPerUser || 0) + 's → ' + (newChannel.rateLimitPerUser || 0) + 's');
    if (changes.length) sendAuditLog(newChannel.guild, eventEmbed('Channel updated', '**Channel:** <#' + newChannel.id + '>\n' + changes.join('\n'), 0xe5b85c)).catch(() => {});
  });

  for (const guild of client.guilds.cache.values()) {
    const cfg = settings(guild);
    if (cfg?.auditChannelId && !cfg.auditWebhook) {
      const channel = await guild.channels.fetch(cfg.auditChannelId).catch(() => null);
      if (channel?.isTextBased()) {
        try {
          await configureAuditWebhook(guild, channel);
          console.log('[audit] migrated existing log channel to webhook:', guild.id);
        } catch (error) {
          console.warn('[audit] could not migrate existing log channel:', guild.id, error?.message || error);
        }
      }
    }
  }

  console.log('[audit] advanced webhook logs installed');
}
