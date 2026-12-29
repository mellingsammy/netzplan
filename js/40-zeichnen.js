/* Netzplan – Zeichnen von Topologie und Grundriss */
"use strict";
/* ---------- Canvas ---------- */
function wlanOnly(d){
  if(INFRA.includes(d.type)||d.host||guestsOf(d.id).length) return false;
  const ls=data.links.filter(l=>l.kind!=='vpn'&&(l.from===d.id||l.to===d.id)&&dev(l.from)&&dev(l.to));
  return ls.length>0&&ls.every(l=>l.kind==='wlan');
}
/* Warum ist ein Gerät ausgeblendet? '' = sichtbar */
function hideReason(d){
  if(d[HK()]) return 'einzeln ausgeblendet';
  if(INFRA.includes(d.type)) return '';
  if(VS().cats.includes(typeOf(d).c)) return 'Gruppe „'+(CATS[typeOf(d).c]||'')+'“ ausgeblendet';
  if(VS().wlan&&wlanOnly(d)) return 'reine WLAN-Geräte ausgeblendet';
  if(VS().offline){const s=statusOf(d); if(s&&!s.on) return 'Offline-Geräte ausgeblendet';}
  return '';
}
/* Ausgewählte, gesuchte oder in der Ausfall-Simulation genutzte Geräte bleiben sichtbar */
function calcHidden(){
  const q=search.trim().toLowerCase(), keep=new Set();
  if(sel&&sel.t==='dev') keep.add(sel.id);
  if(sel&&sel.t==='link'){const l=link(sel.id); if(l){keep.add(l.from);keep.add(l.to);}}
  if(fail) keep.add(fail);
  HID=new Set();
  for(const d of data.devices){ if(keep.has(d.id)||(q&&matches(d,q))) continue; if(hideReason(d)) HID.add(d.id); }
  for(const d of data.devices) if(d.host&&HID.has(d.host)&&!keep.has(d.id)) HID.add(d.id);
}
const hiddenNb=d=>{const s=new Set(); for(const l of data.links){ if(l.kind==='vpn'||isAlt(l)) continue;
  const o=l.from===d.id?l.to:l.to===d.id?l.from:null; if(o&&HID.has(o)) s.add(o);} return [...s].map(dev).filter(Boolean);};
const matches=(d,q)=>[d.name,d.ip,d.mac,d.hostname,d.room,d.model,d.serial,d.notes,typeOf(d).n,...(d.extra||[]).flatMap(i=>[i.name,i.ip,i.mac])].join(' ').toLowerCase().includes(q);
const ICON_ALIAS={pc:'monitor',bell:'doorbell'};
const icoPath=i=>ICONS[i]||ICONS[ICON_ALIAS[i]]||ICONS.dot;
function icon(d,x,y,s){const t=typeOf(d);return `<svg x="${x}" y="${y}" width="${s}" height="${s}" viewBox="0 0 24 24" class="ico cat-${t.c}">${icoPath(t.i)}</svg>`;}
/* Rechtwinklige Linienführung (Topologie). A und B sind Boxen {x,y,w,h}.
   - Standard: senkrecht raus, waagerecht rüber, senkrecht rein (Geschwister teilen sich die waagerechte Leitung)
   - Baum-Stil: senkrechte Leitung links, kurzer Abzweig ins Gerät
   bend = {t:Art, v:Versatz} – vom Nutzer gezogen bzw. Baum-Stil gewählt */
