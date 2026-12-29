/* Netzplan – Linienführung, Aufräumen, automatisch anordnen */
"use strict";
/* ---------- Linien prüfen: läuft eine Linie durch ein Gerät oder einen Host-Rahmen, wird ein anderer Weg gesucht ---------- */
function topoRoutes(){ /* aktuelle Wege aller sichtbaren Linien in der Topologie */
  const out=[];
  for(const l of data.links){ if(isAlt(l)&&!altShown(l)) continue; const a=dev(l.from), b=dev(l.to);
    if(!a||!b||rep(a)===rep(b)) continue; const A0=box(a), B0=box(b); if(!A0||!B0) continue; const A=epBox(l,a,A0), B=epBox(l,b,B0);
    out.push({l,a,b,A,B,pts:route(A,B,l.bend).pts}); }
  return out;
}
function obstacles(){
  const o=[];
  for(const d of data.devices){ if(HID.has(d.id)||rep(d)!==d) continue;
    if(isFramed(d)){const f=frameRect(d); if(f) o.push({id:d.id,frame:true,x0:f.x0,y0:f.y0,x1:f.x1,y1:f.y1});}
    else {const b=box(d); if(b) o.push({id:d.id,x0:b.x-b.w/2,y0:b.y-b.h/2,x1:b.x+b.w/2,y1:b.y+b.h/2});} }
  if(data.sites.length) for(const sk of ['home',...data.sites.map(x=>x.id)]){const z=zoneRect(sk); if(z) o.push({id:'zone:'+sk,frame:true,zone:true,x0:z.x0,y0:z.y0,x1:z.x1,y1:z.y1});} /* Standort-Rahmen: kreuzen ja, entlanglaufen nein */
  return o;
}
const segHit=(p,q,r,pad=3)=>{const x0=r.x0-pad,x1=r.x1+pad,y0=r.y0-pad,y1=r.y1+pad;
  if(p.x===q.x) return p.x>x0&&p.x<x1&&Math.max(p.y,q.y)>y0&&Math.min(p.y,q.y)<y1;
  if(p.y===q.y) return p.y>y0&&p.y<y1&&Math.max(p.x,q.x)>x0&&Math.min(p.x,q.x)<x1;
  return false;};
