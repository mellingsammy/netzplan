/* Netzplan – Grundlagen: Startdaten, Konstanten, Gerätetypen, Hilfsfunktionen */
"use strict";
/* Startdaten – werden nur benutzt, wenn netzplan.json nicht geladen werden kann (z. B. beim Öffnen per Doppelklick). */
const DEFAULT_DATA = {
  "version": 1,
  "meta": { "title": "Netzplan", "subnet": "192.168.1.0/24", "updated": "" },
  "devices": [
    { "id": "inet", "name": "Internet", "type": "internet", "ip": "", "notes": "Anschluss / Anbieter hier eintragen", "pos": { "x": 400, "y": 40 } },
    { "id": "router", "name": "Router", "type": "router", "ip": "192.168.1.1", "url": "http://192.168.1.1", "pos": { "x": 400, "y": 170 } },
    { "id": "switch", "name": "Switch", "type": "switch", "ip": "", "ports": 8, "pos": { "x": 400, "y": 300 } },
    { "id": "nas", "name": "NAS", "type": "nas", "ip": "192.168.1.10", "pos": { "x": 250, "y": 430 } },
    { "id": "pc", "name": "PC", "type": "pc", "ip": "192.168.1.20", "pos": { "x": 550, "y": 430 } },
    { "id": "laptop", "name": "Laptop", "type": "laptop", "ip": "192.168.1.50", "pos": { "x": 650, "y": 170 } }
  ],
  "links": [
    { "id": "l1", "from": "inet", "to": "router", "kind": "lan", "checked": true },
    { "id": "l2", "from": "router", "to": "switch", "kind": "lan", "checked": true },
    { "id": "l3", "from": "switch", "to": "nas", "kind": "lan", "checked": true },
    { "id": "l4", "from": "switch", "to": "pc", "kind": "lan", "checked": true },
    { "id": "l5", "from": "router", "to": "laptop", "kind": "wlan", "checked": true }
  ],
  "log": []
};