const TRUNK=24;
function route(A,B,bend){
  if(bend&&bend.t==='weg') return {pts:wegPunkte(A,B,bend),handle:null};   // gesucht oder von Hand gelegt (65-wege.js)
  let flip=false;
  if(B.y<A.y){[A,B]=[B,A];flip=true;}
  const aBot=A.y+A.h/2, bTop=B.y-B.h/2, trunkX=A.x-A.w/2+TRUNK;
  const bv=(type,def)=>bend&&bend.t===type&&typeof bend.v==='number'?bend.v:def;
  let pts, handle;
  if(bTop<aBot+16){ /* nebeneinander */
    const [L,R]=A.x<B.x?[A,B]:[B,A], x1=L.x+L.w/2, x2=R.x-R.w/2, mx=L.x+bv('side',(x1+x2)/2-L.x);
    const ny=Math.abs(L.y-R.y)<=Math.min(L.h,R.h)/2-4&&!(bend&&bend.t==='side'); /* fast gleich hoch: gerade Linie ohne Mini-Knick */
    if(ny){const y=Math.round((Math.max(L.y-L.h/2,R.y-R.h/2)+Math.min(L.y+L.h/2,R.y+R.h/2))/2); pts=[{x:x1,y},{x:x2,y}];}
    else pts=[{x:x1,y:L.y},{x:mx,y:L.y},{x:mx,y:R.y},{x:x2,y:R.y}]; if(L!==A) pts.reverse();
    handle={x:mx,y:(L.y+R.y)/2,axis:'x',t:'side',base:L.x};
  }else if(bend&&bend.t==='lane'){ /* Umweg: neben dem unteren Gerät herunter und seitlich hinein */
    const cx=B.x+bv('lane',B.w/2+14), my=aBot+Math.min(bend&&typeof bend.y==='number'?bend.y:26,(bTop-aBot)/2), bx=cx<B.x?B.x-B.w/2:B.x+B.w/2;
    pts=[{x:A.x,y:aBot},{x:A.x,y:my},{x:cx,y:my},{x:cx,y:B.y},{x:bx,y:B.y}];
    handle={x:cx,y:(my+B.y)/2,axis:'x',t:'lane',base:B.x};
  }else if(bend&&bend.t==='trunk'){
    const tx=A.x+bv('trunk',trunkX-A.x);
    const out=tx<A.x-A.w/2?A.x-A.w/2:tx>A.x+A.w/2?A.x+A.w/2:null; /* Leitung außerhalb des Geräts → seitlich abgehen */
    const bx=tx<=B.x?B.x-B.w/2:B.x+B.w/2; /* von der zugewandten Seite ins Gerät */
    pts=out===null?[{x:tx,y:aBot},{x:tx,y:B.y},{x:bx,y:B.y}]:[{x:out,y:A.y},{x:tx,y:A.y},{x:tx,y:B.y},{x:bx,y:B.y}];
    handle={x:tx,y:(aBot+B.y)/2,axis:'x',t:'trunk',base:A.x};
  }else{
    const my=Math.max(aBot+8,Math.min(bTop-8,aBot+bv('elbow',Math.min(26,(bTop-aBot)/2))));
    if(Math.abs(A.x-B.x)<=B.w/2-14){ /* fast übereinander: gerade senkrecht, kein Mini-Knick */
      pts=[{x:A.x,y:aBot},{x:A.x,y:bTop}];
    } else if(Math.abs(A.x-B.x)<=A.w/2-14){ pts=[{x:B.x,y:aBot},{x:B.x,y:bTop}]; }
    else pts=[{x:A.x,y:aBot},{x:A.x,y:my},{x:B.x,y:my},{x:B.x,y:bTop}];
    handle={x:(A.x+B.x)/2,y:my,axis:'y',t:'elbow',base:aBot};
  }
  return {pts:flip?pts.reverse():pts,handle};
}
/* Griffe einer gewählten Linie (Topologie, Bearbeiten): jedes Stück verschiebbar, beide Enden zum Andocken */
function wegGriffe(l,pts){
  if(drag&&drag.t==='wend'&&drag.id===l.id&&drag.zeig) pts=drag.zeig;
  let h='';
  for(let i=1;i<pts.length;i++){ const p=pts[i-1], q=pts[i], L=Math.abs(q.x-p.x)+Math.abs(q.y-p.y); if(L<18) continue;
    const ax=p.x===q.x?'x':'y';
    h+=`<circle class="handle ${ax}${drag&&drag.t==='seg'&&drag.id===l.id&&drag.snap&&ax===drag.axis&&p[ax]===drag.v?' snap':''}" data-seg="${esc(l.id)}:${i-1}" cx="${(p.x+q.x)/2}" cy="${(p.y+q.y)/2}" r="8"><title>Ziehen verschiebt dieses Stück – durch ein Gerät gezogen, sucht die Linie einen Weg über diese Stelle</title></circle>`; }
  for(const [k,p] of [[0,pts[0]],[1,pts[pts.length-1]]])
    h+=`<rect class="wend" data-wend="${esc(l.id)}:${k}" x="${p.x-6}" y="${p.y-6}" width="12" height="12" rx="3"><title>Ziehen, um die Linie an einer anderen Seite oder Stelle des Geräts anzuschließen</title></rect>`;
  return h;
}
function labelAt(pts,end){ /* Port-Beschriftung kurz hinter dem Anfang bzw. vor dem Ende */
  const [p,q]=end?[pts[pts.length-1],pts[pts.length-2]]:[pts[0],pts[1]];
  const dx=Math.sign(q.x-p.x), dy=Math.sign(q.y-p.y);
  return dy?{x:p.x+12,y:p.y+dy*12}:{x:p.x+dx*16,y:p.y-9};
}
function badgeAt(pts){const p=pts[pts.length-1],q=pts[pts.length-2];return {x:(p.x+q.x)/2,y:(p.y+q.y)/2};}
/* Wo eine Linie den Rahmen eines Hosts verlässt (= Netzwerkanschluss des Hosts) */
function crossing(pts,f){
  const inn=p=>p.x>f.x0&&p.x<f.x1&&p.y>f.y0&&p.y<f.y1;
  for(let i=1;i<pts.length;i++){const p=pts[i-1],q=pts[i]; if(inn(p)===inn(q)) continue;
    if(p.x===q.x) return {x:p.x,y:Math.min(p.y,q.y)<f.y0&&Math.max(p.y,q.y)>f.y0?f.y0:f.y1};
    return {x:Math.min(p.x,q.x)<f.x0&&Math.max(p.x,q.x)>f.x0?f.x0:f.x1,y:p.y};}
  return null;
}
function dotSvg(d,x,y){const s=statusOf(d); if(!s) return '';
  return `<circle class="sdot ${s.on?'on':'off'}" cx="${x}" cy="${y}" r="4.5"><title>${s.on?'online':'offline · zuletzt '+agoTxt(s.last)}</title></circle>`;}
/* Wechselnde WLAN-Verbindung (z. B. Handy mal am Repeater, mal an der Fritzbox):
   ausdrücklich markiert (l.alt) oder automatisch jede weitere WLAN-Verbindung eines Geräts nach der ersten */
