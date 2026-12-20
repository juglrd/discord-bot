import fs from 'node:fs';
import path from 'node:path';
import { Client, SlashCommandBuilder, EmbedBuilder, PermissionsBitField, AuditLogEvent, ChannelType } from 'discord.js';
import { sendAuditLog } from './audit-logs.js';
import { recordDashboardEvent } from './dashboard-events.js';

const ROOT = process.env.RAILWAY_VOLUME_MOUNT_PATH || '.';
const FILE = path.join(ROOT, 'chug-security-suite.json');
const P = PermissionsBitField.Flags;
const WATCH = [['Administrator',P.Administrator],['Manage Guild',P.ManageGuild],['Manage Roles',P.ManageRoles],['Manage Channels',P.ManageChannels],['Ban Members',P.BanMembers],['Kick Members',P.KickMembers],['Manage Webhooks',P.ManageWebhooks],['Manage Messages',P.ManageMessages],['Mention Everyone',P.MentionEveryone]];
const defaults = () => ({ panic:null, backups:[], watchlist:[], cases:[], approvals:[], incidents:[], recentJoins:[], alertFingerprints:{}, lastWeeklyReport:0 });
let db = {};
try { db = JSON.parse(fs.readFileSync(FILE,'utf8')); } catch {}
const save = () => { try { fs.mkdirSync(path.dirname(FILE),{recursive:true}); fs.writeFileSync(FILE,JSON.stringify(db,null,2)); } catch(e) { console.error('[chug-security] save failed:',e.message); } };
function cfg(gid){ db[gid] ||= defaults(); db[gid] = {...defaults(),...db[gid]}; return db[gid]; }
function makeId(){ return Date.now().toString(36)+Math.random().toString(36).slice(2,7); }
function clean(x,n=900){ return String(x||'').replace(/@/g,'@\u200b').slice(0,n); }
function staff(m){ return Boolean(m?.permissions?.has(P.ManageGuild)||m?.permissions?.has(P.Administrator)); }
function makeEmbed(title,desc,color=0x8b929c){ return new EmbedBuilder().setColor(color).setTitle(title).setDescription(desc).setTimestamp().setFooter({text:'CHUG • SECURITY'}); }
function logEvent(gid,title,severity,desc,actorId,fields=[]){ recordDashboardEvent(gid,'security',title,severity,desc,{actorId:actorId||'',fields}); }
function addCase(guild,targetId,actorId,action,reason,source='Chug'){
 const s=cfg(guild.id), item={id:makeId(),targetId:String(targetId),actorId:String(actorId||''),action,reason:clean(reason,500),source,at:new Date().toISOString()};
 s.cases.push(item); s.cases=s.cases.slice(-1000); save();
 recordDashboardEvent(guild.id,'moderation','Case '+item.id+' · '+action,'warning',item.reason,{actorId:actorId||'',fields:[{name:'Case ID',value:item.id},{name:'Target ID',value:item.targetId},{name:'Source',value:source}]});
 return item;
}
function scan(guild){
 const findings=[];
 for(const role of guild.roles.cache.values()){
  if(role.id===guild.id||role.managed)continue;
  const grants=WATCH.filter(x=>role.permissions.has(x[1])).map(x=>x[0]);
  if(grants.length)findings.push({critical:role.permissions.has(P.Administrator),title:'Role: '+role.name,detail:grants.join(', ')});
 }
 for(const channel of guild.channels.cache.values()){
  const ow=channel.permissionOverwrites?.cache?.get(guild.id); if(!ow)continue;
  const grants=WATCH.filter(x=>ow.allow.has(x[1])).map(x=>x[0]);
  if(grants.length)findings.push({critical:true,title:'@everyone: #'+channel.name,detail:'Grants '+grants.join(', ')});
 }
 return {findings,admins:guild.roles.cache.filter(r=>r.id!==guild.id&&!r.managed&&r.permissions.has(P.Administrator)).size,score:Math.max(0,100-findings.reduce((n,x)=>n+(x.critical?15:6),0))};
}
function snapshot(guild){
 return {id:makeId(),at:new Date().toISOString(),guildId:guild.id,roles:[...guild.roles.cache.values()].filter(r=>r.id!==guild.id&&!r.managed).map(r=>({id:r.id,name:r.name,color:r.color,hoist:r.hoist,mentionable:r.mentionable,permissions:r.permissions.bitfield.toString(),position:r.position})),channels:[...guild.channels.cache.values()].map(c=>({id:c.id,name:c.name,type:c.type,parentId:c.parentId,position:c.position,topic:c.topic||null,nsfw:Boolean(c.nsfw),slowmode:c.rateLimitPerUser||0,overwrites:c.permissionOverwrites?.cache?.map(o=>({id:o.id,type:o.type,allow:o.allow.bitfield.toString(),deny:o.deny.bitfield.toString()}))||[]}))};
}
async function panic(guild,on,actor){
 const s=cfg(guild.id);
 if(on){
  if(s.panic)return {ok:false,text:'Panic Mode is already active.'};
  const saved=[];
  for(const ch of guild.channels.cache.values()){
   if(!ch.isTextBased?.()||!ch.permissionOverwrites)continue;
   const ow=ch.permissionOverwrites.cache.get(guild.id);
   saved.push({id:ch.id,send:ow?.allow.has(P.SendMessages)?true:ow?.deny.has(P.SendMessages)?false:null,reactions:ow?.allow.has(P.AddReactions)?true:ow?.deny.has(P.AddReactions)?false:null,threads:ow?.allow.has(P.SendMessagesInThreads)?true:ow?.deny.has(P.SendMessagesInThreads)?false:null});
   await ch.permissionOverwrites.edit(guild.roles.everyone,{SendMessages:false,AddReactions:false,SendMessagesInThreads:false},{reason:'Chug Panic Mode enabled by '+actor}).catch(()=>{});
  }
  s.panic={at:new Date().toISOString(),actor,saved}; save();
  logEvent(guild.id,'Panic Mode enabled','danger','Temporary lockdown enabled; original @everyone overwrites saved.',actor,[{name:'Channels processed',value:String(saved.length)}]);
  return {ok:true,text:'Panic Mode enabled. Saved original permissions for '+saved.length+' channels.'};
 }
 if(!s.panic)return {ok:false,text:'Panic Mode is not active.'};
 let restored=0;
 for(const x of s.panic.saved||[]){const ch=await guild.channels.fetch(x.id).catch(()=>null);if(!ch?.permissionOverwrites)continue;await ch.permissionOverwrites.edit(guild.roles.everyone,{SendMessages:x.send,AddReactions:x.reactions,SendMessagesInThreads:x.threads},{reason:'Chug Panic Mode disabled by '+actor}).then(()=>restored++).catch(()=>{});}
 s.panic=null;save();logEvent(guild.id,'Panic Mode disabled','success','Saved @everyone permissions restored where possible.',actor,[{name:'Channels restored',value:String(restored)}]);
 return {ok:true,text:'Panic Mode disabled. Restored permissions in '+restored+' channels. Review any channels changed during lockdown.'};
}
function memberSignals(member,s){
 const accountDays=Math.floor((Date.now()-member.user.createdTimestamp)/86400000), joinedDays=member.joinedTimestamp?Math.floor((Date.now()-member.joinedTimestamp)/86400000):0, cases=s.cases.filter(x=>x.targetId===member.id).length, signals=[];
 if(accountDays<7)signals.push('Discord account is under 7 days old');else if(accountDays<30)signals.push('Discord account is under 30 days old');
 if(joinedDays<1)signals.push('Joined this server within the last 24 hours');
 if(cases)signals.push(cases+' recorded moderation case(s)');
 return {accountDays,joinedDays,cases,signals};
}
function scanAccount(member,s){
 const now=Date.now(),accountDays=Math.max(0,Math.floor((now-member.user.createdTimestamp)/86400000)),joinedDays=member.joinedTimestamp?Math.max(0,Math.floor((now-member.joinedTimestamp)/86400000)):0;
 const cases=s.cases.filter(x=>x.targetId===member.id),watch=s.watchlist.find(x=>x.userId===member.id),reasons=[];let score=1;
 if(accountDays<1){score+=4;reasons.push('Discord account is less than 1 day old (+4)');}else if(accountDays<7){score+=3;reasons.push('Discord account is less than 7 days old (+3)');}else if(accountDays<30){score+=1;reasons.push('Discord account is less than 30 days old (+1)');}
 if(joinedDays<1){score+=1;reasons.push('Joined this server within the last 24 hours (+1)');}
 if(cases.length){const points=cases.length>=4?3:cases.length>=2?2:1;score+=points;reasons.push(cases.length+' recorded moderation case(s) (+'+points+')');}
 if(watch){score+=3;reasons.push('On the staff watchlist (+3)');}
 score=Math.max(1,Math.min(10,score));
 return {userId:member.id,username:member.user.username,displayName:member.displayName||member.user.globalName||member.user.username,avatar:member.user.displayAvatarURL({size:128}),isBot:member.user.bot,accountCreatedAt:new Date(member.user.createdTimestamp).toISOString(),joinedAt:member.joinedAt?.toISOString?.()||null,accountAgeDays:accountDays,serverAgeDays:joinedDays,roles:member.roles.cache.filter(r=>r.id!==member.guild.id).map(r=>r.name).slice(0,20),moderationCases:cases.length,watchlisted:Boolean(watch),watchlistReason:watch?.reason||null,riskScore:score,riskLevel:score>=7?'High':score>=4?'Medium':'Low',reasons,scannedAt:new Date(now).toISOString(),disclaimer:'This score is a staff-review aid based only on observable server and account metadata. It is not proof of misconduct.'};
}
function definition(){
 const c=new SlashCommandBuilder().setName('chugsec').setDescription('Chug security centre').setDefaultMemberPermissions(P.ManageGuild);
 c.addSubcommand(s=>s.setName('scan').setDescription('Scan server permissions or inspect a member account').addUserOption(o=>o.setName('user').setDescription('Member account to scan')));
 c.addSubcommand(s=>s.setName('panic').setDescription('Enable or disable emergency lockdown').addStringOption(o=>o.setName('state').setDescription('on or off').setRequired(true).addChoices({name:'on',value:'on'},{name:'off',value:'off'})));
 c.addSubcommand(s=>s.setName('backup').setDescription('Create a server configuration snapshot'));
 c.addSubcommand(s=>s.setName('backups').setDescription('List recent server backups'));
 c.addSubcommand(s=>s.setName('restore').setDescription('Restore missing roles and channels from a backup').addStringOption(o=>o.setName('id').setDescription('Backup ID').setRequired(true)));
 c.addSubcommand(s=>s.setName('compare').setDescription('Compare the two latest backups'));
 c.addSubcommand(s=>s.setName('watchlist').setDescription('Manage private staff watchlist').addStringOption(o=>o.setName('action').setDescription('add, remove or list').setRequired(true).addChoices({name:'add',value:'add'},{name:'remove',value:'remove'},{name:'list',value:'list'})).addUserOption(o=>o.setName('user').setDescription('Member')).addStringOption(o=>o.setName('reason').setDescription('Reason')));
 c.addSubcommand(s=>s.setName('member').setDescription('View member context signals').addUserOption(o=>o.setName('user').setDescription('Member').setRequired(true)));
 c.addSubcommand(s=>s.setName('case').setDescription('Add a staff case note').addUserOption(o=>o.setName('user').setDescription('Member').setRequired(true)).addStringOption(o=>o.setName('reason').setDescription('Note').setRequired(true)));
 c.addSubcommand(s=>s.setName('cases').setDescription('View a member case history').addUserOption(o=>o.setName('user').setDescription('Member').setRequired(true)));
 c.addSubcommand(s=>s.setName('report').setDescription('Record a security incident').addStringOption(o=>o.setName('title').setDescription('Title').setMaxLength(100).setRequired(true)).addStringOption(o=>o.setName('details').setDescription('Details').setMaxLength(1000).setRequired(true)));
 c.addSubcommand(s=>s.setName('propose-ban').setDescription('Request second-staff approval for a ban').addUserOption(o=>o.setName('user').setDescription('Member').setRequired(true)).addStringOption(o=>o.setName('reason').setDescription('Reason').setMaxLength(500).setRequired(true)));
 c.addSubcommand(s=>s.setName('approve').setDescription('Approve a pending ban request').addStringOption(o=>o.setName('id').setDescription('Request ID').setRequired(true)));
 c.addSubcommand(s=>s.setName('staff-report').setDescription('View staff moderation activity'));
 return c.toJSON();
}
async function handle(i){
 if(!i.isChatInputCommand()||i.commandName!=='chugsec')return;
 if(!staff(i.member))return i.reply({content:'You need Manage Server to use Chug Security.',ephemeral:true});
 const s=cfg(i.guild.id),sub=i.options.getSubcommand();
 if(sub==='scan'){
  const target=i.options.getUser('user');
  if(target){
   const member=await i.guild.members.fetch(target.id).catch(()=>null);
   if(!member)return i.reply({content:'That user is not currently in this server.',ephemeral:true});
   const result=scanAccount(member,s);s.accountScans=Array.isArray(s.accountScans)?s.accountScans:[];s.accountScans.push({...result,scannedBy:i.user.id});s.accountScans=s.accountScans.slice(-1000);save();
   logEvent(i.guild.id,'Member account scan completed',result.riskLevel==='High'?'warning':'info','Risk '+result.riskScore+'/10 · '+result.riskLevel+'. '+(result.reasons.join('; ')||'No elevated indicators.'),i.user.id,[{name:'Member ID',value:member.id},{name:'Risk score',value:result.riskScore+'/10'},{name:'Risk level',value:result.riskLevel}]);
   const lines=result.reasons.length?result.reasons.map(x=>'• '+clean(x,180)).join('\\n'):'• No elevated indicators detected.';
   return i.reply({embeds:[makeEmbed('Account scan · '+clean(result.displayName,70), '**Risk score:** '+result.riskScore+'/10 · **'+result.riskLevel+'**\\n**Account age:** '+result.accountAgeDays+' days\\n**Server tenure:** '+result.serverAgeDays+' days\\n**Recorded cases:** '+result.moderationCases+'\\n**Watchlist:** '+(result.watchlisted?'Yes':'No')+'\\n\\n**Signals**\\n'+lines+'\\n\\n'+result.disclaimer,result.riskLevel==='High'?0xd66a70:result.riskLevel==='Medium'?0xd6a85c:0x6fba8b)],ephemeral:true});
  }
  const x=scan(i.guild), lines=x.findings.slice(0,20).map(f=>(f.critical?'🔴 ':'🟠 ')+'**'+clean(f.title,80)+'** — '+clean(f.detail,250));
  logEvent(i.guild.id,'Permission scan completed',x.findings.length?'warning':'success',x.findings.length+' finding(s).',i.user.id,[{name:'Security score',value:x.score+'/100'}]);
  return i.reply({embeds:[makeEmbed('Permission Scanner · '+x.score+'/100',lines.join('\n')||'No high-risk permission grants detected.',x.findings.length?0xd6a85c:0x6fba8b).addFields({name:'Administrator roles',value:String(x.admins),inline:true},{name:'Findings',value:String(x.findings.length),inline:true})],ephemeral:true});
 }
 if(sub==='panic'){await i.deferReply({ephemeral:true});const r=await panic(i.guild,i.options.getString('state')==='on',i.user.id);return i.editReply((r.ok?'✅ ':'ℹ️ ')+r.text);}
 if(sub==='backup'){await i.deferReply({ephemeral:true});await Promise.all([i.guild.roles.fetch(),i.guild.channels.fetch()]);const b=snapshot(i.guild);s.backups.push(b);s.backups=s.backups.slice(-10);save();logEvent(i.guild.id,'Server backup created','success','Saved '+b.roles.length+' roles and '+b.channels.length+' channels.',i.user.id,[{name:'Backup ID',value:b.id}]);return i.editReply({content:'Backup created: '+b.id+'\nSaved '+b.roles.length+' roles and '+b.channels.length+' channels. Messages and attachments are not included.'});}
 if(sub==='backups'){const lines=s.backups.slice().reverse().map(b=>b.id+' · '+new Date(b.at).toLocaleString()+' · '+b.roles.length+' roles / '+b.channels.length+' channels');return i.reply({embeds:[makeEmbed('Recent server backups',lines.join('\n')||'No backups yet.')],ephemeral:true});}
 if(sub==='restore'){
  const b=s.backups.find(x=>x.id===i.options.getString('id',true));
  if(!b)return i.reply({content:'Backup ID not found.',ephemeral:true});
  if(!i.guild.members.me?.permissions.has(P.ManageRoles)||!i.guild.members.me?.permissions.has(P.ManageChannels))return i.reply({content:'Chug needs Manage Roles and Manage Channels to restore missing structure.',ephemeral:true});
  await i.deferReply({ephemeral:true});
  const roleMap=new Map(); let rolesCreated=0;
  for(const r of b.roles){
   let role=i.guild.roles.cache.find(x=>x.name===r.name);
   if(!role){role=await i.guild.roles.create({name:r.name,color:r.color,hoist:r.hoist,mentionable:r.mentionable,permissions:BigInt(r.permissions),reason:'Restore Chug backup '+b.id}).catch(()=>null);if(role)rolesCreated++;}
   if(role)roleMap.set(r.id,role.id);
  }
  const channels=[...b.channels].sort((a,z)=>(a.type===ChannelType.GuildCategory?-1:0)-(z.type===ChannelType.GuildCategory?-1:0));
  let created=0,skipped=0;
  for(const ch of channels){
   const exists=i.guild.channels.cache.find(x=>x.name===ch.name&&x.type===ch.type);
   if(exists){skipped++;continue;}
   const parent=b.channels.find(x=>x.id===ch.parentId&&x.type===ChannelType.GuildCategory);
   const parentNow=parent?i.guild.channels.cache.find(x=>x.name===parent.name&&x.type===ChannelType.GuildCategory):null;
   const overwrites=(ch.overwrites||[]).map(o=>({id:roleMap.get(o.id)||o.id,type:o.type,allow:BigInt(o.allow),deny:BigInt(o.deny)}));
   const options={name:ch.name,type:ch.type,permissionOverwrites:overwrites,reason:'Restore Chug backup '+b.id};
   if(parentNow)options.parent=parentNow.id;
   if(ch.topic)options.topic=ch.topic;
   if(ch.nsfw)options.nsfw=true;
   if(ch.slowmode)options.rateLimitPerUser=ch.slowmode;
   const made=await i.guild.channels.create(options).catch(e=>{console.warn('[chug-security] channel restore failed:',ch.name,e?.message||e);return null;});
   if(made)created++;else skipped++;
  }
  logEvent(i.guild.id,'Server backup restored','warning','Restored '+created+' missing channels; '+skipped+' existing or failed entries were skipped.',i.user.id,[{name:'Backup ID',value:b.id}]);
  return i.editReply('Restore finished. Created '+rolesCreated+' missing roles and '+created+' missing channels. '+skipped+' entries were already present or could not be restored. Existing channels and roles were not deleted or overwritten. Review role positions and permissions afterwards.');
 }
 if(sub==='compare'){const [a,b]=s.backups.slice(-2).reverse();if(!a||!b)return i.reply({content:'Create at least two backups first.',ephemeral:true});const names=x=>new Set(x.map(y=>y.name));const added=[...names(a.roles)].filter(n=>!names(b.roles).has(n)),removed=[...names(b.roles)].filter(n=>!names(a.roles).has(n)),ca=[...names(a.channels)].filter(n=>!names(b.channels).has(n)),cr=[...names(b.channels)].filter(n=>!names(a.channels).has(n));return i.reply({embeds:[makeEmbed('Backup comparison','**Roles added:** '+(added.join(', ')||'None')+'\n**Roles missing:** '+(removed.join(', ')||'None')+'\n**Channels added:** '+(ca.join(', ')||'None')+'\n**Channels missing:** '+(cr.join(', ')||'None'))],ephemeral:true});}
 if(sub==='watchlist'){const action=i.options.getString('action'),u=i.options.getUser('user');if(action==='list')return i.reply({content:s.watchlist.map(x=>'<@'+x.userId+'> — '+clean(x.reason,160)).join('\n')||'Watchlist is empty.',ephemeral:true,allowedMentions:{parse:[]}});if(!u)return i.reply({content:'Choose a member.',ephemeral:true});if(action==='add'){s.watchlist=s.watchlist.filter(x=>x.userId!==u.id);s.watchlist.push({userId:u.id,reason:clean(i.options.getString('reason')||'No reason supplied',300),by:i.user.id,at:new Date().toISOString()});save();logEvent(i.guild.id,'Member added to watchlist','warning','A staff monitoring note was added.',i.user.id,[{name:'Member ID',value:u.id}]);return i.reply({content:'Added '+u.username+' to the private staff watchlist.',ephemeral:true});}s.watchlist=s.watchlist.filter(x=>x.userId!==u.id);save();return i.reply({content:'Removed '+u.username+' from the watchlist.',ephemeral:true});}
 if(sub==='member'){const u=i.options.getUser('user',true),m=await i.guild.members.fetch(u.id).catch(()=>null);if(!m)return i.reply({content:'Member is not in this server.',ephemeral:true});const x=memberSignals(m,s);return i.reply({embeds:[makeEmbed('Member context · '+u.username,'**Account age:** '+x.accountDays+' days\n**Server tenure:** '+x.joinedDays+' days\n**Recorded cases:** '+x.cases+'\n\n**Signals for staff review**\n'+(x.signals.join('\n')||'No basic risk signals detected.')+'\n\nSignals are context, not proof of misconduct or a verdict about trustworthiness.')],ephemeral:true});}
 if(sub==='case'){const u=i.options.getUser('user',true),c=addCase(i.guild,u.id,i.user.id,'Staff note',i.options.getString('reason',true));return i.reply({content:'Case '+c.id+' recorded for '+u.username+'.',ephemeral:true});}
 if(sub==='cases'){const u=i.options.getUser('user',true),items=s.cases.filter(x=>x.targetId===u.id).slice(-10).reverse();return i.reply({embeds:[makeEmbed('Case history · '+u.username,items.map(x=>x.id+' · **'+x.action+'** · '+clean(x.reason,180)+' · <t:'+Math.floor(new Date(x.at).getTime()/1000)+':R>').join('\n')||'No cases recorded.')],ephemeral:true});}
 if(sub==='report'){const x={id:makeId(),title:clean(i.options.getString('title',true),100),details:clean(i.options.getString('details',true),1000),reporterId:i.user.id,at:new Date().toISOString(),status:'open'};s.incidents.push(x);s.incidents=s.incidents.slice(-200);save();logEvent(i.guild.id,'Security incident reported','warning',x.title+': '+x.details,i.user.id,[{name:'Incident ID',value:x.id}]);await sendAuditLog(i.guild,makeEmbed('Security incident · '+x.id,'**'+x.title+'**\n'+x.details,0xd6a85c)).catch(()=>{});return i.reply({content:'Incident '+x.id+' recorded in the security event feed.',ephemeral:true});}
 if(sub==='propose-ban'){const u=i.options.getUser('user',true);if(u.bot||u.id===i.user.id)return i.reply({content:'That member cannot be proposed for a ban.',ephemeral:true});const r={id:makeId(),userId:u.id,reason:clean(i.options.getString('reason',true),500),proposerId:i.user.id,at:new Date().toISOString(),status:'pending'};s.approvals.push(r);s.approvals=s.approvals.slice(-100);save();await sendAuditLog(i.guild,makeEmbed('Ban approval requested · '+r.id,'**Member:** <@'+u.id+'>\n**Requested by:** <@'+i.user.id+'>\n**Reason:** '+r.reason+'\nA different staff member must approve this request.',0xd6a85c)).catch(()=>{});return i.reply({content:'Request '+r.id+' submitted. A different staff member must approve it.',ephemeral:true});}
 if(sub==='approve'){const r=s.approvals.find(x=>x.id===i.options.getString('id',true)&&x.status==='pending');if(!r)return i.reply({content:'No pending request matches that ID.',ephemeral:true});if(r.proposerId===i.user.id)return i.reply({content:'A different staff member must approve this request.',ephemeral:true});await i.deferReply({ephemeral:true});const m=await i.guild.members.fetch(r.userId).catch(()=>null);if(!m){r.status='failed';save();return i.editReply('Member is no longer in this server.');}if(!i.guild.members.me?.permissions.has(P.BanMembers)||!m.bannable)return i.editReply('Chug cannot ban this member. Check its Ban Members permission and role position.');await m.ban({reason:'Approved by '+i.user.id+' · '+r.reason});r.status='approved';r.approvedBy=i.user.id;r.completedAt=new Date().toISOString();save();addCase(i.guild,r.userId,i.user.id,'Approved ban',r.reason,'Two-person approval');return i.editReply('Ban approved and applied to <@'+r.userId+'>.');}
 if(sub==='staff-report'){const counts=new Map();for(const c of s.cases)counts.set(c.actorId||'unknown',(counts.get(c.actorId||'unknown')||0)+1);const lines=[...counts.entries()].sort((a,b)=>b[1]-a[1]).slice(0,10).map(x=>'<@'+x[0]+'> — '+x[1]+' case(s)');return i.reply({embeds:[makeEmbed('Staff activity summary',lines.join('\n')||'No staff cases recorded.')],ephemeral:true,allowedMentions:{parse:[]}});}
}
function install(client){
 if(client.__chugSecuritySuite)return;client.__chugSecuritySuite=true;console.log('[chug-security] security suite listeners installed');
 client.on('interactionCreate',async i=>{try{await handle(i);}catch(e){console.error('[chug-security] interaction failed:',e?.stack||e);if(i.isRepliable()){const message='Chug Security encountered an error while processing that command. Please try again; the error has been logged.';if(i.deferred)await i.editReply({content:message}).catch(()=>{});else if(!i.replied)await i.reply({content:message,ephemeral:true}).catch(()=>{});}}});
 client.on('guildMemberAdd',async m=>{try{
  const s=cfg(m.guild.id),now=Date.now(),age=Math.floor((now-m.user.createdTimestamp)/86400000),recent=(s.recentJoins||[]).filter(t=>now-t<15000);
  recent.push(now);s.recentJoins=recent.slice(-30);
  const watch=s.watchlist.find(x=>x.userId===m.id),caseCount=s.cases.filter(x=>x.targetId===m.id).length,burst=recent.length>=5,reasons=[];
  let riskScore=0;
  if(age<1){riskScore+=40;reasons.push('Discord account is less than 1 day old');}
  else if(age<7){riskScore+=30;reasons.push('Discord account is less than 7 days old');}
  else if(age<30){riskScore+=15;reasons.push('Discord account is less than 30 days old');}
  if(burst){riskScore+=25;reasons.push('5 or more members joined within 15 seconds');}
  if(watch){riskScore+=40;reasons.push('Member is already on the staff watchlist');}
  if(caseCount){riskScore+=20;reasons.push(caseCount+' recorded moderation case(s)');}
  riskScore=Math.min(100,riskScore);
  s.accountRisk=Array.isArray(s.accountRisk)?s.accountRisk:[];
  s.accountRisk=s.accountRisk.filter(x=>x.userId!==m.id);
  s.accountRisk.push({userId:m.id,username:m.user.username,accountCreatedAt:m.user.createdAt?.toISOString?.()||new Date(m.user.createdTimestamp).toISOString(),joinedAt:new Date(now).toISOString(),accountAgeDays:age,riskScore,riskLevel:riskScore>=50?'High':riskScore>=25?'Medium':'Low',reasons,status:'Unreviewed'});
  s.accountRisk=s.accountRisk.slice(-500);save();
  if(age<7||(age<30&&burst)){const why=age<7?'Account created less than 7 days ago':'Several relatively new accounts joined together';logEvent(m.guild.id,'New-account risk signal','warning',why,m.id,[{name:'Account age (days)',value:String(age)},{name:'Joins in 15 seconds',value:String(recent.length)}]);s.alertFingerprints||={};const fingerprint=age<7?'very-new-account':'new-account-join-burst';const last=Number(s.alertFingerprints[fingerprint]||0);if(now-last>5*60*1000){await sendAuditLog(m.guild,makeEmbed('New-account risk signal','<@'+m.id+'> joined. '+why+'. Alert only; no automatic action was taken. Similar alerts are grouped for five minutes.',0xd6a85c)).catch(()=>{});s.alertFingerprints[fingerprint]=now;save();}}
  if(watch)await sendAuditLog(m.guild,makeEmbed('Watchlisted member joined','<@'+m.id+'> joined. Staff note: '+clean(watch.reason,400),0xd6a85c)).catch(()=>{});
 }catch(e){console.error('[chug-security] join check failed:',e?.message||e);}});
 client.on('guildAuditLogEntryCreate',(entry,guild)=>{try{if(!entry.targetId)return;if([AuditLogEvent.MemberBanAdd,AuditLogEvent.MemberKick].includes(entry.action)){addCase(guild,entry.targetId,entry.executorId,entry.action===AuditLogEvent.MemberBanAdd?'Ban':'Kick',entry.reason||'No reason supplied','Discord audit log');return;}if(entry.action===AuditLogEvent.MemberUpdate&&entry.changes?.some(x=>x.key==='communication_disabled_until'&&x.new)){addCase(guild,entry.targetId,entry.executorId,'Timeout',entry.reason||'No reason supplied','Discord audit log');}}catch(e){console.error('[chug-security] audit case capture failed:',e?.message||e);}});
 client.once('ready',()=>{setTimeout(async()=>{for(const g of client.guilds.cache.values()){try{const existing=await g.commands.fetch();const current=existing.find(x=>x.name==='chugsec');if(!current){await g.commands.create(definition());console.log('[chug-security] /chugsec registered in '+g.id);}else{await g.commands.edit(current.id,definition());console.log('[chug-security] /chugsec updated in '+g.id);}}catch(e){console.error('[chug-security] command registration failed:',e?.message||e);}}},8000);setInterval(async()=>{for(const g of client.guilds.cache.values()){const s=cfg(g.id);if(Date.now()-Number(s.lastWeeklyReport||0)<7*86400000)continue;const x=scan(g),cases=s.cases.filter(c=>Date.now()-new Date(c.at).getTime()<7*86400000),inc=s.incidents.filter(c=>Date.now()-new Date(c.at).getTime()<7*86400000);await sendAuditLog(g,makeEmbed('Weekly Chug security report','**Security score:** '+x.score+'/100\n**Permission findings:** '+x.findings.length+'\n**Cases this week:** '+cases.length+'\n**Incidents this week:** '+inc.length+'\n**Watchlisted members:** '+s.watchlist.length)).catch(()=>{});logEvent(g.id,'Weekly security report generated','info','Score '+x.score+'/100; '+cases.length+' cases; '+inc.length+' incidents.',client.user?.id);s.lastWeeklyReport=Date.now();save();}},6*60*60*1000);});
}
const originalLogin=Client.prototype.login;
Client.prototype.login=async function(token){install(this);return originalLogin.call(this,token);};