const TYPES={
  internet:{n:'Internet',i:'cloud',c:'net'}, firewall:{n:'Firewall',i:'shield',c:'net'}, router:{n:'Router',i:'router',c:'net'},
  modem:{n:'Modem',i:'modem',c:'net'}, switch:{n:'Switch',i:'switch',c:'net'}, ap:{n:'WLAN-Repeater',i:'repeater',c:'net'},
  accesspoint:{n:'Access Point',i:'accesspoint',c:'net'},
  nas:{n:'NAS',i:'nas',c:'srv'}, server:{n:'Server / Host',i:'server',c:'srv'}, sbc:{n:'Raspberry Pi / Einplatinen-PC',i:'sbc',c:'srv'},
  ups:{n:'USV',i:'ups',c:'srv'}, vm:{n:'VM',i:'vm',c:'vm'}, container:{n:'Container / LXC',i:'box',c:'vm'},
  pc:{n:'PC',i:'desktop',c:'end'}, laptop:{n:'Laptop',i:'laptop',c:'end'}, monitor:{n:'Monitor / Dockingstation',i:'monitor',c:'end'},
  phone:{n:'Smartphone',i:'phone',c:'end'}, tablet:{n:'Tablet',i:'tablet',c:'end'}, watch:{n:'Smartwatch',i:'watch',c:'end'},
  printer:{n:'Drucker',i:'printer',c:'end'}, scanner:{n:'Scanner',i:'scanner',c:'end'}, printer3d:{n:'3D-Drucker',i:'printer3d',c:'end'},
  tv:{n:'Fernseher',i:'tv',c:'end'}, media:{n:'Mediaplayer / Streaming',i:'media',c:'end'}, console:{n:'Spielkonsole',i:'game',c:'end'},
  speaker:{n:'Lautsprecher',i:'speaker',c:'end'}, telephone:{n:'Telefon',i:'telephone',c:'end'}, camera:{n:'Kamera',i:'camera',c:'sh'},
  doorbell:{n:'Türklingel',i:'doorbell',c:'sh'}, iot:{n:'Smart Home / IoT',i:'iot',c:'sh'}, mcu:{n:'Mikrocontroller (ESP …)',i:'mcu',c:'sh'},
  sensor:{n:'Sensor',i:'sensor',c:'sh'}, plug:{n:'Steckdose',i:'plug',c:'sh'}, light:{n:'Licht',i:'bulb',c:'sh'},
  thermostat:{n:'Thermostat / Heizung',i:'thermo',c:'sh'}, robot:{n:'Saugroboter',i:'robot',c:'hh'}, lock:{n:'Türschloss',i:'lock',c:'sh'},
  wallbox:{n:'Wallbox',i:'wallbox',c:'hh'}, solar:{n:'Solar / Wechselrichter',i:'sun',c:'hh'}, car:{n:'Auto',i:'car',c:'end'},
  washer:{n:'Waschmaschine',i:'washer',c:'hh'}, dryer:{n:'Trockner',i:'dryer',c:'hh'}, fridge:{n:'Kühlschrank',i:'fridge',c:'hh'},
  dishwasher:{n:'Geschirrspüler',i:'dishwasher',c:'hh'}, oven:{n:'Backofen / Herd',i:'oven',c:'hh'}, microwave:{n:'Mikrowelle',i:'microwave',c:'hh'},
  coffee:{n:'Kaffeemaschine',i:'coffee',c:'hh'}, aircon:{n:'Klimaanlage',i:'aircon',c:'hh'}, fan:{n:'Ventilator / Luftreiniger',i:'fan',c:'hh'},
  blinds:{n:'Rollladen / Jalousie',i:'blinds',c:'sh'}, radiator:{n:'Heizkörper',i:'radiator',c:'hh'}, heatpump:{n:'Wärmepumpe',i:'heatpump',c:'hh'},
  laser:{n:'Laser / Werkstatt',i:'bolt',c:'end'}, other:{n:'Sonstiges',i:'dot',c:'end'}
};
const KINDS={lan:'LAN-Kabel',fiber:'Glasfaser',wlan:'WLAN',virtual:'Virtuell (VM/LXC)',vpn:'VPN-Tunnel'};
const ICONS={
  cloud:'<path d="M7 18h10.5a4 4 0 0 0 .4-7.98A6 6 0 0 0 6.2 9.3 4.4 4.4 0 0 0 7 18z"/>',
  shield:'<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M9 12l2 2 4-4"/>',
  router:'<rect x="3" y="13" width="18" height="6" rx="2"/><path d="M7 16h.01M11 16h.01M12 13V9M9 7a4 4 0 0 1 6 0"/>',
  modem:'<rect x="4" y="6" width="16" height="9" rx="2"/><path d="M8 10.5h.01M11 10.5h.01M14 10.5h.01M12 15v5M9 20h6"/>',
  switch:'<rect x="2" y="8" width="20" height="8" rx="2"/><path d="M6 12h.01M9 12h.01M12 12h.01M15 12h.01M18 12h.01"/>',
  repeater:'<rect x="8" y="11" width="8" height="10" rx="2"/><path d="M11 21v1.5M13 21v1.5M6.5 7a8 8 0 0 1 11 0M9.2 9.3a4 4 0 0 1 5.6 0"/>',
  accesspoint:'<path d="M3 15h18a9 5 0 0 1-18 0z"/><path d="M7 8a7 7 0 0 1 10 0M9.5 10.5a3.5 3.5 0 0 1 5 0"/>',
  wifi:'<path d="M4.5 10a11 11 0 0 1 15 0M7.8 13.5a6 6 0 0 1 8.4 0M12 17.5h.01"/>',
  nas:'<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M5 9h14M5 15h14M9 6h.01M9 12h.01M9 18h.01"/>',
  server:'<rect x="3" y="4" width="18" height="7" rx="2"/><rect x="3" y="13" width="18" height="7" rx="2"/><path d="M7 7.5h.01M7 16.5h.01"/>',
  sbc:'<rect x="3" y="6" width="18" height="12" rx="1.5"/><path d="M6 8.8h.01M8.5 8.8h.01M11 8.8h.01M13.5 8.8h.01M16 8.8h.01M18.5 8.8h.01"/><rect x="7" y="12" width="5" height="3.5"/><path d="M15 12.5h3M15 15h3"/>',
  ups:'<rect x="3" y="7" width="16" height="10" rx="2"/><path d="M19 10h2v4h-2M11.5 9l-2.5 3.2h4L10.5 15"/>',
  vm:'<rect x="4" y="4" width="16" height="16" rx="2" stroke-dasharray="3 2.2"/><rect x="9" y="9" width="6" height="6" rx="1"/>',
  box:'<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9"/>',
  desktop:'<rect x="7" y="2" width="10" height="20" rx="2"/><path d="M10 6h4M10 9h4"/><circle cx="12" cy="16.5" r="1.4"/>',
  monitor:'<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
  laptop:'<rect x="5" y="4.5" width="14" height="10" rx="1.5"/><path d="M2 19.5h20l-2.2-5H4.2z"/>',
  phone:'<rect x="7" y="2" width="10" height="20" rx="2.5"/><path d="M10.5 5h3M11 19h2"/>',
  tablet:'<rect x="3.5" y="3" width="17" height="18" rx="2.5"/><path d="M11 18h2"/>',
  watch:'<rect x="7" y="6" width="10" height="12" rx="3"/><path d="M9 6V3h6v3M9 18v3h6v-3M12 10v2l1.5 1"/>',
  printer:'<path d="M7 9V4h10v5"/><rect x="3" y="9" width="18" height="8" rx="2"/><path d="M7 14h10v6H7z"/>',
  scanner:'<rect x="3" y="12" width="18" height="7" rx="1.5"/><path d="M4.5 12L7 5h13M7 15.5h10"/>',
  printer3d:'<path d="M4 3h16M4 21h16M6 3v18M18 3v18M9.5 7h5l-2.5 3.5z"/><path d="M9 17.5h6M10 15h4"/>',
  tv:'<rect x="2" y="6" width="20" height="12" rx="1.5"/><path d="M7 21l2-3M17 21l-2-3M9 2l3 4 3-4"/>',
  media:'<rect x="3" y="7" width="18" height="10" rx="2"/><path d="M10.5 10l3.5 2-3.5 2z"/>',
  game:'<rect x="2" y="8" width="20" height="10" rx="5"/><path d="M7 11v4M5 13h4M15.5 12h.01M18 14h.01"/>',
  speaker:'<ellipse cx="12" cy="5" rx="6" ry="2"/><path d="M6 5v13c0 1.1 2.7 2 6 2s6-.9 6-2V5"/><path d="M9.5 12h5M9.5 15h5"/>',
  telephone:'<path d="M5 3.5h3.5l2 5L8 10a11 11 0 0 0 6 6l1.5-2.5 5 2V19a2 2 0 0 1-2 2A16 16 0 0 1 3 5.5a2 2 0 0 1 2-2z"/>',
  camera:'<path d="M2.5 8.5L15 5l1.6 6L4 14.5z"/><path d="M16.2 8.3l4-1.2.8 3-4 1.2M7.5 13.6l1.2 4.9H5"/><circle cx="12.3" cy="8.8" r="1.2"/>',
  doorbell:'<rect x="7" y="2" width="10" height="20" rx="3"/><circle cx="12" cy="15" r="2.6"/><circle cx="12" cy="7" r="1.4"/>',
  iot:'<path d="M3 11l9-7 9 7M5 10v10h14V10"/><path d="M9.3 15.5a3.8 3.8 0 0 1 5.4 0M12 18h.01"/>',
  mcu:'<rect x="7" y="7" width="10" height="10" rx="1"/><path d="M9.5 3v4M12 3v4M14.5 3v4M9.5 17v4M12 17v4M14.5 17v4M3 9.5h4M3 12h4M3 14.5h4M17 9.5h4M17 12h4M17 14.5h4"/>',
  sensor:'<rect x="8" y="8" width="8" height="8" rx="2"/><path d="M5 5a10 10 0 0 0 0 14M19 5a10 10 0 0 1 0 14"/>',
  plug:'<path d="M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0zM12 17v4"/>',
  bulb:'<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z"/>',
  thermo:'<path d="M10 14V5a2 2 0 0 1 4 0v9a4 4 0 1 1-4 0z"/><path d="M12 9v7"/>',
  robot:'<circle cx="12" cy="12" r="9"/><path d="M5 9h14"/><circle cx="12" cy="14.5" r="2"/>',
  lock:'<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4M12 15v2"/>',
  wallbox:'<rect x="4" y="3" width="11" height="15" rx="2"/><path d="M10.5 6.5L8 10h3l-2.5 3.5M15 12h2a2 2 0 0 1 2 2v4a2 2 0 0 0 2 2"/>',
  sun:'<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  car:'<path d="M5 15l1.5-5h11L19 15M3 15h18v4H3zM7 19v2M17 19v2"/><path d="M6.5 17h.01M17.5 17h.01"/>',
  home:'<path d="M3 11l9-7 9 7M5 10v10h14V10M10 20v-5h4v5"/>',
  bolt:'<path d="M13 3L5 14h6l-1 7 8-11h-6z"/>',
  washer:'<rect x="4" y="2.5" width="16" height="19" rx="2"/><circle cx="12" cy="13.5" r="4.5"/><circle cx="12" cy="13.5" r="2"/><path d="M7 6h.01M10 6h.01M14.5 6h2.5"/>',
  dryer:'<rect x="4" y="2.5" width="16" height="19" rx="2"/><circle cx="12" cy="13.5" r="4.5"/><path d="M9.8 12.6c.7-.7 1.5.7 2.2 0s1.5.7 2.2 0M9.8 15c.7-.7 1.5.7 2.2 0s1.5.7 2.2 0M7 6h4"/>',
  fridge:'<rect x="6" y="2" width="12" height="20" rx="2"/><path d="M6 9h12M9 5v2M9 12v3"/>',
  dishwasher:'<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M4 8h16M7 5.5h.01M10 5.5h.01M8 12.5h8M8 16h8M10 12.5v3.5M14 12.5v3.5"/>',
  oven:'<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 8h18M7 5.5h.01M11 5.5h.01M15 5.5h.01"/><rect x="7" y="11" width="10" height="6" rx="1"/>',
  microwave:'<rect x="2" y="5" width="20" height="14" rx="2"/><rect x="5" y="8" width="10" height="8" rx="1"/><path d="M18 9h.01M18 12h.01M18 15h.01"/>',
  coffee:'<path d="M5 9h11v5a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5z"/><path d="M16 11h1.5a2 2 0 0 1 0 4H16M8 2.5c-.6 1 .6 2 0 3.5M11.5 2.5c-.6 1 .6 2 0 3.5M4 22h13"/>',
  aircon:'<rect x="2" y="4" width="20" height="9" rx="2"/><path d="M6 10h12M8 16l-1.5 4M12 16v4M16 16l1.5 4"/>',
  fan:'<circle cx="12" cy="11" r="1.6"/><path d="M12 9.4C11 5.5 13 2 15.6 3.2S15.8 8.6 13.4 10.2M13.5 11.8c4-.6 7.3 1.4 6.4 3.9s-5.6.7-7.5-2M10.5 11.9c-1.4 3.8-4.6 5.6-5.9 3.3s1.6-5.4 4.8-5.6M12 13v8M9 21h6"/>',
  blinds:'<path d="M3 3h18M5 3v14M19 3v14M5 7h14M5 11h14M5 15h14M12 17v3"/><circle cx="12" cy="21" r="1"/>',
  radiator:'<rect x="4" y="5" width="16" height="14" rx="2"/><path d="M8 5v14M12 5v14M16 5v14M2 16h2M20 16h2"/>',
  heatpump:'<rect x="2" y="5" width="20" height="13" rx="2"/><circle cx="9" cy="11.5" r="4"/><path d="M9 9.2v4.6M6.7 11.5h4.6M15.5 9h3.5M15.5 12h3.5M15.5 15h3.5M5 18v2.5M19 18v2.5"/>',
  pin:'<path d="M12 21s7-6 7-12a7 7 0 0 0-14 0c0 6 7 12 7 12z"/><circle cx="12" cy="9" r="2.5"/>',
  dot:'<circle cx="12" cy="12" r="4"/>'
};
const DEV_FIELDS=[
  ['ip','IP-Adresse','mono'],['mac','MAC-Adresse','mono'],['hostname','Hostname','mono'],['room','Raum'],
  ['model','Hersteller / Modell'],['serial','Seriennummer','mono'],['firmware','Firmware / Betriebssystem'],
  ['purchase','Kaufdatum','date'],['warranty','Garantie bis','date'],['url','Weboberfläche (URL)','url'],
  ['invoice','Rechnung / Handbuch (Link)','url'],['ports','Anzahl Ports','number']
];
const PORT_TYPES=['switch','router','firewall','modem'];
const NW=168, NH=50;

