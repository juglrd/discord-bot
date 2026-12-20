import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { getDashboardEvents } from './dashboard-events.js';

const GUILD_ID = '1501550544966127759';
const WIDGET_URL = 'https://discord.com/api/guilds/1501550544966127759/widget.json';
let widgetCache = { value: null, at: 0 };

const PAGE = String.raw`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="theme-color" content="#101114"><title>Chug Analytics</title>
<style>
:root,[data-theme=dark]{color-scheme:dark;--bg:#101114;--panel:#191b20;--panel2:#22252b;--ink:#f4f4f6;--muted:#9a9ca6;--line:#2a2d34;--accent:#e8e8ed;--green:#30a46c;--orange:#d99537;--red:#df626b;--blue:#668de0;--shadow:0 8px 30px #0004}
[data-theme=light]{color-scheme:light;--bg:#f5f5f7;--panel:#fff;--panel2:#f0f0f3;--ink:#17181c;--muted:#858791;--line:#e8e8ed;--accent:#24252b;--shadow:0 8px 30px #2222}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:550 14px -apple-system,BlinkMacSystemFont,"SF Pro Display","SF Pro Text","Helvetica Neue",Arial,sans-serif;letter-spacing:-.02em}
button{font:inherit;cursor:pointer}.app{min-height:100vh;display:grid;grid-template-columns:244px minmax(0,1fr)}
.side{position:sticky;top:0;height:100vh;padding:25px 16px;border-right:1px solid var(--line);background:var(--panel);display:flex;flex-direction:column}
.brand{display:flex;align-items:center;gap:11px;padding:0 9px 28px}.logo{width:36px;height:36px;border-radius:12px;background:#22242a;color:#fff;display:grid;place-items:center;font-weight:800;font-size:17px;overflow:hidden}.logo img{width:100%;height:100%;display:block;object-fit:cover}.brand strong{font-size:16px;letter-spacing:-.04em}.brand small{display:block;color:var(--muted);font-size:11px;margin-top:3px}
.navlabel{padding:15px 10px 8px;color:var(--muted);font-size:10px;font-weight:700;letter-spacing:.12em;text-transform:uppercase}
.nav{display:flex;flex-direction:column;gap:4px}.nav button{border:0;background:transparent;color:var(--muted);text-align:left;padding:11px 12px;border-radius:11px;display:flex;align-items:center;gap:12px;font-weight:550}.nav button.active,.nav button:hover{background:var(--panel2);color:var(--ink)}.ico{width:17px;text-align:center;font-size:15px}
.sidebottom{margin-top:auto}.serverchip{padding:12px;border:1px solid var(--line);border-radius:13px;display:flex;gap:10px;align-items:center;margin-bottom:12px}.servericon{width:34px;height:34px;border-radius:11px;background:var(--panel2);display:grid;place-items:center;font-weight:700}.serverchip small{display:block;color:var(--muted);margin-top:3px;font-size:11px}
.main{min-width:0;padding:28px clamp(18px,3vw,44px) 45px;max-width:1600px;width:100%;margin:0 auto}.top{display:flex;align-items:center;justify-content:space-between;gap:14px;margin-bottom:28px}.crumb{color:var(--muted);font-size:12px;margin-bottom:6px}.top h1{font-size:27px;margin:0;letter-spacing:-.055em}.actions{display:flex;align-items:center;gap:9px}.pillbtn{border:1px solid var(--line);background:var(--panel);color:var(--ink);padding:9px 13px;border-radius:11px}.pillbtn:hover{background:var(--panel2)}.live{display:flex;align-items:center;gap:7px;color:var(--green);font-size:12px;font-weight:650}.dot{width:7px;height:7px;border-radius:50%;background:currentColor;box-shadow:0 0 0 4px color-mix(in srgb,currentColor 12%,transparent)}
.grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:14px}.card{background:var(--panel);border:1px solid var(--line);border-radius:17px;padding:18px;box-shadow:var(--shadow);min-width:0}.statlabel{color:var(--muted);font-size:12px;font-weight:550;display:flex;align-items:center;justify-content:space-between}.statvalue{font-size:28px;font-weight:720;letter-spacing:-.06em;margin:12px 0 4px}.statfoot{font-size:11px;color:var(--muted)}.staticon{width:30px;height:30px;border-radius:10px;background:var(--panel2);display:grid;place-items:center;color:var(--muted)}
.sectionhead{display:flex;justify-content:space-between;align-items:center;margin:25px 0 13px}.sectionhead h2{font-size:15px;margin:0;letter-spacing:-.03em}.sectionhead span{color:var(--muted);font-size:11px}
.twocol{display:grid;grid-template-columns:minmax(0,1.45fr) minmax(280px,1fr);gap:14px}.chartwrap{height:210px;position:relative}.chartwrap svg{width:100%;height:100%;overflow:visible}.chartlegend{display:flex;gap:15px;flex-wrap:wrap;margin-top:10px}.legend{display:flex;align-items:center;gap:6px;color:var(--muted);font-size:11px}.swatch{width:8px;height:8px;border-radius:3px}
.donutrow{display:flex;align-items:center;gap:24px;min-height:205px}.donut{width:158px;height:158px;border-radius:50%;position:relative;flex:none;background:conic-gradient(var(--green) 0 40%,var(--orange) 40% 70%,var(--red) 70% 82%,var(--blue) 82% 100%)}.donut:after{content:"";position:absolute;inset:22px;background:var(--panel);border-radius:50%}.donutcenter{position:absolute;inset:0;z-index:1;display:grid;place-content:center;text-align:center}.donutcenter strong{font-size:24px;letter-spacing:-.06em}.donutcenter span{font-size:10px;color:var(--muted);margin-top:3px}
.table{width:100%;border-collapse:collapse}.table th{text-align:left;color:var(--muted);font-size:10px;text-transform:uppercase;letter-spacing:.09em;font-weight:650;padding:10px 8px;border-bottom:1px solid var(--line)}.table td{padding:12px 8px;border-bottom:1px solid var(--line);font-size:12px}.table tr:last-child td{border:0}.tag{display:inline-flex;padding:4px 8px;border-radius:20px;background:var(--panel2);font-size:10px;color:var(--muted);font-weight:650}.tag.success{color:var(--green)}.tag.warning{color:var(--orange)}.tag.danger{color:var(--red)}
.healthlist{display:grid;gap:15px}.healthitem{display:flex;justify-content:space-between;gap:12px;align-items:center}.healthitem span{color:var(--muted);font-size:12px}.healthitem strong{font-size:12px}.bar{height:6px;background:var(--panel2);border-radius:9px;overflow:hidden;margin-top:7px}.bar i{display:block;height:100%;background:var(--blue);border-radius:9px}
.page{display:none}.page.active{display:block}.empty{text-align:center;padding:38px;color:var(--muted);font-size:12px}.muted{color:var(--muted)}.footerline{font-size:11px;color:var(--muted);margin-top:20px;display:flex;justify-content:space-between}
.login{min-height:100vh;display:grid;place-items:center;padding:20px}.loginbox{width:min(410px,100%);background:var(--panel);border:1px solid var(--line);border-radius:24px;padding:34px;box-shadow:var(--shadow);text-align:center}.loginbox .logo{margin:0 auto 20px;width:52px;height:52px;font-size:22px}.loginbox h1{font-size:26px;letter-spacing:-.06em;margin:0 0 8px}.loginbox p{color:var(--muted);line-height:1.6;margin:0 0 24px}.discordbtn{display:block;background:#5865f2;color:white;text-decoration:none;border-radius:12px;padding:13px;font-weight:650}.loginbox small{display:block;color:var(--muted);font-size:10px;margin-top:18px}
@media(max-width:1000px){.grid{grid-template-columns:repeat(2,minmax(0,1fr))}.twocol{grid-template-columns:1fr}}
@media(max-width:700px){.app{grid-template-columns:1fr}.side{position:relative;height:auto;padding:14px;border-right:0;border-bottom:1px solid var(--line)}.brand{padding:0 4px 12px}.navlabel,.sidebottom{display:none}.nav{flex-direction:row;overflow:auto}.nav button{white-space:nowrap;padding:9px}.main{padding:20px 14px}.top h1{font-size:23px}.grid{gap:9px}.card{padding:14px;border-radius:14px}.statvalue{font-size:24px}.donutrow{gap:15px}.donut{width:125px;height:125px}.donut:after{inset:18px}.table th,.table td{padding:10px 5px;font-size:10px}}
body{font-weight:550;background:radial-gradient(ellipse at 82% -12%,color-mix(in srgb,var(--blue) 10%,transparent),transparent 36%),var(--bg)}.brand strong,.top h1,.sectionhead h2{font-weight:800}.top h1{letter-spacing:-.065em}.nav button{font-weight:700;transition:background .18s ease,transform .18s ease}.nav button:hover{transform:translateX(2px)}.card{border-radius:20px;box-shadow:0 12px 36px #0000000d;background:linear-gradient(155deg,var(--panel),color-mix(in srgb,var(--panel) 93%,var(--blue)))}.statvalue{font-weight:850;letter-spacing:-.07em}.statlabel{font-weight:700}.sectionhead h2{font-size:16px}.pillbtn{font-weight:700;transition:transform .18s ease,background .18s ease}.pillbtn:hover{transform:translateY(-1px)}.table td{font-size:13px}.tag{font-weight:750;letter-spacing:.01em}.loginbox h1{font-weight:850}.loginbox p{font-weight:550}.page.active{animation:pageIn .22s ease}@keyframes pageIn{from{opacity:.55;transform:translateY(4px)}to{opacity:1;transform:translateY(0)}}.wide-table{overflow:auto}.mini-kpi{display:flex;align-items:center;justify-content:space-between;padding:13px 0;border-bottom:1px solid var(--line)}.mini-kpi:last-child{border:0}.mini-kpi span{color:var(--muted);font-size:12px;font-weight:650}.mini-kpi strong{font-size:13px;font-weight:800}\n</style></head>
<body>
<div id="root"><div class="login"><div class="loginbox"><div class="logo"><img src="__BOT_AVATAR_URL__" alt="Chug bot"></div><h1>Chug Analytics</h1><p>Your server, bot activity and security insights in one private place.</p><a class="discordbtn" href="/auth/discord">Continue with Discord</a><small>Private access · Discord authentication</small></div></div></div>
<script>
var data=null,active='overview',theme=localStorage.getItem('chug-theme')||'dark';
document.documentElement.setAttribute('data-theme',theme==='dark'?'dark':'light');
function esc(s){return String(s==null?'—':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})}
function fmt(n){return Number(n||0).toLocaleString()}
function duration(s){s=Math.max(0,Math.floor(s||0));var d=Math.floor(s/86400),h=Math.floor(s%86400/3600),m=Math.floor(s%3600/60);return (d?d+'d ':'')+(h?h+'h ':'')+m+'m'}
function shell(){document.getElementById('root').innerHTML='<div class="app"><aside class="side"><div class="brand"><div class="logo"><img src="__BOT_AVATAR_URL__" alt="Chug bot"></div><div><strong>Chug Analytics</strong><small>Private monitoring</small></div></div><div class="navlabel">Workspace</div><nav class="nav">'+[['overview','◫','Overview'],['server','◉','Server'],['moderation','⌁','Moderation'],['confessions','✳','Confessions'],['skulls','☠','Skull economy'],['logs','≡','Audit logs'],['security','◇','Security'],['system','⌘','System health']].map(function(x){return '<button data-page="'+x[0]+'" class="'+(active===x[0]?'active':'')+'"><span class="ico">'+x[1]+'</span>'+x[2]+'</button>'}).join('')+'</nav><div class="sidebottom"><div class="serverchip"><div class="servericon">⌂</div><div><strong id="sideServer">Your server</strong><small id="sideMembers">Connecting…</small></div></div><button class="pillbtn" id="logout" style="width:100%">Sign out</button></div></aside><main class="main"><header class="top"><div><div class="crumb">CHUG / <span id="crumb">OVERVIEW</span></div><h1 id="pageTitle">Overview</h1></div><div class="actions"><div class="live"><i class="dot"></i><span id="botStatus">Checking</span></div><button class="pillbtn" id="themeBtn">◐</button><button class="pillbtn" id="refreshBtn">↻ Refresh</button></div></header><section id="page-overview" class="page active"></section><section id="page-server" class="page"></section><section id="page-moderation" class="page"></section><section id="page-confessions" class="page"></section><section id="page-skulls" class="page"></section><section id="page-logs" class="page"></section><section id="page-security" class="page"></section><section id="page-system" class="page"></section><div class="footerline"><span>Chug Analytics · Private</span><span id="updated">Waiting for data…</span></div></main></div>';
document.querySelectorAll('[data-page]').forEach(function(b){b.onclick=function(){active=b.dataset.page;render()}});document.getElementById('themeBtn').onclick=function(){theme=theme==='dark'?'light':'dark';localStorage.setItem('chug-theme',theme);document.documentElement.setAttribute('data-theme',theme==='dark'?'dark':'light')};document.getElementById('refreshBtn').onclick=load;document.getElementById('logout').onclick=function(){location.href='/logout'};}
function card(label,value,foot,icon){return '<div class="card"><div class="statlabel">'+esc(label)+'<span class="staticon">'+icon+'</span></div><div class="statvalue">'+value+'</div><div class="statfoot">'+esc(foot)+'</div></div>'}
function section(title,sub){return '<div class="sectionhead"><h2>'+title+'</h2><span>'+sub+'</span></div>'}
function empty(msg){return '<div class="empty">'+esc(msg)+'</div>'}
function lineChart(points){var w=600,h=190,p=20,max=Math.max(1,...points.map(function(x){return x.value}));var coords=points.map(function(x,i){return [p+i*(w-2*p)/Math.max(1,points.length-1),h-p-(x.value/max)*(h-2*p)]});var path=coords.map(function(c,i){return (i?'L':'M')+c[0]+','+c[1]}).join(' ');var area=path+' L'+(w-p)+','+(h-p)+' L'+p+','+(h-p)+' Z';return '<svg viewBox="0 0 '+w+' '+h+'" role="img"><defs><linearGradient id="fill" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#7897e8" stop-opacity=".25"/><stop offset="1" stop-color="#7897e8" stop-opacity="0"/></linearGradient></defs>'+[.25,.5,.75].map(function(v){return '<line x1="'+p+'" y1="'+(h-p-v*(h-2*p))+'" x2="'+(w-p)+'" y2="'+(h-p-v*(h-2*p))+'" stroke="var(--line)" stroke-dasharray="3 5"/>'}).join('')+'<path d="'+area+'" fill="url(#fill)"/><path d="'+path+'" fill="none" stroke="#7897e8" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>'+coords.map(function(c){return '<circle cx="'+c[0]+'" cy="'+c[1]+'" r="3" fill="#7897e8"/>'}).join('')+'</svg>'}
function donut(counts){var vals=[counts.ban||0,counts.kick||0,counts.timeout||0,counts.warn||0],sum=vals.reduce(function(a,b){return a+b},0),colors=['#df626b','#d99537','#668de0','#30a46c'],start=0,parts=[];vals.forEach(function(v,i){var end=sum?start+v/sum*100:0;parts.push(colors[i]+' '+start+'% '+end+'%');start=end});return '<div class="donut" style="background:conic-gradient('+(sum?parts.join(','):'var(--panel2) 0 100%')+')"><div class="donutcenter"><strong>'+fmt(sum)+'</strong><span>MOD ACTIONS</span></div></div>'}
function confessionRows(items){if(!items.length)return empty('No confession records yet.');return '<div class="wide-table"><table class="table"><thead><tr><th>Reference</th><th>Status</th><th>Reports</th><th>Actions</th><th>Submitted</th></tr></thead><tbody>'+items.map(function(x){return '<tr><td><strong>#'+esc(x.reference)+'</strong></td><td><span class="tag '+(x.status==='approved'?'success':x.status==='removed'?'danger':'warning')+'">'+esc(x.status)+'</span></td><td>'+fmt(x.reports)+'</td><td>'+fmt(x.actions)+'</td><td>'+esc(new Date(x.createdAt).toLocaleString())+'</td></tr>'}).join('')+'</tbody></table></div>'}\nfunction skullRows(items){if(!items.length)return empty('No skull balances have been recorded yet.');return '<table class="table"><thead><tr><th>Rank</th><th>Member</th><th>Skulls</th></tr></thead><tbody>'+items.map(function(x,i){return '<tr><td><strong>#'+(i+1)+'</strong></td><td>'+esc(x.name)+'</td><td><strong>'+fmt(x.total)+'</strong></td></tr>'}).join('')+'</tbody></table>'}\nfunction eventRows(events){if(!events.length)return empty('No recorded events yet. New events will appear here.');return '<table class="table"><thead><tr><th>Event</th><th>Category</th><th>Severity</th><th>Time</th></tr></thead><tbody>'+events.map(function(e){return '<tr><td><strong>'+esc(e.title)+'</strong><div class="muted">'+esc(e.description||'')+'</div></td><td>'+esc(e.category)+'</td><td><span class="tag '+esc(e.severity)+'">'+esc(e.severity)+'</span></td><td>'+esc(new Date(e.at).toLocaleString())+'</td></tr>'}).join('')+'</tbody></table>'}
function render(){if(!data)return;shell();document.querySelectorAll('[data-page]').forEach(function(b){b.classList.toggle('active',b.dataset.page===active)});document.querySelectorAll('.page').forEach(function(p){p.classList.toggle('active',p.id==='page-'+active)});var titles={overview:'Overview',server:'Server',moderation:'Moderation',confessions:'Confessions',skulls:'Skull economy',logs:'Audit logs',security:'Security',system:'System health'};document.getElementById('pageTitle').textContent=titles[active];document.getElementById('crumb').textContent=active.toUpperCase();document.getElementById('botStatus').textContent=data.bot.online?'Bot online':'Bot offline';document.getElementById('botStatus').style.color=data.bot.online?'var(--green)':'var(--red)';document.getElementById('sideServer').textContent=data.server.name||'Your server';document.getElementById('sideMembers').textContent=fmt(data.server.members)+' members';
var mods=data.moderation.counts,health=data.health,ev=data.events;
document.getElementById('page-overview').innerHTML='<div class="grid">'+card('Server members',fmt(data.server.members),'Discord server member count','♙')+card('Moderation actions',fmt(data.moderation.total),'Recorded by Chug','⌁')+card('Confessions',fmt(data.confessions.total),fmt(data.confessions.pending)+' awaiting review','✳')+card('Total skulls',fmt(data.skulls.total),'Community balance total','☠')+'</div>'+section('Activity overview','Recent recorded events')+'<div class="twocol"><div class="card"><div class="statlabel">Event activity <span>Last 7 days</span></div><div class="chartwrap">'+lineChart(data.activity)+'</div><div class="chartlegend"><span class="legend"><i class="swatch" style="background:#7897e8"></i>Recorded events</span></div></div><div class="card"><div class="statlabel">Moderation breakdown <span>All recorded</span></div><div class="donutrow">'+donut(mods)+'<div class="healthlist">'+[['Bans',mods.ban,'#df626b'],['Kicks',mods.kick,'#d99537'],['Timeouts',mods.timeout,'#668de0'],['Warnings',mods.warn,'#30a46c']].map(function(x){return '<div class="healthitem"><span><i class="swatch" style="display:inline-block;background:'+x[2]+'"></i> '+x[0]+'</span><strong>'+fmt(x[1])+'</strong></div>'}).join('')+'</div></div></div></div>'+section('Latest events','Live feed')+'<div class="card">'+eventRows(ev.slice(0,6))+'</div>';
document.getElementById('page-server').innerHTML='<div class="grid">'+card('Members',fmt(data.server.members),'Server member count','♙')+card('Online now',fmt(data.server.online),'Widget presence','◉')+card('Channels',fmt(data.server.channels),'Visible in server widget','▤')+card('Bot connection',data.bot.online?'Connected':'Offline','Discord gateway','⌘')+'</div>'+section('Server information','Discord widget API')+'<div class="card"><div class="healthlist"><div class="healthitem"><span>Server name</span><strong>'+esc(data.server.name)+'</strong></div><div class="healthitem"><span>Server ID</span><strong>'+GUILD+'</strong></div><div class="healthitem"><span>Widget status</span><strong class="tag '+(data.server.widgetAvailable?'success':'warning')+'">'+(data.server.widgetAvailable?'Connected':'Unavailable')+'</strong></div><div class="healthitem"><span>Last refreshed</span><strong>'+esc(new Date(data.generatedAt).toLocaleTimeString())+'</strong></div></div></div>';
document.getElementById('page-moderation').innerHTML='<div class="grid">'+card('Total actions',fmt(data.moderation.total),'Recorded moderation actions','⌁')+card('Warnings',fmt(mods.warn),'Recorded warnings','!')+card('Timeouts',fmt(mods.timeout),'Recorded timeouts','◷')+card('Bans & kicks',fmt(mods.ban+mods.kick),'Combined actions','⊘')+'</div>'+section('Action distribution','All recorded moderation')+'<div class="twocol"><div class="card"><div class="donutrow">'+donut(mods)+'<div class="healthlist">'+[['Bans',mods.ban],['Kicks',mods.kick],['Timeouts',mods.timeout],['Warnings',mods.warn]].map(function(x){return '<div class="healthitem"><span>'+x[0]+'</span><strong>'+fmt(x[1])+'</strong></div>'}).join('')+'</div></div></div><div class="card"><div class="statlabel">Recent moderation cases</div>'+eventRows(data.moderation.recent)+'</div></div>';
document.getElementById('page-confessions').innerHTML='<div class="grid">'+card('Total confessions',fmt(data.confessions.total),'All tracked submissions','✳')+card('Awaiting review',fmt(data.confessions.pending),'Pending moderation','◷')+card('Approved',fmt(data.confessions.approved),'Approved submissions','✓')+card('Removed',fmt(data.confessions.removed),'Removed submissions','⊘')+'</div>'+section('Confession health','Submission and moderation overview')+'<div class="twocol"><div class="card"><div class="mini-kpi"><span>Reported submissions</span><strong>'+fmt(data.confessions.reported)+'</strong></div><div class="mini-kpi"><span>Average reports per submission</span><strong>'+(data.confessions.total?(data.confessions.reported/data.confessions.total).toFixed(2):'0.00')+'</strong></div><div class="mini-kpi"><span>Pending review rate</span><strong>'+(data.confessions.total?Math.round(data.confessions.pending/data.confessions.total*100):0)+'%</strong></div></div><div class="card"><div class="statlabel">Review status mix</div><div class="healthlist" style="margin-top:18px"><div class="healthitem"><span>Pending</span><strong>'+fmt(data.confessions.pending)+'</strong></div><div class="bar"><i style="width:'+(data.confessions.total?data.confessions.pending/data.confessions.total*100:0)+'%;background:var(--orange)"></i></div><div class="healthitem"><span>Approved</span><strong>'+fmt(data.confessions.approved)+'</strong></div><div class="bar"><i style="width:'+(data.confessions.total?data.confessions.approved/data.confessions.total*100:0)+'%;background:var(--green)"></i></div><div class="healthitem"><span>Removed</span><strong>'+fmt(data.confessions.removed)+'</strong></div><div class="bar"><i style="width:'+(data.confessions.total?data.confessions.removed/data.confessions.total*100:0)+'%;background:var(--red)"></i></div></div></div></div>'+section('Recent submissions','Latest 30 confession records')+'<div class="card">'+confessionRows(data.confessions.records)+'</div>';
document.getElementById('page-skulls').innerHTML='<div class="grid">'+card('Skulls in circulation',fmt(data.skulls.total),'Combined member balances','☠')+card('Skull holders',fmt(data.skulls.holders),'Members with a balance','♙')+card('Reaction awards',fmt(data.skulls.reactionAwards),'Currently tracked awards','✳')+card('Farming sessions',fmt(data.skulls.battles.total),fmt(data.skulls.battles.active)+' active now','⚔')+'</div>'+section('Top skull holders','Server leaderboard')+'<div class="twocol"><div class="card">'+skullRows(data.skulls.top)+'</div><div class="card"><div class="statlabel">Farming overview</div><div class="mini-kpi"><span>Active sessions</span><strong>'+fmt(data.skulls.battles.active)+'</strong></div><div class="mini-kpi"><span>Completed sessions</span><strong>'+fmt(data.skulls.battles.completed)+'</strong></div><div class="mini-kpi"><span>Recorded wins</span><strong>'+fmt(data.skulls.battles.wins)+'</strong></div><div class="mini-kpi"><span>Best single-message haul</span><strong>'+fmt(data.skulls.bestMessage)+'</strong></div></div></div>'+section('Recent skull activity','Latest 20 recorded events')+'<div class="card">'+eventRows(data.skulls.recentEvents)+'</div>';
document.getElementById('page-logs').innerHTML=section('Event history','Latest 100 recorded events')+'<div class="card">'+eventRows(ev)+'</div>';
document.getElementById('page-security').innerHTML='<div class="grid">'+card('Anti-nuke',data.security.antiNuke?'Enabled':'Disabled','Current server setting','◇')+card('Anti-spam',data.security.antiSpam?'Enabled':'Disabled','Chug protection setting','⌁')+card('Invite filter',data.security.antiInvite?'Enabled':'Disabled','Invite link protection','↗')+card('Security events',fmt(data.security.events),'Recorded security alerts','!')+'</div>'+section('Security activity','Detection and protection events')+'<div class="card">'+eventRows(ev.filter(function(e){return e.category==='security'||e.category==='anti-nuke'}))+'</div>';
document.getElementById('page-system').innerHTML='<div class="grid">'+card('Gateway latency',data.bot.ping+' ms','Discord websocket ping','⌁')+card('Memory used',health.memory+' MB','Node.js resident memory','▦')+card('CPU time',health.cpu+' s','Since process start','⌘')+card('Guilds connected',fmt(data.bot.guilds),'Discord guild cache','◉')+'</div>'+section('Runtime health','Live process metrics')+'<div class="twocol"><div class="card"><div class="healthlist"><div><div class="healthitem"><span>Memory usage</span><strong>'+health.memory+' MB</strong></div><div class="bar"><i style="width:'+Math.min(100,health.memory/512*100)+'%"></i></div></div><div><div class="healthitem"><span>Uptime</span><strong>'+duration(data.bot.uptime)+'</strong></div><div class="bar"><i style="width:100%"></i></div></div><div class="healthitem"><span>Node version</span><strong>'+esc(health.node)+'</strong></div><div class="healthitem"><span>Process status</span><strong class="tag success">Running</strong></div></div></div><div class="card"><div class="statlabel">Service status</div><div class="healthlist" style="margin-top:20px"><div class="healthitem"><span>Discord gateway</span><strong class="tag '+(data.bot.online?'success':'danger')+'">'+(data.bot.online?'Connected':'Disconnected')+'</strong></div><div class="healthitem"><span>Server widget</span><strong class="tag '+(data.server.widgetAvailable?'success':'warning')+'">'+(data.server.widgetAvailable?'Available':'Unavailable')+'</strong></div><div class="healthitem"><span>Dashboard API</span><strong class="tag success">Operational</strong></div></div></div></div>';
document.getElementById('updated').textContent='Updated '+new Date(data.generatedAt).toLocaleTimeString()}
var GUILD='1501550544966127759';
async function load(){try{var r=await fetch('/api/data',{cache:'no-store'});if(r.status===401){location.reload();return}if(!r.ok)throw new Error('API error');data=await r.json();render()}catch(e){document.getElementById('updated').textContent='Could not refresh data'}}
async function boot(){var r=await fetch('/api/me');if(r.status===401)return;var j=await r.json();if(!j.authenticated)return;shell();await load();setInterval(load,30000)}
boot();
</script></body></html>`;

