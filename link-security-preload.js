import 'dotenv/config';
import fs from 'node:fs';
import { Client, EmbedBuilder, PermissionsBitField } from 'discord.js';

const DATA_FILE = process.env.RAILWAY_VOLUME_MOUNT_PATH
  ? (process.env.RAILWAY_VOLUME_MOUNT_PATH.endsWith('/') ? process.env.RAILWAY_VOLUME_MOUNT_PATH.slice(0,-1) : process.env.RAILWAY_VOLUME_MOUNT_PATH) + '/settings.json'
  : './settings.json';
const cache = new Map();
const inflight = new Map();
const GOOGLE_KEY = process.env.GOOGLE_SAFE_BROWSING_API_KEY || '';
const CACHE_MS = 10 * 60 * 1000;
const MAX_URLS_PER_MESSAGE = 8;
const GOOGLE_BATCH = 50;

// Known IP-logger / tracking services. This is intentionally a small, high-confidence list
// so ordinary links are not falsely removed. Safe Browsing is used when an API key is present.
const IP_LOGGER_HOSTS = new Set([
  'grabify.link', 'grabify.icu', 'grabify.rocks', 'grabify.org', 'grabify.click',
  'iplogger.com', 'iplogger.org', 'iplogger.co', 'iplogger.ru', 'iplogger.info',
  '2no.co', '2no.co', 'yip.su', 'ps3cfw.com', 'blasze.com', 'bmwforum.co',
  'iplis.ru', 'iplog.co', 'ip-tracker.org', 'iplogger.org'
]);

