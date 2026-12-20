import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { getDashboardEvents, queryDashboardEvents, exportDashboardEvents } from './dashboard-events.js';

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
.nav{display:flex;flex-direction:column;gap:4px}.nav button{border:0;background:transparent;color:var(--muted);text-align:left;padding:11px 12px;border-radius:11px;display:flex;align-items:center;gap:12px;font-weight:550}.nav button.active,.nav button:hover{background:var(--panel2);color:var(--ink)}.ico{width:34px;height:34px;display:inline-grid;place-items:center;flex:none;border-radius:11px;background:linear-gradient(145deg,color-mix(in srgb,var(--blue) 17%,var(--panel2)),var(--panel2));color:var(--blue);transition:transform .2s,background .2s,color .2s}.ico svg{width:19px;height:19px;display:block;stroke-width:1.9}.nav button{gap:11px;padding:8px 10px}.nav button.active .ico{background:linear-gradient(145deg,#7897e8,#536fc5);color:#fff;box-shadow:0 5px 14px #668de044}.nav button:hover .ico{transform:translateY(-1px) scale(1.05)}.staticon svg{width:20px;height:20px;display:block}.staticon{color:var(--blue);background:linear-gradient(145deg,color-mix(in srgb,var(--blue) 18%,var(--panel2)),var(--panel2));width:38px;height:38px;border-radius:13px}.detailbox{margin-top:9px;padding:12px;border:1px solid var(--line);border-radius:12px;background:var(--panel2)}.detailbox p{margin:5px 0;color:var(--muted);font-size:12px;line-height:1.5}.detailsummary{cursor:pointer;color:var(--blue);font-size:11px;font-weight:750}.detailgrid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}.detailfield{min-width:0;padding:9px;border:1px solid var(--line);border-radius:9px}.detailfield small{display:block;color:var(--muted);font-size:10px;margin-bottom:5px;text-transform:uppercase;letter-spacing:.06em}.detailfield span{font-size:12px;overflow-wrap:anywhere}.security-note{font-size:11px;color:var(--muted);line-height:1.5;margin-top:12px}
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
body{font-weight:550;background:radial-gradient(ellipse at 82% -12%,color-mix(in srgb,var(--blue) 10%,transparent),transparent 36%),var(--bg)}.brand strong,.top h1,.sectionhead h2{font-weight:800}.top h1{letter-spacing:-.065em}.nav button{font-weight:700;transition:background .18s ease,transform .18s ease}.nav button:hover{transform:translateX(2px)}.card{border-radius:20px;box-shadow:0 12px 36px #0000000d;background:linear-gradient(155deg,var(--panel),color-mix(in srgb,var(--panel) 93%,var(--blue)))}.statvalue{font-weight:850;letter-spacing:-.07em}.statlabel{font-weight:700}.sectionhead h2{font-size:16px}.pillbtn{font-weight:700;transition:transform .18s ease,background .18s ease}.pillbtn:hover{transform:translateY(-1px)}.table td{font-size:13px}.tag{font-weight:750;letter-spacing:.01em}.loginbox h1{font-weight:850}.loginbox p{font-weight:550}.page.active{animation:pageIn .22s ease}@keyframes pageIn{from{opacity:.55;transform:translateY(4px)}to{opacity:1;transform:translateY(0)}}.wide-table{overflow:auto}.mini-kpi{display:flex;align-items:center;justify-content:space-between;padding:13px 0;border-bottom:1px solid var(--line)}.mini-kpi:last-child{border:0}.mini-kpi span{color:var(--muted);font-size:12px;font-weight:650}.mini-kpi strong{font-size:13px;font-weight:800}.card[data-card-nav]{cursor:pointer;transition:transform .18s,border-color .18s,box-shadow .18s}.card[data-card-nav]:hover{transform:translateY(-3px);border-color:color-mix(in srgb,var(--blue) 45%,var(--line));box-shadow:0 15px 34px #0002}.toolbar{display:flex;flex-wrap:wrap;align-items:center;gap:9px;margin-bottom:13px}.toolbar input,.toolbar select{min-width:0;border:1px solid var(--line);border-radius:10px;background:var(--panel2);color:var(--ink);padding:10px 12px;font:inherit;font-size:12px;outline:none}.toolbar input:focus,.toolbar select:focus{border-color:var(--blue);box-shadow:0 0 0 3px color-mix(in srgb,var(--blue) 15%,transparent)}.toolbar .searchbox{flex:1;min-width:190px}.toolbar button:disabled{opacity:.35;cursor:not-allowed}.logmeta{display:flex;justify-content:space-between;align-items:center;gap:12px;color:var(--muted);font-size:11px;margin:10px 0}.pager{display:flex;gap:8px;align-items:center}.pager .pillbtn{padding:7px 10px}.confession-toolbar{margin:0 0 12px}.log-table .detailsummary{padding:4px 0}.event-actor{display:block;margin-top:3px;color:var(--muted);font-size:11px}.event-tools{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}.event-tools a{display:inline-flex;align-items:center;gap:5px;color:var(--blue);font-size:11px;text-decoration:none}.event-tools a:hover{text-decoration:underline}
/* Compact, consistent controls */
.pillbtn{padding:7px 10px;font-size:12px;line-height:1.2;min-height:32px;border-radius:9px;display:inline-flex;align-items:center;justify-content:center;gap:6px}
.pillbtn svg{width:14px;height:14px;flex:none}
.toolbar .pillbtn{padding:6px 9px;min-height:30px}
.pager .pillbtn{width:32px;height:32px;padding:0}
.nav button{font-size:12px;min-height:40px}
.nav .ico{width:30px;height:30px;border-radius:9px}
.nav .ico svg{width:17px;height:17px}
.discordbtn{padding:11px 14px;font-size:13px}
button:focus-visible,.pillbtn:focus-visible{outline:2px solid var(--blue);outline-offset:2px}
/* More restrained, native-feeling interface */
:root,[data-theme=dark]{--bg:#111214;--panel:#181a1d;--panel2:#202226;--line:#2b2e33;--muted:#92959d;--shadow:none}
[data-theme=light]{--bg:#f6f6f4;--panel:#fff;--panel2:#f1f1ef;--line:#e7e7e3;--muted:#777a80;--shadow:none}
body{font-family:-apple-system,BlinkMacSystemFont,"SF Pro Text","SF Pro Display","Helvetica Neue",Arial,sans-serif;font-weight:400;letter-spacing:-.012em;background:var(--bg)}
/* SF Pro is used automatically on iPhone, iPad and Mac; other systems use their native UI fallback. */
.brand strong,.top h1,.sectionhead h2{font-weight:650;letter-spacing:-.035em}
.top h1{font-size:25px}
.nav button{font-weight:500;letter-spacing:0}
.nav button:hover{transform:none}
.nav button.active .ico{box-shadow:none}
.ico,.staticon{background:var(--panel2);color:var(--muted)}
.nav .ico{border-radius:9px}
.card{border-radius:13px;box-shadow:none;background:var(--panel);padding:17px}
.card[data-card-nav]:hover{transform:none;box-shadow:none;border-color:var(--blue)}
.statvalue{font-size:26px;font-weight:650;letter-spacing:-.045em}
.statlabel{font-weight:500}
.sectionhead h2{font-size:15px;font-weight:650}
.pillbtn{font-weight:500;box-shadow:none}
.pillbtn:hover{transform:none}
.toolbar input,.toolbar select{border-radius:8px}
.detailbox,.serverchip{border-radius:10px}
.loginbox{border-radius:18px;box-shadow:none}
.discordbtn{border-radius:9px}
.tag{font-weight:600;letter-spacing:0}
.table td{font-size:12px}
.page.active{animation:none}
@media(prefers-reduced-motion:reduce){*,*::before,*::after{animation:none!important;transition:none!important;scroll-behavior:auto!important}}
</style></head>
<body>
<div id="root"><div class="login"><div class="loginbox"><div class="logo"><img src="__BOT_AVATAR_URL__" alt="Chug bot"></div><h1>Chug Analytics</h1><p>Your server, bot activity and security insights in one private place.</p><a class="discordbtn" href="/auth/discord">Continue with Discord</a><small>Private access · Discord authentication</small></div></div></div>
<script>
var data=null,active='overview',theme=localStorage.getItem('chug-theme')||'dark';var openLogDetails=new Set();
document.documentElement.setAttribute('data-theme',theme==='dark'?'dark':'light');
function esc(s){return String(s==null?'—':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})}
function fmt(n){return Number(n||0).toLocaleString()}
function duration(s){s=Math.max(0,Math.floor(s||0));var d=Math.floor(s/86400),h=Math.floor(s%86400/3600),m=Math.floor(s%3600/60);return (d?d+'d ':'')+(h?h+'h ':'')+m+'m'}
function shell(){document.getElementById('root').innerHTML='<div class="app"><aside class="side"><div class="brand"><div class="logo"><img src="__BOT_AVATAR_URL__" alt="Chug bot"></div><div><strong>Chug Analytics</strong><small>Private monitoring</small></div></div><div class="navlabel">Workspace</div><nav class="nav">'+[['overview','layout-dashboard','Overview'],['analytics','activity','Analytics'],['users','users','User scanner'],['server','server','Server'],['bot-actions','shield-check','Bot actions'],['confessions','message-square','Confessions'],['skulls','skull','Skull economy'],['logs','scroll-text','Audit logs'],['security','shield-alert','Security'],['system','activity','System health']].map(function(x){return '<button data-page="'+x[0]+'" class="'+(active===x[0]?'active':'')+'"><span class="ico">'+iconSvg(x[1])+'</span>'+x[2]+'</button>'}).join('')+'</nav><div class="sidebottom"><div class="serverchip"><div class="servericon">'+iconSvg('server')+'</div><div><strong id="sideServer">Your server</strong><small id="sideMembers">Connecting…</small></div></div><button class="pillbtn" id="logout" style="width:100%">Sign out</button></div></aside><main class="main"><header class="top"><div><div class="crumb">CHUG / <span id="crumb">OVERVIEW</span></div><h1 id="pageTitle">Overview</h1></div><div class="actions"><div class="live"><i class="dot"></i><span id="botStatus">Checking</span></div><button class="pillbtn" id="themeBtn">◐</button><button class="pillbtn" id="refreshBtn">↻ Refresh</button></div></header><section id="page-overview" class="page active"></section><section id="page-analytics" class="page"></section><section id="page-users" class="page"></section><section id="page-server" class="page"></section><section id="page-bot-actions" class="page"></section><section id="page-confessions" class="page"></section><section id="page-skulls" class="page"></section><section id="page-logs" class="page"></section><section id="page-security" class="page"></section><section id="page-system" class="page"></section><div class="footerline"><span>Chug Analytics · Private</span><span id="updated">Waiting for data…</span></div></main></div>';
document.querySelectorAll('[data-page]').forEach(function(b){b.onclick=function(){active=b.dataset.page;render()}});document.getElementById('themeBtn').innerHTML=iconSvg('sun-moon');document.getElementById('themeBtn').onclick=function(){theme=theme==='dark'?'light':'dark';localStorage.setItem('chug-theme',theme);document.documentElement.setAttribute('data-theme',theme==='dark'?'dark':'light')};document.getElementById('refreshBtn').innerHTML=iconSvg('refresh-cw')+' Refresh';document.getElementById('refreshBtn').onclick=load;document.getElementById('logout').innerHTML=iconSvg('log-out')+' Sign out';document.getElementById('logout').onclick=function(){location.href='/logout'};}
function iconSvg(name){var p={
'layout-dashboard':'<rect x="3" y="3" width="8" height="8" rx="2"/><rect x="13" y="3" width="8" height="5" rx="2"/><rect x="13" y="10" width="8" height="11" rx="2"/><rect x="3" y="13" width="8" height="8" rx="2"/>',
'server':'<rect x="3" y="4" width="18" height="7" rx="2"/><rect x="3" y="13" width="18" height="7" rx="2"/><path d="M7 7.5h.01M7 16.5h.01M11 7.5h6M11 16.5h6"/>',
'shield-check':'<path d="M12 22s8-3.8 8-10V5l-8-3-8 3v7c0 6.2 8 10 8 10Z"/><path d="m8.5 12 2.3 2.3 4.8-5"/>',
'message-square':'<path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H5l-2 2v-9.5A7.5 7.5 0 0 1 10.5 4H12a8 8 0 0 1 8 7.5Z"/><path d="M8 10h8M8 14h5"/>',
'skull':'<path d="M12 2.8a8.2 8.2 0 0 0-5.8 14v2.1c0 .6.5 1.1 1.1 1.1h9.4c.6 0 1.1-.5 1.1-1.1v-2.1A8.2 8.2 0 0 0 12 2.8Z"/><path d="M8.5 10.5h.01M15.5 10.5h.01M10 14.2h4M9.5 17.2v2.8m5-2.8v2.8"/>',
'scroll-text':'<path d="M8 3h10a2 2 0 0 1 2 2v15a1 1 0 0 1-1 1H7a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3h1Z"/><path d="M8 3v15a3 3 0 0 1-3 3M11 8h5M11 12h5M11 16h3"/>',
'shield-alert':'<path d="M12 22s8-3.8 8-10V5l-8-3-8 3v7c0 6.2 8 10 8 10Z"/><path d="M12 8v5m0 3h.01"/>',
'activity':'<path d="M3 12h4l3-8 4 16 3-8h4"/>',
'users':'<path d="M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="10" cy="7" r="4"/><path d="M20 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
'clock':'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
'refresh-cw':'<path d="M20 7v5h-5M4 17v-5h5"/><path d="M5.5 9A7 7 0 0 1 18 6l2 6M4 12l2 6a7 7 0 0 0 12.5-3"/>',
'sun-moon':'<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42"/>',
'log-out':'<path d="M10 17l5-5-5-5m5 5H3"/><path d="M12 3h6a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-6"/>',
'search':'<circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 5 5"/>',
'download':'<path d="M12 3v12m-5-5 5 5 5-5"/><path d="M4 17v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3"/>',
'chevron-left':'<path d="m15 18-6-6 6-6"/>',
'chevron-right':'<path d="m9 18 6-6-6-6"/>',
'filter':'<path d="M4 5h16l-6 7v6l-4 2v-8L4 5Z"/>',
'x':'<path d="m18 6-12 12M6 6l12 12"/>',
'calendar-days':'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18M8 14h.01M12 14h.01M16 14h.01M8 17h.01M12 17h.01"/>'
};return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+(p[name]||p['layout-dashboard'])+'</svg>'}function card(label,value,foot,icon){var target=label.toLowerCase().includes('confession')?'confessions':label.toLowerCase().includes('skull')?'skulls':label.toLowerCase().includes('member')||label.toLowerCase().includes('channel')||label.toLowerCase().includes('online')?'server':label.toLowerCase().includes('anti-')||label.toLowerCase().includes('security')||label.toLowerCase().includes('moderation')||label.toLowerCase().includes('action')?'bot-actions':'system';return '<div class="card" data-card-nav="'+target+'" role="button" tabindex="0" aria-label="Open '+esc(label)+' details"><div class="statlabel">'+esc(label)+'<span class="staticon">'+iconSvg(icon)+'</span></div><div class="statvalue">'+value+'</div><div class="statfoot">'+esc(foot)+' <span aria-hidden="true">↗</span></div></div>'}
function section(title,sub){return '<div class="sectionhead"><h2>'+title+'</h2><span>'+sub+'</span></div>'}
function empty(msg){return '<div class="empty">'+esc(msg)+'</div>'}
function lineChart(points){var w=600,h=190,p=20,max=Math.max(1,...points.map(function(x){return x.value}));var coords=points.map(function(x,i){return [p+i*(w-2*p)/Math.max(1,points.length-1),h-p-(x.value/max)*(h-2*p)]});var path=coords.map(function(c,i){return (i?'L':'M')+c[0]+','+c[1]}).join(' ');var area=path+' L'+(w-p)+','+(h-p)+' L'+p+','+(h-p)+' Z';return '<svg viewBox="0 0 '+w+' '+h+'" role="img"><defs><linearGradient id="fill" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#7897e8" stop-opacity=".25"/><stop offset="1" stop-color="#7897e8" stop-opacity="0"/></linearGradient></defs>'+[.25,.5,.75].map(function(v){return '<line x1="'+p+'" y1="'+(h-p-v*(h-2*p))+'" x2="'+(w-p)+'" y2="'+(h-p-v*(h-2*p))+'" stroke="var(--line)" stroke-dasharray="3 5"/>'}).join('')+'<path d="'+area+'" fill="url(#fill)"/><path d="'+path+'" fill="none" stroke="#7897e8" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>'+coords.map(function(c){return '<circle cx="'+c[0]+'" cy="'+c[1]+'" r="3" fill="#7897e8"/>'}).join('')+'</svg>'}
function donut(counts){var vals=[counts.ban||0,counts.kick||0,counts.timeout||0,counts.warn||0],sum=vals.reduce(function(a,b){return a+b},0),colors=['#df626b','#d99537','#668de0','#30a46c'],start=0,parts=[];vals.forEach(function(v,i){var end=sum?start+v/sum*100:0;parts.push(colors[i]+' '+start+'% '+end+'%');start=end});return '<div class="donut" style="background:conic-gradient('+(sum?parts.join(','):'var(--panel2) 0 100%')+')"><div class="donutcenter"><strong>'+fmt(sum)+'</strong><span>BOT ACTIONS</span></div></div>'}
function confessionRows(items){if(!items.length)return empty('No confession records yet.');return '<div class="wide-table"><table class="table"><thead><tr><th>Reference</th><th>Status</th><th>Reports</th><th>Actions</th><th>Submitted</th><th>Details</th></tr></thead><tbody>'+items.map(function(x){var reports=(x.reportDetails||[]).map(function(r){return '<p><strong>Report · '+esc(r.userId||'Unknown')+'</strong> · '+esc(r.at?new Date(r.at).toLocaleString():'')+'<br>'+esc(r.reason||'No reason supplied')+'</p>'}).join('')||'<p>No reports recorded.</p>';var actions=(x.actionDetails||[]).map(function(a){return '<p><strong>'+esc(a.action)+'</strong> · '+esc(a.moderatorId||'System')+' · '+esc(a.at?new Date(a.at).toLocaleString():'')+(a.reason?'<br>'+esc(a.reason):'')+'</p>'}).join('')||'<p>No actions recorded.</p>';return '<tr><td><strong>#'+esc(x.reference)+'</strong></td><td><span class="tag '+(x.status==='approved'?'success':x.status==='removed'?'danger':'warning')+'">'+esc(x.status)+'</span></td><td>'+fmt(x.reports)+'</td><td>'+fmt(x.actions)+'</td><td>'+esc(new Date(x.createdAt).toLocaleString())+'</td><td><details><summary class="detailsummary">Inspect</summary><div class="detailbox"><div class="detailgrid"><div class="detailfield"><small>Submitter ID</small><span>'+esc(x.userId||'Unavailable')+'</span></div><div class="detailfield"><small>Discord post</small><span>'+(x.messageUrl?'<a href="'+esc(x.messageUrl)+'" target="_blank" rel="noreferrer">Open post</a>':'Unavailable')+'</span></div></div><p><strong>Removal reason:</strong> '+esc(x.removalReason||'—')+'</p><p><strong>Reports</strong></p>'+reports+'<p><strong>Moderation history</strong></p>'+actions+'</div></details></td></tr>'}).join('')+'</tbody></table></div>'}
function skullRows(items){if(!items.length)return empty('No skull balances have been recorded yet.');return '<table class="table"><thead><tr><th>Rank</th><th>Member</th><th>Skulls</th></tr></thead><tbody>'+items.map(function(x,i){return '<tr><td><strong>#'+(i+1)+'</strong></td><td>'+esc(x.name)+'</td><td><strong>'+fmt(x.total)+'</strong></td></tr>'}).join('')+'</tbody></table>'}
function eventRows(events){if(!events.length)return empty('No recorded events yet. New events will appear here.');return '<table class="table"><thead><tr><th>Event</th><th>Category</th><th>Severity</th><th>Time</th><th>Details</th></tr></thead><tbody>'+events.map(function(e){var fields=e.details&&Array.isArray(e.details.fields)?e.details.fields:[];var detail=fields.map(function(f){return '<div class="detailfield"><small>'+esc(f.name)+'</small><span>'+esc(f.value)+'</span></div>'}).join('');var actor=e.details&&(e.details.actorName||(e.details.actorId?'User ID '+e.details.actorId:''));var imageLink=e.details&&e.details.imageUrl?'<a href="/api/logs/'+encodeURIComponent(e.id)+'/image">'+iconSvg('download')+' Download image</a>':'';var expanded=openLogDetails.has(String(e.id))?' open':'';return '<tr><td><strong>'+esc(e.title)+'</strong><div class="muted">'+esc(e.description||'')+'</div>'+(actor?'<span class="event-actor">By '+esc(actor)+'</span>':'')+'</td><td>'+esc(e.category)+'</td><td><span class="tag '+esc(e.severity)+'">'+esc(e.severity)+'</span></td><td>'+esc(new Date(e.at).toLocaleString())+'</td><td><details data-event-id="'+esc(e.id)+'"'+expanded+'><summary class="detailsummary">View</summary><div class="detailbox">'+(e.details&&e.details.author?'<p><strong>Event source:</strong> '+esc(e.details.author)+'</p>':'')+(actor?'<p><strong>Discord user:</strong> '+esc(actor)+'</p>':'')+(detail?'<div class="detailgrid">'+detail+'</div>':'<p>'+esc(e.description||'No extra details were stored for this event.')+'</p>')+'<div class="event-tools"><a href="/api/logs/'+encodeURIComponent(e.id)+'/export">'+iconSvg('download')+' Download this log</a>'+imageLink+'</div></div></details></td></tr>'}).join('')+'</tbody></table>'}
var logState={page:1,limit:50,category:'',severity:'',q:'',from:'',to:''};
var confessionState={q:'',status:''};
function logsPanel(){return section('Persistent log datastore','Append-only archive · searchable history')+'<div class="card"><div class="toolbar"><input class="searchbox" id="logSearch" placeholder="Search events, IDs, reasons…" value="'+esc(logState.q)+'"><select id="logCategory"><option value="">All categories</option>'+['audit','moderation','security','anti-nuke','confessions','skulls','system'].map(function(x){return '<option value="'+x+'" '+(logState.category===x?'selected':'')+'>'+x+'</option>'}).join('')+'</select><select id="logSeverity"><option value="">All severity</option>'+['info','success','warning','danger'].map(function(x){return '<option value="'+x+'" '+(logState.severity===x?'selected':'')+'>'+x+'</option>'}).join('')+'</select><input id="logFrom" type="date" aria-label="From date" value="'+esc(logState.from)+'"><input id="logTo" type="date" aria-label="To date" value="'+esc(logState.to)+'"><button class="pillbtn" id="logClear">'+iconSvg('x')+' Clear</button><a class="pillbtn" href="/api/logs/export" style="text-decoration:none">'+iconSvg('download')+' Export JSON</a></div><div class="logmeta"><span id="logCount">Loading complete log archive…</span><span>Stored on the Railway persistent volume</span></div><div id="logsResults">'+empty('Loading archived events…')+'</div><div class="logmeta"><span id="logPageLabel">Page 1</span><div class="pager"><button class="pillbtn" id="logPrev">'+iconSvg('chevron-left')+'</button><button class="pillbtn" id="logNext">'+iconSvg('chevron-right')+'</button></div></div></div>'}
function bindEventDetails(){document.querySelectorAll('details[data-event-id]').forEach(function(el){el.addEventListener('toggle',function(){if(this.open)openLogDetails.add(this.dataset.eventId);else openLogDetails.delete(this.dataset.eventId)})})}
async function fetchLogs(){var params=new URLSearchParams();Object.keys(logState).forEach(function(k){if(logState[k]!==''&&logState[k]!=null)params.set(k,String(logState[k]))});try{var response=await fetch('/api/logs?'+params.toString(),{cache:'no-store'});if(response.status===401){location.reload();return}if(!response.ok)throw new Error('Could not load archive');var result=await response.json();var target=document.getElementById('logsResults');if(!target)return;target.innerHTML=eventRows(result.events);bindEventDetails();document.getElementById('logCount').textContent=fmt(result.total)+' matching events · '+fmt(result.archiveTotal)+' total archived';document.getElementById('logPageLabel').textContent='Page '+result.page+' of '+result.pages;document.getElementById('logPrev').disabled=result.page<=1;document.getElementById('logNext').disabled=result.page>=result.pages}catch(error){var target=document.getElementById('logsResults');if(target)target.innerHTML=empty('Could not load the persistent log archive.');}}
function bindLogControls(){var q=document.getElementById('logSearch'),cat=document.getElementById('logCategory'),sev=document.getElementById('logSeverity'),from=document.getElementById('logFrom'),to=document.getElementById('logTo');if(!q)return;function apply(){logState.page=1;logState.q=q.value.trim();logState.category=cat.value;logState.severity=sev.value;logState.from=from.value;logState.to=to.value;fetchLogs()}var searchTimer=null;q.oninput=function(){clearTimeout(searchTimer);searchTimer=setTimeout(apply,250)};q.onkeydown=function(e){if(e.key==='Enter')apply()};[cat,sev,from,to].forEach(function(el){el.onchange=apply});document.getElementById('logClear').onclick=function(){logState={page:1,limit:50,category:'',severity:'',q:'',from:'',to:''};var panel=document.getElementById('page-logs');panel.innerHTML=logsPanel();bindLogControls();fetchLogs()};document.getElementById('logPrev').onclick=function(){if(logState.page>1){logState.page--;fetchLogs()}};document.getElementById('logNext').onclick=function(){logState.page++;fetchLogs()}}
function confessionPanel(items){var filtered=items.filter(function(x){var status=x.status||'pending';if(confessionState.status&&status!==confessionState.status)return false;var q=confessionState.q.toLowerCase();if(!q)return true;return [x.reference,x.userId,x.status,x.removalReason].concat((x.reportDetails||[]).map(function(r){return r.reason+' '+r.userId})).concat((x.actionDetails||[]).map(function(a){return a.action+' '+a.reason+' '+a.moderatorId})).join(' ').toLowerCase().includes(q)});return section('Recent submissions','Search and inspect each confession')+'<div class="card"><div class="toolbar confession-toolbar"><input class="searchbox" id="confessionSearch" placeholder="Search reference, user ID or reason…" value="'+esc(confessionState.q)+'"><select id="confessionStatus"><option value="">All statuses</option>'+['pending','reported','approved','removed'].map(function(x){return '<option value="'+x+'" '+(confessionState.status===x?'selected':'')+'>'+x+'</option>'}).join('')+'</select><span class="muted" id="confessionCount">'+fmt(filtered.length)+' records</span></div><div id="confessionResults">'+confessionRows(filtered)+'</div></div>'}
function bindConfessionControls(){var q=document.getElementById('confessionSearch'),status=document.getElementById('confessionStatus');if(!q)return;function apply(){confessionState.q=q.value;confessionState.status=status.value;var result=document.getElementById('confessionResults');var filtered=data.confessions.records.filter(function(x){var state=x.status||'pending';if(confessionState.status&&state!==confessionState.status)return false;var needle=confessionState.q.toLowerCase();return !needle||[x.reference,x.userId,x.status,x.removalReason].concat((x.reportDetails||[]).map(function(r){return r.reason+' '+r.userId})).concat((x.actionDetails||[]).map(function(a){return a.action+' '+a.reason+' '+a.moderatorId})).join(' ').toLowerCase().includes(needle)});result.innerHTML=confessionRows(filtered);document.getElementById('confessionCount').textContent=fmt(filtered.length)+' records'}q.oninput=apply;status.onchange=apply}
var userSearchState={q:''};
function userSearchPanel(){return section('User scanner','Search current server members and run an account review')+'<div class="card"><p class="security-note" style="margin-top:0">Search by username, server nickname or Discord user ID. Scans use account creation date, server join date, Chug moderation cases and staff watchlist records. No private account data is available to the bot.</p><div class="toolbar"><input class="searchbox" id="userSearchInput" placeholder="Search a server member…" value="'+esc(userSearchState.q)+'"><button class="pillbtn" id="userSearchButton">'+iconSvg('search')+' Search</button></div><div id="userSearchResults">'+empty('Search for a member to begin.')+'</div><div id="userScanResult"></div></div>'}
function bindUserSearch(){var input=document.getElementById('userSearchInput'),button=document.getElementById('userSearchButton');if(!input||!button)return;async function searchUsers(){userSearchState.q=input.value.trim();var target=document.getElementById('userSearchResults');document.getElementById('userScanResult').innerHTML='';if(!userSearchState.q){target.innerHTML=empty('Enter a username, nickname or user ID.');return}target.innerHTML=empty('Searching server members…');try{var r=await fetch('/api/users/search?q='+encodeURIComponent(userSearchState.q),{cache:'no-store'});var j=await r.json();if(!r.ok)throw new Error(j.error||'Search failed');target.innerHTML=j.results.length?'<div class="wide-table"><table class="table"><thead><tr><th>Member</th><th>Account created</th><th>Joined server</th><th></th></tr></thead><tbody>'+j.results.map(function(x){return '<tr><td><strong>'+esc(x.displayName)+'</strong><span class="event-actor">'+esc(x.username)+' · '+esc(x.id)+'</span></td><td>'+esc(x.accountCreatedAt?new Date(x.accountCreatedAt).toLocaleDateString():'Unknown')+'</td><td>'+esc(x.joinedAt?new Date(x.joinedAt).toLocaleDateString():'Unknown')+'</td><td><button class="pillbtn" data-user-scan="'+esc(x.id)+'">Scan account</button></td></tr>'}).join('')+'</tbody></table></div>':empty('No matching server members found.');target.querySelectorAll('[data-user-scan]').forEach(function(b){b.onclick=function(){scanUser(b.dataset.userScan)}})}catch(e){target.innerHTML=empty('Could not search server members. Check that Chug has the Server Members intent enabled.')}}input.onkeydown=function(e){if(e.key==='Enter')searchUsers()};button.onclick=searchUsers}
async function scanUser(id){var target=document.getElementById('userScanResult');if(!target)return;target.innerHTML=empty('Scanning account…');try{var r=await fetch('/api/users/'+encodeURIComponent(id)+'/scan',{cache:'no-store'});var x=await r.json();if(!r.ok)throw new Error(x.error||'Scan failed');target.innerHTML=section('Scan result','Scanned '+esc(new Date(x.scannedAt).toLocaleString()))+'<div class="detailbox"><div class="detailgrid"><div class="detailfield"><small>Member</small><span>'+esc(x.displayName)+' · '+esc(x.username)+'</span></div><div class="detailfield"><small>Risk score</small><span><strong class="tag '+(x.riskLevel==='High'?'danger':x.riskLevel==='Medium'?'warning':'success')+'">'+x.riskScore+'/10 · '+esc(x.riskLevel)+'</strong></span></div><div class="detailfield"><small>Account age</small><span>'+fmt(x.accountAgeDays)+' days</span></div><div class="detailfield"><small>Server tenure</small><span>'+fmt(x.serverAgeDays)+' days</span></div><div class="detailfield"><small>Moderation cases</small><span>'+fmt(x.moderationCases)+'</span></div><div class="detailfield"><small>Watchlist</small><span>'+(x.watchlisted?'Yes':'No')+'</span></div><div class="detailfield"><small>Discord ID</small><span>'+esc(x.userId)+'</span></div><div class="detailfield"><small>Bot account</small><span>'+(x.isBot?'Yes':'No')+'</span></div></div><p><strong>Account created:</strong> '+esc(new Date(x.accountCreatedAt).toLocaleString())+'</p><p><strong>Joined this server:</strong> '+esc(x.joinedAt?new Date(x.joinedAt).toLocaleString():'Unknown')+'</p><p><strong>Roles:</strong> '+esc((x.roles||[]).join(', ')||'No additional roles')+'</p><p><strong>Indicators:</strong></p>'+(x.reasons.length?'<ul>'+x.reasons.map(function(v){return '<li>'+esc(v)+'</li>'}).join('')+'</ul>':'<p>No elevated indicators detected.</p>')+'<p class="security-note">'+esc(x.disclaimer)+'</p></div>'}catch(e){target.innerHTML=empty('Could not scan this account. '+e.message)}}
function render(){if(!data)return;document.querySelectorAll('details[data-event-id][open]').forEach(function(el){openLogDetails.add(el.dataset.eventId)});shell();document.querySelectorAll('[data-page]').forEach(function(b){b.classList.toggle('active',b.dataset.page===active)});document.querySelectorAll('.page').forEach(function(p){p.classList.toggle('active',p.id==='page-'+active)});var titles={overview:'Overview',analytics:'Analytics',users:'User scanner',server:'Server','bot-actions':'Bot actions',confessions:'Confessions',skulls:'Skull economy',logs:'Audit logs',security:'Security',system:'System health'};document.getElementById('pageTitle').textContent=titles[active];document.getElementById('crumb').textContent=active.toUpperCase();document.getElementById('botStatus').textContent=data.bot.online?'Bot online':'Bot offline';document.getElementById('botStatus').style.color=data.bot.online?'var(--green)':'var(--red)';document.getElementById('sideServer').textContent=data.server.name||'Your server';document.getElementById('sideMembers').textContent=fmt(data.server.members)+' members';
var mods=data.moderation.counts,health=data.health,ev=data.events;
document.getElementById('page-overview').innerHTML='<div class="grid">'+card('Server members',fmt(data.server.members),'Discord server member count','users')+card('Bot actions',fmt(data.moderation.total+data.security.events),'Security and moderation events','activity')+card('Confessions',fmt(data.confessions.total),fmt(data.confessions.pending)+' awaiting review','message-square')+card('Total skulls',fmt(data.skulls.total),'Community balance total','skull')+'</div>'+section('Activity overview','Recent recorded events')+'<div class="twocol"><div class="card"><div class="statlabel">Event activity <span>Last 7 days</span></div><div class="chartwrap">'+lineChart(data.activity)+'</div><div class="chartlegend"><span class="legend"><i class="swatch" style="background:#7897e8"></i>Recorded events</span></div></div><div class="card"><div class="statlabel">Bot action breakdown <span>All recorded</span></div><div class="donutrow">'+donut(mods)+'<div class="healthlist">'+[['Bans',mods.ban,'#df626b'],['Kicks',mods.kick,'#d99537'],['Timeouts',mods.timeout,'#668de0'],['Warnings',mods.warn,'#30a46c']].map(function(x){return '<div class="healthitem"><span><i class="swatch" style="display:inline-block;background:'+x[2]+'"></i> '+x[0]+'</span><strong>'+fmt(x[1])+'</strong></div>'}).join('')+'</div></div></div></div>'+section('Latest events','Live feed')+'<div class="card">'+eventRows(ev.slice(0,6))+'</div>';
document.getElementById('page-analytics').innerHTML='<div class="grid">'+card('Accounts monitored',fmt((data.analytics&&data.analytics.accountRisk||[]).length),'Recent member joins recorded by Chug','users')+card('High risk indicators',fmt((data.analytics&&data.analytics.accountRisk||[]).filter(function(x){return x.riskLevel==="High"}).length),'Requires staff review','shield-alert')+card('Medium risk indicators',fmt((data.analytics&&data.analytics.accountRisk||[]).filter(function(x){return x.riskLevel==="Medium"}).length),'Review context before acting','activity')+card('Unreviewed',fmt((data.analytics&&data.analytics.accountRisk||[]).filter(function(x){return x.status!=="Cleared"}).length),'Not yet marked cleared','clock')+'</div>'+section('Account risk','Recent joins ranked by observable risk indicators')+'<div class="card"><p class="security-note" style="margin-top:0">Risk scores are review signals, not proof of wrongdoing. Account age and join bursts can affect scores; Chug does not automatically punish members based on this list. Only recent joins recorded after this update will appear.</p><div class="wide-table"><table class="table"><thead><tr><th>Member</th><th>Account age</th><th>Risk</th><th>Indicators</th><th>Joined</th><th>Status</th></tr></thead><tbody>'+((data.analytics&&data.analytics.accountRisk||[]).slice().sort(function(a,b){return b.riskScore-a.riskScore}).map(function(x){return '<tr><td><strong>'+esc(x.username)+'</strong><span class="event-actor">'+esc(x.userId)+'</span></td><td>'+fmt(x.accountAgeDays)+' days</td><td><span class="tag '+(x.riskLevel==="High"?"danger":x.riskLevel==="Medium"?"warning":"success")+'">'+esc(x.riskLevel)+' · '+fmt(x.riskScore)+'/100</span></td><td>'+esc((x.reasons||[]).join(' · ')||'No elevated indicators')+'</td><td>'+esc(new Date(x.joinedAt).toLocaleString())+'</td><td><span class="tag">'+esc(x.status||'Unreviewed')+'</span></td></tr>'}).join('')||'<tr><td colspan="6" class="empty">No account-risk records yet. New joins will appear here.</td></tr>')+'</tbody></table></div></div>';
document.getElementById('page-users').innerHTML=userSearchPanel();
document.getElementById('page-server').innerHTML='<div class="grid">'+card('Members',fmt(data.server.members),'Server member count','users')+card('Online now',fmt(data.server.online),'Widget presence','server')+card('Channels',fmt(data.server.channels),'Visible in server widget','server')+card('Bot connection',data.bot.online?'Connected':'Offline','Discord gateway','activity')+'</div>'+section('Server information','Discord widget API')+'<div class="card"><div class="healthlist"><div class="healthitem"><span>Server name</span><strong>'+esc(data.server.name)+'</strong></div><div class="healthitem"><span>Server ID</span><strong>'+GUILD+'</strong></div><div class="healthitem"><span>Widget status</span><strong class="tag '+(data.server.widgetAvailable?'success':'warning')+'">'+(data.server.widgetAvailable?'Connected':'Unavailable')+'</strong></div><div class="healthitem"><span>Last refreshed</span><strong>'+esc(new Date(data.generatedAt).toLocaleTimeString())+'</strong></div></div></div>';
document.getElementById('page-bot-actions').innerHTML='<div class="grid">'+card('Anti-nuke',data.security.antiNuke?'Active':'Inactive','Server change protection','shield-check')+card('Join-raid detection',data.security.antiRaid?'Active':'Inactive','8 joins / 15 seconds · alert only','users')+card('Anti-spam',data.security.antiSpam?'Active':'Inactive','Duplicate and rapid-message checks','shield-alert')+card('Moderation actions',fmt(data.moderation.total),'Actions recorded by Chug','shield-check')+'</div>'+section('Protection status','Current bot protection settings')+'<div class="twocol"><div class="card"><div class="healthlist"><div class="healthitem"><span>Anti-nuke protection</span><strong class="tag '+(data.security.antiNuke?'success':'warning')+'">'+(data.security.antiNuke?'Enabled':'Disabled')+'</strong></div><div class="healthitem"><span>Join-raid alerts</span><strong class="tag '+(data.security.antiRaid?'success':'warning')+'">'+(data.security.antiRaid?'Enabled':'Disabled')+'</strong></div><div class="healthitem"><span>Anti-spam</span><strong class="tag '+(data.security.antiSpam?'success':'warning')+'">'+(data.security.antiSpam?'Enabled':'Disabled')+'</strong></div><div class="healthitem"><span>Invite filter</span><strong class="tag '+(data.security.antiInvite?'success':'warning')+'">'+(data.security.antiInvite?'Enabled':'Disabled')+'</strong></div><div class="healthitem"><span>Audit channel</span><strong>'+esc(data.security.logChannel?'Configured':'Not configured')+'</strong></div></div><p class="security-note">Join-raid detection is alert-only. Chug does not automatically kick or ban members for a join burst. Anti-nuke response and recovery events appear in the event feed.</p></div><div class="card"><div class="statlabel">Recent protection events</div>'+eventRows(ev.filter(function(e){return e.category==='security'||e.category==='anti-nuke'}).slice(0,12))+'</div></div>'+section('Anti-nuke thresholds','Configured trigger counts / 10 seconds')+'<div class="card">'+Object.entries(data.security.thresholds||{}).map(function(x){return '<div class="mini-kpi"><span>'+esc(x[0].replace(/([A-Z])/g,' $1'))+'</span><strong>'+fmt(x[1])+' actions</strong></div>'}).join('')+'</div>'+section('Moderation activity','Warnings, timeouts, kicks and bans')+'<div class="card">'+eventRows(data.moderation.recent)+'</div>';
document.getElementById('page-confessions').innerHTML='<div class="grid">'+card('Total confessions',fmt(data.confessions.total),'All tracked submissions','message-square')+card('Awaiting review',fmt(data.confessions.pending),'Pending moderation','clock')+card('Approved',fmt(data.confessions.approved),'Approved submissions','shield-check')+card('Removed',fmt(data.confessions.removed),'Removed submissions','shield-check')+'</div>'+section('Confession health','Submission and moderation overview')+'<div class="twocol"><div class="card"><div class="mini-kpi"><span>Reported submissions</span><strong>'+fmt(data.confessions.reported)+'</strong></div><div class="mini-kpi"><span>Average reports per submission</span><strong>'+(data.confessions.total?(data.confessions.reported/data.confessions.total).toFixed(2):'0.00')+'</strong></div><div class="mini-kpi"><span>Pending review rate</span><strong>'+(data.confessions.total?Math.round(data.confessions.pending/data.confessions.total*100):0)+'%</strong></div></div><div class="card"><div class="statlabel">Review status mix</div><div class="healthlist" style="margin-top:18px"><div class="healthitem"><span>Pending</span><strong>'+fmt(data.confessions.pending)+'</strong></div><div class="bar"><i style="width:'+(data.confessions.total?data.confessions.pending/data.confessions.total*100:0)+'%;background:var(--orange)"></i></div><div class="healthitem"><span>Approved</span><strong>'+fmt(data.confessions.approved)+'</strong></div><div class="bar"><i style="width:'+(data.confessions.total?data.confessions.approved/data.confessions.total*100:0)+'%;background:var(--green)"></i></div><div class="healthitem"><span>Removed</span><strong>'+fmt(data.confessions.removed)+'</strong></div><div class="bar"><i style="width:'+(data.confessions.total?data.confessions.removed/data.confessions.total*100:0)+'%;background:var(--red)"></i></div></div></div></div>'+confessionPanel(data.confessions.records);
document.getElementById('page-skulls').innerHTML='<div class="grid">'+card('Skulls in circulation',fmt(data.skulls.total),'Combined member balances','skull')+card('Skull holders',fmt(data.skulls.holders),'Members with a balance','users')+card('Reaction awards',fmt(data.skulls.reactionAwards),'Currently tracked awards','message-square')+card('Farming sessions',fmt(data.skulls.battles.total),fmt(data.skulls.battles.active)+' active now','shield-check')+'</div>'+section('Top skull holders','Server leaderboard')+'<div class="twocol"><div class="card">'+skullRows(data.skulls.top)+'</div><div class="card"><div class="statlabel">Farming overview</div><div class="mini-kpi"><span>Active sessions</span><strong>'+fmt(data.skulls.battles.active)+'</strong></div><div class="mini-kpi"><span>Completed sessions</span><strong>'+fmt(data.skulls.battles.completed)+'</strong></div><div class="mini-kpi"><span>Recorded wins</span><strong>'+fmt(data.skulls.battles.wins)+'</strong></div><div class="mini-kpi"><span>Best single-message haul</span><strong>'+fmt(data.skulls.bestMessage)+'</strong></div></div></div>'+section('Recent skull activity','Latest 20 recorded events')+'<div class="card">'+eventRows(data.skulls.recentEvents)+'</div>';
document.getElementById('page-logs').innerHTML=logsPanel();
document.getElementById('page-security').innerHTML='<div class="grid">'+card('Security score',data.security.score===null?'Not scanned':data.security.score+'/100','Latest permission scan','shield-check')+card('Panic Mode',data.security.panicMode?'Active':'Inactive','Emergency lockdown','alert-triangle')+card('Open incidents',fmt(data.security.incidents),'Reported security incidents','alert-circle')+card('Pending approvals',fmt(data.security.pendingApprovals),'Awaiting a second staff member','users')+'</div><div class="grid" style="margin-top:14px">'+card('Recorded cases',fmt(data.security.cases),'Moderation case history','clipboard-list')+card('Watchlist',fmt(data.security.watchlist),'Private staff monitoring','eye')+card('Anti-nuke',data.security.antiNuke?'Enabled':'Disabled','Server change protection','shield-alert')+card('Security events',fmt(data.security.events),'Recorded security alerts','activity')+'</div>'+section('Security activity','Detection and protection events')+'<div class="card">'+eventRows(ev.filter(function(e){return e.category==='security'||e.category==='anti-nuke'}))+'</div>';
document.getElementById('page-system').innerHTML='<div class="grid">'+card('Gateway latency',data.bot.ping+' ms','Discord websocket ping','activity')+card('Memory used',health.memory+' MB','Node.js resident memory','layout-dashboard')+card('CPU time',health.cpu+' s','Since process start','activity')+card('Guilds connected',fmt(data.bot.guilds),'Discord guild cache','server')+'</div>'+section('Runtime health','Live process metrics')+'<div class="twocol"><div class="card"><div class="healthlist"><div><div class="healthitem"><span>Memory usage</span><strong>'+health.memory+' MB</strong></div><div class="bar"><i style="width:'+Math.min(100,health.memory/512*100)+'%"></i></div></div><div><div class="healthitem"><span>Uptime</span><strong>'+duration(data.bot.uptime)+'</strong></div><div class="bar"><i style="width:100%"></i></div></div><div class="healthitem"><span>Node version</span><strong>'+esc(health.node)+'</strong></div><div class="healthitem"><span>Process status</span><strong class="tag success">Running</strong></div></div></div><div class="card"><div class="statlabel">Service status</div><div class="healthlist" style="margin-top:20px"><div class="healthitem"><span>Discord gateway</span><strong class="tag '+(data.bot.online?'success':'danger')+'">'+(data.bot.online?'Connected':'Disconnected')+'</strong></div><div class="healthitem"><span>Server widget</span><strong class="tag '+(data.server.widgetAvailable?'success':'warning')+'">'+(data.server.widgetAvailable?'Available':'Unavailable')+'</strong></div><div class="healthitem"><span>Dashboard API</span><strong class="tag success">Operational</strong></div></div></div></div>';
bindEventDetails();if(active==='users')bindUserSearch();document.querySelectorAll('[data-card-nav]').forEach(function(el){function go(){active=el.dataset.cardNav;render()}el.onclick=go;el.onkeydown=function(e){if(e.key==='Enter'||e.key===' '){e.preventDefault();go()}}});bindLogControls();bindConfessionControls();if(active==='logs')fetchLogs();document.getElementById('updated').textContent='Updated '+new Date(data.generatedAt).toLocaleTimeString()}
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
  res.end(type.startsWith('application/json') && typeof body !== 'string' ? JSON.stringify(body) : body);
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
      if (url.pathname.startsWith('/api/logs/')) {
        if (!session || session.userId !== process.env.DASHBOARD_OWNER_ID) return send(res, 401, { error: 'Unauthorised' });
        const singleMatch = url.pathname.match(/^\/api\/logs\/([^/]+)\/(export|image)$/);
        if (singleMatch) {
          const event = exportDashboardEvents(GUILD_ID).find(item => item.id === decodeURIComponent(singleMatch[1]));
          if (!event) return send(res, 404, { error: 'Log not found' });
          if (singleMatch[2] === 'export') {
            return send(res, 200, JSON.stringify({ exportedAt: new Date().toISOString(), event }, null, 2), 'application/json; charset=utf-8', { 'Content-Disposition': 'attachment; filename="chug-log-' + event.id.replace(/[^a-z0-9_-]/gi, '') + '.json"' });
          }
          const imageUrl = event.details?.imageUrl || '';
          let image;
          try { image = new URL(imageUrl); } catch { return send(res, 404, { error: 'No image is attached to this log' }); }
          if (image.protocol !== 'https:' || !['cdn.discordapp.com', 'media.discordapp.net'].includes(image.hostname)) return send(res, 400, { error: 'Unsupported image source' });
          const upstream = await fetch(image, { signal: AbortSignal.timeout(10000) });
          if (!upstream.ok) return send(res, 502, { error: 'Could not retrieve the attached image' });
          const contentType = upstream.headers.get('content-type') || '';
          if (!/^image\/(png|jpeg|gif|webp|avif)$/i.test(contentType)) return send(res, 415, { error: 'The attachment is not a supported image' });
          const bytes = Buffer.from(await upstream.arrayBuffer());
          const extension = ({'image/jpeg':'jpg','image/png':'png','image/gif':'gif','image/webp':'webp','image/avif':'avif'})[contentType.toLowerCase()] || 'img';
          return send(res, 200, bytes, contentType, { 'Content-Disposition': 'attachment; filename="chug-log-' + event.id.replace(/[^a-z0-9_-]/gi, '') + '.' + extension + '"' });
        }
      }
      if (url.pathname === '/api/logs' || url.pathname === '/api/logs/export') {
        if (!session || session.userId !== process.env.DASHBOARD_OWNER_ID) return send(res, 401, { error: 'Unauthorised' });
        if (url.pathname === '/api/logs/export') {
          const all = exportDashboardEvents(GUILD_ID);
          const payload = JSON.stringify({ exportedAt: new Date().toISOString(), count: all.length, events: all }, null, 2);
          return send(res, 200, payload, 'application/json; charset=utf-8', { 'Content-Disposition': 'attachment; filename="chug-audit-logs.json"' });
        }
        const result = queryDashboardEvents(GUILD_ID, {
          page: url.searchParams.get('page'),
          limit: url.searchParams.get('limit'),
          category: url.searchParams.get('category'),
          severity: url.searchParams.get('severity'),
          q: url.searchParams.get('q'),
          from: url.searchParams.get('from'),
          to: url.searchParams.get('to')
        });
        return send(res, 200, result);
      }
      if (url.pathname === '/api/users/search') {
        if (!session || session.userId !== process.env.DASHBOARD_OWNER_ID) return send(res, 401, { error: 'Unauthorised' });
        const guild = client.guilds.cache.get(GUILD_ID);
        if (!guild) return send(res, 503, { error: 'Discord server is not available.' });
        const q = String(url.searchParams.get('q') || '').trim().slice(0, 100);
        if (!q) return send(res, 400, { error: 'Enter a username or Discord ID.' });
        let members;
        if (/^\\d{17,20}$/.test(q)) {
          const member = await guild.members.fetch(q).catch(() => null);
          members = member ? [member] : [];
        } else {
          const found = await guild.members.fetch({ query: q, limit: 25 }).catch(() => null);
          members = found ? [...found.values()] : [...guild.members.cache.values()].filter(m => (m.user.username + ' ' + (m.displayName || '')).toLowerCase().includes(q.toLowerCase())).slice(0, 25);
        }
        return send(res, 200, { results: members.slice(0, 25).map(m => ({ id: m.id, username: m.user.username, displayName: m.displayName || m.user.globalName || m.user.username, accountCreatedAt: new Date(m.user.createdTimestamp).toISOString(), joinedAt: m.joinedAt?.toISOString?.() || null })) });
      }
      if (url.pathname.startsWith('/api/users/') && url.pathname.endsWith('/scan')) {
        if (!session || session.userId !== process.env.DASHBOARD_OWNER_ID) return send(res, 401, { error: 'Unauthorised' });
        const match = url.pathname.match(/^\\/api\\/users\\/(\\d{17,20})\\/scan$/);
        if (!match) return send(res, 400, { error: 'Invalid Discord user ID.' });
        const guild = client.guilds.cache.get(GUILD_ID);
        const member = guild ? await guild.members.fetch(match[1]).catch(() => null) : null;
        if (!member) return send(res, 404, { error: 'That user is not currently in this server.' });
        let suite = {};
        try { suite = JSON.parse(fs.readFileSync(path.join(process.env.RAILWAY_VOLUME_MOUNT_PATH || '.', 'chug-security-suite.json'), 'utf8'))[GUILD_ID] || {}; } catch {}
        const now = Date.now(), accountAgeDays = Math.max(0, Math.floor((now - member.user.createdTimestamp) / 86400000)), serverAgeDays = member.joinedTimestamp ? Math.max(0, Math.floor((now - member.joinedTimestamp) / 86400000)) : 0;
        const cases = (Array.isArray(suite.cases) ? suite.cases : []).filter(x => x.targetId === member.id), watch = (Array.isArray(suite.watchlist) ? suite.watchlist : []).find(x => x.userId === member.id), reasons = [];
        let riskScore = 1;
        if (accountAgeDays < 1) { riskScore += 4; reasons.push('Discord account is less than 1 day old (+4)'); }
        else if (accountAgeDays < 7) { riskScore += 3; reasons.push('Discord account is less than 7 days old (+3)'); }
        else if (accountAgeDays < 30) { riskScore += 1; reasons.push('Discord account is less than 30 days old (+1)'); }
        if (serverAgeDays < 1) { riskScore += 1; reasons.push('Joined this server within the last 24 hours (+1)'); }
        if (cases.length) { const points = cases.length >= 4 ? 3 : cases.length >= 2 ? 2 : 1; riskScore += points; reasons.push(cases.length + ' recorded moderation case(s) (+' + points + ')'); }
        if (watch) { riskScore += 3; reasons.push('On the staff watchlist (+3)'); }
        riskScore = Math.max(1, Math.min(10, riskScore));
        const result = { userId: member.id, username: member.user.username, displayName: member.displayName || member.user.globalName || member.user.username, isBot: member.user.bot, accountCreatedAt: new Date(member.user.createdTimestamp).toISOString(), joinedAt: member.joinedAt?.toISOString?.() || null, accountAgeDays, serverAgeDays, roles: member.roles.cache.filter(r => r.id !== guild.id).map(r => r.name).slice(0, 20), moderationCases: cases.length, watchlisted: Boolean(watch), reasons, riskScore, riskLevel: riskScore >= 7 ? 'High' : riskScore >= 4 ? 'Medium' : 'Low', scannedAt: new Date(now).toISOString(), disclaimer: 'This score is a staff-review aid based only on observable server and account metadata. It is not proof of misconduct.' };
        return send(res, 200, result);
      }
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
        for (const event of events) {
          const actorId = event.details?.actorId;
          if (actorId && !event.details.actorName) {
            event.details.actorName = guild?.members.cache.get(actorId)?.user?.username || client.users.cache.get(actorId)?.username || '';
          }
        }
        const now = Date.now();
        const activity = Array.from({ length: 7 }, (_, i) => {
          const day = new Date(now - (6 - i) * 86400000);
          const key = day.toISOString().slice(0, 10);
          return { day: key, value: events.filter(e => e.at.slice(0, 10) === key).length };
        });
        const anti = readAntiNuke(GUILD_ID);
        let securitySuite = {};
        try {
          const suitePath = path.join(process.env.RAILWAY_VOLUME_MOUNT_PATH || '.', 'chug-security-suite.json');
          securitySuite = JSON.parse(fs.readFileSync(suitePath, 'utf8'))[GUILD_ID] || {};
        } catch {}
        const latestPermissionScan = events.find(e => e.title === 'Permission scan completed');
        const scoreField = latestPermissionScan?.details?.fields?.find(field => field.name === 'Security score')?.value || '';
        const securityScore = Number.parseInt(scoreField, 10);

        const confessionList = Object.values(cfg.confessionRecords || {}).sort((a,b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
        const confessionStats = { total: confessionList.length, pending: 0, approved: 0, removed: 0, reported: confessionList.filter(x => (x.reports || []).length > 0).length, records: confessionList.slice(0,100).map(x => ({ reference: x.reference || '', status: x.status || (x.deleted ? 'removed' : 'pending'), reports: (x.reports || []).length, actions: (x.actions || []).length, createdAt: x.createdAt || new Date().toISOString(), userId: x.userId || null, messageUrl: x.guildId && x.channelId && x.messageId ? 'https://discord.com/channels/'+x.guildId+'/'+x.channelId+'/'+x.messageId : null, removalReason: x.removalReason || '', reportDetails: (x.reports || []).slice(-20).map(r => ({userId:r.userId || null, reason:String(r.reason || '').slice(0,300), at:r.at || null})), actionDetails: (x.actions || []).slice(-20).map(a => ({action:a.action || 'Action', moderatorId:a.moderatorId || null, reason:String(a.reason || '').slice(0,300), at:a.at || null})) })) };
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
          analytics: { accountRisk: Array.isArray(securitySuite.accountRisk) ? securitySuite.accountRisk.slice(-250).reverse() : [] },
          security: { antiNuke: Boolean(anti.enabled), antiRaid: Boolean(anti.enabled), thresholds: anti.thresholds || {}, antiSpam: cfg.antiSpam !== false, antiInvite: cfg.antiInvite !== false, logChannel: Boolean(anti.logChannelId || cfg.auditChannelId), events: events.filter(e => e.category === 'security' || e.category === 'anti-nuke').length, score: Number.isFinite(securityScore) ? securityScore : null, panicMode: Boolean(securitySuite.panic), cases: Array.isArray(securitySuite.cases) ? securitySuite.cases.length : 0, watchlist: Array.isArray(securitySuite.watchlist) ? securitySuite.watchlist.length : 0, incidents: Array.isArray(securitySuite.incidents) ? securitySuite.incidents.length : 0, pendingApprovals: Array.isArray(securitySuite.approvals) ? securitySuite.approvals.filter(x => x.status === 'pending').length : 0 },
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
