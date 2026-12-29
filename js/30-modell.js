/* Netzplan – Datenmodell: Hosts/VMs, Standorte, Ausfall-Simulation */
"use strict";
/* ---------- Hosts: VMs/Container „laufen auf“ einem Server ---------- */
const HOST_TYPES=['server','nas','pc'];
const GUEST_TYPES=['vm','container','firewall','router','other'];
const FPAD=14, FHEAD=44, FVG=12;
let dragging=null, dropTarget=null;   /* während ein Gerät gezogen wird */
const hostOf=d=>d&&d.host?dev(d.host)||null:null;
const guestsOf=id=>data.devices.filter(g=>g.host===id);
const canHost=d=>!d.host&&(HOST_TYPES.includes(d.type)||guestsOf(d.id).length>0);
const canBeGuest=d=>GUEST_TYPES.includes(d.type)&&!guestsOf(d.id).length;
/* Rahmen um alle Gäste eines Hosts (ohne das gerade gezogene Gerät) */
function frameRect(h,skip=dragging){
  const gs=guestsOf(h.id).filter(g=>g.id!==skip&&!HID.has(g.id)); if(!gs.length) return null;
  let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;
  for(const g of gs){x0=Math.min(x0,g.pos.x-NW/2);x1=Math.max(x1,g.pos.x+NW/2);y0=Math.min(y0,g.pos.y-NH/2);y1=Math.max(y1,g.pos.y+NH/2);}
  x0-=FPAD;x1+=FPAD;y0-=FPAD+FHEAD;y1+=FPAD;
  if(x1-x0<220){const m=(x0+x1)/2;x0=m-110;x1=m+110;}
  return {x:(x0+x1)/2,y:(y0+y1)/2,w:x1-x0,h:y1-y0,x0,y0,x1,y1};
}
const isFramed=h=>view==='topo'&&!h.host&&!h.collapsed&&!!frameRect(h);
/* Gerät, das in der aktuellen Ansicht stellvertretend gezeichnet wird */
function rep(d){const h=hostOf(d); if(view==='plan') return h||d; return h&&h.collapsed?h:d;}
/* Darstellungs-Box {x,y,w,h} (Mitte + Größe); null = nicht sichtbar */
function box(d){
  if(HID.has(d.id)||HID.has(rep(d).id)) return null;
  if(view==='plan'){const r=rep(d); return onFloor(r)?{x:r.fpos.x,y:r.fpos.y,w:38,h:38}:null;}
  const r=rep(d); if(r!==d) return box(r);
  if(isFramed(d)) return frameRect(d);
  return {x:d.pos.x,y:d.pos.y,w:NW,h:NH};
}
function assignHost(d,hid,keepPos){
  const old=hostOf(d), H=hid?dev(hid):null;
  if(H&&H.id===d.host) return;
  if(H){
    const others=guestsOf(H.id).filter(g=>g.id!==d.id);
    if(!keepPos){
      if(others.length){const last=others.reduce((a,b)=>b.pos.y>a.pos.y?b:a); d.pos={x:last.pos.x,y:last.pos.y+NH+FVG};}
      else d.pos={x:H.pos.x,y:H.pos.y+FHEAD+FPAD};
    }
    d.host=H.id; H.collapsed=false; if(keepPos) restack(H,d.id);
    data.links=data.links.filter(l=>!((l.from===d.id&&l.to===H.id)||(l.from===H.id&&l.to===d.id)));
    logEntry(`${d.name} läuft jetzt auf ${H.name}`);
  }else if(old){
    delete d.host; logEntry(`${d.name} läuft nicht mehr auf ${old.name}`);
  }
}
/* Gäste eines Hosts sauber untereinander ausrichten (Reihenfolge nach Höhe, z. B. nach dem Reinziehen) */
function restack(H,moved){
  const gs=guestsOf(H.id).sort((a,b)=>a.pos.y-b.pos.y); if(!gs.length) return;
  const ref=gs.filter(g=>g.id!==moved), base=ref.length?ref:gs;
  const x=base[0].pos.x, y0=Math.min(...base.map(g=>g.pos.y));
  gs.forEach((g,i)=>{g.pos={x,y:y0+i*(NH+FVG)};});
}
function toggleCollapse(id){const h=dev(id);
  if(!h.collapsed){const f=frameRect(h,null); if(f) h.pos={x:Math.round(f.x),y:Math.round(f.y0+NH/2)};}
  h.collapsed=!h.collapsed; if(edit) setDirty(true); renderCanvas(); renderSide();}