function isAlt(l){
  if(l.alt===true) return true; if(l.alt===false||l.kind!=='wlan') return false;
  const ap=d=>d&&['ap','accesspoint','router','modem','firewall','switch'].includes(d.type);
  const a=dev(l.from), b=dev(l.to); const client=ap(a)&&!ap(b)?b:ap(b)&&!ap(a)?a:null; if(!client) return false;
  const w=data.links.filter(x=>x.kind==='wlan'&&x.alt!==true&&(x.from===client.id||x.to===client.id));
  return w.length>1&&w[0]!==l;
}
const altShown=l=>sel&&((sel.t==='link'&&sel.id===l.id)||(sel.t==='dev'&&(sel.id===l.from||sel.id===l.to)));
function altCount(d){if(['ap','accesspoint','router','modem','firewall','switch'].includes(d.type)) return 0; return data.links.filter(l=>(l.from===d.id||l.to===d.id)&&isAlt(l)).length;}
function netDots(d){ if((data.nets||[]).length<2) return ''; const ns=netsOfDev(d), vt=d.vtag&&netOfVlan(d.vtag); if(vt&&!ns.includes(vt)) ns.push(vt); if(!ns.length) return '';
  return `<g class="ndots">${ns.slice(0,6).map((n,i)=>`<circle cx="${44+i*10}" cy="${NH-6}" r="3.4" fill="${esc(n.color)}"><title>${esc(netLabel(n))}</title></circle>`).join('')}</g>`;}
