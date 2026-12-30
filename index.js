import 'dotenv/config';
import { configureAuditWebhook, sendAuditLog, installAdvancedAuditLogs } from './audit-logs.js';
import fs from 'node:fs';
import { Client, GatewayIntentBits, Partials, PermissionsBitField, SlashCommandBuilder, EmbedBuilder, AttachmentBuilder, ChannelType, ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, ChannelSelectMenuBuilder, ModalBuilder, LabelBuilder, TextInputBuilder, TextInputStyle, FileUploadBuilder, userMention, ContainerBuilder, TextDisplayBuilder, SectionBuilder, ThumbnailBuilder, SeparatorBuilder, SeparatorSpacingSize, MessageFlags } from 'discord.js';
import sharp from 'sharp';
import { antiNukeCommand, handleAntiNukeCommand, installAntiNuke, setAntiNukeLogChannel } from './anti-nuke.js';
import opentype from 'opentype.js';
import { startDashboard } from './dashboard.js';
import { recordDashboardEvent, setDashboardEventSink } from './dashboard-events.js';

const STARTUP_LOG = './startup.log';
function startupLog(...parts){
  const line = '['+new Date().toISOString()+'] '+parts.map(x=>typeof x==='string'?x:JSON.stringify(x)).join(' ')+'\n';
  console.log(line.trim());
  try { fs.appendFileSync(STARTUP_LOG,line); } catch {}
}

console.log('[startup] index.js loaded');
console.log('[startup] Node:', process.version);
console.log('[startup] DISCORD_TOKEN configured:', Boolean(process.env.DISCORD_TOKEN));
if (!process.env.DISCORD_TOKEN) { startupLog('[startup] FATAL: DISCORD_TOKEN is missing'); throw new Error('DISCORD_TOKEN is missing from the application environment variables.'); }

process.on('unhandledRejection', e => { startupLog('[process] unhandledRejection:', e?.stack || e); });
process.on('uncaughtException', e => { startupLog('[process] uncaughtException:', e?.stack || e); });
process.on('beforeExit', code => { startupLog('[process] beforeExit:', code); });


const client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent, GatewayIntentBits.GuildMembers, GatewayIntentBits.GuildMessageReactions, GatewayIntentBits.GuildModeration], partials: [Partials.Channel, Partials.Message, Partials.Reaction, Partials.User] });
console.log('[startup] Discord client constructed');

const DATA_FILE = process.env.RAILWAY_VOLUME_MOUNT_PATH
  ? (process.env.RAILWAY_VOLUME_MOUNT_PATH.endsWith('/') ? process.env.RAILWAY_VOLUME_MOUNT_PATH.slice(0,-1) : process.env.RAILWAY_VOLUME_MOUNT_PATH) + '/settings.json'
  : './settings.json';
const DEFAULTS = { nsfwFilter: true, goreFilter: true, auditChannelId: null, auditWebhook: null, antiInvite: true, antiSpam: true, warns: {}, strikes: {}, strikeChannelId: null, strikeBoardMessageId: null, strikeAppealChannelId: null, commandBlacklist: {}, skullLeaderSince: null, confessionChannelId: null, confessionFilteredWords: [] };
const STRIKE_DURATION_MS = 30 * 24 * 60 * 60 * 1000;
const STRIKE_APPEAL_PREFIX = 'strike_appeal:';