let data, view='topo', edit=false, sel=null, dirty=false, fail=null, linkFrom=null, search='', showFree=false;
const hiddenKinds=new Set();
/* Geräte im Plan aus-/einblenden: Gruppen-Filter (pro Browser gemerkt) + einzeln ausgeblendete Geräte (d.hidden, in den Daten) */
/* Topologie und Grundriss haben getrennte Filter (und getrennte Einzel-Ausblendungen: d.hidden / d.hiddenPlan) */
const VIS0=()=>({cats:[],wlan:false,offline:false});
let visAll={topo:VIS0(),plan:VIS0()};
try{const o=JSON.parse(localStorage.getItem('netzplan-vis')||'{}'); if(o.topo||o.plan){Object.assign(visAll.topo,o.topo||{});Object.assign(visAll.plan,o.plan||{});} else Object.assign(visAll.topo,o);}catch{}
const VK=()=>view==='plan'?'plan':'topo', VS=()=>visAll[VK()], HK=()=>view==='plan'?'hiddenPlan':'hidden';
const VNAME=()=>view==='plan'?'im Grundriss':'in der Topologie';
let HID=new Set(), visOpen=false;
const saveVis=()=>{try{localStorage.setItem('netzplan-vis',JSON.stringify(visAll))}catch{}};
const INFRA=['internet','firewall','router','modem','switch','ap','accesspoint'];
const VIS_CATS=['srv','vm','end','sh','hh'];
const cam={topo:{x:0,y:0,k:1},plan:{x:0,y:0,k:1}};
const fitted={topo:false,plan:false};