function nodeCls(d,base,q,down){
  let c=base;
  if(sel&&sel.t==='dev'&&sel.id===d.id) c+=' sel';
  if(msel.has(d.id)) c+=' msel';
  if((q&&!matches(d,q))||nfOut(d)) c+=' dim';
  if(fail===d.id) c+=' failed'; else if(down&&down.has(d.id)) c+=' down';
  if(dropTarget===d.id) c+=' drop';
  return c;
}
function frameTitle(d,f){ /* Kopfzeile des Rahmens: Name oben, IP darunter (wie bei den Geräte-Karten) */
  const avail=f.w-34-40, name=d.name||'?';
  return dotSvg(d,f.x0+9,f.y0+10)+`<text class="fnm" x="${f.x0+34}" y="${f.y0+19}">${esc(trunc(name,Math.max(6,Math.floor(avail/7.4))))}<title>${esc(name)}</title></text>`+
         `<text class="fip" x="${f.x0+34}" y="${f.y0+34}">${esc(trunc(d.ip||typeOf(d).n,Math.max(6,Math.floor(avail/6.7))))}</text>`;
}
/* Grundriss: WLAN als Funk-Symbol am Gerät, das in Richtung Repeater/Fritzbox zeigt */
const isAP=d=>d&&['ap','accesspoint','router','modem','firewall','switch'].includes(d.type);
function wifiSvg(l,me,ot,cls){
  const P=me.fpos, Q=ot.fpos, ang=Math.atan2(Q.y-P.y,Q.x-P.x), deg=ang*180/Math.PI, R=Math.sin(ang)>0.45?48:25; /* nach unten: unter dem Namen */
  const x=P.x+Math.cos(ang)*R, y=P.y+Math.sin(ang)*R;
  const arc=r=>{const c=Math.cos(Math.PI/4)*r, s=Math.sin(Math.PI/4)*r; return `<path class="arc" d="M${c.toFixed(1)} ${(-s).toFixed(1)} A${r} ${r} 0 0 1 ${c.toFixed(1)} ${s.toFixed(1)}"/>`;};
  return `<g class="wifi${cls}" data-link="${esc(l.id)}"><path class="guide" d="M${x} ${y} L${Q.x} ${Q.y}"/>`+
    `<g transform="translate(${x.toFixed(1)},${y.toFixed(1)}) rotate(${deg.toFixed(1)})"><circle class="whit" cx="7" cy="0" r="14"/><circle class="dot" cx="0" cy="0" r="2.4"/>${arc(6)}${arc(10.5)}${arc(15)}</g>`+
    `<title>WLAN zu ${esc(ot.name)}${l.cable?' · '+esc(l.cable):''}</title></g>`;
}
/* ---------- Physische Ports eines Servers (d.hostports) und welche VMs/Kabel daran hängen ---------- */
const hostPorts=d=>d&&Array.isArray(d.hostports)?d.hostports:[];
const portLabel=p=>(p.name||'Port')+(p.bridge?' · '+p.bridge:'');
function hpOf(l,g){ /* Port, über den Gerät g (Server oder VM darauf) diese Verbindung führt */
  if(!g||l.kind==='vpn') return null;
  const H=hostPorts(g).length?g:(g.host&&dev(g.host)); if(!H||!hostPorts(H).length) return null;
  const o=dev(l.from===g.id?l.to:l.from); if(!o||o.id===H.id||o.host===H.id) return null;
  const v=String(l[l.from===g.id?'hpA':'hpB']||'').trim().toLowerCase(), ps=hostPorts(H);
  let p=v&&ps.find(x=>x.id.toLowerCase()===v||String(x.name||'').toLowerCase()===v||String(x.bridge||'').toLowerCase()===v);
  if(!p&&g!==H&&(g.hports||[]).length) p=ps.find(x=>x.id===g.hports[0]);
  return p?{H,p}:null;
}
const portLinks=(H,p)=>data.links.filter(l=>[dev(l.from),dev(l.to)].some(g=>g&&(g.id===H.id||g.host===H.id)&&(hpOf(l,g)||{}).p===p));
const portGuests=(H,p)=>guestsOf(H.id).filter(g=>(g.hports||[]).includes(p.id));
let PORTPOS=new Map();
function calcPorts(){
  PORTPOS=new Map(); if(view!=='topo') return;
  for(const H of data.devices){ const ps=hostPorts(H); if(!ps.length||HID.has(H.id)||!isFramed(H)) continue; const F=frameRect(H); if(!F) continue;
    const cx=(F.x0+F.x1)/2, by={top:[],bottom:[],left:[],right:[]};
    for(const p of ps){ const ob=[];
      for(const l of portLinks(H,p)){ for(const id of [l.from,l.to]){ const o=dev(id); if(!o||o.id===H.id||o.host===H.id) continue; const b=box(o); if(b) ob.push(b);} }
      let side='bottom', key=cx;
      if(ob.length){ const ox=ob.reduce((s,b)=>s+b.x,0)/ob.length, oy=ob.reduce((s,b)=>s+b.y,0)/ob.length;
        side=oy<F.y0?'top':oy>F.y1?'bottom':(ox<cx?'left':'right'); key=side==='top'||side==='bottom'?ox:oy; }
      by[side].push({p,key}); }
    for(const [side,arr] of Object.entries(by)){ arr.sort((a,b)=>a.key-b.key); const n=arr.length; if(!n) continue;
      const hz=side==='top'||side==='bottom', span=hz?(F.x1-F.x0):(F.y1-F.y0-FHEAD), W=hz?Math.max(42,Math.min(62,span/n-8)):58;
      arr.forEach((it,i)=>{ let x,y; const HH=it.p.bridge?30:20;
        if(side==='top'||side==='bottom'){ x=F.x0+(F.x1-F.x0)*(i+1)/(n+1); y=side==='top'?F.y0-HH/2-1:F.y1+HH/2+1; }
        else { const t=F.y0+FHEAD+6; y=t+(F.y1-t)*(i+1)/(n+1); x=side==='left'?F.x0-W/2-1:F.x1+W/2+1; }
        PORTPOS.set(H.id+'|'+it.p.id,{x:Math.round(x),y:Math.round(y),w:W,h:HH,side,p:it.p,H}); }); }
  }
}
function epBox(l,d,B){ /* Endpunkt einer Verbindung: Port-Kästchen am Server-Rahmen, sonst das Gerät (ggf. mit Anschluss-Versatz) */
  const r=hpOf(l,d); if(r){const pp=PORTPOS.get(r.H.id+'|'+r.p.id); if(pp) return {x:pp.x,y:pp.y,w:pp.w,h:pp.h};}
  return lbox(l,d,B);
}
/* Ein Gerät mit mehreren genutzten Anschlüssen: jede Verbindung verlässt das Gerät an ihrem eigenen Punkt (LAN 1 links, LAN 2 rechts …) */
let IFSLOT=null;
function calcIfSlots(){
  IFSLOT=new Map(); if(view!=='topo') return;
  for(const d of data.devices){ if(!(d.extra||[]).length||rep(d)!==d||HID.has(d.id)||isFramed(d)) continue;
    const ls=data.links.filter(l=>l.kind!=='vpn'&&(l.from===d.id||l.to===d.id)&&!(isAlt(l)&&!altShown(l))&&dev(l.from)&&dev(l.to));
    const by=new Map(); for(const l of ls){const i=linkIf(l,d); if(!by.has(i)) by.set(i,[]); by.get(i).push(l);}
    if(by.size<2) continue;
    const me=box(d); if(!me) continue;
    const avg=arr=>arr.reduce((s,l)=>{const o=dev(l.from===d.id?l.to:l.from), b=o&&box(o); return s+(b?b.x:me.x);},0)/arr.length;
    const order=[...by.entries()].sort((x,y)=>avg(x[1])-avg(y[1])), n=order.length, slot=Math.min(46,(me.w-34)/(n-1));
    order.forEach(([ifId,arr],k)=>{const off=Math.round((k-(n-1)/2)*slot); for(const l of arr) IFSLOT.set(l.id+'|'+d.id,{off,name:ifName(d,ifacesOf(d).find(x=>x.id===ifId))||'Anschluss'});});
  }
}
function lbox(l,d,B){ /* Box für eine Verbindung – bei mehreren Anschlüssen seitlich versetzt */
  const sl=IFSLOT&&IFSLOT.get(l.id+'|'+d.id); if(!sl||!B) return B;
  return {...B,x:B.x+sl.off,w:B.w-2*Math.abs(sl.off)};
}
function brTag(d){ const H=d.host&&dev(d.host); if(!H||!(d.hports||[]).length) return '';
  const used=new Set(guestsOf(H.id).flatMap(g=>g.hports||[])); if(used.size<2&&!hostPorts(H).some(p=>p.bridge)) return '';
  const t=(d.hports||[]).map(id=>hostPorts(H).find(p=>p.id===id)).filter(Boolean).map(p=>p.bridge||p.name).join(' · '); if(!t) return '';
  const tt=trunc(t,24), w=tt.length*5.4+12;
  return `<g class="brtag"><rect x="${NW-10-w}" y="-6" width="${w}" height="12" rx="6"/><text x="${NW-10-w/2}" y="0">${esc(tt)}</text><title>Am Server über: ${esc((d.hports||[]).map(id=>hostPorts(H).find(p=>p.id===id)).filter(Boolean).map(portLabel).join(', '))}</title></g>`; }
function hidBadge(d){const hs=hiddenNb(d); if(!hs.length) return '';
  const x=NW-(altCount(d)?62:30);
  return `<g class="hidb"><rect x="${x}" y="${NH-19}" width="26" height="14" rx="7"/><text x="${x+13}" y="${NH-12}">+${hs.length}</text><title>${hs.length} ausgeblendet: ${esc(hs.map(h=>h.name).join(', '))}</title></g>`;}