function loadData(){
  try { return JSON.parse(fs.readFileSync(DATA_FILE,'utf8')); }
  catch {
    if (process.env.RAILWAY_VOLUME_MOUNT_PATH) {
      try {
        const legacy = JSON.parse(fs.readFileSync('./settings.json','utf8'));
        fs.writeFileSync(DATA_FILE, JSON.stringify(legacy,null,2));
        return legacy;
      } catch {}
    }
    return {};
  }
}
const data = globalThis.__juglrdBotSettings ??= loadData();
function saveData(){ try { fs.writeFileSync(DATA_FILE, JSON.stringify(data,null,2)); } catch(e) { console.error('Could not save settings:', e.message); } }
function getConfig(guildId){ if(!data[guildId]) data[guildId]=structuredClone(DEFAULTS); data[guildId]={...DEFAULTS,...data[guildId],warns:data[guildId].warns||{},strikes:data[guildId].strikes&&typeof data[guildId].strikes==='object'?data[guildId].strikes:{},commandBlacklist:data[guildId].commandBlacklist&&typeof data[guildId].commandBlacklist==='object'?data[guildId].commandBlacklist:{},skulls:data[guildId].skulls&&typeof data[guildId].skulls==='object'?data[guildId].skulls:{},skullReactionAwards:data[guildId].skullReactionAwards&&typeof data[guildId].skullReactionAwards==='object'?data[guildId].skullReactionAwards:{},skullReactionHistory:data[guildId].skullReactionHistory&&typeof data[guildId].skullReactionHistory==='object'?data[guildId].skullReactionHistory:{},skullBattles:data[guildId].skullBattles&&typeof data[guildId].skullBattles==='object'?data[guildId].skullBattles:{},skullBattleRecords:data[guildId].skullBattleRecords&&typeof data[guildId].skullBattleRecords==='object'?data[guildId].skullBattleRecords:{},history:data[guildId].history&&typeof data[guildId].history==='object'?data[guildId].history:{},modActions:Array.isArray(data[guildId].modActions)?data[guildId].modActions:[],confessionFilteredWords:Array.isArray(data[guildId].confessionFilteredWords)?data[guildId].confessionFilteredWords:[],confessionOwners:data[guildId].confessionOwners&&typeof data[guildId].confessionOwners==='object'?data[guildId].confessionOwners:{},confessionRecords:data[guildId].confessionRecords&&typeof data[guildId].confessionRecords==='object'?data[guildId].confessionRecords:{}}; for(const [messageId,awards] of Object.entries(data[guildId].skullReactionAwards||{})){data[guildId].skullReactionHistory??={};data[guildId].skullReactionHistory[messageId]??={};for(const uid of Object.keys(awards||{}))data[guildId].skullReactionHistory[messageId][uid]=true;} delete data[guildId].prefix; return data[guildId]; }
setDashboardEventSink(async event => {
  if (!event?.guildId || event.category === 'audit') return;
  if (event.category === 'confessions' && /submitted$/i.test(event.title || '')) return;
  const guild = client.guilds.cache.get(event.guildId);
  if (!guild) return;
  const color = event.severity === 'danger' ? 0xd96c72 : event.severity === 'warning' ? 0xd6a85c : event.severity === 'success' ? 0x6fba8b : 0x8b929c;
  const embed = new EmbedBuilder()
    .setColor(color)
    .setTitle(String(event.title || 'Chug event').slice(0, 250))
    .setDescription(String(event.description || 'A dashboard event was recorded.').slice(0, 3500))
    .addFields({ name: 'Category', value: String(event.category || 'system').slice(0, 100), inline: true });
  const actor = event.details?.actorName;
  const actorId = event.details?.actorId;
  if (actor || actorId) embed.addFields({ name: 'Discord user', value: [actor || 'Unknown username', actorId ? 'ID: ' + actorId : ''].filter(Boolean).join(' · ').slice(0, 1024), inline: true });
  for (const field of (event.details?.fields || []).slice(0, 20)) {
    if (field?.name) embed.addFields({ name: String(field.name).slice(0, 256), value: String(field.value || '—').slice(0, 1024), inline: Boolean(field.inline) });
  }
  if (event.details?.imageUrl) embed.addFields({ name: 'Attachment', value: '[Open attached image](' + event.details.imageUrl + ')' });
  embed.setTimestamp(new Date(event.at || Date.now())).setFooter({ text: 'Chug Audit • Dashboard event' });
  await sendAuditLog(guild, embed);
});
function recordModerationCase(guildId,moderatorId,targetId,action,reason,channelId){const c=getConfig(guildId),entry={type:action,action,moderatorId,channelId,details:{reason:String(reason||'No reason provided').slice(0,500)},at:new Date().toISOString()};c.history[targetId]??=[];c.history[targetId].push(entry);c.history[targetId]=c.history[targetId].slice(-100);c.modActions.push({moderatorId,targetId,action,at:entry.at});c.modActions=c.modActions.slice(-500);recordDashboardEvent(guildId,'moderation',action,'warn'.includes(action)?'warning':['ban','kick'].includes(action)?'danger':'info',String(reason||'').slice(0,150),{author:'BOT MODERATION ACTION',actorId:moderatorId,fields:[{name:'Moderator ID',value:moderatorId},{name:'Target member ID',value:targetId},{name:'Channel ID',value:channelId||'Unavailable'},{name:'Reason',value:String(reason||'No reason provided').slice(0,900)}]});saveData();}
function isMod(member){ return !!(member?.permissions.has(PermissionsBitField.Flags.ManageGuild)||member?.permissions.has(PermissionsBitField.Flags.ManageMessages)||member?.permissions.has(PermissionsBitField.Flags.Administrator)); }
function canBan(member){ return !!member?.permissions.has(PermissionsBitField.Flags.BanMembers); }
function canManageServer(member){ return !!member?.permissions.has(PermissionsBitField.Flags.ManageGuild); }
const commandGuard = globalThis.__juglrdCommandGuard ??= {
  isBlacklisted(guildId,userId){
    return !!getConfig(guildId).commandBlacklist?.[userId];
  },
  topTwoRoleIds(guild){
    return [...guild.roles.cache.values()]
      .filter(r=>r.id!==guild.id&&!r.managed)
      .sort((a,b)=>b.position-a.position)
      .slice(0,2)
      .map(r=>r.id);
  },
  canControl(member){
    const top=this.topTwoRoleIds(member.guild);
    return top.length>0 && member.roles.cache.some(r=>top.includes(r.id));
  }
};
const UI={panel:0x25242a,colors:{neutral:0x8b929c,success:0x6fba8b,warning:0xd6a85c,danger:0xd96c72,info:0x92979f}};
function brandEmbed(embed,footer='CHUG • SERVER TOOLS'){return embed.setFooter({text:footer});}
function statusColor(status){return status==='removed'||status==='danger'?UI.colors.danger:status==='reported'||status==='warning'?UI.colors.warning:status==='approved'||status==='success'?UI.colors.success:UI.colors.neutral;}
function commandEmbed(title,description,color=UI.panel){return brandEmbed(new EmbedBuilder().setTitle(title).setDescription(description).setColor(color).setTimestamp());}
function serverEmbed(guild,title,description,color=UI.panel){const e=commandEmbed(title,description,color);const icon=guild?.iconURL?.({size:256});if(icon)e.setThumbnail(icon);return brandEmbed(e,(guild?.name||'Server')+' • Chug');}
function memberEmbed(member,title,description,color=UI.panel){const e=commandEmbed(title,description,color);const icon=member?.displayAvatarURL?.({size:256})||member?.user?.displayAvatarURL?.({size:256});if(icon)e.setThumbnail(icon);return brandEmbed(e,(member?.guild?.name||'Member')+' • Chug');}
function warningEmbed(target,reason,moderator){
  const safeReason=String(reason||'No reason provided').replace(/\r?\n/g,' ').replace(/`/g,'ˋ').slice(0,800);
  return commandEmbed('Warning','> You have successfully warned '+target+'\n> **Reason:** `'+safeReason+'`\n\nDuration: **Indefinite** | By: **'+moderator.username+'**',UI.colors.warning)
    .setAuthor({name:target.user.username,iconURL:target.user.displayAvatarURL({size:128})})
    .setThumbnail(target.user.displayAvatarURL({size:256}));
}
function strikeRecord(gid,uid){const c=getConfig(gid);if(!c.strikes[uid])c.strikes[uid]={items:[],history:[],appealThreadId:null};const r=c.strikes[uid];if(!Array.isArray(r.items))r.items=[];if(!Array.isArray(r.history))r.history=[];return r;}
function cleanActiveStrikes(gid,uid){const r=strikeRecord(gid,uid),now=Date.now(),active=[];for(const s of r.items){if(new Date(s.expiresAt).getTime()>now)active.push(s);else if(!r.history.some(x=>x.id===s.id))r.history.push({...s,status:'expired',expiredAt:s.expiresAt});}r.items=active;saveData();return {record:r,active};}
function strikeNotificationRow(){return new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('strike_view_all').setLabel('View All Strikes').setStyle(ButtonStyle.Secondary),new ButtonBuilder().setCustomId(STRIKE_APPEAL_PREFIX+'self').setLabel('Appeal Thread').setStyle(ButtonStyle.Primary));}
function strikeAppealSelect(active){const options=active.slice(-25).map((s,index)=>{const originalIndex=active.length-Math.min(active.length,25)+index;const date=new Date(s.createdAt);const dateLabel=Number.isNaN(date.getTime())?'Unknown date':date.toLocaleDateString('en-GB');return {label:('Strike #'+(originalIndex+1)+' · '+dateLabel).slice(0,100),description:String(s.reason||'No reason provided').replace(/\s+/g,' ').slice(0,100),value:String(s.id).slice(0,100)};});return new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId('strike_appeal_select').setPlaceholder('Choose the strike you want to appeal').addOptions(options));}
async function getStrikeAppealChannel(guild,appellant){
  const cfg=getConfig(guild.id);
  let channel=cfg.strikeAppealChannelId?await guild.channels.fetch(cfg.strikeAppealChannelId).catch(()=>null):null;
  if(!channel){
    const adminRoles=guild.roles.cache.filter(role=>role.id!==guild.id&&role.permissions.has(PermissionsBitField.Flags.Administrator));
    const permissionOverwrites=[
      {id:guild.id,deny:[PermissionsBitField.Flags.ViewChannel]},
      ...adminRoles.map(role=>({id:role.id,allow:[PermissionsBitField.Flags.ViewChannel,PermissionsBitField.Flags.SendMessages,PermissionsBitField.Flags.ReadMessageHistory,PermissionsBitField.Flags.ManageThreads,PermissionsBitField.Flags.CreatePrivateThreads,PermissionsBitField.Flags.SendMessagesInThreads]})),
      {id:client.user.id,allow:[PermissionsBitField.Flags.ViewChannel,PermissionsBitField.Flags.SendMessages,PermissionsBitField.Flags.ReadMessageHistory,PermissionsBitField.Flags.ManageThreads,PermissionsBitField.Flags.CreatePrivateThreads,PermissionsBitField.Flags.SendMessagesInThreads]}
    ];
    channel=await guild.channels.create({name:'staff-appeals',type:ChannelType.GuildText,topic:'Private staff strike appeals. Visible to administrators and the member invited to each appeal.',permissionOverwrites,reason:'Private staff strike appeal area'});
    cfg.strikeAppealChannelId=channel.id;
    saveData();
  }
  const isAdmin=appellant.permissions.has(PermissionsBitField.Flags.Administrator);
  await channel.permissionOverwrites.edit(appellant.id,{
    ViewChannel:true,
    SendMessages:true,
    ReadMessageHistory:true,
    SendMessagesInThreads:true,
    ManageThreads:isAdmin
  },{reason:'Grant access to this member\'s staff strike appeal'});
  return channel;
}
async function cleanupExpiredStrikes(){for(const guild of client.guilds.cache.values()){const c=getConfig(guild.id);for(const uid of Object.keys(c.strikes||{}))cleanActiveStrikes(guild.id,uid);}saveData();}

function isSkullReaction(reaction){const name=reaction.emoji?.name;return name==='💀'||String(name||'').toLowerCase()==='skull';}
function getSkulls(gid,uid){const c=getConfig(gid);return Math.max(0,Number(c.skulls[uid]||0));}
function skullProgress(skulls){
  const xp=Math.max(0,Math.floor(Number(skulls)||0))*10;
  let level=0;
  for(let next=100;next<=4550;next+=50){if(xp<next)break;level++;}
  const currentThreshold=level===0?0:100+(level-1)*50;
  const nextThreshold=level<90?100+level*50:null;
  const rankNames=['Bronze','Silver','Gold','Diamond','Ruby','Emerald'];
  const rank=level>0?rankNames[Math.floor((level-1)/15)]+' '+(['I','II','III'][Math.floor(((level-1)%15)/5)]):'Unranked';
  return {xp,level,rank,currentThreshold,nextThreshold,progress:nextThreshold===null?100:Math.max(0,Math.min(100,((xp-currentThreshold)/(nextThreshold-currentThreshold))*100))};
}
function skullsPageEmbed(guild,targetUser,page,booster){
  const count=getSkulls(guild.id,targetUser.id),cfg=getConfig(guild.id),progress=skullProgress(count);
  const rankings=Object.entries(cfg.skulls||{}).map(([uid,total])=>({uid,total:Number(total)||0})).filter(x=>x.total>0).sort((a,b)=>b.total-a.total||a.uid.localeCompare(b.uid));
  const rankIndex=rankings.findIndex(x=>x.uid===targetUser.id),serverRank=rankIndex>=0?'🏆 **#'+(rankIndex+1)+'**':'Not ranked yet';
  const fmt=n=>Number(n||0).toLocaleString('en-US');
  const embed=brandEmbed(new EmbedBuilder().setColor(UI.panel).setAuthor({name:targetUser.username,iconURL:targetUser.displayAvatarURL({size:128})}).setThumbnail(targetUser.displayAvatarURL({size:256,dynamic:true})).setTimestamp(),'CHUG • SKULL PROFILE');
  if(page==='rank'){
    const remaining=progress.nextThreshold===null?0:Math.max(0,progress.nextThreshold-progress.xp);
    const filled=Math.round(progress.progress/10),bar='▰'.repeat(filled)+'▱'.repeat(10-filled);
    embed.setTitle('Skull rank')
      .setDescription('**'+progress.rank+'**  ·  Level **'+progress.level+'/90**\n'+bar+'  **'+Math.round(progress.progress)+'%**')
      .addFields(
        {name:'XP',value:'✨ **'+fmt(progress.xp)+'**',inline:true},
        {name:'NEXT LEVEL',value:progress.nextThreshold===null?'🏆 **MAX LEVEL**':'**'+fmt(remaining)+' XP** left',inline:true}
      );
  }else{
    const best=Number(cfg.skullBestMessage?.[targetUser.id]||0);
    embed.setTitle('Skull stats').setDescription('**'+targetUser.username+'**')
      .addFields(
        {name:'SKULLS',value:'💀 **'+fmt(count)+'**',inline:true},
        {name:'HIGHEST SKULL COUNT',value:'💀 **'+fmt(best)+'**',inline:true},
        {name:'SERVER RANK',value:serverRank,inline:true},
        {name:'BOOSTER',value:booster?'✅ **2× active**':'— **Inactive**',inline:true}
      );
  }
  return embed;
}
function skullsPageRow(ownerId,targetId,page){
  const next=page==='stats'?'rank':'stats';
  return new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('skulls:'+next+':'+ownerId+':'+targetId).setLabel(next==='rank'?'View Rank & XP':'Back to Stats').setStyle(ButtonStyle.Secondary));
}



const skullCardFontCache = new Map();
function loadSkullCardFont(weight='regular'){
  if(skullCardFontCache.has(weight))return skullCardFontCache.get(weight);
  const file=weight==='bold'?'Roboto-Bold.woff':weight==='medium'?'Roboto-Medium.woff':'Roboto-Regular.woff';
  const fontBytes=fs.readFileSync(new URL('./node_modules/roboto-fontface/fonts/roboto/'+file,import.meta.url));
  const fontBuffer=fontBytes.buffer.slice(fontBytes.byteOffset,fontBytes.byteOffset+fontBytes.byteLength);
  const font=opentype.parse(fontBuffer);
  skullCardFontCache.set(weight,font);
  return font;
}
function vectorText(value,x,y,fontSize,fill,anchor='start',letterSpacing=0,weight='regular',maxWidth=Infinity){
  const font=loadSkullCardFont(weight);
  const raw=String(value??'').normalize('NFC').replace(/[\r\n\t]+/g,' ').replace(/\s+/g,' ').trim();
  const glyphs=Array.from(raw).map(char=>font.charToGlyph(char)).filter(glyph=>glyph&&glyph.index!==0);
  if(!glyphs.length)return '';
  let size=fontSize;
  const measure=fontSize=>{
    const scale=fontSize/font.unitsPerEm;
    let width=0;
    for(let i=0;i<glyphs.length;i++){
      if(i>0)width+=font.getKerningValue(glyphs[i-1],glyphs[i])*scale;
      width+=glyphs[i].advanceWidth*scale;
      if(i<glyphs.length-1)width+=letterSpacing;
    }
    return width;
  };
  let textWidth=measure(size);
  if(Number.isFinite(maxWidth)&&textWidth>maxWidth){
    size*=maxWidth/textWidth;
    textWidth=measure(size);
  }
  let startX=x;
  if(anchor==='middle')startX-=textWidth/2;
  else if(anchor==='end')startX-=textWidth;
  const scale=size/font.unitsPerEm;
  let cursor=startX,previous=null,paths='';
  for(let i=0;i<glyphs.length;i++){
    const glyph=glyphs[i];
    if(previous)cursor+=font.getKerningValue(previous,glyph)*scale;
    paths+=glyph.getPath(cursor,y,size).toPathData(2);
    cursor+=glyph.advanceWidth*scale;
    if(i<glyphs.length-1)cursor+=letterSpacing;
    previous=glyph;
  }
  return paths?'<path d="'+paths+'" fill="'+fill+'"/>':'';
}


function svgEscape(value){return String(value??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[ch]));}
async function renderSkullCard({user,skulls,xp,level,rank,progress,nextLevelXp,bestMessage,serverRank,booster}){
  const width=1200,height=520;
  const avatarUrl=user.displayAvatarURL({extension:'png',size:256});
  const avatarResponse=await fetch(avatarUrl);
  if(!avatarResponse.ok)throw new Error('Could not load profile avatar.');
  const avatarBytes=Buffer.from(await avatarResponse.arrayBuffer());
  const avatarData=avatarBytes.toString('base64');
  const fmt=n=>Number(n||0).toLocaleString('en-US');
  const safeName=svgEscape(user.globalName||user.username);
  const pct=Math.max(0,Math.min(100,Number(progress)||0));
  const barWidth=700*pct/100;
  const nextText=nextLevelXp===null?'MAX LEVEL':fmt(nextLevelXp)+' XP TO NEXT LEVEL';
  const svg=`<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#070809"/><stop offset="0.58" stop-color="#0B0D10"/><stop offset="1" stop-color="#13161B"/></linearGradient>
    <radialGradient id="shade" cx="78%" cy="12%" r="78%"><stop offset="0" stop-color="#252B34" stop-opacity=".42"/><stop offset=".58" stop-color="#171B21" stop-opacity=".16"/><stop offset="1" stop-color="#090A0C" stop-opacity="0"/></radialGradient>
    <linearGradient id="accent" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#92979F"/><stop offset="1" stop-color="#F5F5F5"/></linearGradient>
    <clipPath id="avatarClip"><circle cx="166" cy="205" r="94"/></clipPath>
  </defs>
  <rect width="1200" height="520" rx="28" fill="url(#bg)"/>
  <rect width="1200" height="520" rx="28" fill="url(#shade)"/>
  <rect x="2" y="2" width="1196" height="516" rx="26" fill="none" stroke="#30343A" stroke-width="2"/>
  <circle cx="166" cy="205" r="108" fill="#23262B" stroke="#92979F" stroke-opacity=".55" stroke-width="3"/>
  <image href="data:image/png;base64,${avatarData}" x="72" y="111" width="188" height="188" clip-path="url(#avatarClip)" preserveAspectRatio="xMidYMid slice"/>
  ${vectorText(safeName,166,350,27,'#F5F5F5','middle',0,'medium',260)}
  <path d="M320 54V466" stroke="#30343A" stroke-width="2"/>
  ${vectorText('CURRENT RANK',372,94,15,'#92979F','start',1.5,'medium')}
  ${vectorText(rank,372,153,40,'#F5F5F5','start',0,'bold',455)}
  ${vectorText('LEVEL '+level+'/90',1128,148,24,'#F5F5F5','end',0,'medium')}
  ${vectorText(fmt(xp)+' XP',372,211,20,'#F5F5F5','start',0,'medium')}
  ${vectorText(Math.round(pct)+'% COMPLETE',1128,211,15,'#92979F','end',0,'medium')}
  <rect x="372" y="226" width="756" height="19" rx="9.5" fill="#30343A"/>
  <rect x="372" y="226" width="${barWidth}" height="19" rx="9.5" fill="url(#accent)"/>
  ${vectorText(nextText,372,281,15,'#92979F','start',0,'regular',650)}
  <path d="M372 310H1128" stroke="#30343A" stroke-width="2" opacity=".75"/>
  <rect x="372" y="320" width="240" height="136" rx="16" fill="#15181D" stroke="#30343A" stroke-width="1.5"/>
  <rect x="630" y="320" width="240" height="136" rx="16" fill="#15181D" stroke="#30343A" stroke-width="1.5"/>
  <rect x="888" y="320" width="240" height="136" rx="16" fill="#15181D" stroke="#30343A" stroke-width="1.5"/>
  <path d="M388 321H596M646 321H854M904 321H1112" stroke="#92979F" stroke-opacity=".24" stroke-width="1.5"/>
  ${vectorText('SKULLS',392,359,14,'#92979F','start',1.2,'medium')}
  ${vectorText(fmt(skulls),392,421,36,'#F5F5F5','start',0,'bold',200)}
  ${vectorText('HIGHEST SKULL COUNT',650,359,13,'#92979F','start',0.7,'medium',200)}
  ${vectorText(fmt(bestMessage),650,421,36,'#F5F5F5','start',0,'bold',200)}
  ${vectorText('SERVER RANK',908,359,14,'#92979F','start',1.2,'medium')}
  ${vectorText(serverRank,908,421,34,'#F5F5F5','start',0,'bold',200)}
  ${booster?vectorText('SERVER BOOSTER  /  2X SKULLS',1128,490,12,'#92979F','end',0.8,'medium',740):''}
  </svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

const SKULL_BATTLE_DURATION_MS=15*60*1000;
function skullBattleRecord(cfg,uid){cfg.skullBattleRecords??={};cfg.skullBattleRecords[uid]??={wins:0,losses:0,draws:0};return cfg.skullBattleRecords[uid];}
function skullBattleStats(cfg,uid){const r=skullBattleRecord(cfg,uid),total=r.wins+r.losses+r.draws;return {...r,total,winRate:total?Math.round(r.wins/total*1000)/10:0};}
function skullBattleScoreEmbed(b){return new EmbedBuilder().setColor(UI.panel).setTitle('💀 Skull farming · LIVE').setDescription('<@'+b.challengerId+'> **'+(b.scores[b.challengerId]||0)+'** — **'+(b.scores[b.challengedId]||0)+'** <@'+b.challengedId+'>\n\nEnds <t:'+Math.floor(b.endsAt/1000)+':R>');}
async function renderSkullBattleResultCard(b,winnerId,draw){const a=Number(b.scores[b.challengerId]||0),z=Number(b.scores[b.challengedId]||0),leftName=svgEscape(b.challengerName),rightName=svgEscape(b.challengedName),leftTag=draw?'DRAW':winnerId===b.challengerId?'WINNER':'DEFEATED',rightTag=draw?'DRAW':winnerId===b.challengedId?'WINNER':'DEFEATED';const svg='<svg width="1200" height="520" viewBox="0 0 1200 520" xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#08090B"/><stop offset="1" stop-color="#171B21"/></linearGradient></defs><rect width="1200" height="520" rx="28" fill="url(#bg)"/><rect x="2" y="2" width="1196" height="516" rx="26" fill="none" stroke="#30343A" stroke-width="2"/><rect x="55" y="65" width="500" height="390" rx="22" fill="#15181D" stroke="#30343A" stroke-width="2"/><rect x="645" y="65" width="500" height="390" rx="22" fill="#15181D" stroke="#30343A" stroke-width="2"/>'+vectorText(leftTag,305,125,20,'#92979F','middle',2,'bold')+vectorText(leftName,305,215,36,'#F5F5F5','middle',0,'bold',440)+vectorText(a,305,345,92,'#F5F5F5','middle',0,'bold')+vectorText('SKULLS',305,390,16,'#92979F','middle',2,'medium')+vectorText(rightTag,895,125,20,'#92979F','middle',2,'bold')+vectorText(rightName,895,215,36,'#F5F5F5','middle',0,'bold',440)+vectorText(z,895,345,92,'#F5F5F5','middle',0,'bold')+vectorText('SKULLS',895,390,16,'#92979F','middle',2,'medium')+'<circle cx="600" cy="260" r="42" fill="#23262B" stroke="#92979F" stroke-width="2"/>'+vectorText(draw?'=':'VS',600,271,24,'#F5F5F5','middle',0,'bold')+vectorText(draw?'FARMING DRAW':'SKULL FARMING RESULT',600,485,16,'#92979F','middle',1,'medium')+'</svg>';return sharp(Buffer.from(svg)).png().toBuffer();}
async function finishSkullBattle(g,id,forfeiter=null){const c=getConfig(g.id),b=c.skullBattles?.[id];if(!b||b.status!=='active')return;const a=b.scores[b.challengerId]||0,z=b.scores[b.challengedId]||0;let winner=null,loser=null,draw=false;if(forfeiter){loser=forfeiter;winner=forfeiter===b.challengerId?b.challengedId:b.challengerId;}else if(a===z)draw=true;else{winner=a>z?b.challengerId:b.challengedId;loser=winner===b.challengerId?b.challengedId:b.challengerId;}b.status=draw?'draw':'finished';b.winnerId=winner;b.loserId=loser;recordDashboardEvent(g.id,'skulls',draw?'Skull farming draw':'Skull farming completed',draw?'info':'success',b.challengerName+' '+a+' — '+z+' '+b.challengedName+(winner?' · winner '+winner:''));for(const uid of [b.challengerId,b.challengedId]){const r=skullBattleRecord(c,uid);if(draw)r.draws++;else if(uid===winner)r.wins++;else r.losses++;}saveData();const t=await g.channels.fetch(b.threadId).catch(()=>null);if(t?.isTextBased()){const png=await renderSkullBattleResultCard(b,winner,draw),embed=new EmbedBuilder().setColor(UI.panel).setTitle(draw?'Skull farming draw':forfeiter?'Battle forfeited':'Skull farming complete').setDescription(draw?'Both players tied at **'+a+'**.':'<@'+winner+'> wins **'+(winner===b.challengerId?a:z)+'–'+(winner===b.challengerId?z:a)+'** against <@'+loser+'>.'+(forfeiter?'\n\nFarming session forfeited.':'')).setImage('attachment://skull-battle-result.png').setTimestamp();await t.send({embeds:[embed],files:[new AttachmentBuilder(png,{name:'skull-battle-result.png'})],allowedMentions:{users:[b.challengerId,b.challengedId]}});}}
function scheduleSkullBattle(g,id){const b=getConfig(g.id).skullBattles?.[id];if(b?.status==='active')setTimeout(()=>finishSkullBattle(g,id).catch(console.error),Math.max(0,b.endsAt-Date.now()));}
function updateBattleScoreMessage(gid,b){const t=client.guilds.cache.get(gid)?.channels.cache.get(b.threadId);if(t?.isTextBased()&&b.scoreMessageId)t.messages.fetch(b.scoreMessageId).then(m=>m.edit({embeds:[skullBattleScoreEmbed(b)]})).catch(()=>{});}\nfunction addBattleScore(gid,threadId,authorId){const c=getConfig(gid),b=Object.values(c.skullBattles||{}).find(x=>x.status==='active'&&x.threadId===threadId);if(!b||![b.challengerId,b.challengedId].includes(authorId))return;b.scores[authorId]=(b.scores[authorId]||0)+1;saveData();updateBattleScoreMessage(gid,b);}\nfunction removeBattleScore(gid,threadId,authorId){const c=getConfig(gid),b=Object.values(c.skullBattles||{}).find(x=>x.status==='active'&&x.threadId===threadId);if(!b||![b.challengerId,b.challengedId].includes(authorId))return;b.scores[authorId]=Math.max(0,(b.scores[authorId]||0)-1);saveData();updateBattleScoreMessage(gid,b);}

async function renderSkullStatsCard(user,r){const svg='<svg width="1200" height="520" viewBox="0 0 1200 520" xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#08090B"/><stop offset="1" stop-color="#171B21"/></linearGradient></defs><rect width="1200" height="520" rx="28" fill="url(#bg)"/><rect x="2" y="2" width="1196" height="516" rx="26" fill="none" stroke="#30343A" stroke-width="2"/>'+vectorText(svgEscape(user.globalName||user.username),75,115,42,'#F5F5F5','start',0,'bold')+vectorText('SKULL FARMING RECORD',75,165,16,'#92979F','start',2,'medium')+'<path d="M70 220H1130" stroke="#30343A" stroke-width="2"/><rect x="70" y="260" width="245" height="160" rx="18" fill="#15181D" stroke="#30343A"/><rect x="335" y="260" width="245" height="160" rx="18" fill="#15181D" stroke="#30343A"/><rect x="600" y="260" width="245" height="160" rx="18" fill="#15181D" stroke="#30343A"/><rect x="865" y="260" width="265" height="160" rx="18" fill="#15181D" stroke="#30343A"/>'+vectorText('WINS',95,310,16,'#92979F','start',1,'medium')+vectorText(r.wins,95,385,56,'#F5F5F5','start',0,'bold')+vectorText('LOSSES',360,310,16,'#92979F','start',1,'medium')+vectorText(r.losses,360,385,56,'#F5F5F5','start',0,'bold')+vectorText('DRAWS',625,310,16,'#92979F','start',1,'medium')+vectorText(r.draws,625,385,56,'#F5F5F5','start',0,'bold')+vectorText('WIN RATE',890,310,16,'#92979F','start',1,'medium')+vectorText(r.winRate.toFixed(1)+'%',890,385,48,'#F5F5F5','start',0,'bold')+vectorText(r.total+' TOTAL FARMING SESSIONS',600,475,15,'#92979F','middle',1,'medium')+'</svg>';return sharp(Buffer.from(svg)).png().toBuffer();}
function changeSkulls(gid,uid,amount){
  const c=getConfig(gid),next=Math.max(0,getSkulls(gid,uid)+amount);
  recordDashboardEvent(gid,'skulls',amount>=0?'Skulls awarded':'Skulls removed',amount>=0?'success':'warning',Math.abs(amount).toLocaleString()+' skulls · member '+uid);
  if(next===0)delete c.skulls[uid];else c.skulls[uid]=next;
  const leader=Object.entries(c.skulls).map(([id,count])=>({id,count:Number(count)||0})).filter(x=>x.count>0).sort((a,b)=>b.count-a.count||a.id.localeCompare(b.id))[0];
  if(leader){
    if(c.skullLeaderSince?.userId!==leader.id)c.skullLeaderSince={userId:leader.id,since:new Date().toISOString()};
  }else c.skullLeaderSince=null;
  saveData();
  return next;
}
function skullboardEmbed(guild,viewerId){
  const cfg=getConfig(guild.id);
  const fmt=n=>n.toLocaleString('en-US');
  const raw=Object.entries(cfg.skulls)
    .map(([uid,count])=>({uid,count:Number(count)||0}))
    .filter(x=>x.count>0)
    .sort((a,b)=>b.count-a.count||a.uid.localeCompare(b.uid));
  const entries=raw.slice(0,15);
  if(!cfg.skullLeaderSince&&entries[0]){
    cfg.skullLeaderSince={userId:entries[0].uid,since:new Date().toISOString()};
    saveData();
  }
  const medals=['👑','🥈','🥉'];
  const lines=entries.length?entries.map((x,n)=>{
    const prefix=n<3?medals[n]:(n+1)+'.';
    const days=n===0&&cfg.skullLeaderSince?.userId===x.uid
      ?Math.max(0,Math.floor((Date.now()-new Date(cfg.skullLeaderSince.since).getTime())/86400000))
      :0;
    return '**'+prefix+'** <@'+x.uid+'>  •  **'+fmt(x.count)+'**'+(n===0&&days>0?' *(Held for '+days+' day'+(days===1?'':'s')+')*':'');
  }):['No skulls have been recorded yet.'];
  const position=viewerId?(raw.findIndex(x=>x.uid===viewerId)+1):0;
  const posText=position>0
    ?'Your Position: #'+position+' ('+fmt(raw[position-1].count)+' skull'+(raw[position-1].count===1?'':'s')+')'
    :'Your Position: **Unranked**';
  return commandEmbed('Skull leaderboard','**SERVER RANKINGS**\n'+lines.join('\n')+'\n\n━━━━━━━━━━━━━━━━━━━━\n'+posText);
}
async function renderSkullLeaderboardCard(guild,viewerId,page=0){
  const cfg=getConfig(guild.id),winsPage=page===1;
  const source=winsPage?(cfg.skullBattleRecords||{}):(cfg.skulls||{});
  const all=Object.entries(source).map(([uid,value])=>({uid,total:Number(winsPage?(value?.wins||0):value)||0})).filter(x=>Number.isFinite(x.total)&&x.total>0).sort((a,b)=>b.total-a.total||a.uid.localeCompare(b.uid));
  const rankings=all.slice(0,10),viewerRank=all.findIndex(x=>x.uid===viewerId)+1;
  const fmt=n=>Number(n||0).toLocaleString('en-US'),width=1200,height=900;
  const rows=[],avatarLayers=[];
  const circleMask=Buffer.from('<svg width="48" height="48"><circle cx="24" cy="24" r="24" fill="white"/></svg>');
  for(let index=0;index<rankings.length;index++){
    const entry=rankings[index];
    let member=guild.members.cache.get(entry.uid)||null;
    if(!member)member=await guild.members.fetch(entry.uid).catch(()=>null);
    const user=member?.user||await client.users.fetch(entry.uid).catch(()=>null);
    const name=svgEscape(member?.displayName||user?.globalName||user?.username||('User '+entry.uid.slice(-4)));
    const y=218+index*62,avatarTop=y-39;
    rows.push(`
      <rect x="64" y="${y-42}" width="1072" height="54" rx="14" fill="${index===0?'#29251B':index===1?'#202329':index===2?'#29211D':'#171A1F'}" stroke="${index===0?'#B99A55':index===1?'#737D8B':index===2?'#9A7055':'#30343A'}" stroke-opacity="${index<3?'.72':'1'}" stroke-width="1.5"/>
      <circle cx="112" cy="${y-15}" r="20" fill="${index===0?'#B99A55':index===1?'#737D8B':index===2?'#9A7055':'#30343A'}"/>
      ${vectorText(String(index+1),112,y-9,16,index<3?'#101216':'#F5F5F5','middle',0,'bold',42)}
      <circle cx="178" cy="${y-15}" r="24" fill="#30343A" stroke="${index===0?'#B99A55':index===1?'#737D8B':index===2?'#9A7055':'#30343A'}" stroke-width="2"/>
      ${vectorText(name,218,y-8,22,'#F5F5F5','start',0,'medium',610)}
      ${vectorText(fmt(entry.total),1040,y-8,21,'#F5F5F5','end',0,'bold',190)}
      ${vectorText(winsPage?'WINS':'SKULLS',1098,y-8,12,'#92979F','end',1,'medium',90)}
    `);
    if(user){
      try{
        const response=await fetch(user.displayAvatarURL({extension:'png',size:128}));
        if(response.ok){
          const raw=Buffer.from(await response.arrayBuffer());
          const avatar=await sharp(raw).resize(48,48,{fit:'cover'}).composite([{input:circleMask,blend:'dest-in'}]).png().toBuffer();
          avatarLayers.push({input:avatar,left:154,top:avatarTop});
        }
      }catch(error){console.warn('[skulltop] avatar fetch failed for',entry.uid,error?.message||error);}
    }
  }
  const empty=rankings.length===0?vectorText(winsPage?'No farming wins have been recorded yet.':'No skulls have been earned yet.',600,460,25,'#92979F','middle',0,'medium',900):'';
  const heading=(winsPage?'MOST WINS IN ':'TOP 10 IN ')+guild.name.toUpperCase();
  const sub=winsPage?'SKULL FARMING WINS':'SKULL COUNT';
  const footer=viewerRank>0?'YOUR RANK  #'+viewerRank:'YOUR RANK  UNRANKED';
  const svg=`<svg width="${width}" height="${height}" viewBox="0 0 1200 900" xmlns="http://www.w3.org/2000/svg">
    <defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#08090B"/><stop offset="1" stop-color="#171B21"/></linearGradient><linearGradient id="line" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#737D8B"/><stop offset="1" stop-color="#E5E8EC"/></linearGradient></defs>
    <rect width="1200" height="900" rx="28" fill="url(#bg)"/><rect x="2" y="2" width="1196" height="896" rx="26" fill="none" stroke="#30343A" stroke-width="2"/>
    ${vectorText(heading,64,94,34,'#F5F5F5','start',0,'bold',930)}
    <rect x="968" y="56" width="168" height="68" rx="16" fill="#171A1F" stroke="#30343A"/>
    ${vectorText('TOP '+Math.min(all.length,10)+' / '+all.length,1052,84,20,'#F5F5F5','middle',0,'bold',145)}
    ${vectorText('RANKED MEMBERS',1052,105,10,'#92979F','middle',1,'medium',145)}
    ${vectorText(sub,66,137,16,'#92979F','start',1.5,'medium',900)}
    <rect x="64" y="158" width="1072" height="3" rx="1.5" fill="url(#line)"/>
    ${rows.join('')}${empty}
    <path d="M64 838H1136" stroke="#30343A" stroke-width="2"/>
    ${vectorText(footer,64,872,16,'#92979F','start',1.2,'medium',650)}
    ${vectorText(page===0?'PAGE 1 / 2':'PAGE 2 / 2',1136,872,16,'#92979F','end',1.2,'medium',300)}
  </svg>`;
  const layers=avatarLayers;
  return sharp(Buffer.from(svg)).composite(layers).png().toBuffer();
}

async function interactionLog(interaction,name,result='used'){
  const text=['**User:** '+interaction.user+' ('+interaction.user.id+')','**Channel:** <#'+interaction.channelId+'>','**Command:** /'+name,'**Result:** '+result].join('\n');
  await sendAuditLog(interaction.guild,commandEmbed('📋 Command used',text,0x5865f2));
}
function parseDuration(input){ const m=String(input||'').match(/^(\d+)(s|m|h|d)$/i); return m ? Number(m[1])*({s:1000,m:60000,h:3600000,d:86400000}[m[2].toLowerCase()]) : null; }
function formatDuration(ms){ for(const [u,v] of [['d',86400000],['h',3600000],['m',60000],['s',1000]]) if(ms>=v)return `${Math.round(ms/v)}${u}`; return '0s'; }
function helpText(){ return '**SUM commands**\n\n**Protection**\n`/config` • View server protection status\n`/nsfw` • Configure NSFW filtering\n`/gore` • Configure gore filtering\n`/invites` • Configure invite protection\n`/spam` • Configure spam protection\n`/privacy` • Configure personal-information scanning\n`/mode` • Set channel detection mode\n`/logs` • Set the moderation log channel\n\n**Moderation**\n`/warn`, `/warns`, `/clearwarns`\n`/timeout`, `/kick`, `/ban`\n`/lock`, `/unlock`, `/slowmode`\n\n**Skulls & community**\n`/skulls`, `/skullfarm`, `/skulltop`, `/giveskulls`, `/takeskulls`\n`/rank`, `/cmdblock`, `/strike`, `/oldstrikes`'; }
function configurePanel(guild,cfg,page='home'){
  const title='Server configuration';
  const base=serverEmbed(guild,title,'Manage Chug protection settings for **'+guild.name+'**.\nChanges save automatically.');
  const button=(id,label,style=ButtonStyle.Secondary)=>new ButtonBuilder().setCustomId('cfg:'+id).setLabel(label).setStyle(style);
  if(page==='home'){
    base.setDescription('Choose a section to configure.\n\n**Content filters**\nNSFW and graphic-content detection\n\n**Server protection**\nAnti-spam and invite blocking\n\n**Audit logs**\nChoose where Chug sends server activity logs.');
    return {embeds:[base],components:[
      new ActionRowBuilder().addComponents(button('page:filters','Content filters'),button('page:protection','Server protection')),
      new ActionRowBuilder().addComponents(button('page:logs','Audit logs'))
    ]};
  }
  if(page==='filters'){
    base.setDescription('Toggle the content filters below.\n\n'+(cfg.nsfwFilter?'🟢':'⚫')+' **NSFW filter** · '+(cfg.nsfwFilter?'Enabled':'Disabled')+'\n'+(cfg.goreFilter?'🟢':'⚫')+' **Gore filter** · '+(cfg.goreFilter?'Enabled':'Disabled'));
    return {embeds:[base],components:[
      new ActionRowBuilder().addComponents(button('toggle:nsfwFilter','NSFW · '+(cfg.nsfwFilter?'ON':'OFF'),cfg.nsfwFilter?ButtonStyle.Success:ButtonStyle.Secondary),button('toggle:goreFilter','Gore · '+(cfg.goreFilter?'ON':'OFF'),cfg.goreFilter?ButtonStyle.Success:ButtonStyle.Secondary)),
      new ActionRowBuilder().addComponents(button('page:home','Back'))
    ]};
  }
  if(page==='protection'){
    base.setDescription('Toggle automatic server protection.\n\n'+(cfg.antiSpam?'🟢':'⚫')+' **Anti-spam** · '+(cfg.antiSpam?'Enabled':'Disabled')+'\n'+(cfg.antiInvite?'🟢':'⚫')+' **Anti-invite** · '+(cfg.antiInvite?'Enabled':'Disabled'));
    return {embeds:[base],components:[
      new ActionRowBuilder().addComponents(button('toggle:antiSpam','Anti-spam · '+(cfg.antiSpam?'ON':'OFF'),cfg.antiSpam?ButtonStyle.Success:ButtonStyle.Secondary),button('toggle:antiInvite','Anti-invite · '+(cfg.antiInvite?'ON':'OFF'),cfg.antiInvite?ButtonStyle.Success:ButtonStyle.Secondary)),
      new ActionRowBuilder().addComponents(button('page:home','Back'))
    ]};
  }
  base.setDescription('**Current log channel:** '+(cfg.auditChannelId?'<#'+cfg.auditChannelId+'>':'Not configured')+'\n\nSelect a text channel below. Chug needs **Manage Webhooks** in that channel to enable audit logs.');
  return {embeds:[base],components:[
    new ActionRowBuilder().addComponents(new ChannelSelectMenuBuilder().setCustomId('cfg:logs-channel').setPlaceholder('Select an audit log channel').setChannelTypes(ChannelType.GuildText)),
    new ActionRowBuilder().addComponents(button('page:home','Back'))
  ]};
}
const slashCommands=[
 antiNukeCommand(),
 new SlashCommandBuilder().setName('help').setDescription('Show moderation commands'),
 new SlashCommandBuilder().setName('ping').setDescription('Test the bot connection'),
 new SlashCommandBuilder().setName('nsfw').setDescription('Toggle NSFW filter').addStringOption(o=>o.setName('state').setDescription('on/off').setRequired(true).addChoices({name:'on',value:'on'},{name:'off',value:'off'})),
 new SlashCommandBuilder().setName('gore').setDescription('Toggle gore filter').addStringOption(o=>o.setName('state').setDescription('on/off').setRequired(true).addChoices({name:'on',value:'on'},{name:'off',value:'off'})),
 new SlashCommandBuilder().setName('logs').setDescription('Set audit log channel').addChannelOption(o=>o.setName('channel').setDescription('Log channel').addChannelTypes(ChannelType.GuildText).setRequired(true)),
 new SlashCommandBuilder().setName('config').setDescription('Open interactive server settings').setDefaultMemberPermissions(PermissionsBitField.Flags.ManageGuild),
 new SlashCommandBuilder().setName('warn').setDescription('Warn member').addUserOption(o=>o.setName('user').setDescription('Member').setRequired(true)).addStringOption(o=>o.setName('reason').setDescription('Reason')),
 new SlashCommandBuilder().setName('warns').setDescription('View warns').addUserOption(o=>o.setName('user').setDescription('Member').setRequired(true)),
 new SlashCommandBuilder().setName('clearwarns').setDescription('Clear warns').addUserOption(o=>o.setName('user').setDescription('Member').setRequired(true)),
 new SlashCommandBuilder().setName('timeout').setDescription('Timeout member').addUserOption(o=>o.setName('user').setDescription('Member').setRequired(true)).addStringOption(o=>o.setName('duration').setDescription('e.g. 10m').setRequired(true)).addStringOption(o=>o.setName('reason').setDescription('Reason')),
 new SlashCommandBuilder().setName('kick').setDescription('Kick member').addUserOption(o=>o.setName('user').setDescription('Member').setRequired(true)).addStringOption(o=>o.setName('reason').setDescription('Reason')),
 new SlashCommandBuilder().setName('ban').setDescription('Request a ban through two-person approval').addUserOption(o=>o.setName('user').setDescription('Member').setRequired(true)).addStringOption(o=>o.setName('reason').setDescription('Reason')),
 new SlashCommandBuilder().setName('lock').setDescription('Lock current channel'),
 new SlashCommandBuilder().setName('unlock').setDescription('Unlock current channel'),
 new SlashCommandBuilder().setName('slowmode').setDescription('Set slowmode').addIntegerOption(o=>o.setName('seconds').setDescription('0-21600').setMinValue(0).setMaxValue(21600).setRequired(true)),
 new SlashCommandBuilder().setName('invites').setDescription('Toggle invite blocking').addStringOption(o=>o.setName('state').setDescription('on/off').setRequired(true).addChoices({name:'on',value:'on'},{name:'off',value:'off'})),
 new SlashCommandBuilder().setName('spam').setDescription('Toggle anti-spam').addStringOption(o=>o.setName('state').setDescription('on/off').setRequired(true).addChoices({name:'on',value:'on'},{name:'off',value:'off'})),
 new SlashCommandBuilder().setName('mod').setDescription('Open moderation dashboard'),
 new SlashCommandBuilder().setName('mstats').setDescription('Show moderation statistics'),
 new SlashCommandBuilder().setName('user').setDescription('View a detailed user profile').addUserOption(o=>o.setName('user').setDescription('User to inspect').setRequired(false)),
 new SlashCommandBuilder().setName('server').setDescription('View server statistics'),
 new SlashCommandBuilder().setName('avatar').setDescription('View a user avatar').addUserOption(o=>o.setName('user').setDescription('User').setRequired(false)),
 new SlashCommandBuilder().setName('banner').setDescription('View a user banner').addUserOption(o=>o.setName('user').setDescription('User').setRequired(false)),
 new SlashCommandBuilder().setName('role').setDescription('View detailed role information').addRoleOption(o=>o.setName('role').setDescription('Role to inspect').setRequired(true)),
 new SlashCommandBuilder().setName('poll').setDescription('Create an interactive poll').addStringOption(o=>o.setName('question').setDescription('Poll question').setMaxLength(180).setRequired(true)).addStringOption(o=>o.setName('option1').setDescription('First option').setMaxLength(80).setRequired(true)).addStringOption(o=>o.setName('option2').setDescription('Second option').setMaxLength(80).setRequired(true)).addStringOption(o=>o.setName('option3').setDescription('Third option').setMaxLength(80)).addStringOption(o=>o.setName('option4').setDescription('Fourth option').setMaxLength(80)).addStringOption(o=>o.setName('option5').setDescription('Fifth option').setMaxLength(80)),
 new SlashCommandBuilder().setName('confess').setDescription('Submit and moderate server confessions').addSubcommand(s=>s.setName('post').setDescription('Open the confession form')).addSubcommand(s=>s.setName('set').setDescription('Set confession channel').addChannelOption(o=>o.setName('channel').setDescription('Confession channel').addChannelTypes(ChannelType.GuildText).setRequired(true))).addSubcommand(s=>s.setName('block').setDescription('Block a word or phrase').addStringOption(o=>o.setName('word').setDescription('Word or phrase').setMaxLength(80).setRequired(true))).addSubcommand(s=>s.setName('unblock').setDescription('Unblock a word or phrase').addStringOption(o=>o.setName('word').setDescription('Word or phrase').setMaxLength(80).setRequired(true))).addSubcommand(s=>s.setName('remove').setDescription('Remove a confession by moderation reference').addStringOption(o=>o.setName('reference').setDescription('Confession reference number, e.g. 7').setRequired(true))).addSubcommand(s=>s.setName('blacklist').setDescription('Block a member from confessing').addUserOption(o=>o.setName('user').setDescription('Member').setRequired(true))).addSubcommand(s=>s.setName('unblacklist').setDescription('Unblock a member from confessing').addUserOption(o=>o.setName('user').setDescription('Member').setRequired(true))).addSubcommand(s=>s.setName('blacklists').setDescription('View users blocked from submitting confessions')).addSubcommand(s=>s.setName('blackliststatus').setDescription('Check whether a member is confession-blacklisted').addUserOption(o=>o.setName('user').setDescription('Member to check').setRequired(true))).addSubcommand(s=>s.setName('search').setDescription('Look up a confession by moderation reference').addStringOption(o=>o.setName('reference').setDescription('Reference number, e.g. 7').setRequired(true))),
 new SlashCommandBuilder().setName('clear').setDescription('Bulk-delete messages with optional filters').setDefaultMemberPermissions(PermissionsBitField.Flags.ManageMessages).addIntegerOption(o=>o.setName('amount').setDescription('Maximum messages to scan (1-100)').setMinValue(1).setMaxValue(100).setRequired(true)).addUserOption(o=>o.setName('user').setDescription('Only messages from this user')).addStringOption(o=>o.setName('contains').setDescription('Only messages containing this text').setMaxLength(100)).addBooleanOption(o=>o.setName('bots_only').setDescription('Only delete bot messages')),
 new SlashCommandBuilder().setName('cases').setDescription('View a member moderation case history').addUserOption(o=>o.setName('user').setDescription('Member to inspect').setRequired(true)),
 new SlashCommandBuilder().setName('history').setDescription('Show a member moderation history').addUserOption(o=>o.setName('user').setDescription('Member').setRequired(true)),
 new SlashCommandBuilder().setName('why').setDescription('Explain recent moderation detections').addUserOption(o=>o.setName('user').setDescription('Member').setRequired(true)),
 new SlashCommandBuilder().setName('strike').setDescription('Give a 30-day staff strike').setDefaultMemberPermissions(PermissionsBitField.Flags.ManageGuild).addUserOption(o=>o.setName('user').setDescription('Member').setRequired(true)).addStringOption(o=>o.setName('reason').setDescription('Reason').setRequired(true)),
 new SlashCommandBuilder().setName('ssetup').setDescription('Set up the strike system in this channel').setDefaultMemberPermissions(PermissionsBitField.Flags.ManageGuild),
 new SlashCommandBuilder().setName('unstrike').setDescription('Remove an active strike').setDefaultMemberPermissions(PermissionsBitField.Flags.ManageGuild).addUserOption(o=>o.setName('user').setDescription('Member').setRequired(true)).addIntegerOption(o=>o.setName('number').setDescription('Strike number').setMinValue(1).setRequired(true)),
 new SlashCommandBuilder().setName('oldstrikes').setDescription('View a member\'s past strikes').setDefaultMemberPermissions(PermissionsBitField.Flags.ManageGuild).addUserOption(o=>o.setName('user').setDescription('Member').setRequired(true)),
 new SlashCommandBuilder().setName('skulls').setDescription('Show skull count').addUserOption(o=>o.setName('user').setDescription('User to check').setRequired(false)),
 new SlashCommandBuilder().setName('skullfarm').setDescription('Start a skull farming session with someone').addSubcommand(s=>s.setName('challenge').setDescription('Start a 15-minute skull farming session').addUserOption(o=>o.setName('user').setDescription('Member to challenge').setRequired(true))).addSubcommand(s=>s.setName('abort').setDescription('Forfeit the farming session in this thread')),
 new SlashCommandBuilder().setName('skulltop').setDescription('Show the top 10 skulls'),
 new SlashCommandBuilder().setName('giveskulls').setDescription('Add skulls to a user').setDefaultMemberPermissions(PermissionsBitField.Flags.ManageGuild).addUserOption(o=>o.setName('user').setDescription('User receiving skulls').setRequired(true)).addIntegerOption(o=>o.setName('amount').setDescription('Amount to add').setMinValue(1).setMaxValue(100000).setRequired(true)),
 new SlashCommandBuilder().setName('takeskulls').setDescription('Remove skulls from a user').setDefaultMemberPermissions(PermissionsBitField.Flags.ManageGuild).addUserOption(o=>o.setName('user').setDescription('User losing skulls').setRequired(true)).addIntegerOption(o=>o.setName('amount').setDescription('Amount to remove').setMinValue(1).setMaxValue(100000).setRequired(true)),
 new SlashCommandBuilder().setName('cmdblock').setDescription("Block or unblock a user from using this bot's commands").addSubcommand(s=>s.setName('add').setDescription('Block a user').addUserOption(o=>o.setName('user').setDescription('User to block').setRequired(true))).addSubcommand(s=>s.setName('remove').setDescription('Allow a user again').addUserOption(o=>o.setName('user').setDescription('User to unblock').setRequired(true))),
 new SlashCommandBuilder().setName('mode').setDescription('Set detection mode for this channel').addStringOption(o=>o.setName('mode').setDescription('Detection mode').setRequired(true).addChoices({name:'normal',value:'normal'},{name:'strict',value:'strict'},{name:'media',value:'media'},{name:'off',value:'off'})),
 new SlashCommandBuilder().setName('privacy').setDescription('Configure automatic removal of exposed personal information').addStringOption(o=>o.setName('state').setDescription('Enable or disable privacy protection').setRequired(true).addChoices({name:'on',value:'on'},{name:'off',value:'off'})).addStringOption(o=>o.setName('scope').setDescription('What should be scanned').setRequired(true).addChoices({name:'Text',value:'text'},{name:'Images',value:'images'},{name:'Both',value:'both'}))
].map(c=>c.toJSON());

client.once('ready',async()=>{console.log(`Logged in as ${client.user.tag}`);
  try{
    const tosChannelId='1501987007411519680';
    const tosMessageId='1585454829004660811';
    const tosChannel=await client.channels.fetch(tosChannelId);
    if(!tosChannel?.isTextBased()||!tosChannel.messages)throw new Error('TOS channel is not a message channel.');
    const tosMessage=await tosChannel.messages.fetch(tosMessageId);
    if(tosMessage.author.id!==client.user.id)throw new Error('The linked TOS message was not authored by Chug; refusing to edit another account\'s message.');
    const tosColor=0x181818;
    const imageUrl='https://media.discordapp.net/attachments/1528506089405157557/1585454049292058725/ab1c015dda1efa06cfcc903f270aec3f.png?ex=6b2db8a5&is=6b2c6725&hm=d828b59b253ff5f66f54e0b95b33d0303d724493501d5035ddebe55d7b995de7&format=webp&quality=lossless';
    const tosEmbeds=[
      new EmbedBuilder().setColor(tosColor).setImage(imageUrl),
      new EmbedBuilder().setColor(tosColor).setDescription('no nsfw, gore or disturbing content\nno harassment, threats, doxxing\ndont spam or promo without permission'),
      new EmbedBuilder().setColor(tosColor).setDescription('abide and follow **__[tos](https://discord.com/tos)__** and **__[guidelines](https://example.com)__**')
    ];
    await tosMessage.edit({content:'',embeds:tosEmbeds,allowedMentions:{parse:[]}});
    console.log('[tos] Updated the linked TOS message '+tosMessageId+' in channel '+tosChannelId);
  }catch(error){console.error('[tos] Could not post requested embeds:',error?.stack||error);}

  try{
    const verifyChannelId='1501564596220067962';
    const ticketChannelUrl='https://discord.com/channels/1501550544966127759/1501563902075469834';
    const verifyChannel=await client.channels.fetch(verifyChannelId);
    if(!verifyChannel?.isTextBased()||!verifyChannel.messages||!verifyChannel.send)throw new Error('Verification channel is not a message channel.');
    const verifyColor=0x181818;
    const verifyDescription='**Method 1**: Turn your camera on in vc with anyone in staff\n**Method 2**: Create a ticket and send a picture of your face and vanity or user\nAfterwards you will be given **verified male** or **verified female**.';
    const verifyEmbed=new EmbedBuilder().setColor(verifyColor).setDescription(verifyDescription);
    const ticketRow=new ActionRowBuilder().addComponents(new ButtonBuilder().setLabel('Create Ticket').setStyle(ButtonStyle.Link).setURL(ticketChannelUrl));
    const verificationMessageId='1585457869745029323';
    let existing=null;
    try{existing=await verifyChannel.messages.fetch(verificationMessageId);}catch(fetchError){if(fetchError?.code!==10008)throw fetchError;}
    if(existing){
      if(existing.author.id!==client.user.id)throw new Error('The linked verification message was not authored by Chug; refusing to edit another account\'s message.');
      await existing.edit({content:'',embeds:[verifyEmbed],components:[ticketRow],allowedMentions:{parse:[]}});
      console.log('[verification] Updated linked verification message '+existing.id);
    }else{
      const posted=await verifyChannel.send({embeds:[verifyEmbed],components:[ticketRow],allowedMentions:{parse:[]}});
      console.log('[verification] Posted verification message '+posted.id+' in channel '+verifyChannelId);
    }
  }catch(error){console.error('[verification] Could not post verification message:',error?.stack||error);}

  try{
    const perksChannelId='1514721339578253533';
    const perksMessageId='1585459834592035028';
    const ticketChannelUrl='https://discord.com/channels/1501550544966127759/1501563902075469834';
    const perksChannel=await client.channels.fetch(perksChannelId);
    if(!perksChannel?.isTextBased()||!perksChannel.messages)throw new Error('Friend groups channel is not a message channel.');
    const perksMessage=await perksChannel.messages.fetch(perksMessageId);
    if(perksMessage.author.id!==client.user.id)throw new Error('The linked friend groups message was not authored by Chug; refusing to edit another account\'s message.');
    const perksDescription='**Friend Groups**\nIf you have a **friend group**, create a ticket to claim a role and private vc.\n\n**Other perks are available now**\nFor more information, **make a ticket below**';
    const perksEmbed=new EmbedBuilder().setColor(0x181818).setDescription(perksDescription);
    const perksRow=new ActionRowBuilder().addComponents(new ButtonBuilder().setLabel('Create Ticket').setStyle(ButtonStyle.Link).setURL(ticketChannelUrl));
    await perksMessage.edit({content:'',embeds:[perksEmbed],components:[perksRow],allowedMentions:{parse:[]}});
    console.log('[friend-groups] Updated linked perks embed '+perksMessage.id);
  }catch(error){console.error('[friend-groups] Could not update perks embed:',error?.stack||error);}

  try{await installAdvancedAuditLogs(client);}catch(e){console.error('[startup] audit log module failed:',e?.stack||e);}
  try{installAntiNuke(client);}catch(e){console.error('[startup] anti-nuke module failed:',e?.stack||e);}
  try{const {installModeration}=await import('./moderation-preload.js');installModeration(client);}catch(e){console.error('[startup] moderation module failed:',e?.stack||e);}
  try{const {installLinkSecurity}=await import('./link-security-preload.js');installLinkSecurity(client);}catch(e){console.error('[startup] link security module failed:',e?.stack||e);} await cleanupExpiredStrikes();for(const guild of client.guilds.cache.values())for(const b of Object.values(getConfig(guild.id).skullBattles||{}))if(b.status==='active')scheduleSkullBattle(guild,b.id); setInterval(()=>cleanupExpiredStrikes().catch(e=>console.error('Strike cleanup failed:',e?.message||e)),60000);try{await client.application.commands.set([]);console.log('Global slash commands cleared');for(const guild of client.guilds.cache.values()){try{const registered=await guild.commands.set(slashCommands);console.log(`Guild slash commands registered in ${guild.id}: ${registered.size}`);}catch(e){console.error(`Guild slash command registration failed in ${guild.id}:`,e?.message||e);}}}catch(e){console.error('Slash command registration failed:',e?.stack||e?.message||e);} });



async function setupReactionRoles(){
  try{
    const guildId='1501550544966127759',channelId='1520533791536582869';
    const guild=await client.guilds.fetch(guildId),channel=await client.channels.fetch(channelId);
    if(!channel?.isTextBased()||!channel.messages||!channel.send)throw new Error('Reaction-role channel unavailable.');
    await guild.roles.fetch();await guild.emojis.fetch();
    const botMember=await guild.members.fetch(client.user.id);
    if(!botMember.permissions.has(PermissionsBitField.Flags.ManageRoles))throw new Error('Chug needs Manage Roles permission.');
    const norm=v=>String(v||'').toLowerCase().replace(/[^a-z0-9]/g,'');
    const findRole=n=>guild.roles.cache.find(r=>norm(r.name)===norm(n));
    const findEmoji=n=>guild.emojis.cache.find(e=>String(e.name).toLowerCase()===String(n).toLowerCase());
    const groups=[
      {key:'colours',items:[['redstar','red'],['orangestar','orange'],['yellowstar','yellow'],['greenstargreen','green'],['bluerstar','blue'],['bluestar','cyan'],['purplestar','purple'],['pinkstar','pink'],['whitestar','white']]},
      {key:'notifications',items:[['event','games'],['revive','chat revive'],['gws','gws'],['news','news']]}
    ];
    const resolved=groups.map(g=>({...g,items:g.items.map(([en,rn])=>{const emoji=findEmoji(en),role=findRole(rn);if(!emoji)throw new Error('Missing custom emoji: '+en);if(!role)throw new Error('Missing role: '+rn);return {emojiName:en,roleName:rn,emojiId:emoji.id,roleId:role.id,emoji,tag:emoji.toString()};})}));
    const cfg=getConfig(guildId);cfg.reactionRoleMessages??={};globalThis.__chugReactionRoleMap??=new Map();
    const forceFresh=cfg.reactionRoleFreshVersion!==1;
    for(const g of resolved){
      const saved=cfg.reactionRoleMessages[g.key]?.messageId;
      let msg=!forceFresh&&saved?await channel.messages.fetch(saved).catch(()=>null):null;
      const embed=new EmbedBuilder().setColor(0x181818).setDescription(g.items.map(x=>x.tag+'  <@&'+x.roleId+'>').join('\n'));
      if(!msg){msg=await channel.send({embeds:[embed],allowedMentions:{parse:[]}});console.log('[reaction-roles] Posted '+g.key+' embed '+msg.id);}
      else{await msg.edit({content:'',embeds:[embed],components:[],allowedMentions:{parse:[]}});console.log('[reaction-roles] Updated '+g.key+' embed '+msg.id);}
      cfg.reactionRoleMessages[g.key]={messageId:msg.id,items:g.items.map(({emojiName,roleName,emojiId,roleId})=>({emojiName,roleName,emojiId,roleId}))};saveData();
      globalThis.__chugReactionRoleMap.set(msg.id,{guildId,roleMap:new Map(g.items.map(x=>[x.emojiId,x.roleId]))});
      for(const x of g.items)await msg.react(x.emoji);
    }
    cfg.reactionRoleFreshVersion=1;saveData();
    const keep=new Set(Object.values(cfg.reactionRoleMessages).map(x=>x?.messageId).filter(Boolean));
    const recent=await channel.messages.fetch({limit:100});
    for(const candidate of recent.values()){
      if(candidate.author.id===client.user.id&&!keep.has(candidate.id)&&candidate.embeds.some(e=>/\b<@&\d+>/.test(e.description||'')&&/<a?:[a-z0-9_]+:\d+>/i.test(e.description||''))){
        await candidate.delete().catch(error=>console.warn('[reaction-roles] Could not remove duplicate '+candidate.id+': '+error.message));
        console.log('[reaction-roles] Removed duplicate message '+candidate.id);
      }
    }
  }catch(error){console.error('[reaction-roles] Setup failed:',error?.stack||error);}
}

client.once('ready',()=>{console.log('[reaction-roles] Ready event fired');setupReactionRoles();});

// Confession skull reactions award the original submitter, even though Chug authored the post.
client.on('messageReactionAdd',async(reaction,user)=>{
  if(user.bot||!isSkullReaction(reaction))return;
  try{
    if(reaction.partial)await reaction.fetch();
    const message=reaction.message;
    if(!message?.guild)return;
    const cfg=getConfig(message.guild.id),ownerId=cfg.confessionOwners?.[message.id];
    if(!ownerId||ownerId===user.id)return;
    cfg.skullReactionAwards??={};cfg.skullReactionHistory??={};
    cfg.skullReactionAwards[message.id]??={};cfg.skullReactionHistory[message.id]??={};
    if(Object.prototype.hasOwnProperty.call(cfg.skullReactionHistory[message.id],user.id))return;
    const ownerMember=await message.guild.members.fetch(ownerId).catch(()=>null);
    const multiplier=ownerMember?.premiumSinceTimestamp?2:1;
    cfg.skullReactionAwards[message.id][user.id]=multiplier;cfg.skullReactionHistory[message.id][user.id]=true;
    const messageTotal=Object.values(cfg.skullReactionAwards[message.id]).reduce((sum,value)=>sum+(Number(value)||1),0);
    cfg.skullBestMessage??={};
    cfg.skullBestMessage[ownerId]=Math.max(Number(cfg.skullBestMessage[ownerId]||0),messageTotal);
    changeSkulls(message.guild.id,ownerId,multiplier);
  }catch(e){console.error('Confession skull reaction add failed:',e?.message||e);}
});
client.on('messageReactionRemove',async(reaction,user)=>{
  if(user.bot||!isSkullReaction(reaction))return;
  try{
    if(reaction.partial)await reaction.fetch();
    const message=reaction.message;
    if(!message?.guild)return;
    const cfg=getConfig(message.guild.id),ownerId=cfg.confessionOwners?.[message.id];
    if(!ownerId||ownerId===user.id)return;
    const awards=cfg.skullReactionAwards?.[message.id];
    if(!awards||!Object.prototype.hasOwnProperty.call(awards,user.id))return;
    const multiplier=Number(awards[user.id])||1;
    delete awards[user.id];
    if(!Object.keys(awards).length)delete cfg.skullReactionAwards[message.id];
    changeSkulls(message.guild.id,ownerId,-multiplier);
  }catch(e){console.error('Confession skull reaction remove failed:',e?.message||e);}
});

client.on('messageReactionAdd',async(reaction,user)=>{
  if(user.bot||!isSkullReaction(reaction))return;
  try{
    if(reaction.partial)await reaction.fetch();
    const message=reaction.message;
    if(!message?.guild||!message.author||message.author.bot)return;
    // Self-reactions never award skulls. A reaction from another member still awards
    // the message author, even when the author has also reacted to their own message.
    if(user.id===message.author.id)return;
    const cfg=getConfig(message.guild.id);
    cfg.skullReactionAwards??={};cfg.skullReactionHistory??={};
    cfg.skullReactionAwards[message.id]??={};cfg.skullReactionHistory[message.id]??={};
    if(Object.prototype.hasOwnProperty.call(cfg.skullReactionHistory[message.id],user.id))return;
    const authorMember=await message.guild.members.fetch(message.author.id).catch(()=>null);
    const multiplier=authorMember?.premiumSinceTimestamp?2:1;
    cfg.skullReactionAwards[message.id][user.id]=multiplier;cfg.skullReactionHistory[message.id][user.id]=true;
    const messageTotal=Object.values(cfg.skullReactionAwards[message.id]).reduce((sum,value)=>sum+(Number(value)||1),0);
    cfg.skullBestMessage??={};
    cfg.skullBestMessage[message.author.id]=Math.max(Number(cfg.skullBestMessage[message.author.id]||0),messageTotal);
    changeSkulls(message.guild.id,message.author.id,multiplier);addBattleScore(message.guild.id,message.channelId,message.author.id);
  }catch(e){console.error('Skull reaction add failed:',e?.message||e);}
});
client.on('messageReactionRemove',async(reaction,user)=>{
  if(user.bot||!isSkullReaction(reaction))return;
  try{
    if(reaction.partial)await reaction.fetch();
    const message=reaction.message;
    if(!message?.guild||!message.author||message.author.bot||user.id===message.author.id)return;
    const cfg=getConfig(message.guild.id);
    const awards=cfg.skullReactionAwards?.[message.id];
    // Only reverse a skull that this bot actually recorded for this member.
    if(!awards||!Object.prototype.hasOwnProperty.call(awards,user.id))return;
    const multiplier=Number(awards[user.id])||1;
    delete awards[user.id];
    if(!Object.keys(awards).length)delete cfg.skullReactionAwards[message.id];
    if(cfg.skullReactionHistory?.[message.id]){delete cfg.skullReactionHistory[message.id][user.id];if(!Object.keys(cfg.skullReactionHistory[message.id]).length)delete cfg.skullReactionHistory[message.id];}
    changeSkulls(message.guild.id,message.author.id,-multiplier);removeBattleScore(message.guild.id,message.channelId,message.author.id);
  }catch(e){console.error('Skull reaction remove failed:',e?.message||e);}
});

function activeConfessionMax(cfg){return Object.entries(cfg.confessionRecords||{}).reduce((max,[ref,record])=>/^\d+$/.test(ref)&&!record?.deleted?Math.max(max,Number(ref)):max,0);}
function refreshConfessionCounter(cfg){cfg.confessionCount=activeConfessionMax(cfg);return cfg.confessionCount;}
function logConfessionAction(record,action,moderatorId,reason=''){const at=new Date().toISOString();record.actions??=[];record.actions.push({action,moderatorId,reason:String(reason||'').slice(0,300),at});record.actions=record.actions.slice(-20);record.lastAction=action+' by <@'+moderatorId+'> at <t:'+Math.floor(Date.now()/1000)+':F>';if(record.guildId)recordDashboardEvent(record.guildId,'confessions','Confession #'+record.reference+' · '+action,'warning',String(reason||'').slice(0,150),{author:'CONFESSION MODERATION',actorId:moderatorId||'',fields:[{name:'Confession reference',value:String(record.reference)},{name:'Moderator ID',value:moderatorId||'System'},{name:'Submitter ID',value:record.userId||'Unavailable'},{name:'Reason',value:String(reason||'No reason supplied').slice(0,900)}]});}
async function updateConfessionAudit(guild,cfg,record){
  if(!record?.auditChannelId||!record?.auditMessageId)return;
  const channel=await guild.channels.fetch(record.auditChannelId).catch(()=>null);
  const message=channel?.isTextBased()?await channel.messages.fetch(record.auditMessageId).catch(()=>null):null;
  if(!message)return;
  const status=record.status||'pending';
  const actionLines=(record.actions||[]).slice(-5).map(x=>'• **'+x.action+'** by '+(x.moderatorId?'<@'+x.moderatorId+'>':'system')+' — <t:'+Math.floor(new Date(x.at).getTime()/1000)+':R>'+(x.reason?' · '+x.reason:'' )).join('\n');
  const details=[record.removalReason?'**Removal reason:** '+record.removalReason:null,actionLines?'**Moderator actions:**\n'+actionLines:null,record.reports?.length?'**Reports:** '+record.reports.length+' report(s)\n'+record.reports.slice(-3).map(x=>'• '+String(x.reason||'No reason supplied').slice(0,180)+' — <@'+x.userId+'>').join('\n'):null].filter(Boolean).join('\n');
  const embed=brandEmbed(new EmbedBuilder().setColor(statusColor(status)).setTitle('Confession #'+record.reference+' submitted').setDescription((record.auditDescription||'')+'\n**Review status:** **'+status.toUpperCase()+'**'+(details?'\n\n'+details:'')).setTimestamp(new Date(record.createdAt||Date.now())),(guild.name||'Server')+' • Chug Confessions');
  const row=new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('confess:mod:remove:'+record.reference).setLabel('Remove confession').setStyle(ButtonStyle.Danger).setDisabled(!!record.deleted),
    new ButtonBuilder().setCustomId('confess:mod:blacklist:'+record.reference).setLabel(record.blacklisted?'User blacklisted':'Blacklist user').setStyle(ButtonStyle.Secondary).setDisabled(!!record.blacklisted),
    new ButtonBuilder().setCustomId('confess:mod:approve:'+record.reference).setLabel(status==='approved'?'Approved':'Mark approved').setStyle(ButtonStyle.Success).setDisabled(!!record.deleted||status==='approved')
  );
  await message.edit({embeds:[embed],components:[row],allowedMentions:{parse:[]}}).catch(()=>{});
}
async function removeConfession(guild,cfg,reference,moderatorId,reason){
  const record=cfg.confessionRecords?.[reference];
  if(!record||record.deleted)return {ok:false,message:'That confession reference was not found or has already been removed.'};
  const channel=await guild.channels.fetch(record.channelId).catch(()=>null);
  const message=channel?.isTextBased()?await channel.messages.fetch(record.messageId).catch(()=>null):null;
  if(!message)return {ok:false,message:'I could not find the confession message. It may already have been deleted.'};
  const deleted=await message.delete().then(()=>true).catch(()=>false);
  if(!deleted)return {ok:false,message:'I could not delete that confession. Check Chug has Manage Messages.'};
  record.deleted=true;record.status='removed';record.removalReason=String(reason||'No reason provided').slice(0,300);logConfessionAction(record,'Removed',moderatorId,record.removalReason);
  delete cfg.confessionOwners?.[record.messageId];delete cfg.skullReactionAwards?.[record.messageId];
  refreshConfessionCounter(cfg);saveData();await updateConfessionAudit(guild,cfg,record);
  return {ok:true,message:'Confession #'+reference+' removed.'};
}
function confessionChoiceRow(){
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('confess:choose:anonymous').setLabel('Anonymous').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('confess:choose:reveal').setLabel('Reveal identity').setStyle(ButtonStyle.Secondary)
  );
}
function confessionModal(reveal){
  const modal=new ModalBuilder().setCustomId('confess:submit:'+(reveal?'reveal':'anonymous')).setTitle(reveal?'Post confession · Revealed':'Post confession · Anonymous');
  const messageLabel=new LabelBuilder().setLabel('Your confession').setDescription('Write what you want to share.').setTextInputComponent(
    new TextInputBuilder().setCustomId('message').setStyle(TextInputStyle.Paragraph).setMaxLength(1800).setRequired(false).setPlaceholder('Write your confession...')
  );
  const imageLabel=new LabelBuilder().setLabel('Image (optional)').setDescription('Attach one image, up to 8 MB.').setFileUploadComponent(
    new FileUploadBuilder().setCustomId('image').setMinValues(0).setMaxValues(1).setRequired(false)
  );
  return modal.addLabelComponents(messageLabel,imageLabel);
}
async function confessionEntryError(guild,user){
  const cfg=getConfig(guild.id);
  const channel=cfg.confessionChannelId?await guild.channels.fetch(cfg.confessionChannelId).catch(()=>null):null;
  if(!channel?.isTextBased())return 'Confessions are not configured yet. Ask a server manager to run /confess set first.';
  if(cfg.confessionBlacklist?.[user.id])return 'You are not allowed to submit confessions in this server.';
  const remaining=60000-(Date.now()-Number(cfg.confessionCooldowns?.[user.id]||0));
  if(remaining>0)return 'You can submit another confession in '+Math.ceil(remaining/1000)+' seconds.';
  return null;
}
async function handleConfessionSubmission(i,reveal,raw,image){
  const cfg=getConfig(i.guild.id);
  const channel=cfg.confessionChannelId?await i.guild.channels.fetch(cfg.confessionChannelId).catch(()=>null):null;
  if(!channel?.isTextBased())return i.reply({content:'Confessions are not configured yet. Ask a server manager to run /confess set first.',ephemeral:true});
  if(cfg.confessionBlacklist?.[i.user.id])return i.reply({content:'You are not allowed to submit confessions in this server.',ephemeral:true});
  cfg.confessionCooldowns??={};
  const now=Date.now(),last=Number(cfg.confessionCooldowns[i.user.id]||0),remaining=60000-(now-last);
  if(remaining>0)return i.reply({content:'You can submit another confession in '+Math.ceil(remaining/1000)+' seconds.',ephemeral:true});
  if(!raw&&!image)return i.reply({content:'Add a message or an image to your confession.',ephemeral:true});
  if(image&&(!image.contentType?.startsWith('image/')||image.size>8*1024*1024))return i.reply({content:'Only images up to 8 MB are allowed. Nothing was posted.',ephemeral:true});
  const {scanConfessionSubmission}=await import('./moderation-preload.js');
  const scan=await scanConfessionSubmission(i.guild.id,raw,image);
  if(!scan.available)return i.reply({content:'Confession moderation is temporarily unavailable, so this submission was not posted. Please contact a server admin.',ephemeral:true});
  if(scan.reasons.length)return i.reply({content:'Your confession was blocked by the server '+scan.reasons.join(' and ')+' filter. Nothing was posted.',ephemeral:true});
  const normalized=' '+raw.toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').replace(/\s+/g,' ').trim()+' ';
  const blocked=cfg.confessionFilteredWords.find(word=>normalized.includes(' '+word.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').replace(/\s+/g,' ').trim()+' '));
  if(blocked)return i.reply({content:'Your confession contains a filtered word or phrase and was not posted.',ephemeral:true});
  const safeMessage=raw.replace(/@/g,'@\u200b');
  const files=[];
  let imageName=null;
  if(image){
    const imageResponse=await fetch(image.url);
    if(!imageResponse.ok)return i.reply({content:'I could not retrieve that image. Please try again.',ephemeral:true});
    const imageBuffer=Buffer.from(await imageResponse.arrayBuffer());
    const extension=(image.contentType.split('/')[1]||'png').replace(/[^a-z0-9]/gi,'');
    imageName='confession-image.'+extension;
    files.push(new AttachmentBuilder(imageBuffer,{name:imageName}));
  }
  const confessionNumber=refreshConfessionCounter(cfg)+1;
  cfg.confessionCount=confessionNumber;
  saveData();
  const embed=new EmbedBuilder().setColor(UI.panel).setTitle('Confession #'+confessionNumber).setTimestamp();
  if(safeMessage)embed.setDescription(safeMessage);
  if(imageName)embed.setImage('attachment://'+imageName);
  if(reveal)embed.addFields({name:'Submitted by',value:'<@'+i.user.id+'>'}).setThumbnail(i.user.displayAvatarURL({size:256,dynamic:true}));
  const row=new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('confess:start').setLabel('Post a confession').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('confess:delete').setLabel('Remove confession').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('confess:report:'+confessionNumber).setLabel('Report confession').setStyle(ButtonStyle.Secondary)
  );
  const posted=await channel.send({embeds:[embed],files,components:[row],allowedMentions:{parse:[]}});
  cfg.confessionOwners[posted.id]=i.user.id;cfg.confessionCooldowns[i.user.id]=now;
  cfg.confessionRecords[String(confessionNumber)]={reference:String(confessionNumber),channelId:channel.id,messageId:posted.id,userId:i.user.id,guildId:i.guild.id,deleted:false,blacklisted:false,status:'pending',reports:[],createdAt:new Date().toISOString()};recordDashboardEvent(i.guild.id,'confessions','Confession #'+confessionNumber+' submitted','info','New submission awaiting review.',{author:'CONFESSION SUBMISSION',actorName:i.user.username,actorId:i.user.id,imageUrl:posted.attachments.first()?.url||image?.url||'',fields:[{name:'Confession reference',value:String(confessionNumber)},{name:'Image attached',value:image?'Yes':'No'}]});saveData();
  const auditChannel=cfg.auditChannelId?await i.guild.channels.fetch(cfg.auditChannelId).catch(()=>null):null;
  if(auditChannel?.isTextBased()){
    const everyoneCanView=auditChannel.permissionsFor(i.guild.roles.everyone)?.has(PermissionsBitField.Flags.ViewChannel)!==false;
    const submitterDetails=everyoneCanView?'**Submitter:** Hidden because this audit channel is visible to @everyone. Make the channel staff-only to display identities.':'**Submitter:** '+i.user.username+' (<@'+i.user.id+'> · `'+i.user.id+'`)';
    const auditDescription='**Moderation reference:** `#'+confessionNumber+'`\n'+submitterDetails+'\n**Confession:** <#'+channel.id+'> · https://discord.com/channels/'+i.guild.id+'/'+channel.id+'/'+posted.id+'\n**Identity public:** '+(reveal?'Yes':'No')+'\n**Image attached:** '+(image?'Yes':'No');
    const auditMessage=await auditChannel.send({embeds:[new EmbedBuilder().setColor(0x92979f).setTitle('Confession #'+confessionNumber+' submitted').setDescription(auditDescription+'\n**Review status:** **PENDING**').setTimestamp()],components:[new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('confess:mod:remove:'+confessionNumber).setLabel('Remove confession').setStyle(ButtonStyle.Danger),
      new ButtonBuilder().setCustomId('confess:mod:blacklist:'+confessionNumber).setLabel('Blacklist user').setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId('confess:mod:approve:'+confessionNumber).setLabel('Mark approved').setStyle(ButtonStyle.Success)
    )],allowedMentions:{parse:[]}}).catch(()=>null);
    const savedRecord=cfg.confessionRecords[String(confessionNumber)];
    if(savedRecord){savedRecord.auditChannelId=auditChannel.id;savedRecord.auditMessageId=auditMessage?.id||null;savedRecord.auditDescription=auditDescription;saveData();}
  }
  return i.reply({content:reveal?'Your confession has been posted with your identity revealed.':'Your confession has been posted anonymously. Only server staff can see who submitted it.',ephemeral:true});
}