function cookieValue(req, name) {
  const raw = req.headers.cookie || '';
  const item = raw.split(';').map(x => x.trim()).find(x => x.startsWith(name + '='));
  return item ? decodeURIComponent(item.slice(name.length + 1)) : '';
}
function cookieSecret() { return process.env.DISCORD_CLIENT_SECRET || process.env.DISCORD_TOKEN || 'chug-dashboard-cookie-secret'; }
function signValue(value) { return crypto.createHmac('sha256', cookieSecret()).update(value).digest('base64url'); }
function safeEqual(a, b) { const aa=Buffer.from(String(a)); const bb=Buffer.from(String(b)); return aa.length===bb.length && crypto.timingSafeEqual(aa,bb); }
function makeSignedCookie(value) { return value + '.' + signValue(value); }
function readSignedCookie(value) { const i=String(value||'').lastIndexOf('.'); if(i<1)return null; const raw=value.slice(0,i),sig=value.slice(i+1); return safeEqual(sig,signValue(raw))?raw:null; }
function readSession(req) { const raw=readSignedCookie(cookieValue(req,'chug_session')); if(!raw)return null; try { const s=JSON.parse(Buffer.from(raw,'base64url').toString('utf8')); return s.exp>Date.now() && s.userId===process.env.DASHBOARD_OWNER_ID?s:null; } catch { return null; } }
function pageHtml(client) { const avatar=client.user?.displayAvatarURL({extension:'png',size:256}) || 'https://cdn.discordapp.com/embed/avatars/0.png'; return PAGE.replaceAll('__BOT_AVATAR_URL__',avatar); }