function renderCanvas(){
  if(view!=='topo'&&view!=='plan') return;
  calcHidden(); calcIfSlots(); calcPorts(); const portLabs=[]; NFC=null; if(netFilter&&!netById(netFilter)) netFilter=null;
  const plan=view==='plan', c=cam[view], q=search.trim().toLowerCase();
  const down=fail?affectedBy(fail):null;
  let h=`<g transform="translate(${c.x},${c.y}) scale(${c.k})">`, top=''; const stubCount={};
  if(plan&&FP().image){const f=FP();
    h+=`<image href="${esc(safeUrl(f.image))}" x="0" y="0" width="${f.w*(f.scale||1)}" height="${f.h*(f.scale||1)}" opacity="${f.opacity??1}"/>`;}
  /* Standort-Bereiche (ganz hinten) */
  if(!plan&&zonesActive()) for(const sk of ['home',...data.sites.map(s=>s.id)]){
    const dg=dragging&&dev(dragging), leaving=dg&&dropSite&&dropSite!==siteOf(dg);
    const z=zoneRect(sk,leaving?dragging:null); if(!z) continue;
    h+=`<g class="zone${sk==='home'?' home':''}${dropSite===sk&&dragging&&dev(dragging)&&siteOf(dev(dragging))!==sk?' drop':''}"><rect class="zr" x="${z.x0}" y="${z.y0}" width="${z.w}" height="${z.h}" rx="18"/>`+
       `<rect class="zhit" data-zone="${esc(sk)}" x="${z.x0}" y="${z.y0}" width="${z.w}" height="${ZHEAD+8}" rx="18"><title>${edit?'Ziehen, um den Standort zu verschieben':esc(siteName(sk))}</title></rect>`+
       `<text x="${z.x0+18}" y="${z.y0+21}">${esc(siteName(sk))}${edit?' <tspan class="zgrip">⠿ verschieben</tspan>':''}</text></g>`;
  }
  /* Host-Rahmen: Fläche hinter den Linien, Kopfzeile darüber (damit Linien die Schrift nicht verdecken) */
  let heads='';
  if(!plan) for(const d of data.devices){
    if(HID.has(d.id)||!isFramed(d)) continue; const f=frameRect(d), n=guestsOf(d.id).length, cls=nodeCls(d,'frame',q,down);
    h+=`<g class="${cls}" data-dev="${esc(d.id)}"><rect class="fr" x="${f.x0}" y="${f.y0}" width="${f.w}" height="${f.h}" rx="12"/></g>`;
    heads+=`<g class="${cls} fhead" data-dev="${esc(d.id)}">${icon(d,f.x0+10,f.y0+12,18)}${frameTitle(d,f)}`+
       `<g class="tog" data-collapse="${esc(d.id)}"><rect x="${f.x1-30}" y="${f.y0+12}" width="22" height="20" rx="5"/><text x="${f.x1-19}" y="${f.y0+22}">−</text><title>${n} einklappen</title></g></g>`;
  }
  for(const l of data.links){
    if(hiddenKinds.has(l.kind)) continue;
    if(isAlt(l)&&!altShown(l)) continue;
    const a=dev(l.from), b=dev(l.to); if(!a||!b||rep(a)===rep(b)) continue;
    if(HID.has(a.id)||HID.has(b.id)||HID.has(rep(a).id)||HID.has(rep(b).id)) continue;
    let A=box(a), B=box(b);
    if(!plan&&A&&B){A=epBox(l,a,A); B=epBox(l,b,B);}
    if(plan&&(A||B)&&!(A&&B)){ /* Verbindung in eine andere Etage: kurzer Stummel mit Hinweis */
      const [me,ot,M]=A?[rep(a),rep(b),A]:[rep(b),rep(a),B];
      if(onPlan(ot)&&ot.fpos&&ot.floor!==curFloor){
        const k=(stubCount[me.id]=(stubCount[me.id]||0)+1)-1, ex=M.x+k*22-((k%2)?0:0), ey=M.y-58-k*26;
        h+=`<g class="link k-${esc(l.kind)} stub" data-floorjump="${esc(ot.floor)}" data-jumpdev="${esc(ot.id)}"><path class="ln" d="M${M.x} ${M.y-19} L${ex} ${ey}"/>`+
           `<g transform="translate(${ex},${ey})"><rect class="stubpill" x="-4" y="-22" width="${Math.min(220,24+(floorName(ot.floor).length+ot.name.length)*6.6)}" height="20" rx="10"/><text class="stubt" x="6" y="-8">↕ ${esc(floorName(ot.floor))}: ${esc(trunc(ot.name,18))}</text></g><title>Zur Etage ${esc(floorName(ot.floor))} wechseln</title></g>`;
      }
      continue;
    }
    if(!A||!B) continue;
    const dim=(q&&!(matches(a,q)||matches(b,q)))||(down&&(down.has(a.id)||down.has(b.id)))||linkOutNet(l,a,b);
    const s=sel&&sel.t==='link'&&sel.id===l.id;
    if(!plan&&l.kind==='vpn'){ /* Tunnel als Röhre mit Schloss */
      const tr=route(A,B,l.bend), tpts=tr.pts, tp={d:roundD(tpts),mid:longMid(tpts)}, lab=l.tunnel||'VPN';
      if(edit&&s) top+=wegGriffe(l,tpts);
      h+=`<g class="link tunnel${dim?' dim':''}${s?' sel':''}" data-link="${esc(l.id)}"><path class="hit" d="${tp.d}"/><path class="tube" d="${tp.d}"/><path class="core" d="${tp.d}"/>`+
         `<g transform="translate(${tp.mid.x},${tp.mid.y})"><circle class="lkbg" r="13"/>${LOCK}</g><text class="tlab" x="${tp.mid.x}" y="${tp.mid.y+28}">${esc(lab)}</text>`+
         (l.checked?'':`<g class="q"><circle cx="${tp.mid.x+16}" cy="${tp.mid.y-12}" r="8"/><text x="${tp.mid.x+16}" y="${tp.mid.y-12}">?</text></g>`)+`</g>`;
      continue;
    }
    if(plan&&l.kind==='wlan'){ /* kein Strich quer durchs Haus, sondern Funk-Symbol an den Endgeräten */
      const ra=rep(a), rb=rep(b), act=s||(sel&&sel.t==='dev'&&(sel.id===ra.id||sel.id===rb.id));
      const cls=`${dim?' dim':''}${s?' sel':''}${act?' act':''}${isAlt(l)?' alt':''}`;
      if(!isAP(ra)||isAP(rb)) h+=wifiSvg(l,ra,rb,cls);
      if(isAP(ra)&&!isAP(rb)||isAP(ra)&&isAP(rb)) h+=wifiSvg(l,rb,ra,cls);
      continue;
    }
    const r=plan?null:route(A,B,l.bend), pts=plan?[A,...(l.fpts||[]),B]:r.pts, d='M'+pts.map(p=>`${p.x} ${p.y}`).join(' L');
    const act=s||(sel&&sel.t==='dev'&&(sel.id===a.id||sel.id===b.id||sel.id===rep(a).id||sel.id===rep(b).id));
    h+=`<g class="link k-${esc(l.kind)}${dim?' dim':''}${s?' sel':''}${act?' act':''}${isAlt(l)?' alt':''}" data-link="${esc(l.id)}"><path class="hit" d="${d}"/><path class="ln" d="${d}"/>`;
    if(!plan){
      for(const [txt,end] of [[l.portA,false],[l.portB,true]]){ if(!txt) continue; const p=labelAt(pts,end), w=String(txt).length*6.3+4;
        let y=p.y; for(let k=0;k<6&&portLabs.some(o=>Math.abs(o.y-y)<12&&p.x<o.x+o.w&&o.x<p.x+w);k++) y+=13; portLabs.push({x:p.x,y,w});
        h+=`<text class="port" x="${p.x}" y="${y}">${esc(txt)}</text>`; }
      for(const [g,G] of [[a,A],[b,B]]){ const sl=IFSLOT.get(l.id+'|'+g.id); if(!sl) continue;
        const e0=pts[0], e1=pts[pts.length-1], dist=p=>Math.abs(p.x-G.x)+Math.abs(p.y-G.y), e=dist(e0)<=dist(e1)?e0:e1, nb=e===e0?pts[1]:pts[pts.length-2];
        const vert=nb&&nb.x===e.x, ly=vert?(nb.y<e.y?e.y-9:e.y+15):e.y-7, lx=vert?e.x+6:(nb&&nb.x<e.x?e.x-6:e.x+6);
        h+=`<g class="ifm"><circle cx="${e.x}" cy="${e.y}" r="3.6" fill="var(--${l.kind==='wlan'?'wlan':l.kind==='fiber'?'fiber':'lan'})"/><text x="${lx}" y="${ly}" text-anchor="${!vert&&nb&&nb.x<e.x?'end':'start'}">${esc(sl.name)}</text></g>`; }
      /* Anschlusspunkt, wo das Kabel den Host-Rahmen kreuzt */
      for(const [g,other,lab] of [[a,b,l.hpA],[b,a,l.hpB]]){
        const H=hostOf(g); if(!H||rep(g)!==g||!isFramed(H)||other.host===H.id||other.id===H.id||hpOf(l,g)) continue;
        const F=frameRect(H), x=crossing(pts,F); if(!x) continue;
        const ly=x.y===F.y1?x.y+15:x.y===F.y0?x.y-8:x.y-8;
        h+=`<g class="hp"><circle cx="${x.x}" cy="${x.y}" r="5"/>${lab?`<text x="${x.x+9}" y="${ly}">${esc(lab)}</text>`:''}</g>`;
      }
    }
    if(!plan){const lv=linkVlans(l,a,b); if(lv){ const all=[lv.u,...lv.t.filter(v=>v!==lv.u)], txt='VLAN '+all.join(' · '), w=txt.length*5.9+12;
      /* nah am Gerät gegenüber dem Switch – auf gemeinsamen Leitungsstücken überdecken sich die Schilder sonst */
      const E=lv.sw===a?pts[pts.length-1]:pts[0], Nb=lv.sw===a?pts[pts.length-2]:pts[1], L=Math.abs(Nb.x-E.x)+Math.abs(Nb.y-E.y);
      const m=Nb.x===E.x?{x:E.x+w/2+12,y:E.y+Math.sign(Nb.y-E.y)*Math.min(26,L/2)}:{x:E.x+Math.sign(Nb.x-E.x)*Math.min(w/2+14,L/2),y:E.y-13};
      h+=`<g class="vlab" transform="translate(${m.x},${m.y})"><rect x="${-w/2}" y="-9" width="${w}" height="18" rx="9"/><text y="0.5"><tspan class="vk">VLAN </tspan>${all.map((v,i)=>`${i?'<tspan class="vk"> · </tspan>':''}<tspan fill="${esc(vlanColor(v))}"${v===lv.u?'':' font-style="italic"'}>${esc(v)}</tspan>`).join('')}</text><title>untagged ${esc(lv.u)}${lv.t.length?' · getaggt '+esc(lv.t.join(', ')):''}</title></g>`;}}
    if(!l.checked){const m=badgeAt(pts);h+=`<g class="q"><circle cx="${m.x}" cy="${m.y}" r="8"/><text x="${m.x}" y="${m.y}">?</text></g>`;}
    if(plan&&edit&&s){ /* Kabelverlauf im Grundriss: Knickpunkte ziehen, ＋ fügt einen hinzu, Doppelklick entfernt */
      for(let i=1;i<pts.length;i++){const m={x:(pts[i-1].x+pts[i].x)/2,y:(pts[i-1].y+pts[i].y)/2};
        top+=`<g><circle class="fins" data-fins="${esc(l.id)}:${i-1}" cx="${m.x}" cy="${m.y}" r="7"><title>Ziehen, um einen Knick einzufügen</title></circle><text x="${m.x}" y="${m.y}">+</text></g>`;}
      (l.fpts||[]).forEach((q,i)=>{top+=`<circle class="fpt${fsnap===i?' snap':''}" data-fpt="${esc(l.id)}:${i}" cx="${q.x}" cy="${q.y}" r="7"><title>Ziehen zum Verschieben · Doppelklick entfernt den Knick</title></circle>`;});
    }
    if(r&&edit&&s) top+=wegGriffe(l,pts);
    h+='</g>';
  }
  h+=heads;
  if(!plan) for(const pp of PORTPOS.values()){ const used=portLinks(pp.H,pp.p).length||portGuests(pp.H,pp.p).length;
    const act=sel&&((sel.t==='dev'&&(sel.id===pp.H.id||(dev(sel.id)||{}).host===pp.H.id))||(sel.t==='link'&&portLinks(pp.H,pp.p).some(l=>l.id===sel.id)));
    if(act) for(const g of portGuests(pp.H,pp.p)){ if(sel.t==='dev'&&sel.id!==pp.H.id&&sel.id!==g.id) continue; const G=box(g); if(!G) continue;
      const ex=pp.side==='left'?pp.x+pp.w/2:pp.side==='right'?pp.x-pp.w/2:pp.x, ey=pp.side==='top'?pp.y+pp.h/2:pp.side==='bottom'?pp.y-pp.h/2:pp.y;
      const pts=pp.side==='top'||pp.side==='bottom'
        ? (ex>G.x-G.w/2&&ex<G.x+G.w/2?[{x:ex,y:ey},{x:ex,y:pp.side==='top'?G.y-G.h/2:G.y+G.h/2}]:[{x:ex,y:ey},{x:ex,y:G.y},{x:ex<G.x?G.x-G.w/2:G.x+G.w/2,y:G.y}])
        : [{x:ex,y:ey},{x:pp.side==='left'?G.x-G.w/2:G.x+G.w/2,y:ey}];
      h+=`<path class="vlink" d="M${pts.map(q=>q.x+' '+q.y).join(' L')}"/>`; }
    const mc=Math.max(4,Math.floor((pp.w-6)/6));
    h+=`<g class="hport${used?'':' free'}" data-dev="${esc(pp.H.id)}"><rect x="${pp.x-pp.w/2}" y="${pp.y-pp.h/2}" width="${pp.w}" height="${pp.h}" rx="5"/><text x="${pp.x}" y="${pp.p.bridge?pp.y-6:pp.y}">${esc(trunc(pp.p.name||'Port',mc))}</text>`+
       (pp.p.bridge?`<text class="br" x="${pp.x}" y="${pp.y+7}">${esc(trunc(pp.p.bridge,mc))}</text>`:'')+`<title>${esc(pp.H.name)} · ${esc(portLabel(pp.p))}${used?'':' (frei)'}${portGuests(pp.H,pp.p).length?' · VMs: '+esc(portGuests(pp.H,pp.p).map(g=>g.name).join(', ')):''}</title></g>`; }
  for(const d of data.devices){
    if(rep(d)!==d||HID.has(d.id)) continue;
    if(plan){if(!onFloor(d)) continue; const p=d.fpos;
      h+=`<g class="${nodeCls(d,'node',q,down)}" data-dev="${esc(d.id)}" transform="translate(${p.x},${p.y})"><circle class="bg" r="19"/>${icon(d,-11,-11,22)}${dotSvg(d,14,-14)}<text class="lbl" y="34">${esc(trunc(d.name,22))}</text></g>`;
      continue;}
    if(isFramed(d)) continue;
    const p=d.pos, n=guestsOf(d.id).length, coll=n&&d.collapsed;
    h+=`<g class="${nodeCls(d,'node',q,down)}" data-dev="${esc(d.id)}" transform="translate(${p.x-NW/2},${p.y-NH/2})"><rect width="${NW}" height="${NH}" rx="9"/>${icon(d,11,13,24)}${dotSvg(d,9,9)}`+
       `<text class="nm" x="44" y="22">${esc(trunc(d.name||'?',coll?13:18))}</text><text class="ip" x="44" y="38">${esc(trunc(d.ip||typeOf(d).n,coll?14:17))}</text>`+
       netDots(d)+brTag(d)+hidBadge(d)+(altCount(d)?`<g class="altb"><rect x="${NW-30}" y="${NH-19}" width="24" height="14" rx="7"/><text x="${NW-18}" y="${NH-12}">⇄${altCount(d)+1}</text><title>Wechselt zwischen ${altCount(d)+1} WLANs – Gerät anklicken zeigt alle</title></g>`:'')+
       (coll?`<g class="tog" data-collapse="${esc(d.id)}"><rect x="${NW-38}" y="6" width="30" height="20" rx="5"/><text x="${NW-23}" y="16" style="font-size:12px">+${n}</text><title>${n} VM${n>1?'s':''} ausklappen</title></g>`:'')+`</g>`;
  }
  if(guide&&drag&&(drag.t==='node'||drag.t==='group')&&view==='topo'&&drag.moved){ if(guide.y!==null) top+=`<line class="guide-l" x1="-99999" x2="99999" y1="${guide.y}" y2="${guide.y}"/>`; if(guide.x!==null) top+=`<line class="guide-l" y1="-99999" y2="99999" x1="${guide.x}" x2="${guide.x}"/>`; }
  if(drag&&drag.t==='rband'){const a=drag.start,b=drag.cur; top+=`<rect class="rband" x="${Math.min(a.x,b.x)}" y="${Math.min(a.y,b.y)}" width="${Math.abs(b.x-a.x)}" height="${Math.abs(b.y-a.y)}"/>`;}
  svg.innerHTML=h+top+'</g>';
  renderLegend();
}
function fitView(){
  const plan=view==='plan', r=svg.getBoundingClientRect(); if(!r.width) return; calcHidden();
  let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;
  for(const d of data.devices){const b=box(d); if(!b) continue;
    x0=Math.min(x0,b.x-b.w/2);x1=Math.max(x1,b.x+b.w/2);y0=Math.min(y0,b.y-b.h/2);y1=Math.max(y1,b.y+b.h/2+(plan?20:0));}
  if(plan&&FP().image){x0=Math.min(x0,0);y0=Math.min(y0,0);x1=Math.max(x1,FP().w*(FP().scale||1));y1=Math.max(y1,FP().h*(FP().scale||1));}
  if(plan){y0-=90; x1+=120;}  /* Platz für Etagen-Leiste und Hinweise auf andere Etagen */
  if(!isFinite(x0)){cam[view]={x:r.width/2,y:r.height/2,k:1};renderCanvas();return;}
  if(!plan&&zonesActive()){x0-=ZPAD;x1+=ZPAD;y0-=ZPAD+ZHEAD;y1+=ZPAD;}
  const pad=40, k=Math.min(1.4,(r.width-pad*2)/(x1-x0||1),(r.height-pad*2-40)/(y1-y0||1));
  cam[view]={k,x:(r.width-(x1-x0)*k)/2-x0*k,y:(r.height-40-(y1-y0)*k)/2-y0*k};
  renderCanvas();
}
function zoomBy(f,mx,my){const c=cam[view],r=svg.getBoundingClientRect();mx??=r.width/2;my??=r.height/2;
  const k=Math.min(4,Math.max(0.1,c.k*f));c.x=mx-(mx-c.x)*k/c.k;c.y=my-(my-c.y)*k/c.k;c.k=k;renderCanvas();}