client.on('messageDelete',async message=>{
  if(!message.guild)return;
  const cfg=getConfig(message.guild.id);
  const found=Object.entries(cfg.confessionRecords||{}).find(([,record])=>record.messageId===message.id&&!record.deleted);
  if(!found)return;
  const [reference,record]=found;
  record.deleted=true;record.status='removed';record.removalReason='Message deleted outside Chug moderation controls.';record.actions??=[];recordDashboardEvent(message.guild.id,'confessions','Confession #'+record.reference+' removed','danger','Message deleted outside Chug moderation controls.');record.actions.push({action:'Deleted outside Chug',moderatorId:null,at:new Date().toISOString()});record.actions=record.actions.slice(-20);
  delete cfg.confessionOwners?.[message.id];delete cfg.skullReactionAwards?.[message.id];
  refreshConfessionCounter(cfg);saveData();await updateConfessionAudit(message.guild,cfg,record);
});
client.on('interactionCreate',async i=>{
  console.log('[interaction] received:',i.id,i.type,i.isChatInputCommand()?i.commandName:'non-command');
  if(!i.inGuild())return;
  if(i.isChatInputCommand())recordDashboardEvent(i.guild.id,'command','/'+i.commandName,'info','Command used',{actorName:i.user.username,actorId:i.user.id});
  if(i.isChatInputCommand()&&i.commandName==='ping'){
    try{
      await i.reply({content:'🏓 Pong!'});
    }catch(e){
      console.error('[interaction] ping reply failed:',e?.stack||e);
    }
    return;
  }

  if(i.isChatInputCommand()&&i.commandName!=='cmdblock'&&commandGuard.isBlacklisted(i.guild.id,i.user.id))return i.reply({content:"❌ You are command blacklisted and cannot use this bot's commands.",ephemeral:true}).catch(()=>{});

  const cfg=getConfig(i.guild.id);
  if(i.isButton()&&i.customId.startsWith('skulltop:page:')){
    const [, ,ownerId,pageText]=i.customId.split(':');
    if(i.user.id!==ownerId)return i.reply({content:'Only the person who opened this leaderboard can change its page.',ephemeral:true});
    try{
      await i.deferUpdate();
      const page=Number(pageText)===1?1:0;
      const png=await renderSkullLeaderboardCard(i.guild,ownerId,page);
      const buttons=new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('skulltop:page:'+ownerId+':0').setLabel('💀 Skull Count').setStyle(page===0?ButtonStyle.Primary:ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId('skulltop:page:'+ownerId+':1').setLabel('🏆 Farming Wins').setStyle(page===1?ButtonStyle.Primary:ButtonStyle.Secondary)
      );
      return await i.editReply({files:[new AttachmentBuilder(png,{name:'skull-leaderboard.png'})],attachments:[],components:[buttons],allowedMentions:{parse:[]}});
    }catch(error){
      console.error('[skulltop] page update failed:',error?.stack||error);
      return i.followUp({content:'Could not load that leaderboard page. Please try again.',ephemeral:true}).catch(()=>{});
    }
  }
  if(i.isButton()&&i.customId.startsWith('skfarm:')){const [,action,id]=i.customId.split(':'),b=cfg.skullBattles?.[id];if(!b)return i.reply({content:'This farming session is no longer available.',ephemeral:true});if(action==='decline'){if(i.user.id!==b.challengedId)return i.reply({content:'Only the challenged player can decline.',ephemeral:true});b.status='declined';saveData();return i.update({content:'💀 Challenge declined.',components:[]});}if(action==='accept'){if(i.user.id!==b.challengedId)return i.reply({content:'Only the challenged player can accept.',ephemeral:true});if(Date.now()-b.createdAt>300000){b.status='expired';saveData();return i.update({content:'Challenge expired. Start another one.',components:[]});}if(!i.message.startThread)return i.reply({content:'Cannot create a thread here.',ephemeral:true});const thread=await i.message.startThread({name:'Skull farming · '+b.challengerName+' vs '+b.challengedName,autoArchiveDuration:60});b.status='active';b.threadId=thread.id;b.endsAt=Date.now()+SKULL_BATTLE_DURATION_MS;b.scores={[b.challengerId]:0,[b.challengedId]:0};await thread.members.add(b.challengerId).catch(()=>{});await thread.members.add(b.challengedId).catch(()=>{});const score=await thread.send({embeds:[skullBattleScoreEmbed(b)],components:[new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('skfarm:abort:'+id).setLabel('End farming · Forfeit').setStyle(ButtonStyle.Danger))]});b.scoreMessageId=score.id;saveData();scheduleSkullBattle(i.guild,id);return i.update({content:'Farming session started: <#'+thread.id+'>',components:[]});}if(action==='abort'){if(b.status!=='active'||![b.challengerId,b.challengedId].includes(i.user.id))return i.reply({content:'Only an active participant can forfeit this farming session.',ephemeral:true});await i.deferUpdate();return finishSkullBattle(i.guild,id,i.user.id);}}
   if(i.isButton()&&i.customId.startsWith('skulls:page:')){const [, ,ownerId,targetId]=i.customId.split(':');if(i.user.id!==ownerId)return i.reply({content:'Only the person who opened this profile can change its page.',ephemeral:true});const target=await client.users.fetch(targetId).catch(()=>null);if(!target)return i.reply({content:'User not found.',ephemeral:true});const r=skullBattleStats(cfg,targetId),png=await renderSkullStatsCard(target,r);return i.update({embeds:[],files:[new AttachmentBuilder(png,{name:'skull-stats.png'})],attachments:[],components:[new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('skulls:main:'+ownerId+':'+targetId).setLabel('Previous page').setStyle(ButtonStyle.Secondary))]});}
   if(i.isButton()&&i.customId.startsWith('skulls:main:')){const [, ,ownerId,targetId]=i.customId.split(':');if(i.user.id!==ownerId)return i.reply({content:'Only the person who opened this profile can change its page.',ephemeral:true});const target=await client.users.fetch(targetId).catch(()=>null);if(!target)return i.reply({content:'User not found.',ephemeral:true});const count=getSkulls(i.guild.id,targetId),p=skullProgress(count),rankings=Object.entries(cfg.skulls||{}).map(([uid,total])=>({uid,total:Number(total)||0})).filter(x=>x.total>0).sort((a,b)=>b.total-a.total||a.uid.localeCompare(b.uid)),idx=rankings.findIndex(x=>x.uid===targetId),member=await i.guild.members.fetch(targetId).catch(()=>null),png=await renderSkullCard({user:target,skulls:count,xp:p.xp,level:p.level,rank:p.rank,progress:p.progress,nextLevelXp:p.nextThreshold===null?null:p.nextThreshold-p.xp,bestMessage:Number(cfg.skullBestMessage?.[targetId]||0),serverRank:idx>=0?'#'+(idx+1):'Unranked',booster:!!member?.premiumSinceTimestamp});return i.update({embeds:[],files:[new AttachmentBuilder(png,{name:'skulls.png'})],attachments:[],components:[new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('skulls:page:'+ownerId+':'+targetId).setLabel('Next page').setStyle(ButtonStyle.Secondary))]});}
   const filterCommands=['nsfw','gore','logs','config','invites','spam'];
  const moderationCommands=['warn','warns','clearwarns','timeout','kick','ban','lock','unlock','slowmode'];
  const advancedCommands=['mod','mstats','history','cases','why','mode','privacy'];
  if(advancedCommands.includes(i.commandName)){
    const handler=globalThis.__juglrdModerationInteractionHandler;
    if(typeof handler==='function')return handler(i);
    return i.reply({content:'❌ Moderation systems are still loading. Please try again in a moment.',ephemeral:true}).catch(()=>{});
  }
  const handledCommands=new Set(['help','config','user','server','avatar','banner','role','poll','confess','clear','strike','ssetup','unstrike','oldstrikes','skulls','skullfarm','skulltop','giveskulls','takeskulls','cmdblock','nuke',...filterCommands,...moderationCommands]);
  const replyError=async e=>{
    console.error('Interaction failed:',e?.stack||e?.message||e);
    if(!i.replied&&!i.deferred)await i.reply({embeds:[serverEmbed(i.guild,'❌ Error','Something went wrong.',0xed4245)],ephemeral:true}).catch(()=>{});
  };
  try{
    if(i.isModalSubmit()&&i.customId.startsWith('confess:submit:')){
      const reveal=i.customId.endsWith(':reveal');
      const raw=(i.fields.getTextInputValue('message')||'').normalize('NFKC').trim();
      const uploaded=i.fields.getUploadedFiles('image');
      return await handleConfessionSubmission(i,reveal,raw,uploaded?.first()||null);
    }
    if(i.isModalSubmit()&&i.customId.startsWith('confess:report-submit:')){
      const reference=i.customId.split(':').pop(),record=cfg.confessionRecords?.[reference];
      if(!record||record.deleted)return i.reply({content:'That confession is no longer available to report.',ephemeral:true});
      record.reports??=[];if(record.reports.some(x=>x.userId===i.user.id))return i.reply({content:'You have already reported this confession.',ephemeral:true});
      const reason=(i.fields.getTextInputValue('reason')||'').trim().slice(0,300);
      const reportAt=new Date().toISOString();record.reports.push({userId:i.user.id,reason,at:reportAt});record.status='reported';record.lastAction='Reported by <@'+i.user.id+'> at <t:'+Math.floor(Date.now()/1000)+':F>';recordDashboardEvent(i.guild.id,'confessions','Confession #'+reference+' reported','warning','A member submitted a report.',{author:'CONFESSION REPORT',actorName:i.user.username,actorId:i.user.id,fields:[{name:'Confession reference',value:String(reference)},{name:'Reporter ID',value:i.user.id},{name:'Submitter ID',value:record.userId||'Unavailable'},{name:'Report reason',value:reason||'No reason supplied'}]});
      saveData();await updateConfessionAudit(i.guild,cfg,record);
      return i.reply({content:'Your report for confession #'+reference+' has been sent to the moderation team.',ephemeral:true});
    }
    if(i.isModalSubmit()&&i.customId.startsWith('confess:remove-submit:')){
      if(!canManageServer(i.member))return i.reply({content:'You need Manage Server to remove confessions.',ephemeral:true});
      const reference=i.customId.split(':').pop(),reason=(i.fields.getTextInputValue('reason')||'').trim();
      const result=await removeConfession(i.guild,cfg,reference,i.user.id,reason);
      return i.reply({content:result.message,ephemeral:true});
    }
    if(i.isButton()&&i.customId.startsWith('confess:report:')){
      const reference=i.customId.split(':').pop(),record=cfg.confessionRecords?.[reference];
      if(!record||record.deleted)return i.reply({content:'That confession is no longer available to report.',ephemeral:true});
      if(record.reports?.some(x=>x.userId===i.user.id))return i.reply({content:'You have already reported this confession.',ephemeral:true});
      const modal=new ModalBuilder().setCustomId('confess:report-submit:'+reference).setTitle('Report confession #'+reference);
      modal.addLabelComponents(new LabelBuilder().setLabel('Why are you reporting this?').setDescription('Only moderators will see your reason.').setTextInputComponent(new TextInputBuilder().setCustomId('reason').setStyle(TextInputStyle.Paragraph).setMaxLength(300).setRequired(true).setPlaceholder('Explain the concern...')));
      return i.showModal(modal);
    }
    if(i.isButton()&&i.customId.startsWith('confess:mod:')){
      if(!canManageServer(i.member))return i.reply({content:'You need Manage Server to use confession moderation controls.',ephemeral:true});
      const [, , action, reference]=i.customId.split(':'),record=cfg.confessionRecords?.[reference];
      if(!record)return i.reply({content:'That confession reference could not be found.',ephemeral:true});
      if(action==='remove'){
        if(record.deleted)return i.reply({content:'Confession #'+reference+' has already been removed.',ephemeral:true});
        return i.reply({content:'Remove confession #'+reference+'? This will delete the public post. You can provide a reason in the next step.',components:[new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('confess:confirm-remove:'+reference).setLabel('Continue').setStyle(ButtonStyle.Danger),new ButtonBuilder().setCustomId('confess:cancel').setLabel('Cancel').setStyle(ButtonStyle.Secondary))],ephemeral:true});
      }
      if(action==='blacklist'){
        if(record.blacklisted||cfg.confessionBlacklist?.[record.userId])return i.reply({content:'The submitter of confession #'+reference+' is already blacklisted.',ephemeral:true});
        return i.reply({content:'Blacklist the submitter of confession #'+reference+'? They will no longer be able to submit confessions.',components:[new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('confess:confirm-blacklist:'+reference).setLabel('Confirm blacklist').setStyle(ButtonStyle.Danger),new ButtonBuilder().setCustomId('confess:cancel').setLabel('Cancel').setStyle(ButtonStyle.Secondary))],ephemeral:true});
      }
      if(action==='approve'){
        if(record.deleted)return i.reply({content:'A removed confession cannot be approved.',ephemeral:true});
        if(record.status==='approved')return i.reply({content:'Confession #'+reference+' is already approved.',ephemeral:true});
        record.status='approved';record.approvedBy=i.user.id;record.approvedAt=new Date().toISOString();logConfessionAction(record,'Approved',i.user.id);
        saveData();await updateConfessionAudit(i.guild,cfg,record);
        return i.reply({content:'Confession #'+reference+' marked as approved.',ephemeral:true});
      }
    }
    if(i.isButton()&&i.customId.startsWith('confess:confirm-remove:')){
      if(!canManageServer(i.member))return i.reply({content:'You need Manage Server to remove confessions.',ephemeral:true});
      const reference=i.customId.split(':').pop(),record=cfg.confessionRecords?.[reference];
      if(!record||record.deleted)return i.reply({content:'That confession is no longer available.',ephemeral:true});
      const modal=new ModalBuilder().setCustomId('confess:remove-submit:'+reference).setTitle('Remove confession #'+reference);
      modal.addLabelComponents(new LabelBuilder().setLabel('Removal reason').setDescription('This reason is recorded in the private moderation log.').setTextInputComponent(new TextInputBuilder().setCustomId('reason').setStyle(TextInputStyle.Paragraph).setMaxLength(300).setRequired(false).setPlaceholder('No reason provided...')));
      return i.showModal(modal);
    }
    if(i.isButton()&&i.customId.startsWith('confess:confirm-userblacklist:')){
      if(!canManageServer(i.member))return i.reply({content:'You need Manage Server to blacklist confession users.',ephemeral:true});
      const userId=i.customId.split(':').pop();
      if(cfg.confessionBlacklist?.[userId])return i.reply({content:'This user is already blacklisted.',ephemeral:true});
      cfg.confessionBlacklist??={};cfg.confessionBlacklist[userId]=true;
      for(const record of Object.values(cfg.confessionRecords||{}))if(record.userId===userId){record.blacklisted=true;logConfessionAction(record,'Submitter blacklisted',i.user.id);}
      saveData();for(const record of Object.values(cfg.confessionRecords||{}))if(record.userId===userId)await updateConfessionAudit(i.guild,cfg,record);
      return i.reply({content:'This user has been blacklisted from submitting confessions.',ephemeral:true});
    }
    if(i.isButton()&&i.customId.startsWith('confess:confirm-blacklist:')){
      if(!canManageServer(i.member))return i.reply({content:'You need Manage Server to blacklist confession users.',ephemeral:true});
      const reference=i.customId.split(':').pop(),record=cfg.confessionRecords?.[reference];
      if(!record)return i.reply({content:'That confession reference could not be found.',ephemeral:true});
      if(record.blacklisted||cfg.confessionBlacklist?.[record.userId])return i.reply({content:'This user is already blacklisted.',ephemeral:true});
      cfg.confessionBlacklist??={};cfg.confessionBlacklist[record.userId]=true;record.blacklisted=true;
      logConfessionAction(record,'Submitter blacklisted',i.user.id);
      saveData();await updateConfessionAudit(i.guild,cfg,record);
      return i.reply({content:'The submitter of confession #'+reference+' has been blacklisted from submitting confessions.',ephemeral:true});
    }
    if(i.isButton()&&i.customId.startsWith('confess:confirm-postremove:')){
      if(!i.memberPermissions?.has(PermissionsBitField.Flags.ManageMessages))return i.reply({content:'You need Manage Messages to remove a confession.',ephemeral:true});
      const messageId=i.customId.split(':').pop(),match=Object.entries(cfg.confessionRecords||{}).find(([,record])=>record.messageId===messageId);
      if(match){const result=await removeConfession(i.guild,cfg,match[0],i.user.id,'Removed by staff using the confession post controls.');return i.reply({content:result.message,ephemeral:true});}
      return i.reply({content:'That confession reference could not be found.',ephemeral:true});
    }
    if(i.isButton()&&i.customId==='confess:cancel')return i.update({content:'Moderation action cancelled.',components:[]});
    if(i.isButton()&&(i.customId==='confess:choose:anonymous'||i.customId==='confess:choose:reveal')){
      const error=await confessionEntryError(i.guild,i.user);
      if(error)return i.reply({content:error,ephemeral:true});
      return i.showModal(confessionModal(i.customId.endsWith(':reveal')));
    }
    if(i.isButton()&&i.customId==='confess:start'){
      const error=await confessionEntryError(i.guild,i.user);
      if(error)return i.reply({content:error,ephemeral:true});
      return i.reply({content:'Choose how your confession should appear:',components:[confessionChoiceRow()],ephemeral:true});
    }
    if(i.isButton()&&i.customId==='confess:delete'){
      if(!i.memberPermissions?.has(PermissionsBitField.Flags.ManageMessages))return i.reply({content:'You need Manage Messages to remove a confession.',ephemeral:true});
      return i.reply({content:'Remove this confession?',components:[new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('confess:confirm-postremove:'+i.message.id).setLabel('Confirm removal').setStyle(ButtonStyle.Danger),new ButtonBuilder().setCustomId('confess:cancel').setLabel('Cancel').setStyle(ButtonStyle.Secondary))],ephemeral:true});
    }
    if(i.isButton()&&i.customId.startsWith('poll:')){
      const [,pollId,indexText]=i.customId.split(':'),poll=globalThis.__chugPolls?.get(pollId),index=Number(indexText);
      if(!poll||poll.messageId!==i.message.id)return i.reply({content:'This poll is no longer active.',ephemeral:true});
      if(poll.voters.has(i.user.id))return i.reply({content:'You have already voted in this poll.',ephemeral:true});
      if(!Number.isInteger(index)||index<0||index>=poll.choices.length)return i.reply({content:'Invalid poll option.',ephemeral:true});
      poll.voters.add(i.user.id);poll.counts[index]++;
      const embed=new EmbedBuilder().setColor(UI.panel).setTitle('📊 '+poll.question).setDescription(poll.choices.map((x,n)=>'**'+(n+1)+'.** '+x+' — **'+poll.counts[n]+' vote'+(poll.counts[n]===1?'':'s')+'**').join('\n')).setFooter({text:'CHUG • POLL · '+poll.voters.size+' total voters'});
      await i.update({embeds:[embed]});return;
    }
    if((i.isButton()||i.isChannelSelectMenu())&&i.customId.startsWith('cfg:')){
      if(!canManageServer(i.member))return i.reply({content:'You need **Manage Server** to change these settings.',ephemeral:true});
      const cfg=getConfig(i.guild.id);
      if(i.isChannelSelectMenu()&&i.customId==='cfg:logs-channel'){
        const channel=await i.guild.channels.fetch(i.values[0]).catch(()=>null);
        if(!channel?.isTextBased())return i.reply({content:'Choose a valid text channel.',ephemeral:true});
        try{
          const result=await configureAuditWebhook(i.guild,channel);
          cfg.auditChannelId=channel.id;saveData();setAntiNukeLogChannel(i.guild.id,channel.id);
          await i.update(configurePanel(i.guild,cfg,'logs'));
          return i.followUp({content:'Audit logs are now set to '+channel+'.'+(result.reused?' Existing webhook reused.':' Webhook created.'),ephemeral:true});
        }catch(error){
          return i.reply({content:'Could not enable audit logs: '+String(error?.message||error),ephemeral:true});
        }
      }
      if(i.isButton()){
        const [,action,value]=i.customId.split(':');
        if(action==='page')return i.update(configurePanel(i.guild,cfg,value));
        if(action==='toggle'&&['nsfwFilter','goreFilter','antiSpam','antiInvite'].includes(value)){
          cfg[value]=!cfg[value];saveData();
          const page=['nsfwFilter','goreFilter'].includes(value)?'filters':'protection';
          return i.update(configurePanel(i.guild,cfg,page));
        }
      }
      return;
    }
    if(i.isButton()&&i.customId==='strike_view_all'){
      const state=cleanActiveStrikes(i.guild.id,i.user.id);
      if(!state.active.length)return i.reply({content:'You currently have no active staff strikes.',ephemeral:true});
      const lines=state.active.map((strike,index)=>'**Strike #'+(index+1)+'** · <t:'+Math.floor(new Date(strike.createdAt).getTime()/1000)+':D>\n> '+String(strike.reason||'No reason provided').slice(0,500)+'\n> Expires <t:'+Math.floor(new Date(strike.expiresAt).getTime()/1000)+':R>').join('\n\n');
      const embed=new EmbedBuilder().setColor(0x25242a).setTitle('Your active staff strikes').setDescription(lines.slice(0,3900)).setFooter({text:state.active.length+' active '+(state.active.length===1?'strike':'strikes')});
      return i.reply({embeds:[embed],ephemeral:true});
    }
    if(i.isButton()&&i.customId.startsWith(STRIKE_APPEAL_PREFIX)){
      const userId=i.user.id;
      const state=cleanActiveStrikes(i.guild.id,userId);
      if(!state.active.length)return i.reply({content:'❌ You do not have any active staff strikes to appeal.',ephemeral:true});
      return i.reply({content:'Select the specific strike you want to appeal:',components:[strikeAppealSelect(state.active)],ephemeral:true});
    }
    if(i.isStringSelectMenu()&&i.customId==='strike_appeal_select'){
      const userId=i.user.id;
      const state=cleanActiveStrikes(i.guild.id,userId);
      const strikeId=i.values[0];
      const strike=state.active.find(s=>s.id===strikeId);
      if(!strike)return i.reply({content:'❌ That strike is no longer active. Reopen the appeal menu and choose an active strike.',ephemeral:true});
      if(strike.appealThreadId){
        const existing=await i.guild.channels.fetch(strike.appealThreadId).catch(()=>null);
        if(existing)return i.reply({content:'You already have an appeal thread for this strike: <#'+existing.id+'>',ephemeral:true});
        strike.appealThreadId=null;
      }
      const number=state.active.findIndex(s=>s.id===strike.id)+1;
      const appealChannel=await getStrikeAppealChannel(i.guild,i.member);
      const botPermissions=i.guild.members.me?.permissionsIn(appealChannel);
      if(!botPermissions?.has(PermissionsBitField.Flags.CreatePrivateThreads)||!botPermissions?.has(PermissionsBitField.Flags.ManageThreads)||!botPermissions?.has(PermissionsBitField.Flags.SendMessagesInThreads))return i.reply({content:'❌ Chug needs Create Private Threads, Manage Threads and Send Messages in Threads in the private appeals channel.',ephemeral:true});
      const thread=await appealChannel.threads.create({name:('appeal-'+i.user.username+'-'+number).slice(0,100),autoArchiveDuration:1440,type:ChannelType.PrivateThread,invitable:false,reason:'Staff strike appeal'});
      await thread.members.add(userId);
      const appealEmbed=new EmbedBuilder().setColor(0x25242a).setAuthor({name:'STAFF MANAGEMENT / APPEAL'}).setTitle('Strike appeal · #'+number).setDescription('<@'+userId+'> has opened an appeal and requested a review of this strike.\n\nPlease explain why you believe this strike should be reviewed. An administrator will respond here.').addFields({name:'MEMBER',value:'<@'+userId+'>',inline:true},{name:'ISSUED',value:'<t:'+Math.floor(new Date(strike.createdAt).getTime()/1000)+':D>',inline:true},{name:'REASON RECORDED',value:String(strike.reason||'No reason provided').slice(0,1024)}).setTimestamp();
      await thread.send({embeds:[appealEmbed],allowedMentions:{users:[userId]}});
      strike.appealThreadId=thread.id;
      strike.appealOpenedAt=new Date().toISOString();
      saveData();
      return i.reply({content:'✅ Private appeal thread created for **Strike #'+number+'**: <#'+thread.id+'>',ephemeral:true});
    }
    if(!i.isChatInputCommand())return;
    if(i.commandName==='nuke')return handleAntiNukeCommand(i);
    if(i.commandName==='user'||i.commandName==='server'||i.commandName==='avatar'||i.commandName==='banner'||i.commandName==='role'){
      const targetUser=i.options.getUser('user')||i.user;
      if(i.commandName==='avatar')return i.reply({embeds:[new EmbedBuilder().setColor(UI.panel).setTitle(targetUser.username+' · Avatar').setImage(targetUser.displayAvatarURL({size:1024,extension:'png'})).setURL(targetUser.displayAvatarURL({size:4096,extension:'png'}))]});
      if(i.commandName==='banner'){
        const fetched=await client.users.fetch(targetUser.id,{force:true}).catch(()=>targetUser);
        const banner=fetched.bannerURL?.({size:1024,extension:'png'});
        if(!banner)return i.reply({content:'That user does not have a Discord banner set.',ephemeral:true});
        return i.reply({embeds:[new EmbedBuilder().setColor(UI.panel).setTitle(fetched.username+' · Banner').setImage(banner)]});
      }
      if(i.commandName==='user'){
        const member=await i.guild.members.fetch(targetUser.id).catch(()=>null);
        const roles=member?[...member.roles.cache.values()].filter(r=>r.id!==i.guild.id).sort((x,y)=>y.position-x.position):[];
        const perms=member?member.permissions.toArray().map(p=>p.replace(/([A-Z])/g,' $1').trim()).slice(0,18):[];
        const embed=new EmbedBuilder().setColor(UI.panel).setAuthor({name:targetUser.tag||targetUser.username,iconURL:targetUser.displayAvatarURL({size:128})}).setTitle('User information').setThumbnail(targetUser.displayAvatarURL({size:512})).addFields(
          {name:'USER ID',value:'`'+targetUser.id+'`',inline:true},{name:'ACCOUNT CREATED',value:'<t:'+Math.floor(targetUser.createdTimestamp/1000)+':F>',inline:true},
          {name:'SERVER JOINED',value:member?.joinedTimestamp?'<t:'+Math.floor(member.joinedTimestamp/1000)+':F>':'Not in this server',inline:true},
          {name:'NICKNAME',value:member?.nickname||'None',inline:true},{name:'BOOSTING',value:member?.premiumSinceTimestamp?'<t:'+Math.floor(member.premiumSinceTimestamp/1000)+':R>':'No',inline:true},
          {name:'ROLES ('+roles.length+')',value:roles.length?roles.slice(0,15).map(r=>'<@&'+r.id+'>').join(', '):'None'},
          {name:'KEY PERMISSIONS',value:perms.length?perms.join(', ').slice(0,1000):'None'}).setFooter({text:'CHUG • USER INFO · Roles shown are limited to the first 15.'});
        return i.reply({embeds:[embed],allowedMentions:{parse:[]}});
      }
      if(i.commandName==='server'){
        const g=i.guild,channels=g.channels.cache,roles=g.roles.cache;
        const textCount=channels.filter(c=>c.type===ChannelType.GuildText||c.type===ChannelType.GuildAnnouncement).size;
        const voiceCount=channels.filter(c=>c.type===ChannelType.GuildVoice||c.type===ChannelType.GuildStageVoice).size;
        const embed=new EmbedBuilder().setColor(UI.panel).setTitle(g.name+' · Server information').setThumbnail(g.iconURL({size:512})).addFields(
          {name:'MEMBERS',value:g.memberCount.toLocaleString(),inline:true},{name:'BOOSTS',value:String(g.premiumSubscriptionCount||0),inline:true},{name:'BOOST LEVEL',value:'Level '+g.premiumTier,inline:true},
          {name:'CHANNELS',value:channels.size+' total\n'+textCount+' text · '+voiceCount+' voice',inline:true},{name:'ROLES',value:String(roles.size-1),inline:true},{name:'EMOJIS',value:String(g.emojis.cache.size),inline:true},
          {name:'OWNER',value:'<@'+g.ownerId+'>',inline:true},{name:'CREATED',value:'<t:'+Math.floor(g.createdTimestamp/1000)+':F>',inline:true},{name:'SERVER ID',value:'`'+g.id+'`',inline:true}).setTimestamp().setFooter({text:'CHUG • SERVER INFORMATION'});
        return i.reply({embeds:[embed],allowedMentions:{parse:[]}});
      }
      const role=i.options.getRole('role',true),rolePerms=role.permissions.toArray().map(p=>p.replace(/([A-Z])/g,' $1').trim());
      const membersWithRole=role.members.size;
      const embed=new EmbedBuilder().setColor(role.color||UI.panel).setTitle('Role information · '+role.name).addFields(
        {name:'ROLE ID',value:'`'+role.id+'`',inline:true},{name:'MEMBERS',value:String(membersWithRole),inline:true},{name:'POSITION',value:String(role.position),inline:true},
        {name:'CREATED',value:'<t:'+Math.floor(role.createdTimestamp/1000)+':F>',inline:true},{name:'COLOUR',value:role.hexColor,inline:true},{name:'MENTIONABLE',value:role.mentionable?'Yes':'No',inline:true},
        {name:'PERMISSIONS',value:rolePerms.length?rolePerms.slice(0,25).join(', ').slice(0,1000):'No special permissions'}).setFooter({text:'CHUG • ROLE INFORMATION'});
      return i.reply({embeds:[embed]});
    }
    if(i.commandName==='clear'){
      if(!i.memberPermissions.has(PermissionsBitField.Flags.ManageMessages))return i.reply({content:'You need Manage Messages to use clear.',ephemeral:true});
      if(!i.channel?.bulkDelete)return i.reply({content:'This channel does not support bulk deletion.',ephemeral:true});
      const amount=i.options.getInteger('amount',true),user=i.options.getUser('user'),contains=(i.options.getString('contains')||'').toLowerCase(),botsOnly=i.options.getBoolean('bots_only')||false;
      const fetched=await i.channel.messages.fetch({limit:amount});
      const selected=fetched.filter(msg=>(!user||msg.author.id===user.id)&&(!contains||msg.content.toLowerCase().includes(contains))&&(!botsOnly||msg.author.bot));
      if(!selected.size)return i.reply({content:'No messages matched those filters.',ephemeral:true});
      const deleted=await i.channel.bulkDelete(selected,true);
      return i.reply({content:'🧹 Deleted **'+deleted.size+'** message(s). Messages older than 14 days are automatically skipped.',ephemeral:true});
    }
    if(i.commandName==='confess'){
      const sub=i.options.getSubcommand();
      const modOnly=async()=>{if(!canManageServer(i.member))await i.reply({content:'You need Manage Server to use confession admin controls.',ephemeral:true});return canManageServer(i.member);};
      if(sub==='set'){
        if(!await modOnly())return;
        const channel= i.options.getChannel('channel',true);cfg.confessionChannelId=channel.id;saveData();
        return i.reply({content:'Confessions will now be posted in '+channel+'.',ephemeral:true});
      }
      if(sub==='block'||sub==='unblock'){
        if(!await modOnly())return;
        const word=i.options.getString('word',true).normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase();
        if(!word)return i.reply({content:'Enter a valid word or phrase.',ephemeral:true});
        const words=cfg.confessionFilteredWords;
        if(sub==='block'){if(words.includes(word))return i.reply({content:'That word or phrase is already filtered.',ephemeral:true});words.push(word);saveData();return i.reply({content:'Added '+word+' to the confession filter.',ephemeral:true});}
        const index=words.indexOf(word);if(index===-1)return i.reply({content:'That word or phrase is not in the filter.',ephemeral:true});
        words.splice(index,1);saveData();return i.reply({content:'Removed '+word+' from the confession filter.',ephemeral:true});
      }
      if(sub==='blacklist'||sub==='unblacklist'){
        if(!await modOnly())return;
        const target=i.options.getUser('user',true);cfg.confessionBlacklist??={};
        if(sub==='blacklist'){return i.reply({content:'Blacklist '+target.tag+' from submitting confessions?',components:[new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('confess:confirm-userblacklist:'+target.id).setLabel('Confirm blacklist').setStyle(ButtonStyle.Danger),new ButtonBuilder().setCustomId('confess:cancel').setLabel('Cancel').setStyle(ButtonStyle.Secondary))],ephemeral:true});}
        delete cfg.confessionBlacklist[target.id];for(const record of Object.values(cfg.confessionRecords||{}))if(record.userId===target.id){record.blacklisted=false;logConfessionAction(record,'Submitter unblacklisted',i.user.id);}saveData();for(const record of Object.values(cfg.confessionRecords||{}))if(record.userId===target.id)await updateConfessionAudit(i.guild,cfg,record);return i.reply({content:'Unblocked '+target.tag+' from submitting confessions.',ephemeral:true});
      }
      if(sub==='remove'){
        if(!await modOnly())return;
        const reference=i.options.getString('reference',true).trim().replace(/^#/, '');
        if(!/^\d+$/.test(reference))return i.reply({content:'Enter a valid confession reference, such as `7`.',ephemeral:true});
        const record=cfg.confessionRecords?.[reference];
        if(!record||record.deleted)return i.reply({content:'That confession reference was not found or has already been removed.',ephemeral:true});
        return i.reply({content:'Confirm removal of confession #'+reference+'?',components:[new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('confess:confirm-remove:'+reference).setLabel('Continue').setStyle(ButtonStyle.Danger),new ButtonBuilder().setCustomId('confess:cancel').setLabel('Cancel').setStyle(ButtonStyle.Secondary))],ephemeral:true});
      }
      if(sub==='blacklists'){
        if(!await modOnly())return;
        const ids=Object.keys(cfg.confessionBlacklist||{}).filter(id=>cfg.confessionBlacklist[id]);
        return i.reply({content:ids.length?'**Blacklisted confession submitters**\n'+ids.slice(0,40).map(id=>'• <@'+id+'> (`'+id+'`)').join('\n'):'No users are currently blacklisted.',ephemeral:true,allowedMentions:{parse:[]}});
      }
      if(sub==='blackliststatus'){
        if(!await modOnly())return;
        const target=i.options.getUser('user',true),blocked=!!cfg.confessionBlacklist?.[target.id];
        return i.reply({content:target.tag+' is '+(blocked?'**blacklisted** from submitting confessions.':'**not blacklisted** from submitting confessions.'),ephemeral:true});
      }
      if(sub==='search'){
        if(!await modOnly())return;
        const reference=i.options.getString('reference',true).trim().replace(/^#/, ''),record=cfg.confessionRecords?.[reference];
        if(!record)return i.reply({content:'No confession found for reference #'+reference+'.',ephemeral:true});
        const status=record.status||(record.deleted?'removed':'pending');
        const embed=brandEmbed(new EmbedBuilder().setColor(statusColor(status)).setTitle('Confession #'+reference).setDescription('**Status:** '+status.toUpperCase()+'\n**Submitter:** <@'+record.userId+'>\n**Post:** https://discord.com/channels/'+i.guild.id+'/'+record.channelId+'/'+record.messageId+'\n**Reports:** '+(record.reports?.length||0)+'\n**Blacklisted:** '+(record.blacklisted?'Yes':'No')+(record.removalReason?'\n**Removal reason:** '+record.removalReason:'')).setTimestamp(new Date(record.createdAt||Date.now())),(i.guild.name||'Server')+' • Chug Confessions');
        return i.reply({embeds:[embed],ephemeral:true,allowedMentions:{parse:[]}});
      }
      const error=await confessionEntryError(i.guild,i.user);
      if(error)return i.reply({content:error,ephemeral:true});
      return i.reply({content:'Choose how your confession should appear:',components:[confessionChoiceRow()],ephemeral:true});
    }
    if(i.commandName==='poll'){
      const question=i.options.getString('question',true);
      const choices=[1,2,3,4,5].map(n=>i.options.getString('option'+n)).filter(Boolean).map(x=>x.trim()).filter(Boolean);
      if(new Set(choices.map(x=>x.toLowerCase())).size!==choices.length)return i.reply({content:'Poll options must be unique.',ephemeral:true});
      const pollId=i.id,counts=choices.map(()=>0);
      const embed=new EmbedBuilder().setColor(UI.panel).setTitle('📊 '+question).setDescription(choices.map((x,n)=>'**'+(n+1)+'.** '+x+' — **0 votes**').join('\n')).setFooter({text:'CHUG • POLL · Created by '+i.user.username});
      const rows=[];for(let start=0;start<choices.length;start+=5){rows.push(new ActionRowBuilder().addComponents(choices.slice(start,start+5).map((x,n)=>new ButtonBuilder().setCustomId('poll:'+pollId+':'+(start+n)).setLabel(x.slice(0,80)).setStyle(ButtonStyle.Secondary))));}
      const msg=await i.channel.send({embeds:[embed],components:rows});
      globalThis.__chugPolls??=new Map();globalThis.__chugPolls.set(pollId,{guildId:i.guild.id,channelId:i.channel.id,messageId:msg.id,question,choices,counts,voters:new Set()});
      return i.reply({content:'Poll created.',ephemeral:true});
    }

    if(!handledCommands.has(i.commandName))return i.reply({embeds:[serverEmbed(i.guild,'❌ Command unavailable','Unrecognized slash command.',0xed4245)],ephemeral:true}).catch(()=>{});
    interactionLog(i,i.commandName).catch(()=>{});


    if(i.commandName==='skulltop'){
      await i.deferReply();
      const png=await renderSkullLeaderboardCard(i.guild,i.user.id,0);
      return i.editReply({files:[new AttachmentBuilder(png,{name:'skull-leaderboard.png'})],components:[new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('skulltop:page:'+i.user.id+':0').setLabel('💀 Skull Count').setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId('skulltop:page:'+i.user.id+':1').setLabel('🏆 Farming Wins').setStyle(ButtonStyle.Secondary)
      )],allowedMentions:{parse:[]}});
    }
    if(i.commandName==='skullfarm'){const sub=i.options.getSubcommand();if(sub==='abort'){const b=Object.values(cfg.skullBattles||{}).find(x=>x.status==='active'&&x.threadId===i.channelId);if(!b||![b.challengerId,b.challengedId].includes(i.user.id))return i.reply({content:'You are not in an active farming session in this thread.',ephemeral:true});await i.deferReply({ephemeral:true});await finishSkullBattle(i.guild,b.id,i.user.id);return i.editReply('You forfeited the farming session. Your opponent wins.');}const target=i.options.getUser('user',true);if(target.bot||target.id===i.user.id)return i.reply({content:'Choose another human member.',ephemeral:true});if(!await i.guild.members.fetch(target.id).catch(()=>null))return i.reply({content:'That user must be a member of this server.',ephemeral:true});const active=Object.values(cfg.skullBattles||{}).find(b=>(b.status==='active'||(b.status==='pending'&&Date.now()-b.createdAt<300000))&&([b.challengerId,b.challengedId].includes(i.user.id)||[b.challengerId,b.challengedId].includes(target.id)));if(active)return i.reply({content:'You or that member already has a pending or active farming session.',ephemeral:true});if(!i.channel?.threads)return i.reply({content:'Use this command in a text channel that supports threads.',ephemeral:true});const id=i.id;cfg.skullBattles??={};cfg.skullBattles[id]={id,status:'pending',challengerId:i.user.id,challengedId:target.id,challengerName:i.user.username,challengedName:target.username,createdAt:Date.now(),scores:{}};const msg=await i.channel.send({embeds:[new EmbedBuilder().setColor(UI.panel).setTitle('💀 Skull farming challenge').setDescription('<@'+i.user.id+'> challenged <@'+target.id+'> to a **15-minute farming session**.\n\nAccept to open the farming thread. Earn skull reactions on your own messages; whoever earns the most wins.')],components:[new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('skfarm:accept:'+id).setLabel('Accept').setStyle(ButtonStyle.Success),new ButtonBuilder().setCustomId('skfarm:decline:'+id).setLabel('Decline').setStyle(ButtonStyle.Secondary))],allowedMentions:{users:[i.user.id,target.id]}});cfg.skullBattles[id].challengeMessageId=msg.id;recordDashboardEvent(i.guild.id,'skulls','Skull farming challenge created','info',i.user.username+' challenged '+target.username+'.',{actorName:i.user.username,actorId:i.user.id});saveData();return i.reply({content:'Farming challenge sent to '+target+'.',ephemeral:true});}