function send(res, status, body, type = 'application/json; charset=utf-8', headers = {}) {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY', ...headers });
  res.end(type.startsWith('application/json') ? JSON.stringify(body) : body);
}
function redirect(res, url, headers = {}) { res.writeHead(302, { Location: url, 'Cache-Control': 'no-store', ...headers }); res.end(); }
function readAntiNuke(guildId) {
  const file = process.env.RAILWAY_VOLUME_MOUNT_PATH ? path.join(process.env.RAILWAY_VOLUME_MOUNT_PATH, 'anti-nuke.json') : './anti-nuke.json';
  try { const saved = JSON.parse(fs.readFileSync(file, 'utf8')); return saved[guildId] || {}; } catch { return {}; }
}
async function getWidget() {
  if (widgetCache.value && Date.now() - widgetCache.at < 15000) return widgetCache.value;
  try {
    const response = await fetch(WIDGET_URL, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(5000) });
    if (!response.ok) throw new Error('Discord widget returned ' + response.status);
    const value = await response.json();
    widgetCache = { value, at: Date.now() };
    return value;
  } catch { return widgetCache.value || null; }
}

export function startDashboard(client, getSettings) {
  const port = Number(process.env.PORT || 3000);
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      if (url.pathname === '/health') return send(res, 200, { ok: true, service: 'chug-dashboard' });
      if (url.pathname === '/') {
        return send(res, 200, pageHtml(client), 'text/html; charset=utf-8');
      }
      if (url.pathname === '/auth/discord') {
        const clientId = process.env.DISCORD_CLIENT_ID;
        const redirectUri = process.env.DASHBOARD_REDIRECT_URI;
        if (!clientId || !redirectUri || !process.env.DISCORD_CLIENT_SECRET || !process.env.DASHBOARD_OWNER_ID) return send(res, 503, { error: 'Dashboard OAuth is not configured yet. Set DISCORD_CLIENT_ID, DISCORD_CLIENT_SECRET, DASHBOARD_OWNER_ID and DASHBOARD_REDIRECT_URI.' });
        const state = crypto.randomBytes(24).toString('hex');
        const target = new URL('https://discord.com/oauth2/authorize');
        target.search = new URLSearchParams({ client_id: clientId, response_type: 'code', redirect_uri: redirectUri, scope: 'identify', state, prompt: 'consent' }).toString();
        return redirect(res, target.toString(), { 'Set-Cookie': 'chug_oauth_state=' + makeSignedCookie(state) + '; HttpOnly; Secure; SameSite=Lax; Path=/auth/callback; Max-Age=600' });
      }
      if (url.pathname === '/auth/callback') {
        const state = url.searchParams.get('state') || '';
        const savedState = readSignedCookie(cookieValue(req, 'chug_oauth_state'));
        if (!state || !savedState || !safeEqual(state, savedState) || !url.searchParams.get('code')) return send(res, 400, { error: 'Invalid or expired Discord login state.' });
        const body = new URLSearchParams({ client_id: process.env.DISCORD_CLIENT_ID || '', client_secret: process.env.DISCORD_CLIENT_SECRET || '', grant_type: 'authorization_code', code: url.searchParams.get('code'), redirect_uri: process.env.DASHBOARD_REDIRECT_URI || '' });
        const tokenResponse = await fetch('https://discord.com/api/oauth2/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body, signal: AbortSignal.timeout(8000) });
        if (!tokenResponse.ok) return send(res, 502, { error: 'Discord token exchange failed.' });
        const token = await tokenResponse.json();
        const userResponse = await fetch('https://discord.com/api/users/@me', { headers: { Authorization: 'Bearer ' + token.access_token }, signal: AbortSignal.timeout(8000) });
        if (!userResponse.ok) return send(res, 502, { error: 'Could not verify your Discord account.' });
        const user = await userResponse.json();
        if (user.id !== process.env.DASHBOARD_OWNER_ID) return send(res, 403, { error: 'This Discord account is not authorised for Chug Analytics.' });
        const session = Buffer.from(JSON.stringify({ userId: user.id, username: user.username, exp: Date.now() + 12 * 60 * 60 * 1000 })).toString('base64url');
        return redirect(res, '/', { 'Set-Cookie': ['chug_session=' + makeSignedCookie(session) + '; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=43200', 'chug_oauth_state=; HttpOnly; Secure; SameSite=Lax; Path=/auth/callback; Max-Age=0'] });
      }
      if (url.pathname === '/logout') {
        return redirect(res, '/', { 'Set-Cookie': 'chug_session=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0' });
      }
      const session = readSession(req);
      if (url.pathname === '/api/me') return send(res, 200, { authenticated: Boolean(session), username: session?.username || null });
      if (url.pathname === '/api/data') {
        if (!session || session.userId !== process.env.DASHBOARD_OWNER_ID) return send(res, 401, { error: 'Unauthorised' });
        const guild = client.guilds.cache.get(GUILD_ID) || null;
        const cfg = getSettings()?.[GUILD_ID] || {};
        const widget = await getWidget();
        const widgetAvailable = Boolean(widget);
        const mods = Array.isArray(cfg.modActions) ? cfg.modActions : [];
        const counts = { ban: 0, kick: 0, timeout: 0, warn: 0 };
        for (const item of mods) {
          const action = String(item.action || '').toLowerCase();
          if (action.includes('ban')) counts.ban++;
          else if (action.includes('kick')) counts.kick++;
          else if (action.includes('timeout') || action.includes('mute')) counts.timeout++;
          else if (action.includes('warn')) counts.warn++;
        }
        const events = getDashboardEvents(GUILD_ID, 100);
        const now = Date.now();
        const activity = Array.from({ length: 7 }, (_, i) => {
          const day = new Date(now - (6 - i) * 86400000);
          const key = day.toISOString().slice(0, 10);
          return { day: key, value: events.filter(e => e.at.slice(0, 10) === key).length };
        });
        const anti = readAntiNuke(GUILD_ID);
        const confessionList = Object.values(cfg.confessionRecords || {}).sort((a,b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
        const confessionStats = { total: confessionList.length, pending: 0, approved: 0, removed: 0, reported: confessionList.filter(x => (x.reports || []).length > 0).length, records: confessionList.slice(0,30).map(x => ({ reference: x.reference || '', status: x.status || (x.deleted ? 'removed' : 'pending'), reports: (x.reports || []).length, actions: (x.actions || []).length, createdAt: x.createdAt || new Date().toISOString() })) };
        for (const item of confessionList) { const status = item.status || (item.deleted ? 'removed' : 'pending'); if (status === 'approved') confessionStats.approved++; else if (status === 'removed' || item.deleted) confessionStats.removed++; else confessionStats.pending++; }
        const skullEntries = Object.entries(cfg.skulls || {}).map(([uid,total]) => ({ uid, total: Number(total) || 0, name: guild?.members.cache.get(uid)?.displayName || client.users.cache.get(uid)?.username || ('Member ' + uid.slice(-4)) })).filter(x => x.total > 0).sort((a,b) => b.total - a.total);
        const battleEntries = Object.values(cfg.skullBattles || {}).sort((a,b) => Number(b.createdAt || 0) - Number(a.createdAt || 0));
        const battleRecords = Object.values(cfg.skullBattleRecords || {});
        const skullStats = { total: skullEntries.reduce((sum,x) => sum + x.total, 0), holders: skullEntries.length, reactionAwards: Object.values(cfg.skullReactionAwards || {}).reduce((sum,awards) => sum + Object.keys(awards || {}).length, 0), bestMessage: Math.max(0, ...Object.values(cfg.skullBestMessage || {}).map(Number)), top: skullEntries.slice(0,10), battles: { total: battleEntries.length, active: battleEntries.filter(x => x.status === 'active').length, completed: battleEntries.filter(x => x.status === 'finished' || x.status === 'draw').length, wins: battleRecords.reduce((sum,x) => sum + Number(x.wins || 0), 0) }, recentEvents: events.filter(e => e.category === 'skulls').slice(0,20) };
        const memory = process.memoryUsage().rss / 1024 / 1024;
        const cpu = process.cpuUsage();
        const totalCpu = (cpu.user + cpu.system) / 1000000;
        const result = {
          generatedAt: new Date().toISOString(),
          server: { name: widget?.name || guild?.name || 'Discord server', members: Number(widget?.members_count || guild?.memberCount || widget?.members?.length || 0), online: Number(widget?.presence_count || 0), channels: Array.isArray(widget?.channels) ? widget.channels.length : 0, widgetAvailable },
          bot: { online: Boolean(client.isReady()), uptime: process.uptime(), ping: Number.isFinite(client.ws.ping) ? Math.round(client.ws.ping) : 0, guilds: client.guilds.cache.size },
          moderation: { total: mods.length, counts, recent: events.filter(e => e.category === 'moderation').slice(0, 12) },
          confessions: confessionStats,
          skulls: skullStats,
          events,
          activity,
          security: { antiNuke: Boolean(anti.enabled), antiSpam: cfg.antiSpam !== false, antiInvite: cfg.antiInvite !== false, events: events.filter(e => e.category === 'security' || e.category === 'anti-nuke').length },
          health: { memory: Math.round(memory), cpu: Math.round(totalCpu * 10) / 10, node: process.version }
        };
        return send(res, 200, result);
      }
      return send(res, 404, { error: 'Not found' });
    } catch (error) {
      console.error('[dashboard] request failed:', error?.stack || error);
      return send(res, 500, { error: 'Internal dashboard error' });
    }
  });
  server.listen(port, '0.0.0.0', () => console.log('[dashboard] listening on port ' + port));
  server.on('error', error => console.error('[dashboard] server error:', error?.message || error));
  return server;
}