const $=s=>document.querySelector(s);
const svg=$('#canvas'), side=$('#side'), page=$('#page');
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
/* Kopieren – navigator.clipboard gibt es nur über HTTPS/localhost; die Synology-Seite läuft über http, daher Ersatzweg */
function copyText(txt,what){
  const ok=()=>toast(`${what||'Text'} kopiert: ${txt}`), fallback=()=>{
    const ta=document.createElement('textarea'); ta.value=txt; ta.setAttribute('readonly',''); ta.style.cssText='position:absolute;left:-9999px;top:0;opacity:0';
    document.body.appendChild(ta); const sel=document.getSelection(), old=sel.rangeCount?sel.getRangeAt(0):null; ta.select(); ta.setSelectionRange(0,txt.length);
    let r=false; try{r=document.execCommand('copy');}catch{} ta.remove(); if(old){sel.removeAllRanges();sel.addRange(old);}
    r?ok():toast('Kopieren nicht möglich – bitte markieren und Strg+C drücken'); };
  if(navigator.clipboard&&window.isSecureContext) navigator.clipboard.writeText(txt).then(ok,fallback); else fallback();
}
const copyBtn=(v,what)=>v?` <button class="copy" data-copy="${esc(v)}" data-copywhat="${esc(what)}" title="${esc(what)} kopieren" aria-label="${esc(what)} kopieren">⧉</button>`:'';
const textSelected=()=>{const s=document.getSelection(); return !!(s&&!s.isCollapsed&&s.toString().trim());};
const uid=p=>p+Date.now().toString(36)+Math.random().toString(36).slice(2,5);
const dev=id=>data.devices.find(d=>d.id===id);
const link=id=>data.links.find(l=>l.id===id);
const allTypes=()=>{const r={...TYPES}; for(const c of (data&&data.customTypes)||[]) r[c.id]={n:c.n,i:c.i,c:c.c,custom:true}; return r;};
const typeOf=d=>allTypes()[d.type]||TYPES.other;
const icoHtml=(t,s=18)=>`<svg viewBox="0 0 24 24" width="${s}" height="${s}" class="ico cat-${t.c}" aria-hidden="true">${icoPath(t.i)}</svg>`;
const CATS={net:'Netzwerk',srv:'Server / Speicher',vm:'Virtuell',end:'Endgerät',sh:'Smart Home',hh:'Haushalt'};
let typeOpen=false, typeForm=null;
const trunc=(s,n)=>s.length>n?s.slice(0,n-1)+'…':s;