if(i.commandName==='skulls'){const target=i.options.getUser('user')||i.user;if(target.bot)return i.reply({content:'Bot accounts do not have skull profiles.',ephemeral:true});const count=getSkulls(i.guild.id,target.id),p=skullProgress(count),rankings=Object.entries(cfg.skulls||{}).map(([uid,total])=>({uid,total:Number(total)||0})).filter(x=>x.total>0).sort((a,b)=>b.total-a.total||a.uid.localeCompare(b.uid)),idx=rankings.findIndex(x=>x.uid===target.id),member=await i.guild.members.fetch(target.id).catch(()=>null),png=await renderSkullCard({user:target,skulls:count,xp:p.xp,level:p.level,rank:p.rank,progress:p.progress,nextLevelXp:p.nextThreshold===null?null:p.nextThreshold-p.xp,bestMessage:Number(cfg.skullBestMessage?.[target.id]||0),serverRank:idx>=0?'#'+(idx+1):'Unranked',booster:!!member?.premiumSinceTimestamp});return i.reply({files:[new AttachmentBuilder(png,{name:'skulls.png'})],components:[new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('skulls:page:'+i.user.id+':'+target.id).setLabel('Next page').setStyle(ButtonStyle.Secondary))]});}
if(i.commandName==='giveskulls'){
      if(!commandGuard.canControl(i.member))return i.reply({content:"❌ Only the server's top 2 roles can use this command.",ephemeral:true});
      const target=i.options.getUser('user',true),amount=i.options.getInteger('amount',true);
      if(target.bot)return i.reply({content:'❌ Bot accounts cannot have skulls.',ephemeral:true});
      const total=changeSkulls(i.guild.id,target.id,amount);
      const embed=new EmbedBuilder().setAuthor({name:target.username,iconURL:target.displayAvatarURL({size:128})}).setTitle('Skulls added').setColor(UI.panel).setDescription('<@'+target.id+'> received **'+amount.toLocaleString()+'** skull'+(amount===1?'':'s')+'.').addFields({name:'NEW TOTAL',value:'**'+total.toLocaleString()+'**  💀',inline:true}).setThumbnail(target.displayAvatarURL({size:256})).setTimestamp().setFooter({text:'CHUG • SKULL ECONOMY'});
      return i.reply({embeds:[embed],allowedMentions:{users:[target.id]}});
    }

    if(i.commandName==='takeskulls'){
      if(!commandGuard.canControl(i.member))return i.reply({content:"❌ Only the server's top 2 roles can use this command.",ephemeral:true});
      const target=i.options.getUser('user',true),amount=i.options.getInteger('amount',true);
      if(target.bot)return i.reply({content:'❌ Bot accounts cannot have skulls.',ephemeral:true});
      const before=getSkulls(i.guild.id,target.id),total=changeSkulls(i.guild.id,target.id,-amount),removed=before-total;
      const embed=new EmbedBuilder().setAuthor({name:target.username,iconURL:target.displayAvatarURL({size:128})}).setTitle('Skulls removed').setColor(UI.panel).setDescription('<@'+target.id+'> lost **'+removed.toLocaleString()+'** skull'+(removed===1?'':'s')+'.').addFields({name:'NEW TOTAL',value:'**'+total.toLocaleString()+'**  💀',inline:true}).setThumbnail(target.displayAvatarURL({size:256})).setTimestamp();
      return i.reply({embeds:[embed],allowedMentions:{users:[target.id]}});
    }



    if(i.commandName==='cmdblock'){
      if(!commandGuard.canControl(i.member))return i.reply({content:"❌ Only the server's top 2 roles can use the command cmdblock.",ephemeral:true});
      const action=i.options.getSubcommand();
      const target=i.options.getUser('user',true);
      if(target.bot)return i.reply({content:'❌ Bot accounts cannot be command blacklisted.',ephemeral:true});
      if(action==='add'){
        cfg.commandBlacklist[target.id]={by:i.user.id,at:new Date().toISOString()};
        saveData();
        return i.reply({content:'📛 <@'+target.id+'> is now command blacklisted. They cannot use this bot\'s commands.',allowedMentions:{users:[target.id]}});
      }
      delete cfg.commandBlacklist[target.id];
      saveData();
      return i.reply({content:'✅ Command access restored for <@'+target.id+'>.',allowedMentions:{users:[target.id]}});
    }

    if(filterCommands.includes(i.commandName)&&!canManageServer(i.member))
      return i.reply({embeds:[serverEmbed(i.guild,'🔒 Permission denied','You need **Manage Server** to use this command.',0xed4245)],ephemeral:true});

    if(moderationCommands.includes(i.commandName)&&!canBan(i.member))
      return i.reply({embeds:[serverEmbed(i.guild,'🔒 Permission denied','You need **Ban Members** to use moderation commands.',0xed4245)],ephemeral:true});

    if(['ssetup','unstrike','oldstrikes'].includes(i.commandName)&&!canManageServer(i.member))return i.reply({content:'❌ You need **Manage Server** to use this command.',ephemeral:true});

    if(i.commandName==='strike'&&!canManageServer(i.member))
      return i.reply({embeds:[serverEmbed(i.guild,'🔒 Permission denied','You need **Manage Server** to use this command.',0xed4245)],ephemeral:true});

    if(i.commandName==='help')
      return i.reply({embeds:[serverEmbed(i.guild,'📖 Commands',helpText())]});


    if(['nsfw','gore','invites','spam'].includes(i.commandName)){
      const state=i.options.getString('state');
      const key=i.commandName==='nsfw'?'nsfwFilter':i.commandName==='gore'?'goreFilter':i.commandName==='invites'?'antiInvite':'antiSpam';
      cfg[key]=state==='on';saveData();
      return i.reply({embeds:[serverEmbed(i.guild,'🛡️ Filter updated','**'+i.commandName.toUpperCase()+'** is now **'+state+'**.',0x57f287)]});
    }

    if(i.commandName==='logs'){
      const ch=i.options.getChannel('channel');
      if(!ch?.isTextBased())return i.reply({embeds:[serverEmbed(i.guild,'📋 Audit logs','Choose a text channel.',0xed4245)],ephemeral:true});
      try{
        const result=await configureAuditWebhook(i.guild,ch);
        cfg.auditChannelId=ch.id;saveData();setAntiNukeLogChannel(i.guild.id,ch.id);
        return i.reply({embeds:[serverEmbed(i.guild,'📋 Webhook audit logs enabled','SUM has '+(result.reused?'reconnected to the existing':'created a new')+' audit webhook in '+ch+'.\n\nMessage edits/deletions, member joins/leaves, bans, role changes, channel changes, moderation detections and command activity will be sent here.',0x57f287)]});
      }catch(e){
        console.error('[audit] webhook setup failed:',e?.stack||e);
        return i.reply({embeds:[serverEmbed(i.guild,'❌ Could not configure audit logs',String(e?.message||'Webhook setup failed.'),0xed4245)],ephemeral:true});
      }
    }

    if(i.commandName==='config')return i.reply({...configurePanel(i.guild,cfg,'home'),ephemeral:true});
    const user=i.options.getUser('user');
    const target=user?await i.guild.members.fetch(user.id).catch(()=>null):null;

    if(['warn','warns','clearwarns','timeout','kick','ban'].includes(i.commandName)&&!target)
      return i.reply({embeds:[serverEmbed(i.guild,'❌ Missing member','That user is not currently in this server.',0xed4245)],ephemeral:true});

    if(i.commandName==='ssetup'){
      if(!i.channel?.isTextBased()||!i.channel.send)return i.reply({content:'❌ Use this command in a normal text channel.',ephemeral:true});
      cfg.strikeChannelId=i.channel.id;
      cfg.strikeBoardMessageId=null;
      saveData();
      return i.reply({content:'✅ Strike notifications will now be posted in this channel whenever a staff strike is issued.',ephemeral:true});
    }

    if(i.commandName==='unstrike'){
      const target=i.options.getUser('user',true),number=i.options.getInteger('number',true);
      const state=cleanActiveStrikes(i.guild.id,target.id);
      const removed=state.active[number-1];
      if(!removed)return i.reply({content:'❌ That active strike number does not exist.',ephemeral:true});
      state.record.items=state.active.filter((_,n)=>n!==number-1);
      state.record.history.push({...removed,status:'removed',removedAt:new Date().toISOString(),removedBy:i.user.id});
      saveData();
      return i.reply({content:'✅ Removed strike **#'+number+'** from '+target+'.',ephemeral:true});
    }

    if(i.commandName==='oldstrikes'){
      const target=i.options.getUser('user',true);
      const state=cleanActiveStrikes(i.guild.id,target.id);
      const history=state.record.history.slice().sort((a,b)=>new Date(b.createdAt)-new Date(a.createdAt));
      if(!history.length)return i.reply({content:'📜 '+target+' has no past strikes.',ephemeral:true});
      const lines=history.slice(0,15).map((s,n)=>{
        const ts=Math.floor(new Date(s.createdAt).getTime()/1000);
        const status=s.status==='removed'?'Removed':'Expired';
        return '**'+(n+1)+'.** <t:'+ts+':d> • **'+status+'**\n> '+s.reason+'\n> Issued by <@'+s.moderatorId+'>';
      });
      return i.reply({embeds:[new EmbedBuilder().setTitle('Past strikes').setColor(UI.panel).setDescription('Strike history for '+target+'\n\n'+lines.join('\n\n')).setFooter({text:'CHUG • STAFF HISTORY · Showing up to 15 past strikes'})],ephemeral:true,allowedMentions:{users:[]}}); 
    }

    if(i.commandName==='strike'){
      const target=i.options.getMember('user')||await i.guild.members.fetch(i.options.getUser('user',true).id).catch(()=>null);
      if(!target)return i.reply({content:'❌ That user is not currently in this server.',ephemeral:true});
      const reason=String(i.options.getString('reason')||'No reason provided').replace(/\\r?\n/g,' ').replace(/@/g,'@\\u200b').slice(0,500);
      const state=cleanActiveStrikes(i.guild.id,target.id);
      const now=new Date();
      state.active.push({id:Date.now()+'-'+i.id,reason,moderatorId:i.user.id,createdAt:now.toISOString(),expiresAt:new Date(now.getTime()+STRIKE_DURATION_MS).toISOString()});
      state.record.items=state.active;
      state.record.appealThreadId=null;
      recordModerationCase(i.guild.id,i.user.id,target.id,'Staff strike',reason,i.channel.id);
      saveData();
      const noticeChannel=cfg.strikeChannelId?await i.guild.channels.fetch(cfg.strikeChannelId).catch(()=>null):i.channel;
      if(!noticeChannel?.isTextBased()||!noticeChannel.send)return i.reply({content:'⚠️ The strike was recorded, but I could not post the notification. Run `/ssetup` in the channel where strike notifications should appear, and check Chug can send messages there.',ephemeral:true});
      const strikeNumber=state.active.length;
      const notice=new EmbedBuilder().setColor(0xd6a85c).setTitle('Staff strike received').setDescription('<@'+target.id+'> has received a staff strike.').addFields({name:'Reason',value:reason.slice(0,1024)},{name:'Current active strikes',value:'**'+strikeNumber+'** '+(strikeNumber===1?'strike':'strikes'),inline:true},{name:'Issued by',value:'<@'+i.user.id+'>',inline:true},{name:'Expires',value:'<t:'+Math.floor(new Date(state.active[state.active.length-1].expiresAt).getTime()/1000)+':R>',inline:true}).setTimestamp(now);
      try{
        await noticeChannel.send({embeds:[notice],components:[strikeNotificationRow()],allowedMentions:{users:[target.id,i.user.id]}});
      }catch(error){
        console.error('[strikes] Failed to send strike notification:',error?.stack||error);
        return i.reply({content:'⚠️ The strike was recorded, but Chug could not send the notification. Check its Send Messages and Embed Links permissions in the configured channel.',ephemeral:true});
      }
      return i.reply({content:'✅ Strike recorded and notification sent in <#'+noticeChannel.id+'>.',ephemeral:true});
    }

    if(i.commandName==='warn'){
      const reason=i.options.getString('reason')||'No reason provided';
      cfg.warns[target.id]??=[];
      cfg.warns[target.id].push({reason,moderator:i.user.id,at:new Date().toISOString()});
      recordModerationCase(i.guild.id,i.user.id,target.id,'Warning',reason,i.channel.id);
      saveData();
      return i.reply({embeds:[warningEmbed(target,reason,i.user)]});
    }

    if(i.commandName==='warns'){
      const w=cfg.warns[target.id]||[];
      return i.reply(w.length
        ? '**Warnings for '+target+':**\n'+w.map((x,n)=>(n+1)+'. '+x.reason).join('\n')
        : '✅ '+target+' has no warns.');
    }

    if(i.commandName==='clearwarns'){
      delete cfg.warns[target.id];saveData();
      return i.reply({embeds:[memberEmbed(target,'🧹 Warnings cleared','Cleared warns for '+target+'.',0x57f287)]});
    }

    if(i.commandName==='timeout'){
      const duration=i.options.getString('duration');
      const ms=parseDuration(duration);
      if(!ms)return i.reply({embeds:[serverEmbed(i.guild,'⏱️ Invalid duration','Use a duration like 10m, 2h, or 1d.',0xed4245)],ephemeral:true});
      const actual=Math.min(ms,28*86400000);
      const reason=i.options.getString('reason')||'No reason provided';
      await target.timeout(actual,reason);
      recordModerationCase(i.guild.id,i.user.id,target.id,'Timeout',reason,i.channel.id);
      return i.reply({embeds:[memberEmbed(target,'⏱️ Member timed out','Timed out '+target+' for '+formatDuration(actual)+'.',0x57f287)]});
    }

    if(i.commandName==='kick'){
      const reason=i.options.getString('reason')||'No reason provided';
      await target.kick(reason);
      recordModerationCase(i.guild.id,i.user.id,target.id,'Kick',reason,i.channel.id);
      return i.reply({embeds:[memberEmbed(target,'👢 Member kicked','Kicked '+target.user.tag+'.',0x57f287)]});
    }

    if(i.commandName==='ban'){
      const reason=i.options.getString('reason')||'No reason provided';
      return i.reply({content:'Direct bans are disabled so they cannot bypass two-person approval. Submit a request with /chugsec propose-ban, then have a different server manager run /chugsec approve with the request ID.\n\nMember: '+target.user.tag+'\nReason: '+reason,ephemeral:true});
    }

    if(i.commandName==='lock'||i.commandName==='unlock'){
      const locked=i.commandName==='lock';
      await i.channel.permissionOverwrites.edit(i.guild.roles.everyone,{SendMessages:!locked});
      return i.reply({content:locked?'🔒 This channel has been locked.':'🔓 This channel has been unlocked.'});
    }

    if(i.commandName==='slowmode'){
      const seconds=i.options.getInteger('seconds');
      await i.channel.setRateLimitPerUser(seconds);
      return i.reply({embeds:[serverEmbed(i.guild,'🐢 Slowmode updated','Slowmode set to '+seconds+'s.',0x57f287)]});
    }

  }catch(e){await replyError(e);}
});