function findDropHost(d,p){
  if(!canBeGuest(d)) return null;
  for(const H of data.devices){
    if(H.id===d.id||!canHost(H)) continue;
    const f=view==='topo'&&!H.collapsed?frameRect(H,d.id):null;
    const r=f||{x0:H.pos.x-NW/2,x1:H.pos.x+NW/2,y0:H.pos.y-NH/2,y1:H.pos.y+NH/2};
    if(p.x>r.x0&&p.x<r.x1&&p.y>r.y0&&p.y<r.y1) return H.id;
  }
  return null;
}
/* ---------- Standorte (Zuhause + weitere Standorte wie Büro oder Außenstelle) ---------- */
const ZPAD=26, ZHEAD=30;
let dropSite=null;
function siteOf(d){const h=hostOf(d); return h?siteOf(h):(d.site&&data.sites.some(s=>s.id===d.site)?d.site:'home');}
const siteName=id=>id==='home'?(data.meta.homeName||'Zuhause'):(data.sites.find(s=>s.id===id)||{}).name||'?';
const zonesActive=()=>data.sites.some(s=>data.devices.some(d=>siteOf(d)===s.id));
function zoneRect(sk,skip){
  let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;
  for(const d of data.devices){ if(d.id===skip||(skip&&d.host===skip)||siteOf(d)!==sk||rep(d)!==d) continue;
    const b=box(d); if(!b) continue; const pm=hostPorts(d).length&&isFramed(d)?32:0; /* Port-Kästchen am Rahmen mit einrechnen */
    x0=Math.min(x0,b.x-b.w/2);x1=Math.max(x1,b.x+b.w/2);y0=Math.min(y0,b.y-b.h/2-pm);y1=Math.max(y1,b.y+b.h/2+pm);}
  if(!isFinite(x0)) return null;
  x0-=ZPAD;x1+=ZPAD;y0-=ZPAD+ZHEAD;y1+=ZPAD;
  return {x0,y0,x1,y1,w:x1-x0,h:y1-y0};
}
function findDropSite(d,p){
  /* Ein Gerät bleibt in seinem Standort, bis es in einen anderen Standort-Rahmen gezogen wird (der Rahmen wandert mit) */
  const own=siteOf(d), inZ=z=>z&&p.x>z.x0&&p.x<z.x1&&p.y>z.y0&&p.y<z.y1;
  for(const s of data.sites){ if(s.id===own) continue; if(inZ(zoneRect(s.id,d.id))) return s.id; }
  if(own!=='home'&&inZ(zoneRect('home',d.id))) return 'home';
  return own;
}
function setSite(d,sk){ if(siteOf(d)===sk) return; if(sk==='home') delete d.site; else d.site=sk; logEntry(`${d.name}: Standort → ${siteName(sk)}`); }
async function addSite(){const n=(await uiPrompt('Name des neuen Standorts (z. B. Büro):')||'').trim(); if(!n) return null;
  const s={id:uid('s'),name:n}; data.sites.push(s); logEntry(`Standort angelegt: ${n}`); setDirty(true); return s.id;}