function routeScore(R,pts,obs,others){
  const skip=new Set([R.a.id,R.b.id,R.a.host,R.b.host].filter(Boolean));
  let hit=0, cross=0, len=0, edge=0, prox=0, over=0;
  /* Kopfzeile des eigenen Host-Rahmens ist tabu: eine Leitung zu einer VM kommt von der Seite, nicht quer durch den Server-Kopf */
  const heads=[];
  for(const [g,o] of [[R.a,R.b],[R.b,R.a]]){ const H=g.host&&dev(g.host); if(!H||!isFramed(H)||o.id===H.id||o.host===H.id) continue;
    const F=frameRect(H); if(F) heads.push({x0:F.x0,y0:F.y0,x1:F.x1,y1:F.y0+FHEAD}); }
  for(let i=1;i<pts.length;i++){const p=pts[i-1],q=pts[i]; len+=Math.abs(q.x-p.x)+Math.abs(q.y-p.y);
    for(const hd of heads) if(segHit(p,q,hd,0)) hit++;
    for(const r of obs){ if(!r.zone&&!skip.has(r.id)&&segHit(p,q,r,r.frame?0:6)) hit++;
      if(r.frame){ const nearV=p.x===q.x&&(Math.abs(p.x-r.x0)<19||Math.abs(p.x-r.x1)<19)&&Math.max(p.y,q.y)>r.y0&&Math.min(p.y,q.y)<r.y1,
        nearH=p.y===q.y&&(Math.abs(p.y-r.y0)<17||Math.abs(p.y-r.y1)<17)&&Math.max(p.x,q.x)>r.x0&&Math.min(p.x,q.x)<r.x1; if(nearV||nearH) edge++;
        if(p.x===q.x&&Math.max(p.y,q.y)>r.y0&&Math.min(p.y,q.y)<r.y1){const dd=Math.min(Math.abs(p.x-r.x0),Math.abs(p.x-r.x1)); if(dd<30) prox+=30-dd;}
        if(p.y===q.y&&Math.max(p.x,q.x)>r.x0&&Math.min(p.x,q.x)<r.x1){const dd=Math.min(Math.abs(p.y-r.y0),Math.abs(p.y-r.y1)); if(dd<24) prox+=24-dd;} } }
    for(const O of others){ if(O.l===R.l) continue; const nah=O.a===R.a||O.a===R.b||O.b===R.a||O.b===R.b; if(nah&&wegBuendel(R,O)) continue;   // Sammelleitung vom selben Gerät: erlaubt
      for(let j=1;j<O.pts.length;j++){const u=O.pts[j-1],v=O.pts[j];
        const [h1,h2,vv1,vv2]=p.y===q.y&&u.x===v.x?[p,q,u,v]:p.x===q.x&&u.y===v.y?[u,v,p,q]:[null];
        if(h1&&vv1.x>Math.min(h1.x,h2.x)&&vv1.x<Math.max(h1.x,h2.x)&&h1.y>Math.min(vv1.y,vv2.y)&&h1.y<Math.max(vv1.y,vv2.y)) cross++;
        /* auf einer fremden Linie entlanglaufen: sieht aus wie eine Verbindung, die es nicht gibt */
        if(p.x===q.x&&u.x===v.x&&p.x===u.x&&Math.min(Math.max(p.y,q.y),Math.max(u.y,v.y))-Math.max(Math.min(p.y,q.y),Math.min(u.y,v.y))>2) over++;
        if(p.y===q.y&&u.y===v.y&&p.y===u.y&&Math.min(Math.max(p.x,q.x),Math.max(u.x,v.x))-Math.max(Math.min(p.x,q.x),Math.min(u.x,v.x))>2) over++;}}}
  /* eigener Knick auf einer fremden Linie (ohne gemeinsames Gerät): sieht aus wie eine Abzweigung dorthin */
  let stoss=0;
  for(const O of others){ if(O.l===R.l||wegBuendel(R,O)) continue;
    for(let i=1;i<pts.length-1;i++){ const k=pts[i];
      for(let j=1;j<O.pts.length;j++){ const u=O.pts[j-1], v=O.pts[j];
        if((u.x===v.x&&k.x===u.x&&k.y>=Math.min(u.y,v.y)&&k.y<=Math.max(u.y,v.y))||(u.y===v.y&&k.y===u.y&&k.x>=Math.min(u.x,v.x)&&k.x<=Math.max(u.x,v.x))){ stoss++; break; } } } }
  /* Baum-Richtung: oberes Gerät unten raus, unteres oben rein */
  const sA=wegSeite(R.A,pts[0],pts[1]).s, sB=wegSeite(R.B,pts[pts.length-1],pts[pts.length-2]).s, richt=wegSeiteKosten(R,'a',sA)+wegSeiteKosten(R,'b',sB);
  return {hit:hit+edge, score:hit*1000+edge*400+over*150+stoss*200+cross*60+richt+Math.max(0,pts.length-2)*10+len*0.05+prox*1.5};
}
function routeCands(R){
  const [U,L]=R.A.y<=R.B.y?[R.A,R.B]:[R.B,R.A], c=[R.l.bend||null];
  if(L.y-L.h/2<U.y+U.h/2+16){ const [P,Q]=R.A.x<R.B.x?[R.A,R.B]:[R.B,R.A], x1=P.x+P.w/2, x2=Q.x-Q.w/2;
    for(const f of [.25,.5,.75]) c.push({t:'side',v:Math.round(x1+(x2-x1)*f-P.x)});
    for(const k of [1,2,3]){c.push({t:'side',v:Math.round(x2+Q.w+20*k-P.x)}); c.push({t:'side',v:Math.round(P.x-P.w/2-20*k-P.x)});}
  } else {
    const aBot=U.y+U.h/2, bTop=L.y-L.h/2;
    for(const f of [.15,.35,.5,.65,.85]) c.push({t:'elbow',v:Math.round((bTop-aBot)*f)});
    c.push({t:'trunk',v:0});
    /* liegt das untere Gerät in einem Host-Rahmen, außerhalb des Rahmens herunterführen */
    const ld=L===R.A?R.a:R.b, H=ld.host&&dev(ld.host), F=H&&isFramed(H)?frameRect(H):null;
    const xl=F?F.x0:L.x-L.w/2, xr=F?F.x1:L.x+L.w/2;
    for(const k of [0,1,2,3]){const o=U.w/2+14+22*k; c.push({t:'trunk',v:Math.round(o)}); c.push({t:'trunk',v:-Math.round(o)});
      c.push({t:'lane',v:Math.round(xr+16+22*k-L.x)}); c.push({t:'lane',v:Math.round(xl-16-22*k-L.x)});}
    /* Mitte der Lücke zum nächsten Nachbarn rechts/links */
    const obs=obstacles().filter(o=>!o.zone&&o.y1>U.y&&o.y0<L.y&&o.id!==ld.id&&o.id!==ld.host);
    const nr=Math.min(...obs.filter(o=>o.x0>=xr-1).map(o=>o.x0)), nl=Math.max(...obs.filter(o=>o.x1<=xl+1).map(o=>o.x1));
    const lr=Math.round((isFinite(nr)&&nr-xr<90?(xr+nr)/2:xr+24)-L.x), ll=Math.round((isFinite(nl)&&xl-nl<90?(xl+nl)/2:xl-24)-L.x);
    for(const y of [26,46,66,90]){ c.push({t:'lane',v:lr,y}); c.push({t:'lane',v:ll,y}); }
  }
  return c;
}
/* Prüft die Linien (alle oder nur bestimmte) und biegt sie um, wenn sie durch Geräte laufen. Liefert die Zahl der Linien, die sich nicht frei führen ließen. */
function fixRoutes(only,optimize){
  const tv=view; view='topo'; calcHidden(); calcIfSlots(); calcPorts();
  const obs=obstacles(); const routes=topoRoutes(); let left=0;
  /* beim Aufräumen alle Linien neu bewerten – kurze zuerst, damit lange Leitungen sich danach richten */
  const reihe=optimize?[...routes].sort((p,q)=>(Math.abs(p.A.x-p.B.x)+Math.abs(p.A.y-p.B.y))-(Math.abs(q.A.x-q.B.x)+Math.abs(q.A.y-q.B.y))):routes;
  for(const R of reihe){
    if(only&&!only.has(R.l.id)) continue; if(R.l.bend&&R.l.bend.m) continue;   // von Hand gelegt: bleibt
    const lage=[R.A.x,R.A.y,R.B.x,R.B.y].map(Math.round).join(','), wb=R.l.bend&&R.l.bend.t==='weg'?R.l.bend:null;
    const verschoben=wb&&wb.ac!==lage;   // ein Endgerät wurde seit der Suche bewegt → Weg neu bewerten
    const cur=routeScore(R,R.pts,obs,routes); if(!cur.hit&&!optimize&&!verschoben) continue;
    let best={bend:R.l.bend||null,pts:R.pts,sc:cur};
    const probe=bend=>{ const pts=route(R.A,R.B,bend).pts, sc=routeScore(R,pts,obs,routes); if(sc.score<best.sc.score-0.5) best={bend,pts,sc}; };
    for(const cand of routeCands(R)) if(!(cand&&cand.t==='weg')) probe(cand);
    probe(null);   // gewohnte Baum-Darstellung immer mit prüfen
    /* Wegsuche (65-wege.js) nur, wenn sie klar besser ist als die gewohnte Baum-Darstellung */
    const w=wegSuchen(R,obs,routes); if(w){ const pts=route(R.A,R.B,w).pts, sc=routeScore(R,pts,obs,routes); if(sc.hit<best.sc.hit||(sc.hit===best.sc.hit&&sc.score<best.sc.score-40)) best={bend:w,pts,sc}; }
    if(best.bend&&best.bend.t==='weg') best.bend.ac=lage;
    if(best.bend) R.l.bend=best.bend; else delete R.l.bend; R.pts=best.pts;
    if(best.sc.hit>0) left++;
  }
  if(optimize) sammelHoehe(routes,obs);
  view=tv; return left;
}
/* Alle Linien, die von einem Gerät nach unten abgehen, auf einer gemeinsamen Querleitung führen –
   sonst liegen mehrere Querleitungen knapp übereinander, wenn die Geräte darunter nicht genau auf einer Höhe stehen */