const SHORTENER_HOSTS = new Set([
  'bit.ly', 'tinyurl.com', 't.co', 'is.gd', 'cutt.ly', 'rb.gy', 'shorturl.at', 'rebrand.ly'
]);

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
function cfg(gid){if(!data[gid])data[gid]={};return data[gid];}
function isMod(member){return !!(member?.permissions?.has(PermissionsBitField.Flags.ManageGuild)||member?.permissions?.has(PermissionsBitField.Flags.ManageMessages)||member?.permissions?.has(PermissionsBitField.Flags.Administrator));}
function urlsFromText(text=''){
  const found=[];
  const re=/(?:https?:\/\/|www\.)[^\s<>]+/gi;
  for(const raw of text.match(re)||[]){
    const cleaned=raw.replace(/[)>\]}>,.!?]+$/,'');
    try{
      const normalized=cleaned.toLowerCase().startsWith('www.')?`https://${cleaned}`:cleaned;
      const u=new URL(normalized);
      if(!['http:','https:'].includes(u.protocol))continue;
      found.push({raw:cleaned,url:u});
    }catch{}
  }
  return [...new Map(found.map(x=>[x.url.href,x])).values()].slice(0,MAX_URLS_PER_MESSAGE);
}
function hostMatches(host,set){
  const h=host.toLowerCase().replace(/^www\./,'');
  for(const domain of set)if(h===domain||h.endsWith(`.${domain}`))return true;
  return false;
}
function localVerdict(item){
  const u=item.url, host=u.hostname.toLowerCase();
  if(hostMatches(host,IP_LOGGER_HOSTS))return 'IP logger / tracking service';
  const ipv4=/^(?:\\d{1,3}\\.){3}\\d{1,3}$/.test(host);
  const ipv6=host.includes(':');
  if(ipv4||ipv6)return 'direct IP-address URL';
  if(u.username||u.password)return 'URL contains embedded credentials';
  // Block obvious executable/download payloads only when the URL itself is clearly a file payload.
  if(/\.(?:exe|scr|msi|bat|cmd|ps1|vbs|vbe|jar|hta|apk|dmg|iso)(?:$|[?#])/i.test(u.pathname))return 'direct executable download';
  return null;
}
function cached(url){const x=cache.get(url);if(!x||Date.now()-x.time>CACHE_MS){cache.delete(url);return null;}return x.value;}
function put(url,value){cache.set(url,{value,time:Date.now()});if(cache.size>2000)cache.delete(cache.keys().next().value);}
async function safeBrowsing(urls){
  if(!GOOGLE_KEY||!urls.length)return new Map();
  const result=new Map();
  for(let i=0;i<urls.length;i+=GOOGLE_BATCH){
    const batch=urls.slice(i,i+GOOGLE_BATCH);
    try{
      const params=new URLSearchParams({key:GOOGLE_KEY,alt:'json'});
      for(const url of batch)params.append('urls',url);
      const res=await fetch('https://safebrowsing.googleapis.com/v5alpha1/urls:search?'+params.toString(),{method:'GET',headers:{accept:'application/json'}});
      if(!res.ok){
        const detail=await res.text().catch(()=>'');
        console.error('[link] Safe Browsing v5 URL lookup failed:',res.status,detail.slice(0,300));
        continue;
      }
      const body=await res.json();
      for(const threat of body.threats||[]){
        if(!threat.url)continue;
        const types=Array.isArray(threat.threatTypes)?threat.threatTypes:[];
        result.set(threat.url,types.join(', ')||'unsafe URL');
      }
    }catch(e){console.error('[link] Safe Browsing v5 request failed:',e?.message||e);}
  }
  return result;
}
async function reputation(urls){
  const verdicts=new Map(), missing=[];
  for(const url of urls){const hit=cached(url);if(hit)verdicts.set(url,hit);else missing.push(url);}
  if(missing.length){const safe=await safeBrowsing(missing);for(const url of missing){const v=safe.get(url)||null;put(url,v);verdicts.set(url,v);}}
  return verdicts;
}
async function audit(guild,title,body){
  const c=cfg(guild.id);const channelId=c.auditChannelId;if(!channelId)return;
  const ch=guild.channels.cache.get(channelId);if(!ch?.isTextBased())return;
  await ch.send({embeds:[new EmbedBuilder().setTitle(title).setDescription(body.slice(0,3900)).setColor(0xed4245).setTimestamp()]}).catch(()=>{});
}
function discordInvitesFromText(text=''){
  const matches=text.match(/(?:https?:\/\/)?(?:www\.)?(?:discord\.gg|discord(?:app)?\.com\/invite)\/[A-Za-z0-9-]+(?:\?[^\s<>]*)?/gi)||[];
  return matches.filter(raw=>{
    try{
      const url=new URL(/^https?:\/\//i.test(raw)?raw:'https://'+raw);
      return (url.hostname==='discord.gg'&&url.pathname.length>1)
        ||((url.hostname==='discord.com'||url.hostname==='discordapp.com')&&/^\/invite\/[A-Za-z0-9-]+$/i.test(url.pathname));
    }catch{return false;}
  });
}
async function inspect(message){
  if(!message?.guild||message.author?.bot)return;
  const text=message.content||'';
  const reasons=[];
  if(cfg(message.guild.id).antiInvite!==false){
    for(const invite of discordInvitesFromText(text))reasons.push({url:invite,reason:'Discord invite link'});
  }
  const links=urlsFromText(text);
  for(const item of links){
    const local=localVerdict(item);
    if(local&&!reasons.some(r=>r.url===item.raw))reasons.push({url:item.raw,reason:local});
  }
  const reputationUrls=links.filter(x=>!reasons.some(r=>r.url===x.raw)).map(x=>x.url.href);
  const safe=await reputation(reputationUrls);
  for(const item of links){
    const v=safe.get(item.url.href);
    if(v&&!reasons.some(r=>r.url===item.raw))reasons.push({url:item.raw,reason:'Google Safe Browsing: '+v});
  }
  if(!reasons.length)return;
  const deleted=await message.delete().then(()=>true).catch(()=>false);
  if(!deleted)return;
  await audit(message.guild,'🚫 Link deleted',message.author+' • **Channel:** <#'+message.channel.id+'>\nMessage ID: '+message.id+'\nReason: '+reasons.map(x=>x.reason+' — '+x.url).join('\n')+'\nMessage: '+(text||'[link/attachment]').slice(0,700).replaceAll(String.fromCharCode(96),'ˋ'));
}
export function installLinkSecurity(client){
  if(!client.__linkSecurityInstalled){
    client.__linkSecurityInstalled=true;
    client.on('messageCreate',m=>{void inspect(m).catch(e=>console.error('[link] scan failed:',e?.message||e));});
    client.on('messageUpdate',async(_old,m)=>{try{const fresh=await m.fetch().catch(()=>m);await inspect(fresh);}catch(e){console.error('[link] edit scan failed:',e?.message||e);}});
    if(!GOOGLE_KEY)console.warn('[link] GOOGLE_SAFE_BROWSING_API_KEY is not set; using local high-confidence link/IP-logger detection only.');
  }
}