// Anti-spam: duplicate-message and rapid-flood protection.
const duplicateMessageBuckets = new Map();
const rapidMessageBuckets = new Map();
const DUPLICATE_SPAM_WINDOW_MS = 8000;
const DUPLICATE_SPAM_THRESHOLD = 5;
const RAPID_SPAM_WINDOW_MS = 5000;
const RAPID_SPAM_THRESHOLD = 9;
const SPAM_TRACKING_TTL_MS = 30000;

client.on('messageCreate', async message => {
  try {
    if (!message.guild || message.author.bot || message.webhookId || !message.member) return;
    const cfg = getConfig(message.guild.id);
    if (cfg.antiSpam === false) return;
    if (!message.channel?.isTextBased() || !message.channel.messages) return;

    const permissions = message.guild.members.me?.permissionsIn(message.channel);
    if (!permissions?.has(PermissionsBitField.Flags.ManageMessages)) {
      console.warn('[anti-spam] Cannot moderate in channel ' + message.channel.id + ': missing Manage Messages.');
      return;
    }

    const now = Date.now();
    const memberKey = message.guild.id + ':' + message.channel.id + ':' + message.author.id;

    // Keep the tracking maps bounded and remove expired message references.
    for (const [key, entries] of duplicateMessageBuckets) {
      const fresh = entries.filter(entry => now - entry.createdAt <= DUPLICATE_SPAM_WINDOW_MS);
      if (fresh.length) duplicateMessageBuckets.set(key, fresh);
      else duplicateMessageBuckets.delete(key);
    }
    for (const [key, entries] of rapidMessageBuckets) {
      const fresh = entries.filter(entry => now - entry.createdAt <= RAPID_SPAM_WINDOW_MS);
      if (fresh.length) rapidMessageBuckets.set(key, fresh);
      else rapidMessageBuckets.delete(key);
    }

    const rapid = (rapidMessageBuckets.get(memberKey) || []).filter(entry => now - entry.createdAt <= RAPID_SPAM_WINDOW_MS);
    rapid.push({ message, createdAt: now });
    rapidMessageBuckets.set(memberKey, rapid);

    const normalized = String(message.content || '').normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
    let duplicates = [];
    let reason = '';

    if (normalized.length >= 2) {
      const duplicateKey = memberKey + ':' + normalized;
      const repeated = (duplicateMessageBuckets.get(duplicateKey) || []).filter(entry => now - entry.createdAt <= DUPLICATE_SPAM_WINDOW_MS);
      repeated.push({ message, createdAt: now });
      duplicateMessageBuckets.set(duplicateKey, repeated);
      if (repeated.length >= DUPLICATE_SPAM_THRESHOLD) {
        duplicates = repeated.map(entry => entry.message);
        duplicateMessageBuckets.delete(duplicateKey);
        reason = 'Repeated the same message ' + repeated.length + ' times within 8 seconds';
      }
    }

    if (!duplicates.length && rapid.length >= RAPID_SPAM_THRESHOLD) {
      duplicates = rapid.map(entry => entry.message);
      rapidMessageBuckets.delete(memberKey);
      reason = 'Sent ' + rapid.length + ' messages within 5 seconds';
    }

    if (!duplicates.length) return;

    // Messages in these short windows are recent, so bulk deletion is supported.
    const unique = [...new Map(duplicates.map(item => [item.id, item])).values()];
    try {
      await message.channel.bulkDelete(unique, true);
      console.log('[anti-spam] Removed ' + unique.length + ' messages from ' + message.author.id + ' in ' + message.guild.id + '. ' + reason);
    } catch (deleteError) {
      console.error('[anti-spam] Bulk deletion failed; trying individual deletes:', deleteError?.message || deleteError);
      const results = await Promise.allSettled(unique.map(item => item.delete()));
      const deleted = results.filter(result => result.status === 'fulfilled').length;
      console.log('[anti-spam] Individually removed ' + deleted + '/' + unique.length + ' messages from ' + message.author.id);
    }

    const log = new EmbedBuilder()
      .setColor(0xd6a85c)
      .setTitle('Spam detected')
      .setDescription('Chug automatically removed a burst of messages.')
      .addFields(
        { name: 'Member', value: message.author.tag + ' (' + message.author.id + ')', inline: true },
        { name: 'Channel', value: '<#' + message.channel.id + '>', inline: true },
        { name: 'Messages removed', value: String(unique.length), inline: true },
        { name: 'Detection', value: reason },
        { name: 'Action', value: 'Messages deleted. No timeout or ban was applied.' }
      )
      .setTimestamp()
      .setFooter({ text: message.guild.name + ' • Chug Anti-spam' });
    recordDashboardEvent(message.guild.id,'security','Spam detected','warning',reason,{author:'ANTI-SPAM',actorName:message.author.username,actorId:message.author.id,fields:[{name:'Member ID',value:message.author.id},{name:'Channel ID',value:message.channel.id},{name:'Messages removed',value:String(unique.length)},{name:'Detection',value:reason},{name:'Action',value:'Messages deleted; no timeout or ban applied.'}]});
    await sendAuditLog(message.guild, log);
  } catch (error) {
    console.error('[anti-spam] Protection handler failed:', error?.stack || error);
  }
});