function sammelHoehe(routes,obs){
  const gruppen=new Map();
  for(const R of routes){ const b=R.l.bend; if(b&&(b.m||!['elbow','weg'].includes(b.t))) continue;   // von Hand gelegt oder bewusst seitlich: bleibt
    const o=wegOben(R); if(!o) continue; const U=o===R.a?R.A:R.B, L=o===R.a?R.B:R.A;
    if(Math.abs(U.x-L.x)<=Math.min(U.w,L.w)/2-14) continue;   // genau darunter: gerade Linie, braucht keine Querleitung
    const k=o.id+'|'+Math.round(U.x)+'|'+Math.round(U.y+U.h/2); if(!gruppen.has(k)) gruppen.set(k,{U,R:[]}); gruppen.get(k).R.push({R,L}); }
  for(const {U,R:G} of gruppen.values()){ if(G.length<2) continue;
    const aBot=U.y+U.h/2, minTop=Math.min(...G.map(g=>g.L.y-g.L.h/2)), v=Math.round(Math.max(8,Math.min(26,(minTop-aBot)/2)));
    for(const {R} of G){ const bend={t:'elbow',v}, pts=route(R.A,R.B,bend).pts, neu=routeScore(R,pts,obs,routes), jetzt=routeScore(R,R.pts,obs,routes);
      if(neu.hit<=jetzt.hit&&neu.score<=jetzt.score+150){ R.l.bend=bend; R.pts=pts; } }   // nur, wenn dadurch nichts verdeckt wird
  }
}
/* ---------- Aufräumen: Anordnung behalten, nur in Reihen bringen, Überlappungen minimal auflösen, Linien neu führen ---------- */
function topoItems(){
  const out=[];
  for(const d of data.devices){ if(HID.has(d.id)||rep(d)!==d) continue; if(d.host&&dev(d.host)&&isFramed(dev(d.host))) continue;
    let r; if(isFramed(d)){const f=frameRect(d), pm=hostPorts(d).length?32:0; r={x0:f.x0,y0:f.y0-pm,x1:f.x1,y1:f.y1+pm};} else {const b=box(d); if(!b) continue; r={x0:b.x-b.w/2,y0:b.y-b.h/2,x1:b.x+b.w/2,y1:b.y+b.h/2};}
    out.push({d,site:siteOf(d),...r}); }
  return out;
}
function tidyTopo(fixed,alignAll){
  const tv=view; view='topo'; calcHidden(); fixed=fixed||new Set();
  const mv=(it,dx,dy)=>{ if(!dx&&!dy) return; moveDevs([it.d.id],dx,dy); it.x0+=dx;it.x1+=dx;it.y0+=dy;it.y1+=dy; };
  let items=topoItems(); const TOL=26;
  /* 1. Reihen: bewegte Geräte rasten an vorhandenen Reihen ein; beim Aufräumen werden alle fast gleich hohen Geräte auf eine Linie gebracht */
  if(alignAll){
    const sorted=[...items].sort((a,b)=>a.y0-b.y0); let row=[];
    const flush=()=>{ if(row.length>1){ const fx=row.find(i=>fixed.has(i.d.id)); const ys=row.map(i=>i.y0).sort((a,b)=>a-b); const t=fx?fx.y0:ys[Math.floor(ys.length/2)];
      for(const i of row) mv(i,0,Math.round(t-i.y0)); } row=[]; };
    for(const it of sorted){ if(row.length&&(it.y0-row[0].y0>TOL||it.site!==row[0].site)){flush();} row.push(it); } flush();
  } else for(const it of items){ if(!fixed.has(it.d.id)) continue;
    let best=null; for(const o of items){ if(fixed.has(o.d.id)||o.site!==it.site) continue; const d=o.y0-it.y0; if(Math.abs(d)<=TOL&&(!best||Math.abs(d)<Math.abs(best))) best=d; }
    if(best) mv(it,0,Math.round(best)); }
  /* 2. Überlappungen: die anderen minimal zur Seite bzw. nach unten schieben – bewegte Geräte bleiben, wo sie losgelassen wurden */
  const VGAP=14, hg=(a,b)=>isFramed(a.d)&&isFramed(b.d)?38:22; /* zwischen zwei Server-Rahmen mehr Luft für Leitungen */
  for(let pass=0;pass<60;pass++){ let any=false;
    for(let i=0;i<items.length;i++) for(let j=0;j<items.length;j++){ if(i===j) continue; const a=items[i], b=items[j];
      const HG=hg(a,b); if(a.x1+(HG>22?HG:HG/2)<=b.x0||b.x1+(HG>22?HG:HG/2)<=a.x0||a.y1+VGAP/2<=b.y0||b.y1+VGAP/2<=a.y0) continue;
      /* wer weicht aus? nie ein festes; sonst das rechte (gleiche Reihe) bzw. das untere */
      const sameRow=Math.abs(a.y0-b.y0)<TOL;
      let mover, other; if(fixed.has(a.d.id)&&!fixed.has(b.d.id)){mover=b;other=a;} else if(fixed.has(b.d.id)&&!fixed.has(a.d.id)){mover=a;other=b;}
      else if(sameRow){ [other,mover]=a.x0<=b.x0?[a,b]:[b,a]; } else { [other,mover]=a.y0<=b.y0?[a,b]:[b,a]; }
      if(fixed.has(mover.d.id)) continue;
      if(sameRow||(mover.x0>=other.x0+ (other.x1-other.x0)*0.6&&Math.abs(mover.y0-other.y0)<(other.y1-other.y0))){
        const dx=Math.ceil((other.x1+HG)-mover.x0); if(mover.x0>=other.x0) mv(mover,Math.round(dx/5)*5||5,0); else mv(mover,-Math.round(Math.ceil(mover.x1+HG-other.x0)/5)*5||-5,0);
      } else { const dy=Math.ceil((other.y1+VGAP)-mover.y0); if(mover.y0>=other.y0) mv(mover,0,Math.round(dy/5)*5||5); else mv(mover,0,-(Math.round(Math.ceil(mover.y1+VGAP-other.y0)/5)*5||5)); }
      any=true; }
    if(!any) break; }
  /* 3. Standorte (Rahmen) dürfen sich nicht überdecken: der kleinere Standort rückt als Ganzes auf dem kürzesten Weg heraus */
  const sites=[...new Set(items.map(i=>i.site))], ZG=30;
  for(let pass=0;sites.length>1&&pass<20;pass++){ let any=false;
    for(const sa of sites) for(const sb of sites){ if(sa>=sb) continue;
      const A=zoneRect(sa), B=zoneRect(sb); if(!A||!B) continue;
      if(A.x1+ZG<=B.x0||B.x1+ZG<=A.x0||A.y1+ZG<=B.y0||B.y1+ZG<=A.y0) continue;
      const ia=items.filter(i=>i.site===sa), ib=items.filter(i=>i.site===sb), fa=ia.some(i=>fixed.has(i.d.id)), fb=ib.some(i=>fixed.has(i.d.id));
      const [ms,M,O]=(fa&&!fb)?[ib,B,A]:(fb&&!fa)?[ia,A,B]:(ia.length<=ib.length?[ia,A,B]:[ib,B,A]);
      const opts=[[0,O.y0-ZG-M.y1],[0,O.y1+ZG-M.y0],[O.x0-ZG-M.x1,0],[O.x1+ZG-M.x0,0]].sort((u,v)=>Math.abs(u[0]+u[1])-Math.abs(v[0]+v[1]));
      const [dx,dy]=opts[0].map(v=>Math.round(v/5)*5+(v<0?-5:v>0?5:0));
      for(const it of ms) mv(it,dx,dy); any=true; }
    if(!any) break; }
  view=tv;
  return fixRoutes(null,alignAll);
}
/* Beim Ziehen an Reihen/Spalten anderer Geräte einrasten (mit Hilfslinie) */
let guide=null;
function snapDrag(ids){
  if(view!=='topo') return {dx:0,dy:0};
  const set=new Set(ids), items=topoItems(), mine=items.filter(i=>set.has(i.d.id)), rest=items.filter(i=>!set.has(i.d.id)); if(!mine.length) return {dx:0,dy:0};
  const tol=8/cam.topo.k; let by=null, bx=null; guide=null;
  for(const m of mine) for(const o of rest){
    const dy=o.y0-m.y0; if(Math.abs(dy)<=tol&&(by===null||Math.abs(dy)<Math.abs(by.d))) by={d:dy,y:o.y0};
    const mcx=(m.x0+m.x1)/2, ocx=(o.x0+o.x1)/2, dx=ocx-mcx; if(Math.abs(dx)<=tol&&(bx===null||Math.abs(dx)<Math.abs(bx.d))) bx={d:dx,x:ocx};
    const dl=o.x0-m.x0; if(Math.abs(dl)<=tol&&(bx===null||Math.abs(dl)<Math.abs(bx.d))) bx={d:dl,x:o.x0}; }
  guide={y:by?by.y:null,x:bx?bx.x:null};
  return {dx:bx?bx.d:0,dy:by?by.d:0};
}
/* ---------- Automatisch anordnen (Baum) ---------- */
function autoLayout(){
  const ROW=70, GAP=26, VG=16, INDENT=48, SITEGAP=150;
  const byIp=(a,b)=>ipNum(a.ip)-ipNum(b.ip)||a.name.localeCompare(b.name);
  const grp=id=>{const d=dev(id);return d.host&&dev(d.host)?d.host:id;};
  calcHidden(); const vg=id=>guestsOf(id).filter(g=>!HID.has(g.id));
  const isFrame=id=>vg(id).length>0&&!dev(id).collapsed&&!dev(id).host;
  const size=id=>{const n=vg(id).length; return isFrame(id)?{w:220,h:FHEAD+FPAD*2+n*NH+(n-1)*FVG}:{w:NW,h:NH};};
  const pr=d=>{const i=ROOT_PRIO.indexOf(d.type);return i<0?99:i;};
  const S={}, W={}, CX={};
  for(const l of data.links) delete l.bend;
  const markTrunk=(p,c)=>{for(const l of data.links) if(l.kind!=='vpn'&&((l.from===p&&l.to===c)||(l.from===c&&l.to===p))) l.bend={t:'trunk'};};
  const setPos=(id,cx,top)=>{const d=dev(id), s=S[id]||(S[id]=size(id)); CX[id]=cx;
    d.pos={x:Math.round(cx),y:Math.round(isFrame(id)?top+NH/2:top+s.h/2)};
    if(isFrame(id)) vg(id).sort(byIp).forEach((g,i)=>{g.pos={x:Math.round(cx),y:Math.round(top+FHEAD+FPAD+NH/2+i*(NH+FVG))};});};
  /* Ein Standort als Baum; liefert die rechte Kante */
  const layoutSite=(groups,left0,top0)=>{
    const inSet=new Set(groups.map(d=>d.id)), adj={}, wired={}, add=(a,b,w)=>{(adj[a]??=new Set()).add(b); if(w)(wired[a]??=new Set()).add(b);};
    for(const l of data.links){ if(l.kind==='vpn'||isAlt(l)||!dev(l.from)||!dev(l.to)) continue; const a=grp(l.from), b=grp(l.to), w=l.kind!=='wlan';
      if(a!==b&&inSet.has(a)&&inSet.has(b)){add(a,b,w);add(b,a,w);} }
    const deg=id=>adj[id]?adj[id].size:0;
    /* Gerät mit Leitung zu einem Internet-Anschluss außerhalb dieses Standorts = Gateway → wird Wurzel des Baums */
    const upl=id=>data.links.some(l=>{ if(l.kind==='vpn'||isAlt(l)||!dev(l.from)||!dev(l.to)) return false; const a=grp(l.from), b=grp(l.to);
      const o=a===id?b:b===id?a:null; return !!o&&!inSet.has(o)&&dev(o).type==='internet'; });
    for(const d of groups) if(upl(d.id)) adj[d.id]??=new Set();
    const order=groups.filter(d=>deg(d.id)>0||upl(d.id)).sort((a,b)=>(upl(b.id)-upl(a.id))||pr(a)-pr(b)||deg(b.id)-deg(a.id));
    const kids={}, seen=new Set(), roots=[];
    /* Baum: erst alle Kabel-Wege, dann WLAN – ein Gerät mit LAN und WLAN hängt am Kabel, WLAN wird Querverbindung */
    const par={}, core=id=>{const d=dev(id); return INFRA.includes(d.type)||typeOf(d).c==='srv'||vg(id).length>0;},
      hasW=id=>[...(adj[id]||[])].some(o=>!(wired[id]&&wired[id].has(o)));
    for(const r of order){ if(seen.has(r.id)) continue; roots.push(r.id); seen.add(r.id); kids[r.id]=[];
      const qL=[r.id], qW=[];
      while(qL.length||qW.length){
        if(qL.length){const id=qL.shift(); for(const o of wired[id]||[]) if(!seen.has(o)&&!(hasW(o)&&!core(id)&&!core(o))){seen.add(o);kids[id].push(o);kids[o]=[];par[o]=id;qL.push(o);} qW.push(id);}
        else{const id=qW.shift(); for(const o of adj[id]||[]) if(!seen.has(o)){seen.add(o);kids[id].push(o);kids[o]=[];par[o]=id;qL.push(o);}}
      }}
    for(const id in kids) kids[id].sort((x,y)=>byIp(dev(x),dev(y)));
    /* Geschwister, zwischen deren Ästen eine Querverbindung läuft, nebeneinander setzen (kurze Linien statt quer durchs Bild) */
    const depth=id=>{let n=0; while(par[id]){id=par[id];n++;} return n;};
    const aff={}; const affAdd=(a,b)=>{(aff[a]??=new Set()).add(b);(aff[b]??=new Set()).add(a);};
    const tree=new Set(Object.entries(par).map(([c,p])=>c+'|'+p));
    for(const a in adj) for(const b of adj[a]){ if(a>b||tree.has(a+'|'+b)||tree.has(b+'|'+a)||!seen.has(a)||!seen.has(b)) continue;
      let u=a, v=b, du=depth(u), dv=depth(v);
      while(du>dv){u=par[u];du--;} while(dv>du){v=par[v];dv--;}
      while(u!==v&&par[u]&&par[v]&&par[u]!==par[v]){u=par[u];v=par[v];}
      if(u!==v&&par[u]&&par[u]===par[v]) affAdd(u,v); }
    for(const p in kids){ const k=kids[p]; if(k.length<3&&!k.some(c=>aff[c])) continue;
      const done=new Set(), out=[];
      for(const c of k){ if(done.has(c)) continue; const q=[c]; done.add(c);
        while(q.length){const x=q.shift(); out.push(x); for(const y of [...(aff[x]||[])].filter(y=>k.includes(y)&&!done.has(y)).sort((m,n)=>k.indexOf(m)-k.indexOf(n))){done.add(y);q.push(y);}}}
      kids[p]=out; }
    for(const p in kids){ const k=kids[p]; if(k.length>1&&k.every(c=>!kids[c]||!kids[c].length)) k.sort((x,y)=>((adj[x]?.size||0)>1)-((adj[y]?.size||0)>1)); }
    /* Äste mit einem VPN-Ende zu einem anderen Standort nach außen (rechts) – dann läuft der Tunnel nicht quer durch andere Server */
    const vEnd=new Set(); for(const l of data.links){ if(l.kind!=='vpn'||!dev(l.from)||!dev(l.to)) continue;
      for(const [m,o] of [[l.from,l.to],[l.to,l.from]]){ const g=grp(m); if(inSet.has(g)&&!inSet.has(grp(o))) vEnd.add(g); } }
    const hasV=id=>vEnd.has(id)||(kids[id]||[]).some(hasV);
    if(vEnd.size){ for(const p in kids) kids[p].sort((x,y)=>hasV(x)-hasV(y)); roots.sort((x,y)=>hasV(x)-hasV(y)); }
    const isLeaf=id=>!kids[id]||!kids[id].length;
    const stacked=id=>!isFrame(id)&&kids[id]&&kids[id].length>1&&kids[id].every(c=>isLeaf(c)&&!isFrame(c));
    const width=id=>{S[id]=size(id); if(stacked(id)) return W[id]=S[id].w+INDENT;
      const k=kids[id]||[]; if(!k.length) return W[id]=S[id].w;
      return W[id]=Math.max(S[id].w,k.reduce((s,c)=>s+width(c),0)+GAP*(k.length-1));};
    const place=(id,left,top)=>{const k=kids[id]||[], s=S[id];
      if(stacked(id)){setPos(id,left+s.w/2,top); k.forEach((c,i)=>{setPos(c,left+s.w/2+INDENT,top+s.h+VG+i*(NH+VG)); markTrunk(id,c);}); return;}
      if(!k.length){setPos(id,left+W[id]/2,top);return;}
      const total=k.reduce((a,c)=>a+W[c],0)+GAP*(k.length-1); let x=left+(W[id]-total)/2;
      for(const c of k){place(c,x,top+s.h+ROW);x+=W[c]+GAP;}
      setPos(id,(CX[k[0]]+CX[k[k.length-1]])/2,top);};
    let left=left0, right=left0;
    for(const r of roots){width(r);place(r,left,top0);left+=W[r]+GAP*2;right=Math.max(right,left-GAP*2);}
    for(const l of data.links){ if(l.kind==='vpn'||isAlt(l)||!dev(l.from)||!dev(l.to)) continue;
      const a=grp(l.from), b=grp(l.to); if(a===b||!seen.has(a)||!seen.has(b)||par[a]===b||par[b]===a) continue;
      const [u,lo]=dev(a).pos.y<=dev(b).pos.y?[a,b]:[b,a]; if(kids[u]&&kids[u].length) continue;
      const U=dev(u).pos, L=dev(lo).pos, sl=S[lo]||size(lo);
      if(L.y-U.y>NH+10&&Math.abs(U.x-L.x)>sl.w/2+14) l.bend={t:'trunk',v:0}; }
    /* Geräte ohne Verbindung unten in einer Reihe */
    const rest=groups.filter(d=>!seen.has(d.id)).sort(byIp);
    let bottom=top0; for(const d of groups){ if(!seen.has(d.id)) continue; const s=S[d.id]||size(d.id); bottom=Math.max(bottom,d.pos.y+(isFrame(d.id)?s.h-NH/2:s.h/2));}
    let x=left0; for(const d of rest){const s=S[d.id]=size(d.id); setPos(d.id,x+s.w/2,roots.length?bottom+ROW:top0); x+=s.w+GAP; right=Math.max(right,x-GAP);}
    return right;
  };
  let left=0;
  const grpsOf=sk=>data.devices.filter(d=>!(d.host&&dev(d.host))&&siteOf(d)===sk&&!HID.has(d.id));
  /* Standorte, die nur aus Internet-Anschlüssen bestehen, kommen oben über ihr Gateway statt in die Reihe */
  const netSites=data.sites.map(s=>s.id).filter(sk=>{const g=grpsOf(sk); return g.length&&g.every(d=>d.type==='internet');});
  const NETY=20, homeTop=netSites.length?NETY+NH+ZPAD*2+ZHEAD+32+40:20;
  for(const sk of ['home',...data.sites.map(s=>s.id)]){
    if(netSites.includes(sk)) continue;
    const groups=grpsOf(sk);
    if(!groups.length) continue;
    let top0=sk==='home'?homeTop:20;
    if(sk!=='home'){ /* Außenstelle auf Höhe des Tunnel-Endes zu Hause setzen */
      for(const l of data.links){ if(l.kind!=='vpn') continue; const a=dev(l.from), b=dev(l.to); if(!a||!b) continue;
        const [mine,other]=siteOf(a)===sk?[a,b]:siteOf(b)===sk?[b,a]:[null,null];
        if(mine&&siteOf(other)!==sk){const bo=box(other); if(bo){top0=Math.round(bo.y-NH/2); break;}} } }
    left=layoutSite(groups,left,top0)+SITEGAP;
  }
  for(const sk of netSites){
    const g=grpsOf(sk).sort(byIp), xs=[];
    for(const n of g){ const tx=[]; for(const l of data.links){ if(l.kind==='vpn'||isAlt(l)||!dev(l.from)||!dev(l.to)) continue;
        const a=grp(l.from), b=grp(l.to), o=a===n.id?b:b===n.id?a:null; if(o&&siteOf(dev(o))==='home'&&dev(o).pos) tx.push(dev(o).pos.x); }
      xs.push(tx.length?tx.reduce((u,v)=>u+v,0)/tx.length:null); }
    const known=xs.filter(v=>v!==null), cx=known.length?known.reduce((u,v)=>u+v,0)/known.length:left+NW/2;
    let x=cx-(g.length*NW+(g.length-1)*GAP)/2;
    for(const n of g){ setPos(n.id,x+NW/2,NETY); x+=NW+GAP; }
  }
  layoutLeft=fixRoutes();
}
let layoutLeft=0;