/* VPN-Tunnel: geschwungene Linie von Kante zu Kante */
function tunnelPath(A,B){
  const dx=B.x-A.x, dy=B.y-A.y; let p0,p1,c0,c1;
  if(Math.abs(dx)>=Math.abs(dy)){const s=Math.sign(dx)||1; p0={x:A.x+s*A.w/2,y:A.y}; p1={x:B.x-s*B.w/2,y:B.y};
    const k=Math.max(40,Math.abs(p1.x-p0.x)*0.45); c0={x:p0.x+s*k,y:p0.y}; c1={x:p1.x-s*k,y:p1.y};}
  else{const s=Math.sign(dy)||1; p0={x:A.x,y:A.y+s*A.h/2}; p1={x:B.x,y:B.y-s*B.h/2};
    const k=Math.max(40,Math.abs(p1.y-p0.y)*0.45); c0={x:p0.x,y:p0.y+s*k}; c1={x:p1.x,y:p1.y-s*k};}
  const mid={x:(p0.x+3*c0.x+3*c1.x+p1.x)/8,y:(p0.y+3*c0.y+3*c1.y+p1.y)/8};
  return {d:`M${p0.x} ${p0.y} C${c0.x} ${c0.y} ${c1.x} ${c1.y} ${p1.x} ${p1.y}`,mid};
}
/* VPN-Tunnel als Röhre entlang eines rechtwinkligen Weges mit runden Ecken (so kann er Geräten ausweichen) */
function roundD(pts,r=16){
  let d=`M${pts[0].x} ${pts[0].y}`;
  for(let i=1;i<pts.length-1;i++){const p=pts[i-1],c=pts[i],n=pts[i+1];
    const l1=Math.hypot(c.x-p.x,c.y-p.y), l2=Math.hypot(n.x-c.x,n.y-c.y), k=Math.min(r,l1/2,l2/2);
    const a={x:c.x+(p.x-c.x)/l1*k,y:c.y+(p.y-c.y)/l1*k}, b={x:c.x+(n.x-c.x)/l2*k,y:c.y+(n.y-c.y)/l2*k};
    d+=` L${a.x} ${a.y} Q${c.x} ${c.y} ${b.x} ${b.y}`;}
  const e=pts[pts.length-1]; return d+` L${e.x} ${e.y}`;
}
function longMid(pts){let best=null; for(let i=1;i<pts.length;i++){const L=Math.abs(pts[i].x-pts[i-1].x)+Math.abs(pts[i].y-pts[i-1].y); if(!best||L>best.L) best={L,x:(pts[i].x+pts[i-1].x)/2,y:(pts[i].y+pts[i-1].y)/2};} return best;}
const LOCK='<rect x="-6" y="-1" width="12" height="9" rx="2" class="lk"/><path d="M-4 -1 v-3 a4 4 0 0 1 8 0 v3" class="lks"/>';

/* Alte „virtuelle“ Verbindungen zwischen Server und VM in „läuft auf“ umwandeln */
function migrateVirtual(){
  let n=0;
  for(const l of [...data.links]){
    if(l.kind!=='virtual') continue; const a=dev(l.from), b=dev(l.to); if(!a||!b) continue;
    const ha=HOST_TYPES.includes(a.type), hb=HOST_TYPES.includes(b.type); if(ha===hb) continue;
    const [H,G]=ha?[a,b]:[b,a]; if(G.host||H.host||guestsOf(G.id).length) continue;
    G.host=H.id; data.links=data.links.filter(x=>x!==l); n++;
  }
  return n;
}

/* Startpunkte: je zusammenhängender Gruppe von Geräten das „oberste“ Gerät
   (Internet > Router > Firewall > Switch > …, bei Gleichstand das mit den meisten Verbindungen). */
const ROOT_PRIO=['internet','router','firewall','switch','ap','server','nas'];
function neighbors(id){const r=[];
  for(const l of data.links){const o=l.from===id?l.to:l.to===id?l.from:null;if(o&&dev(o))r.push(o);}
  const d=dev(id); if(d&&d.host&&dev(d.host)) r.push(d.host); for(const g of guestsOf(id)) r.push(g.id);
  return r;}
function pickRoots(){
  const deg=id=>neighbors(id).length, pr=d=>{const i=ROOT_PRIO.indexOf(d.type);return i<0?99:i;};
  const order=data.devices.filter(d=>deg(d.id)>0).sort((a,b)=>pr(a)-pr(b)||deg(b.id)-deg(a.id));
  const seen=new Set(), roots=[];
  for(const d of order){ if(seen.has(d.id)) continue; roots.push(d.id);
    const q=[d.id]; seen.add(d.id); while(q.length){for(const o of neighbors(q.shift())) if(!seen.has(o)){seen.add(o);q.push(o);}} }
  return roots;
}
/* ---------- Ausfall-Simulation ---------- */
function reach(skip){
  const roots=pickRoots().filter(id=>id!==skip);
  const seen=new Set(roots), q=[...roots];
  while(q.length){const id=q.shift(); for(const o of neighbors(id)) if(o!==skip&&!seen.has(o)){seen.add(o);q.push(o);}}
  return seen;
}
function affectedBy(id){const base=reach(null), now=reach(id); return new Set([...base].filter(x=>!now.has(x)));}