startupLog('[startup] attempting Discord login');
startDashboard(client,()=>data);
await client.login(process.env.DISCORD_TOKEN);
startupLog('[startup] Discord login successful');
process.on('exit',code=>console.error('[startup] Process exiting with code:',code));

client.on('messageReactionAdd',async(reaction,user)=>{
  if(user.bot)return;try{if(reaction.partial)await reaction.fetch();const e=globalThis.__chugReactionRoleMap?.get(reaction.message.id);if(!e||reaction.message.guildId!==e.guildId)return;const roleId=e.roleMap.get(reaction.emoji.id);if(!roleId)return;const member=await reaction.message.guild.members.fetch(user.id);const role=await reaction.message.guild.roles.fetch(roleId);if(role&&!role.editable)throw new Error('Chug cannot manage role '+role.name+'; move Chug\'s bot role above it.');if(role&&member&&!member.roles.cache.has(roleId))await member.roles.add(role,'Reaction role selected');}catch(error){console.error('[reaction-roles] Add failed:',error?.stack||error);}
});
client.on('messageReactionRemove',async(reaction,user)=>{
  if(user.bot)return;try{if(reaction.partial)await reaction.fetch();const e=globalThis.__chugReactionRoleMap?.get(reaction.message.id);if(!e||reaction.message.guildId!==e.guildId)return;const roleId=e.roleMap.get(reaction.emoji.id);if(!roleId)return;const member=await reaction.message.guild.members.fetch(user.id);const role=await reaction.message.guild.roles.fetch(roleId);if(role&&!role.editable)throw new Error('Chug cannot manage role '+role.name+'; move Chug\'s bot role above it.');if(role&&member&&member.roles.cache.has(roleId))await member.roles.remove(role,'Reaction role deselected');}catch(error){console.error('[reaction-roles] Remove failed:',error?.stack||error);}
});
