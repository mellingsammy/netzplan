/* Netzplan – Linienwege in der Topologie: Wegsuche, frei gelegte Wege, Andocken
 *
 * Ein frei gelegter oder gesuchter Weg steht in l.bend = {t:'weg', a:Seite, ao:Versatz, b:Seite, bo:Versatz, p:[Punkte], m:1?}
 *   a/b   Seite am Gerät von l.from bzw. l.to: 't' oben, 'b' unten, 'l' links, 'r' rechts
 *   ao/bo Versatz entlang der Seite (vom Mittelpunkt aus)
 *   p     Zwischenpunkte (Weltkoordinaten); schräge Stücke werden beim Zeichnen rechtwinklig ergänzt,
 *         so bleibt der Weg brauchbar, wenn ein Gerät verschoben wird
 *   m     von Hand gelegt → „Aufräumen“ lässt ihn in Ruhe
 */
"use strict";
const WEG_STUB=16, WEG_ABST=14;
/* Welches Gerät liegt bei einer Linie oben (= übergeordnet im Baum)? null, wenn sie nebeneinander stehen */
function wegOben(R){ const A=R.A, B=R.B;
  if(A.y+A.h/2<=B.y-B.h/2-16) return R.a; if(B.y+B.h/2<=A.y-A.h/2-16) return R.b; return null; }
/* Dürfen zwei Linien ein Stück gemeinsam laufen? Nur wenn beide vom selben Gerät nach unten abgehen (Sammelleitung) –
   sonst sähe es aus, als hinge das eine Gerät am anderen */
function wegBuendel(R,O){ const u=wegOben(R), v=wegOben(O); return !!(u&&v&&u===v); }
/* Seite, die im Baum zu erwarten ist: oben unten raus, unten oben rein; nebeneinander seitlich */
function wegSeiteKosten(R,ende,s){
  const g=ende==='a'?R.a:R.b, o=wegOben(R);
  if(!o) return wegSenk(s)?60:0;
  if(o===g) return s==='b'?0:s==='t'?400:160;
  return s==='t'?0:s==='b'?400:160;
}
function wegAnker(B,s,o){
  o=o||0;
  if(s==='t'||s==='b'){ const m=Math.max(0,B.w/2-8); return {x:Math.round(B.x+Math.max(-m,Math.min(m,o))),y:B.y+(s==='b'?B.h/2:-B.h/2)}; }
  const m=Math.max(0,B.h/2-6); return {x:B.x+(s==='r'?B.w/2:-B.w/2),y:Math.round(B.y+Math.max(-m,Math.min(m,o)))};
}
const wegRaus=(p,s,d)=>s==='t'?{x:p.x,y:p.y-d}:s==='b'?{x:p.x,y:p.y+d}:s==='l'?{x:p.x-d,y:p.y}:{x:p.x+d,y:p.y};
const wegSenk=s=>s==='t'||s==='b';
/* rechtwinklig machen und überflüssige Punkte entfernen */
function wegGlatt(P,sa,sb){
  const o=[P[0]];
  for(let i=1;i<P.length;i++){ const p=o[o.length-1], q=P[i];
    if(p.x!==q.x&&p.y!==q.y){
      if(i===1) o.push(wegSenk(sa)?{x:p.x,y:q.y}:{x:q.x,y:p.y});
      else if(i===P.length-1) o.push(wegSenk(sb)?{x:q.x,y:p.y}:{x:p.x,y:q.y});
      else o.push({x:q.x,y:p.y});
    }
    o.push(q); }
  const r=[];
  for(const q of o){ const p=r[r.length-1]; if(p&&p.x===q.x&&p.y===q.y) continue;
    const pp=r[r.length-2]; if(pp&&((pp.x===p.x&&p.x===q.x)||(pp.y===p.y&&p.y===q.y))&&r.length>1){ r[r.length-1]=q; continue; }
    r.push(q); }
  return r;
}
function wegPunkte(A,B,w){
  const a=wegAnker(A,w.a,w.ao), b=wegAnker(B,w.b,w.bo);
  return wegGlatt([a,...(w.p||[]).map(q=>({x:q.x,y:q.y})),b],w.a,w.b);
}
/* Seite und Versatz, an der ein Weg ein Gerät berührt */
function wegSeite(B,p,nb){
  const dx=p.x-B.x, dy=p.y-B.y;
  let s;
  if(Math.abs(Math.abs(dy)-B.h/2)<=1.5&&(!nb||nb.x===p.x)) s=dy>0?'b':'t';
  else if(Math.abs(Math.abs(dx)-B.w/2)<=1.5) s=dx>0?'r':'l';
  else s=Math.abs(dy)/B.h>=Math.abs(dx)/B.w?(dy>0?'b':'t'):(dx>0?'r':'l');
  return {s,o:wegSenk(s)?Math.round(dx):Math.round(dy)};
}
/* den jetzigen Weg einer Linie (gleich welcher Art) als frei gelegten Weg übernehmen */
function wegAus(l,A,B){
  if(l.bend&&l.bend.t==='weg') return JSON.parse(JSON.stringify(l.bend));
  const pts=route(A,B,l.bend).pts, sa=wegSeite(A,pts[0],pts[1]), sb=wegSeite(B,pts[pts.length-1],pts[pts.length-2]);
  return {t:'weg',a:sa.s,ao:sa.o,b:sb.s,bo:sb.o,p:pts.slice(1,-1)};
}
/* zum Ziehen: Weg mit ausdrücklichen Stummeln an beiden Enden, damit sich auch das erste und letzte Stück verschieben lässt */
function wegMitStummeln(A,B,w){
  const P=wegPunkte(A,B,w), a=P[0], b=P[P.length-1];
  const sa=wegRaus(a,w.a,WEG_STUB), sb=wegRaus(b,w.b,WEG_STUB);
  const mitte=P.slice(1,-1);
  return [a,sa,...(mitte.length?mitte:[]),sb,b].reduce((r,q)=>{const p=r[r.length-1]; if(!p||p.x!==q.x||p.y!==q.y) r.push(q); return r;},[]);
}

