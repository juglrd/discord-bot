import 'dotenv/config';
import fs from 'node:fs';
import { Client, PermissionsBitField, SlashCommandBuilder, EmbedBuilder } from 'discord.js';
import OpenAI from 'openai';
import gifFrames from 'gif-frames';
import sharp from 'sharp';
import { sendAuditLog } from './audit-logs.js';

const openai = process.env.OPENAI_API_KEY ? new OpenAI({ apiKey: process.env.OPENAI_API_KEY, maxRetries: 0 }) : null;
const DATA_FILE = process.env.RAILWAY_VOLUME_MOUNT_PATH
  ? (process.env.RAILWAY_VOLUME_MOUNT_PATH.endsWith('/') ? process.env.RAILWAY_VOLUME_MOUNT_PATH.slice(0,-1) : process.env.RAILWAY_VOLUME_MOUNT_PATH) + '/settings.json'
  : './settings.json';
const DEFAULTS = { prefix: "'", nsfwFilter: true, goreFilter: true, auditChannelId: null, antiInvite: true, antiSpam: true, privacyProtection: false, privacyScope: 'both', warnings: {}, channelModes: {}, history: {}, modActions: [] };
function spamFingerprint(text=''){return norm(text).replace(/[^a-z0-9\s]/g,'').replace(/\s+/g,' ').trim();}
const cache = new Map(), userRate = new Map(), spam = new Map(), mentionSpam = new Map(), imageSpam = new Map(), repeatedSpam = new Map(), activeSpam = new Map(), historyRuntime = new Map(), imageFingerprints = new Map(), dashboard = new Map(), queue = [];
let active = 0;
const MAX_CONCURRENCY=1, USER_WINDOW=10000, USER_LIMIT=20, FLOOD_WINDOW=10000, FLOOD_LIMIT=15, MENTION_WINDOW=8000, MENTION_LIMIT=6, IMAGE_WINDOW=10000, IMAGE_LIMIT=6, MAX_QUEUE=100;
const IMAGE_TYPES=new Set(['image/jpeg','image/jpg','image/png','image/webp','image/gif']);
const GIF_FRAME_LIMIT=8, GIF_MAX_BYTES=15*1024*1024, REPEAT_WINDOW=15000, REPEAT_LIMIT=3, SIMILARITY_THRESHOLD=0.88, ACTIVE_SPAM_COOLDOWN=7000, MAX_HISTORY=100;
function load(){
  try{return JSON.parse(fs.readFileSync(DATA_FILE,'utf8'));}
  catch{
    if(process.env.RAILWAY_VOLUME_MOUNT_PATH){
      try{
        const legacy=JSON.parse(fs.readFileSync('./settings.json','utf8'));
        fs.writeFileSync(DATA_FILE,JSON.stringify(legacy,null,2));
        return legacy;
      }catch{}
    }
    return {};
  }
}
const data=globalThis.__juglrdBotSettings ??= load();
function save(){try{fs.writeFileSync(DATA_FILE,JSON.stringify(data,null,2));}catch(e){console.error('[mod] settings save failed:',e.message);}}
function cfg(gid){if(!data[gid])data[gid]=structuredClone(DEFAULTS);data[gid]={...DEFAULTS,...data[gid],warnings:data[gid].warnings||{},channelModes:data[gid].channelModes||{},history:data[gid].history||{}};return data[gid];}
function channelMode(gid,cid){return cfg(gid).channelModes?.[cid]||'normal';}
function recordModAction(gid,moderatorId,targetId,action){const c=cfg(gid);c.modActions.push({moderatorId,targetId,action,at:new Date().toISOString()});c.modActions=c.modActions.slice(-500);save();}
function addHistory(gid,uid,item){const c=cfg(gid),a=c.history[uid]||[];a.push({...item,at:item.at||new Date().toISOString()});c.history[uid]=a.slice(-MAX_HISTORY);save();}
function addEvent(gid,cid,type){const d=dashboard.get(gid)||{};d.byType=d.byType||{};d.byType[type]=(d.byType[type]||0)+1;d.byChannel=d.byChannel||{};d.byChannel[cid]=(d.byChannel[cid]||0)+1;dashboard.set(gid,d);}
function mod(member){return !!(member?.permissions.has(PermissionsBitField.Flags.ManageGuild)||member?.permissions.has(PermissionsBitField.Flags.ManageMessages)||member?.permissions.has(PermissionsBitField.Flags.Administrator));}
function norm(s=''){return s.normalize('NFKC').toLowerCase().replace(/[\u200B-\u200D\uFEFF]/g,'').replace(/[@4]/g,'a').replace(/3/g,'e').replace(/[1!]/g,'i').replace(/0/g,'o').replace(/5/g,'s').replace(/7/g,'t').replace(/\s+/g,' ').trim();}
function preview(s=''){return String(s).slice(0,700).replace(/`/g,'ˋ');}
function attachmentSummary(attachments=[]){return attachments.length?attachments.slice(0,8).map(a=>`\`${a.name||'attachment'}\` (${a.contentType||'unknown'})`).join(', '):'[none]';}
async function log(g,title,body,color=0x5865f2){
  await sendAuditLog(g,new EmbedBuilder().setTitle(title).setDescription(body.slice(0,3900)).setColor(color).setTimestamp());
}
function cached(k){const x=cache.get(k);if(!x||Date.now()-x.time>30000){cache.delete(k);return null;}return x.result;}
function put(k,result){cache.set(k,{result,time:Date.now()});if(cache.size>500)cache.delete(cache.keys().next().value);}
async function api(fn){for(let i=0;i<3;i++){try{return await fn();}catch(e){if(e?.status!==429)throw e;await new Promise(r=>setTimeout(r,Math.min(8000,1000*(i+1))));}}throw new Error('moderation API rate limited');}
function enqueue(fn){if(queue.length>=MAX_QUEUE)queue.shift();queue.push(fn);runQueue();}
async function runQueue(){if(active>=MAX_CONCURRENCY||!queue.length)return;active++;const fn=queue.shift();try{await fn();}catch(e){console.error('[mod] task failed:',e?.message||e);}finally{active--;runQueue();}}
function reasons(result,c){const x=result?.categories||{},s=result?.category_scores||{},r=[];if(c.nsfwFilter&&(x.sexual||x['sexual/minors']||s.sexual>=0.85||s['sexual/minors']>=0.20))r.push('NSFW/sexual content');if(c.goreFilter&&(x['violence/graphic']||s['violence/graphic']>=0.78))r.push('graphic violence/gore');return r;}
function extractGifUrls(text=''){const urls=[];const re=/https?:\/\/[^\s<>]+/gi;for(const raw of text.match(re)||[]){const url=raw.replace(/[)>\]}>,.!?]+$/,'');if(/\.gif(?:\?[^\s]*)?$/i.test(url)||/\b(?:tenor\.com|giphy\.com)\b/i.test(url))urls.push(url);}return [...new Set(urls)].slice(0,4);}
async function fetchBuffer(url){const res=await fetch(url,{redirect:'follow',headers:{'User-Agent':'Discord-Moderation-Bot/1.0'}});if(!res.ok)throw new Error(`GIF download failed: HTTP ${res.status}`);const len=Number(res.headers.get('content-length')||0);if(len>GIF_MAX_BYTES)throw new Error('GIF exceeds size limit');const buf=Buffer.from(await res.arrayBuffer());if(buf.length>GIF_MAX_BYTES)throw new Error('GIF exceeds size limit');return buf;}
async function analyzeGifFrames(url,c){if(!openai||!url)return [];const key=`gif:${url.split('?')[0]}`;const hit=cached(key);if(hit)return reasons(hit,c);try{const buf=await fetchBuffer(url);const frames=await gifFrames({url:buf,frames:'all',outputType:'png',cumulative:true});if(!frames?.length)return [];const indexes=[...new Set([0,Math.floor((frames.length-1)*.14),Math.floor((frames.length-1)*.29),Math.floor((frames.length-1)*.43),Math.floor((frames.length-1)*.57),Math.floor((frames.length-1)*.71),Math.floor((frames.length-1)*.86),frames.length-1])].slice(0,GIF_FRAME_LIMIT);const selected=indexes.map(i=>frames[i]);const inputs=[];for(const frame of selected){const png=frame.getImage();const resized=await sharp(png).resize({width:640,height:640,fit:'inside',withoutEnlargement:true}).png().toBuffer();inputs.push({type:'image_url',image_url:{url:`data:image/png;base64,${resized.toString('base64')}`}});}const r=await api(()=>openai.moderations.create({model:'omni-moderation-latest',input:inputs}));const result=r.results?.find(x=>reasons(x,c).length)||r.results?.[0];put(key,result||{});return reasons(result,c);}catch(e){console.error('[mod] GIF frame analysis:',e?.message||e);return [];}}
async function combinedModeration(text,attachments,c){
  if(!openai||(!c.nsfwFilter&&!c.goreFilter))return [];
  const images=attachments.filter(a=>a.contentType&&IMAGE_TYPES.has(a.contentType)&&a.contentType!=='image/gif').slice(0,8);
  const gifs=attachments.filter(a=>a.contentType==='image/gif'||/\.gif(?:\?|$)/i.test(a.url||''));
  const gifUrls=extractGifUrls(text);
  const key='mod:images|'+images.map(a=>a.url.split('?')[0]).join('|');
  const hit=cached(key);
  if(hit)return reasons(hit,c);
  // NSFW filtering is media-only: never classify ordinary message text for sexual content.
  // Keep text moderation for graphic gore only.
  if(text&&c.goreFilter){
    const r=await api(()=>openai.moderations.create({
      model:'omni-moderation-latest',
      input:[{type:'text',text:text.slice(0,4000)}]
    }));
    const result=r.results?.[0];
    const textReasons=reasons(result,{...c,nsfwFilter:false});
    if(textReasons.length)return textReasons;
  }
  if(images.length){
    const input=images.map(a=>({type:'image_url',image_url:{url:a.url}}));
    const r=await api(()=>openai.moderations.create({model:'omni-moderation-latest',input}));
    const result=r.results?.[0];
    const imageReasons=reasons(result,c);
    if(imageReasons.length)return imageReasons;
    put(key,result);
  }
  for(const a of gifs){
    const rr=await analyzeGifFrames(a.url,c);
    if(rr.length)return rr;
  }
  for(const url of gifUrls){
    if(!gifs.some(a=>a.url.split('?')[0]===url.split('?')[0])){
      const rr=await analyzeGifFrames(url,c);
      if(rr.length)return rr;
    }
  }
  return [];
}
async function aiContextCheck(text,c){if(!openai||!text||text.length<3||!c.goreFilter)return [];const key=`ctx:${norm(text)}`;const hit=cached(key);if(hit!==null)return Array.isArray(hit)?hit:[];try{const r=await api(()=>openai.responses.create({model:'gpt-6-luna',input:[{role:'system',content:'You are a strict Discord safety classifier. Return only JSON with nsfw and gore booleans. Classify the meaning and context of the text, not isolated words. nsfw=true only for sexually explicit or strongly sexual content; gore=true only for graphic descriptions of severe injury, mutilation, dismemberment, or explicit bloody violence. Do not flag ordinary profanity, insults, harmless numbers, news/history discussion, medical/educational discussion, game/movie references without graphic detail, or non-graphic fictional references.'},{role:'user',content:text.slice(0,2500)}],text:{format:{type:'json_schema',name:'safety',strict:true,schema:{type:'object',properties:{nsfw:{type:'boolean'},gore:{type:'boolean'}},required:['nsfw','gore'],additionalProperties:false}}}}));const result=JSON.parse(r.output_text||'{"nsfw":false,"gore":false}');const reasons=[];if(c.goreFilter&&result.gore)reasons.push('graphic violence/gore');put(key,reasons);return reasons;}catch(e){console.error('[mod] context classifier failed:',e?.message||e);return [];}}
async function repostScan(message){const key=message.guild.id+':'+message.author.id,arr=historyRuntime.get(key)||[],now=Date.now();while(arr.length&&now-arr[0].time>20000)arr.shift();const fp=spamFingerprint(message.content||'');const match=arr.find(x=>fp&&x.fp&&similarity(fp,x.fp)>=SIMILARITY_THRESHOLD);if(match){const deleted=await message.delete().then(()=>true).catch(()=>false);if(deleted){addHistory(message.guild.id,message.author.id,{type:'Delete-and-repost',channelId:message.channel.id,messageId:message.id,details:{reason:'Content closely matched a message recently deleted by the bot'}});addEvent(message.guild.id,message.channel.id,'Delete-and-repost');await log(message.guild,'🔁 Delete-and-repost blocked',message.author+' • **Channel:** <#'+message.channel.id+'>\n**Reason:** Closely matched content recently deleted by the bot.',0xed4245);}return deleted;}return false;}
const NSFW_LINK_DOMAINS = new Set([
  'pornhub.com','xvideos.com','xnxx.com','xhamster.com','redtube.com','youporn.com',
  'tube8.com','spankbang.com','eporner.com','hqporner.com','sex.com','chaturbate.com',
  'stripchat.com','myfreecams.com','livejasmin.com','onlyfans.com','fansly.com',
  'manyvids.com','fapello.com','rule34.xxx','e621.net','nhentai.net','hanime.tv'
]);
function containsNsfwLink(text=''){
  const candidates = String(text||'').match(/(?:https?:\/\/|www\.)[^\s<>]+|(?:^|[\s(])(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/[^\s<>]*)?/gi) || [];
  for (let raw of candidates) {
    raw = raw.replace(/[),.!?;:'"\]}]+$/,'');
    try {
      const url = new URL(/^https?:\/\//i.test(raw) ? raw : 'https://' + raw);
      const host = url.hostname.toLowerCase().replace(/^www\./,'');
      if ([...NSFW_LINK_DOMAINS].some(domain => host === domain || host.endsWith('.' + domain))) return host;
    } catch {}
  }
  return null;
}
async function blockNsfwLink(message){
  if(!message.guild||channelMode(message.guild.id,message.channel.id)==='off')return false;
  const nsfwHost=containsNsfwLink(message.content||'');
  if(!nsfwHost)return false;
  const deleted=await message.delete().then(()=>true).catch(e=>{console.error('[mod] NSFW link deletion failed:',e?.message||e);return false;});
  if(deleted){
    addHistory(message.guild.id,message.author.id,{type:'NSFW link',channelId:message.channel.id,messageId:message.id,details:{reason:'Link to a blocked adult-content domain: '+nsfwHost}});
    addEvent(message.guild.id,message.channel.id,'NSFW link');
    const d=dashboard.get(message.guild.id)||{};d.removed=(d.removed||0)+1;dashboard.set(message.guild.id,d);
    await log(message.guild,'🔞 Adult-content link removed',message.author+' • **Channel:** <#'+message.channel.id+'>\\n**Domain:** '+nsfwHost+'\\n**Action:** Message deleted.',0xed4245);
  }
  return true;
}
async function contentScan(message){
  if(!message.guild||channelMode(message.guild.id,message.channel.id)==='off')return;
  const c=cfg(message.guild.id);
  try{
    const text=message.content?.trim()||'',attachments=[...message.attachments.values()];

    const r=await combinedModeration(text,attachments,c);
    let reasonsFound=r;
    if(!reasonsFound.length&&text.length>=3)reasonsFound=await aiContextCheck(text,c);
    if(reasonsFound.length){
      const deleted=await message.delete().then(()=>true).catch(()=>false);
      if(deleted){
        const type=reasonsFound[0].startsWith('NSFW')?'NSFW':'Gore',fp=spamFingerprint(text),key=message.guild.id+':'+message.author.id;
        if(fp){const arr=historyRuntime.get(key)||[];arr.push({fp,time:Date.now()});historyRuntime.set(key,arr.slice(-5));}
        addHistory(message.guild.id,message.author.id,{type,channelId:message.channel.id,messageId:message.id,details:{reason:reasonsFound.join(' + '),confidence:r.length?'UNSAFE':'LIKELY UNSAFE'}});
        addEvent(message.guild.id,message.channel.id,type);
        const d=dashboard.get(message.guild.id)||{};
        d.removed=(d.removed||0)+1;
        dashboard.set(message.guild.id,d);
        await log(message.guild,'🛡️ Content deleted',message.author+' • **Channel:** <#'+message.channel.id+'>\n**Type:** '+type+'\n**Confidence:** '+(r.length?'UNSAFE':'LIKELY UNSAFE')+'\n**Reason:** '+reasonsFound.join(' + ')+'\n**Attachments:** '+attachmentSummary(attachments)+'\n**Message:** '+(preview(text)||'[attachment/GIF]'),0xed4245);
      }
      return;
    }
  }catch(e){console.error('[mod] content scan:',e?.message||e);}
}
function luhnValid(value){
  const digits=value.replace(/\D/g,'');
  if(digits.length<13||digits.length>19)return false;
  let sum=0,alt=false;
  for(let i=digits.length-1;i>=0;i--){let n=Number(digits[i]);if(alt){n*=2;if(n>9)n-=9;}sum+=n;alt=!alt;}
  return sum%10===0;
}
function privacyTextReasons(text=''){
  const reasons=[];
  if(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.test(text))reasons.push('email address');
  const ipv4=/\b(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\b/;
  if(ipv4.test(text))reasons.push('IP address');
  const ipv6=/(?<![\w:])(?:[A-F0-9]{1,4}:){2,7}[A-F0-9]{0,4}(?![\w:])/i;
  if(ipv6.test(text))reasons.push('IP address');
  const candidates=text.match(/(?:\d[ -]?){13,19}/g)||[];
  if(candidates.some(luhnValid))reasons.push('payment card number');
  return [...new Set(reasons)];
}
async function privacyImageReasons(attachments){
  if(!openai)return [];
  const images=attachments.filter(a=>(a.contentType&&IMAGE_TYPES.has(a.contentType))||/\.(?:png|jpe?g|webp)(?:\?|$)/i.test(a.url||'')).slice(0,4);
  const found=new Set();
  for(const attachment of images){
    try{
      const buf=await fetchBuffer(attachment.url),meta=await sharp(buf).metadata();
      if(!meta.width||!meta.height||meta.width*meta.height>40000000)continue;
      const image=await sharp(buf).rotate().resize({width:1600,height:1600,fit:'inside',withoutEnlargement:true}).jpeg({quality:82}).toBuffer();
      const dataUrl='data:image/jpeg;base64,'+image.toString('base64');
      const response=await api(()=>openai.responses.create({
        model:'gpt-6-luna',
        input:[{role:'system',content:'You are a privacy-safety OCR classifier. Inspect visible text in this image and determine only whether it visibly contains a personal email address, a public IPv4 or IPv6 address, or a payment card number. Do not return, quote, transcribe, store, or reveal any detected personal information. Ignore fictional examples, placeholder data, masked card numbers, and clearly synthetic sample values. Return only the requested JSON booleans.'},{role:'user',content:[{type:'input_text',text:'Does this image visibly expose any of the listed personal information?'},{type:'input_image',image_url:dataUrl}]}],
        text:{format:{type:'json_schema',name:'privacy_image_scan',strict:true,schema:{type:'object',properties:{email:{type:'boolean'},ip:{type:'boolean'},payment_card:{type:'boolean'}},required:['email','ip','payment_card'],additionalProperties:false}}}
      }));
      const parsed=JSON.parse(response.output_text||'{}');
      if(parsed.email)found.add('email address');
      if(parsed.ip)found.add('IP address');
      if(parsed.payment_card)found.add('payment card number');
    }catch(e){console.error('[privacy] image scan failed:',e?.message||e);}
  }
  return [...found];
}
async function privacyProtectionScan(message){
  const c=cfg(message.guild.id);
  if(!c.privacyProtection||channelMode(message.guild.id,message.channel.id)==='off')return false;
  const scope=c.privacyScope||'both',text=message.content||'',attachments=[...message.attachments.values()],reasons=[];
  if(scope==='text'||scope==='both')reasons.push(...privacyTextReasons(text));
  if((scope==='images'||scope==='both')&&attachments.length)reasons.push(...await privacyImageReasons(attachments));
  if(!reasons.length)return false;
  const deleted=await message.delete().then(()=>true).catch(()=>false);
  if(!deleted)return false;
  addHistory(message.guild.id,message.author.id,{type:'Privacy protection',channelId:message.channel.id,messageId:message.id,details:{reason:reasons.join(', '),contentWithheld:true}});
  addEvent(message.guild.id,message.channel.id,'Privacy protection');
  const d=dashboard.get(message.guild.id)||{};d.removed=(d.removed||0)+1;dashboard.set(message.guild.id,d);
  await log(message.guild,'🔒 Privacy protection: message removed',message.author+' • **Channel:** <#'+message.channel.id+'>\n**Detected:** '+reasons.join(', ')+'\n**Content:** withheld for privacy.',0xed4245);
  return true;
}
function rateLimited(gid,uid){const key=`${gid}:${uid}`,now=Date.now(),x=userRate.get(key)||[];while(x.length&&now-x[0]>USER_WINDOW)x.shift();if(x.length>=USER_LIMIT){userRate.set(key,x);return true;}x.push(now);userRate.set(key,x);return false;}
async function imageHash(url){try{const buf=await fetchBuffer(url);const raw=await sharp(buf,{animated:false}).resize(17,16,{fit:'fill'}).grayscale().raw().toBuffer();let bits='';for(let y=0;y<16;y++)for(let x=0;x<16;x++)bits+=raw[y*17+x]>raw[y*17+x+1]?'1':'0';return bits;}catch{return null;}}
function hashSimilarity(a,b){if(!a||!b||a.length!==b.length)return 0;let n=0;for(let i=0;i<a.length;i++)if(a[i]===b[i])n++;return n/a.length;}
async function imageSimilarity(message){const key=message.guild.id+':'+message.author.id,old=imageFingerprints.get(key)||[],fps=[];for(const a of [...message.attachments.values()].slice(0,8)){if(!IMAGE_TYPES.has(a.contentType)&&!/\.(?:png|jpe?g|webp|gif)(?:\?|$)/i.test(a.url||''))continue;const h=await imageHash(a.url);if(h)fps.push(h);}let best=0;for(const a of fps)for(const b of old)best=Math.max(best,hashSimilarity(a,b));imageFingerprints.set(key,[...old,...fps].slice(-16));return {best,fps};}
async function activeSpamScan(message){if(channelMode(message.guild.id,message.channel.id)==='off')return false;const key=message.guild.id+':'+message.author.id,st=activeSpam.get(key);if(!st||Date.now()>st.until){activeSpam.delete(key);return false;}const moderator=mod(message.member);const fp=spamFingerprint(message.content||''),textMatch=!moderator&&fp&&st.fps?.some(x=>similarity(fp,x)>=SIMILARITY_THRESHOLD);let imageMatch=false;if(message.attachments.size&&st.hashes?.length){const r=await imageSimilarity(message);imageMatch=r.fps.some(x=>st.hashes.some(y=>hashSimilarity(x,y)>=0.90));}if(!textMatch&&!imageMatch)return false;const deleted=await message.delete().then(()=>true).catch(()=>false);if(deleted){const type=imageMatch?'Image spam':'Repeated spam';addHistory(message.guild.id,message.author.id,{type,channelId:message.channel.id,messageId:message.id,details:{reason:'Matched active spam state'}});addEvent(message.guild.id,message.channel.id,type);await log(message.guild,'🔥 Active spam blocked',message.author+' • **Channel:** <#'+message.channel.id+'>\\n**Reason:** '+type,0xed4245);}return deleted;}
async function imageSpamScan(message){const c=cfg(message.guild.id);if(!c.antiSpam||!IMAGE_TYPES.size||channelMode(message.guild.id,message.channel.id)==='off')return false;const count=[...message.attachments.values()].filter(x=>IMAGE_TYPES.has(x.contentType)||/\.(?:png|jpe?g|webp|gif)(?:\?|$)/i.test(x.url||'')).length;if(!count)return false;const sim=await imageSimilarity(message);if(sim.best>=0.90){const deleted=await message.delete().then(()=>true).catch(()=>false);if(deleted){activeSpam.set(message.guild.id+':'+message.author.id,{fps:[],hashes:sim.fps,until:Date.now()+ACTIVE_SPAM_COOLDOWN});addHistory(message.guild.id,message.author.id,{type:'Image spam',channelId:message.channel.id,messageId:message.id,details:{reason:'Visually similar attachment ('+Math.round(sim.best*100)+'%)'}});addEvent(message.guild.id,message.channel.id,'Image spam');const d=dashboard.get(message.guild.id)||{};d.imageSpam=(d.imageSpam||0)+1;dashboard.set(message.guild.id,d);}return deleted;}const key=message.guild.id+':'+message.author.id,now=Date.now(),x=imageSpam.get(key)||[];x.push({message,count,time:now});while(x.length&&now-x[0].time>IMAGE_WINDOW)x.shift();imageSpam.set(key,x);const total=x.reduce((n,v)=>n+v.count,0);if(total<IMAGE_LIMIT)return false;let deleted=0;for(const v of x)if(await v.message.delete().then(()=>true).catch(()=>false))deleted++;imageSpam.delete(key);activeSpam.set(key,{fps:[],hashes:sim.fps,until:Date.now()+ACTIVE_SPAM_COOLDOWN});addHistory(message.guild.id,message.author.id,{type:'Image spam',channelId:message.channel.id,messageId:message.id,details:{reason:total+' images within '+IMAGE_WINDOW/1000+'s',messagesDeleted:deleted}});addEvent(message.guild.id,message.channel.id,'Image spam');const d=dashboard.get(message.guild.id)||{};d.imageSpam=(d.imageSpam||0)+1;dashboard.set(message.guild.id,d);return true;}
function similarity(a,b){if(!a||!b)return 0;if(a===b)return 1;const ta=new Set(a.split(' ').filter(Boolean)),tb=new Set(b.split(' ').filter(Boolean));if(!ta.size||!tb.size)return 0;let same=0;for(const t of ta)if(tb.has(t))same++;return same/(ta.size+tb.size-same);}
async function repeatedContentScan(message){const c=cfg(message.guild.id);if(!c.antiSpam||mod(message.member)||channelMode(message.guild.id,message.channel.id)==='off')return false;const fp=spamFingerprint(message.content||'');if(fp.length<8)return false;const key=message.guild.id+':'+message.author.id,now=Date.now();const x=repeatedSpam.get(key)||[];while(x.length&&now-x[0].time>REPEAT_WINDOW)x.shift();const match=x.find(v=>similarity(fp,v.fp)>=SIMILARITY_THRESHOLD);x.push({message,fp,time:now});repeatedSpam.set(key,x.slice(-8));if(!match)return false;const recent=x.slice(-REPEAT_LIMIT);if(recent.length<REPEAT_LIMIT)return false;let deleted=0;for(const v of recent)if(await v.message.delete().then(()=>true).catch(()=>false))deleted++;repeatedSpam.delete(key);activeSpam.set(key,{fps:[fp,match.fp],until:Date.now()+ACTIVE_SPAM_COOLDOWN});addHistory(message.guild.id,message.author.id,{type:'Repeated spam',channelId:message.channel.id,messageId:message.id,details:{reason:'Repeated or near-identical content',messagesDeleted:deleted}});addEvent(message.guild.id,message.channel.id,'Repeated spam');const d=dashboard.get(message.guild.id)||{};d.spam=(d.spam||0)+1;dashboard.set(message.guild.id,d);await log(message.guild,'📋 Repeated spam blocked',message.author+' • **Channel:** <#'+message.channel.id+'>\n**Messages deleted:** '+deleted+'\n**State:** active for '+ACTIVE_SPAM_COOLDOWN/1000+'s',0xed4245);return true;}
async function spamScan(message){const c=cfg(message.guild.id);if(!c.antiSpam||mod(message.member))return;if(await repeatedContentScan(message))return true;if(rateLimited(message.guild.id,message.author.id))return;const key=`${message.guild.id}:${message.author.id}`,now=Date.now();const x=spam.get(key)||[];x.push(message);while(x.length&&now-x[0].createdTimestamp>FLOOD_WINDOW)x.shift();spam.set(key,x);const mentions=message.mentions.users.size+message.mentions.roles.size+(message.mentions.everyone?5:0);const m=mentionSpam.get(key)||[];m.push({message,n:mentions,time:now});while(m.length&&now-m[0].time>MENTION_WINDOW)m.shift();mentionSpam.set(key,m);const mentionTotal=m.reduce((a,b)=>a+b.n,0);if(mentionTotal>=MENTION_LIMIT){for(const v of m)await v.message.delete().catch(()=>{});mentionSpam.delete(key);addHistory(message.guild.id,message.author.id,{type:'Mention spam',channelId:message.channel.id,messageId:message.id,details:{reason:mentionTotal+' mentions'}});addEvent(message.guild.id,message.channel.id,'Mention spam');const d=dashboard.get(message.guild.id)||{};d.spam=(d.spam||0)+1;dashboard.set(message.guild.id,d);await log(message.guild,'🚨 Mention spam blocked',`${message.author} • **Channel:** <#${message.channel.id}>\n**Mentions removed:** ${mentionTotal}\n**Trigger:** ${MENTION_LIMIT}+ mentions within ${MENTION_WINDOW/1000}s`,0xed4245);return true;}if(x.length>=FLOOD_LIMIT){const targets=x.slice(-30);let deleted=0;for(const m of targets)if(await m.delete().then(()=>true).catch(()=>false))deleted++;spam.delete(key);addHistory(message.guild.id,message.author.id,{type:'Flood',channelId:message.channel.id,messageId:message.id,details:{reason:FLOOD_LIMIT+'+ messages within '+FLOOD_WINDOW/1000+'s'}});addEvent(message.guild.id,message.channel.id,'Flood');const d=dashboard.get(message.guild.id)||{};d.spam=(d.spam||0)+1;dashboard.set(message.guild.id,d);await log(message.guild,'🌊 Flood blocked',`${message.author} • **Channel:** <#${message.channel.id}>\n**Messages deleted:** ${deleted}\n**Trigger:** ${FLOOD_LIMIT}+ messages within ${FLOOD_WINDOW/1000}s`,0xed4245);return true;}return false;}
function incidentWeight(at){const age=Math.max(0,Date.now()-new Date(at).getTime());if(age<7*86400000)return 1;if(age<30*86400000)return 0.75;if(age<90*86400000)return 0.4;return 0.1;}
function historyEmbed(gid,user){const items=(cfg(gid).history[user.id]||[]).slice(-10).reverse(),all=cfg(gid).history[user.id]||[];const weight=Math.round(Math.min(100,all.reduce((n,x)=>n+incidentWeight(x.at),0)*10));const timeline=items.map(x=>'• <t:'+Math.floor(new Date(x.at).getTime()/1000)+':R> — **'+x.type+'** — <#'+x.channelId+'>').join('\n')||'No incidents recorded.';return new EmbedBuilder().setTitle('🛡️ Moderation History — '+user.tag).setColor(0x5865f2).addFields({name:'Incidents',value:String(all.length),inline:true},{name:'Current activity weight',value:String(weight),inline:true},{name:'Recent incidents',value:timeline.slice(0,1024)}).setFooter({text:'Older incidents contribute less to the current activity weight.'});}
function whyEmbed(gid,user){const items=(cfg(gid).history[user.id]||[]).slice(-5).reverse();return new EmbedBuilder().setTitle('🔎 Why — '+user.tag).setColor(0x5865f2).setDescription(items.length?items.map(x=>'**'+x.type+'**\\n'+(x.details?.reason||'No reason recorded')).join('\\n\\n').slice(0,3900):'No recent incidents recorded.');}
function statsEmbed(gid){const d=dashboard.get(gid)||{},counts=d.byType||{},actions=cfg(gid).modActions||[],byStaff=new Map();for(const x of actions){const v=byStaff.get(x.moderatorId)||{total:0,actions:{}};v.total++;v.actions[x.action]=(v.actions[x.action]||0)+1;byStaff.set(x.moderatorId,v);}const staff=[...byStaff.entries()].sort((a,b)=>b[1].total-a[1].total).slice(0,8).map(([id,v],n)=>'**'+(n+1)+'.** <@'+id+'> — '+v.total+' actions').join('\\n')||'No moderator actions recorded yet.';return new EmbedBuilder().setTitle('📊 Moderator activity').setColor(0x25242a).addFields({name:'MODERATION ACTIONS',value:String(actions.length),inline:true},{name:'CONTENT SCANS',value:String(d.scans||0),inline:true},{name:'REMOVED CONTENT',value:String(d.removed||0),inline:true},{name:'STAFF LEADERBOARD',value:staff},{name:'CONTENT DETECTION BREAKDOWN',value:Object.entries(counts).map(([k,v])=>'**'+k+':** '+v).join('\\n').slice(0,1024)||'None'}).setFooter({text:'Tracks Chug moderation commands since this feature was enabled.'});}
function panelEmbed(gid){const c=cfg(gid),d=dashboard.get(gid)||{};return new EmbedBuilder().setTitle('🛡️ Moderation dashboard').setColor(0x5865f2).addFields({name:'Prefix',value:`\`${c.prefix}\``,inline:true},{name:'NSFW',value:c.nsfwFilter?'🟢 On':'🔴 Off',inline:true},{name:'Gore',value:c.goreFilter?'🟢 On':'🔴 Off',inline:true},{name:'Anti-spam/flood',value:c.antiSpam?'🟢 On':'🔴 Off',inline:true},{name:'Scans',value:String(d.scans||0),inline:true},{name:'Removed',value:String(d.removed||0),inline:true},{name:'Spam events',value:String(d.spam||0),inline:true},{name:'Image spam',value:String(d.imageSpam||0),inline:true},);}
export async function scanConfessionSubmission(guildId,text='',attachment=null){
  if(!openai)return {available:false,reasons:[]};
  const c=cfg(guildId);
  const attachments=attachment?[{url:attachment.url,contentType:attachment.contentType,name:attachment.name||'confession-image'}]:[];
  const found=await combinedModeration(String(text||''),attachments,c);
  return {available:true,reasons:found};
}

export function installModeration(client){
  if(client.__advancedModerationInstalled)return;
  client.__advancedModerationInstalled=true;
  client.on('messageCreate',async m=>{
    if(!m.inGuild()||m.author.bot)return;
    const d=dashboard.get(m.guild.id)||{};
    d.scans=(d.scans||0)+1;
    dashboard.set(m.guild.id,d);
    if(await blockNsfwLink(m))return;
    if(await privacyProtectionScan(m))return;
    if(await activeSpamScan(m))return;
    const imageBlocked=await imageSpamScan(m);
    if(imageBlocked)return;
    const reposted=await repostScan(m);
    if(reposted)return;
    const blocked=await spamScan(m);
    if(!blocked)enqueue(()=>contentScan(m));
  });
  client.on('messageUpdate',async(oldM,newM)=>{
    if(!newM.inGuild()||newM.author?.bot)return;
    await newM.fetch().catch(()=>{});
    if(await blockNsfwLink(newM))return;
    if(await privacyProtectionScan(newM))return;
    if(newM.content!==oldM.content&&await activeSpamScan(newM))return;
    enqueue(()=>contentScan(newM));
  });
  globalThis.__juglrdModerationInteractionHandler=async i=>{
    if(!i.isChatInputCommand()||!i.inGuild())return;
    if(i.commandName!=='blacklist'&&globalThis.__juglrdCommandGuard?.isBlacklisted(i.guild.id,i.user.id))return i.reply({content:"❌ You are command blacklisted and cannot use this bot's commands.",ephemeral:true}).catch(()=>{});
    if(i.commandName==='modpanel'||i.commandName==='modstats'||i.commandName==='history'||i.commandName==='cases'||i.commandName==='why'||i.commandName==='channelmode'||i.commandName==='privacyprotection'){
      if(!mod(i.member))return i.reply({content:'❌ Moderator permission required.',ephemeral:true});
      if(i.commandName==='privacyprotection'){
        const c=cfg(i.guild.id),state=i.options.getString('state',true),scope=i.options.getString('scope',true);
        c.privacyProtection=state==='on';c.privacyScope=scope;save();
        return i.reply({embeds:[new EmbedBuilder().setTitle('Privacy Protection').setColor(0x25242a).setDescription('Automatic removal of exposed personal information is now **'+(c.privacyProtection?'enabled':'disabled')+'**.').addFields({name:'STATUS',value:c.privacyProtection?'Enabled':'Disabled',inline:true},{name:'SCAN SCOPE',value:scope==='both'?'Text and images':scope==='images'?'Images only':'Text only',inline:true},{name:'DETECTS',value:'Email addresses\nIP addresses\nPayment card numbers'}).setFooter({text:'Detected content is never copied into moderation logs.'})],ephemeral:true});
      }
      if(i.commandName==='modpanel')return i.reply({embeds:[panelEmbed(i.guild.id)],ephemeral:true});
      if(i.commandName==='modstats')return i.reply({embeds:[statsEmbed(i.guild.id)],ephemeral:true});
      const user=i.options.getUser('user');
      if(i.commandName==='history'||i.commandName==='cases')return i.reply({embeds:[historyEmbed(i.guild.id,user)],ephemeral:true});
      if(i.commandName==='why')return i.reply({embeds:[whyEmbed(i.guild.id,user)],ephemeral:true});
      const mode=i.options.getString('mode'),c=cfg(i.guild.id);
      c.channelModes[i.channel.id]=mode;
      save();
      return i.reply({content:'Channel detection mode set to '+mode+'.',ephemeral:true});
    }
  };
  console.log('[mod] moderation installed');
}