function toWorld(e){const r=svg.getBoundingClientRect(),c=cam[view];return {x:(e.clientX-r.left-c.x)/c.k,y:(e.clientY-r.top-c.y)/c.k};}
function viewCenter(){const r=svg.getBoundingClientRect(),c=cam[view]; if(!c||!r.width) return null; return {x:Math.round((r.width/2-c.x)/c.k),y:Math.round((r.height/2-c.y)/c.k)};}

/* Einrasten: andere Linien (parallele Abschnitte) und Gerätemitten in der Nähe */
let snapped=false;
function snapValue(skipId,axis,val){
  const tol=(matchMedia('(pointer:coarse)').matches?18:10)/cam[view].k; let best=null, bd=tol;   // mit dem Finger großzügiger
  const cand=v=>{const d=Math.abs(v-val); if(d<bd){bd=d;best=v;}};
  for(const l of data.links){ if(l.id===skipId||hiddenKinds.has(l.kind)||l.kind==='vpn') continue;
    const a=dev(l.from), b=dev(l.to); if(!a||!b||rep(a)===rep(b)) continue;
    const A0=box(a), B0=box(b); if(!A0||!B0) continue;
    const pts=route(epBox(l,a,A0),epBox(l,b,B0),l.bend).pts;   // genau so, wie die Linie gezeichnet ist
    for(let i=1;i<pts.length;i++){const p=pts[i-1],q=pts[i];
      if(axis==='x'&&p.x===q.x) cand(p.x);
      if(axis==='y'&&p.y===q.y) cand(p.y);}}
  for(const d of data.devices){const b=box(d); if(b) cand(axis==='x'?b.x:b.y);}
  return best;
}
/* Knickpunkt im Grundriss einrasten: gleiche Höhe/Spalte wie Nachbarpunkte, andere Kabel-Knicke und Geräte */
let fsnap=-1, lastFpt=null;
function snapFpt(l,i,w){
  const tol=9/cam.plan.k, A=box(dev(l.from)), B=box(dev(l.to)), own=[A,...l.fpts,B];
  const cx=[], cy=[]; const add=p=>{if(p){cx.push(p.x);cy.push(p.y);}};
  add(own[i]); add(own[i+2]);
  for(const o of data.links) if(o.id!==l.id&&o.fpts) o.fpts.forEach(add);
  for(const d of data.devices){const b=box(d); if(b) add(b);}
  let x=Math.round(w.x/5)*5, y=Math.round(w.y/5)*5, sn=false;
  const near=(arr,v)=>{let best=null,bd=tol; for(const c of arr){const d=Math.abs(c-v); if(d<bd){bd=d;best=c;}} return best;};
  const nx=near(cx,w.x), ny=near(cy,w.y); if(nx!==null){x=nx;sn=true;} if(ny!==null){y=ny;sn=true;}
  return {x,y,sn};
}
svg.addEventListener('dblclick',e=>{const f=e.target.closest('[data-fpt]'); if(!f||!edit) return;
  const [id,i]=f.dataset.fpt.split(':'), l=link(id); l.fpts.splice(+i,1); if(!l.fpts.length) delete l.fpts;
  setDirty(true); renderCanvas(); renderSide();});