/* ---------- Wegsuche: kürzester rechtwinkliger Weg durch ein Raster um die Geräte ----------
 * Kosten: Länge + Ecken + Kreuzungen mit anderen Linien + Überdeckung fremder Linien.
 * Linien, die ein Gerät gemeinsam haben, dürfen sich ein Stück teilen (gebündelte Leitung vom Switch). */
const WEG_K={ecke:34, kreuz:70, fremd:160, teil:0.55, seite:18, knick:220};
class WegHeap{ constructor(){this.a=[];} get size(){return this.a.length;}
  push(x){const a=this.a; a.push(x); let i=a.length-1; while(i){const j=(i-1)>>1; if(a[j][0]<=a[i][0]) break; [a[i],a[j]]=[a[j],a[i]]; i=j;}}
  pop(){const a=this.a, t=a[0], e=a.pop(); if(a.length){a[0]=e; let i=0; for(;;){const l=2*i+1,r=l+1; let m=i; if(l<a.length&&a[l][0]<a[m][0]) m=l; if(r<a.length&&a[r][0]<a[m][0]) m=r; if(m===i) break; [a[i],a[m]]=[a[m],a[i]]; i=m;}} return t;} }
function wegSuchen(R,obs,routes,opt){
  opt=opt||{};
  const A=R.A, B=R.B, own=new Set([R.a.id,R.b.id]);
  /* Hindernisse: alle Geräte und Rahmen außer den beiden Endgeräten und deren eigenen Host-Rahmen */
  const sperr=[];
  for(const r of obs){ if(r.zone) continue;
    const eigenerRahmen=r.frame&&(r.id===R.a.host||r.id===R.b.host||r.id===R.a.id||r.id===R.b.id);
    if(own.has(r.id)&&!r.frame) continue;
    if(eigenerRahmen){ const ander=r.id===R.a.host||r.id===R.a.id?R.b:R.a; if(ander.host===r.id||ander.id===r.id) continue;
      sperr.push({x0:r.x0,y0:r.y0,x1:r.x1,y1:r.y0+FHEAD,pad:2}); continue; }   // Kopf des eigenen Server-Rahmens bleibt tabu
    sperr.push({x0:r.x0,y0:r.y0,x1:r.x1,y1:r.y1,pad:r.frame?3:8}); }
  for(const E of [A,B]) sperr.push({x0:E.x-E.w/2,y0:E.y-E.h/2,x1:E.x+E.w/2,y1:E.y+E.h/2,pad:1,eigen:true});
  const frei=p=>!sperr.some(r=>p.x>r.x0-r.pad&&p.x<r.x1+r.pad&&p.y>r.y0-r.pad&&p.y<r.y1+r.pad);
  const strFrei=(p,q)=>!sperr.some(r=>segHit(p,q,r,r.pad));
  /* fremde Linienstücke für Kreuzungen und Überdeckung */
  const fremd=[];
  for(const O of routes){ if(O.l===R.l) continue; const teilt=wegBuendel(R,O);
    for(let j=1;j<O.pts.length;j++) fremd.push({u:O.pts[j-1],v:O.pts[j],teilt}); }
  /* Ecken und Enden fremder Linien: dort abzubiegen sähe aus wie eine Verbindung zu einem anderen Gerät */
  const knick=new Set(); for(const O of routes) if(O.l!==R.l) for(const p of O.pts) knick.add(p.x+','+p.y);
  const seiten=s=>opt[s]?[opt[s]]:['t','b','l','r'];
  const start=seiten('a').map(s=>{const an=wegAnker(A,s,opt.a===s?opt.ao:(wegSenk(s)?0:0)); return {s,an,st:wegRaus(an,s,WEG_STUB),dir:s};}).filter(x=>frei(x.st));
  const ziel=seiten('b').map(s=>{const an=wegAnker(B,s,opt.b===s?opt.bo:0); return {s,an,st:wegRaus(an,s,WEG_STUB),dir:{t:'b',b:'t',l:'r',r:'l'}[s]};}).filter(x=>frei(x.st));
  if(!start.length||!ziel.length) return null;
  /* Rasterlinien: Ränder der Hindernisse mit Abstand, Mitten der Lücken, Stummel, Zwischenziel */
  const xs=new Set(), ys=new Set(), bx0=Math.min(A.x-A.w/2,B.x-B.w/2)-220, bx1=Math.max(A.x+A.w/2,B.x+B.w/2)+220,
        by0=Math.min(A.y-A.h/2,B.y-B.h/2)-160, by1=Math.max(A.y+A.h/2,B.y+B.h/2)+160;
  const ex=[], ey=[];
  for(const r of sperr){ if(r.x1<bx0||r.x0>bx1||r.y1<by0||r.y0>by1) continue;
    xs.add(Math.round(r.x0-WEG_ABST)); xs.add(Math.round(r.x1+WEG_ABST)); ys.add(Math.round(r.y0-WEG_ABST)); ys.add(Math.round(r.y1+WEG_ABST));
    ex.push(r.x0,r.x1); ey.push(r.y0,r.y1); }
  ex.sort((a,b)=>a-b); ey.sort((a,b)=>a-b);
  for(let i=1;i<ex.length;i++) if(ex[i]-ex[i-1]>2*WEG_ABST) xs.add(Math.round((ex[i]+ex[i-1])/2));
  for(let i=1;i<ey.length;i++) if(ey[i]-ey[i-1]>2*WEG_ABST) ys.add(Math.round((ey[i]+ey[i-1])/2));
  for(const x of [...start,...ziel]){ xs.add(x.st.x); ys.add(x.st.y); }
  for(const f of fremd) if(f.teilt){ if(f.u.x===f.v.x) xs.add(f.u.x); else ys.add(f.u.y); }   // gemeinsame Leitung mitbenutzen können
  if(opt.via){ xs.add(Math.round(opt.via.x)); ys.add(Math.round(opt.via.y)); }
  /* Rasterlinien, die nur wenige Pixel auseinanderliegen, zusammenfassen (sonst entstehen Mini-Stufen);
     Stummel und Zwischenziel bleiben genau, wo sie sind */
  const festX=new Set([...start,...ziel].map(x=>x.st.x)), festY=new Set([...start,...ziel].map(x=>x.st.y));
  if(opt.via){ festX.add(Math.round(opt.via.x)); festY.add(Math.round(opt.via.y)); }
  const duenn=(werte,fest,lo,hi)=>{ const v=[...werte].filter(x=>x>=lo&&x<=hi).sort((a,b)=>a-b), o=[];
    for(const x of v){ const l=o[o.length-1]; if(l!==undefined&&x-l<8){ if(fest.has(x)&&!fest.has(l)) o[o.length-1]=x; else if(fest.has(x)) o.push(x); continue; } o.push(x); }
    return o; };
  const X=duenn(xs,festX,bx0,bx1), Y=duenn(ys,festY,by0,by1);
  const xi=new Map(X.map((x,i)=>[x,i])), yi=new Map(Y.map((y,i)=>[y,i])); let NX=X.length;
  const id=(i,j)=>j*NX+i, D=['t','b','l','r'];
  const kanteKosten=(p,q)=>{
    let c=Math.abs(q.x-p.x)+Math.abs(q.y-p.y);
    const senk=p.x===q.x, lo=senk?Math.min(p.y,q.y):Math.min(p.x,q.x), hi=senk?Math.max(p.y,q.y):Math.max(p.x,q.x);
    for(const f of fremd){ const fs=f.u.x===f.v.x;
      if(fs===senk){ const gleich=senk?f.u.x===p.x:f.u.y===p.y; if(!gleich) continue;
        const a=senk?Math.min(f.u.y,f.v.y):Math.min(f.u.x,f.v.x), b=senk?Math.max(f.u.y,f.v.y):Math.max(f.u.x,f.v.x), ov=Math.min(hi,b)-Math.max(lo,a);
        if(ov>1) c+=f.teilt?-(1-WEG_K.teil)*ov:WEG_K.fremd+ov; }
      else { const [h1,h2,v1,v2]=senk?[f.u,f.v,p,q]:[p,q,f.u,f.v];
        if(v1.x>Math.min(h1.x,h2.x)&&v1.x<Math.max(h1.x,h2.x)&&h1.y>Math.min(v1.y,v2.y)&&h1.y<Math.max(v1.y,v2.y)) c+=f.teilt?WEG_K.kreuz/3:WEG_K.kreuz; } }
    if(knick.has(q.x+','+q.y)&&!(opt.via&&q.x===Math.round(opt.via.x)&&q.y===Math.round(opt.via.y))) c+=WEG_K.knick;
    /* durch eine fremde Ecke hindurch (T-Stoß) */
    for(const f of fremd){ for(const v of [f.u,f.v]) if(senk?v.x===p.x&&v.y>lo&&v.y<hi:v.y===p.y&&v.x>lo&&v.x<hi) c+=WEG_K.knick/2; }
    return Math.max(c,1);
  };
  /* Dijkstra über (Rasterpunkt, Richtung) */
  function lauf(starts,ziele){
    const best=new Map(), von=new Map(), H=new WegHeap();
    for(const s of starts){ const k=id(xi.get(s.pt.x),yi.get(s.pt.y))*4+D.indexOf(s.dir); if(!(best.get(k)<=s.c)){ best.set(k,s.c); von.set(k,null); H.push([s.c,k]); } }
    const zielK=new Map(); for(const z of ziele){ const n=id(xi.get(z.pt.x),yi.get(z.pt.y)); zielK.set(n,z); }
    let fertig=null, fertigC=Infinity;
    while(H.size){ const [c,k]=H.pop(); if(c>best.get(k)) continue; if(c>=fertigC) break;
      const n=k>>2, d=D[k&3], i=n%NX, j=(n-i)/NX, p={x:X[i],y:Y[j]};
      const z=zielK.get(n); if(z){ const cz=c+(z.dir&&z.dir!==d?WEG_K.ecke:0)+(z.c||0); if(cz<fertigC){ fertigC=cz; fertig={k,z}; } }
      for(const [nd,di,dj] of [['t',0,-1],['b',0,1],['l',-1,0],['r',1,0]]){
        if({t:'b',b:'t',l:'r',r:'l'}[d]===nd) continue;
        const ni=i+di, nj=j+dj; if(ni<0||nj<0||ni>=NX||nj>=Y.length) continue;
        const q={x:X[ni],y:Y[nj]}; if(!frei(q)||!strFrei(p,q)) continue;
        const nk=id(ni,nj)*4+D.indexOf(nd), nc=c+kanteKosten(p,q)+(nd!==d?WEG_K.ecke:0);
        if(nc<(best.get(nk)??Infinity)){ best.set(nk,nc); von.set(nk,k); H.push([nc,nk]); } } }
    if(!fertig) return null;
    const pts=[]; for(let k=fertig.k;k!=null;k=von.get(k)){ const n=k>>2, i=n%NX; pts.unshift({x:X[i],y:Y[(n-i)/NX],d:D[k&3]}); }
    return {pts,z:fertig.z,c:fertigC};
  }
  const sx=start.map(s=>({pt:s.st,dir:s.dir,c:opt.a?0:wegSeiteKosten(R,'a',s.s),s}));
  const zx=ziel.map(z=>({pt:z.st,dir:z.dir,c:opt.b?0:wegSeiteKosten(R,'b',z.s),s:z}));
  let teil1, teil2, ergebnis;
  if(opt.via){ const v={x:Math.round(opt.via.x),y:Math.round(opt.via.y)};
    if(!frei(v)){ /* Stelle liegt in einem Gerät: nächsten freien Punkt daneben nehmen */
      const r=sperr.find(r=>v.x>r.x0-r.pad&&v.x<r.x1+r.pad&&v.y>r.y0-r.pad&&v.y<r.y1+r.pad);
      const k=[{x:Math.round(r.x0-WEG_ABST),y:v.y},{x:Math.round(r.x1+WEG_ABST),y:v.y},{x:v.x,y:Math.round(r.y0-WEG_ABST)},{x:v.x,y:Math.round(r.y1+WEG_ABST)}]
        .filter(frei).sort((p,q)=>Math.hypot(p.x-v.x,p.y-v.y)-Math.hypot(q.x-v.x,q.y-v.y));
      if(!k.length) return null; v.x=k[0].x; v.y=k[0].y;
      if(!xi.has(v.x)){ X.push(v.x); X.sort((a,b)=>a-b); X.forEach((x,i)=>xi.set(x,i)); NX=X.length; }
      if(!yi.has(v.y)){ Y.push(v.y); Y.sort((a,b)=>a-b); Y.forEach((y,i)=>yi.set(y,i)); }
    }
    teil1=lauf(sx,[{pt:v}]); if(!teil1) return null;
    const ld=teil1.pts[teil1.pts.length-1].d;
    teil2=lauf([{pt:v,dir:ld,c:0}],zx); if(!teil2) return null;
    ergebnis={pts:[...teil1.pts,...teil2.pts.slice(1)],z:teil2.z};
  } else { ergebnis=lauf(sx,zx); if(!ergebnis) return null; }
  const s0=sx.find(s=>s.pt.x===ergebnis.pts[0].x&&s.pt.y===ergebnis.pts[0].y)||sx[0], z0=ergebnis.z.s;
  const voll=wegGlatt([s0.s.an,...ergebnis.pts.map(p=>({x:p.x,y:p.y})),z0.an],s0.s.s,z0.s);
  return {t:'weg',a:s0.s.s,ao:opt.a===s0.s.s&&opt.ao!=null?opt.ao:0,b:z0.s,bo:opt.b===z0.s&&opt.bo!=null?opt.bo:0,p:voll.slice(1,-1)};
}
/* Weg einer einzelnen Linie neu suchen (für Ziehen/Andocken); liefert true bei Erfolg */
function wegNeu(l,opt){
  const tv=view; view='topo';
  try{
    const R=topoRoutes().find(x=>x.l===l); if(!R) return false;
    const w=wegSuchen(R,obstacles(),topoRoutes(),opt); if(!w) return false;
    if(l.bend&&l.bend.m) w.m=1; l.bend=w; return true;
  } finally { view=tv; }
}
