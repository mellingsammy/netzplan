/* Netzplan – Bedienung: Mehrfachauswahl, Ziehen, Aktionen */
"use strict";
/* ---------- Mehrfachauswahl (Bearbeiten): Shift + Rahmen, Strg + Klick, Knopf fürs Handy ---------- */
let msel=new Set(), selMode=false;
function mselSync(){ if(msel.size===1){const only=[...msel][0]; msel.clear(); select({t:'dev',id:only});} else {sel=null; renderCanvas(); renderSide();} }
function clearMsel(){ if(!msel.size) return; msel.clear(); renderCanvas(); renderSide(); }
function moveDevs(ids,dx,dy){ /* verschiebt Geräte (Topologie: samt VMs), im Grundriss auch Kabelknicke zwischen zwei bewegten Geräten */
  const set=new Set(ids);
  for(const id of ids){const d=dev(id); if(!d) continue;
    if(view==='plan'){ if(d.fpos) d.fpos={x:d.fpos.x+dx,y:d.fpos.y+dy}; }
    else { d.pos={x:d.pos.x+dx,y:d.pos.y+dy}; for(const g of guestsOf(id)) if(!set.has(g.id)) g.pos={x:g.pos.x+dx,y:g.pos.y+dy}; } }
  if(view==='plan') for(const l of data.links) if(l.fpts&&set.has(l.from)&&set.has(l.to)) l.fpts=l.fpts.map(p=>({x:p.x+dx,y:p.y+dy}));
}
function mselBoxes(){ return [...msel].map(id=>{const d=dev(id), b=d&&box(d); return b?{d,b}:null;}).filter(Boolean); }
function alignSel(how){
  const it=mselBoxes(); if(it.length<2) return;
  const L=Math.min(...it.map(o=>o.b.x-o.b.w/2)), R=Math.max(...it.map(o=>o.b.x+o.b.w/2)), T=Math.min(...it.map(o=>o.b.y-o.b.h/2)), B=Math.max(...it.map(o=>o.b.y+o.b.h/2));
  const cx=Math.round((L+R)/2), cy=Math.round((T+B)/2);
  if(how==='dh'||how==='dv'){ if(it.length<3) return toast('Zum Verteilen mindestens 3 Geräte auswählen');
    const ax=how==='dh'?'x':'y', sz=how==='dh'?'w':'h'; it.sort((a,b)=>a.b[ax]-b.b[ax]);
    const total=it.reduce((s,o)=>s+o.b[sz],0), span=(how==='dh'?R-L:B-T), gap=(span-total)/(it.length-1); let cur=how==='dh'?L:T;
    for(const o of it){const want=cur+o.b[sz]/2, d=Math.round(want-o.b[ax]); moveDevs([o.d.id],ax==='x'?d:0,ax==='y'?d:0); cur+=o.b[sz]+gap;}
  } else for(const o of it){ const b=o.b; let dx=0, dy=0;
    if(how==='l') dx=L-(b.x-b.w/2); if(how==='r') dx=R-(b.x+b.w/2); if(how==='ch') dx=cx-b.x;
    if(how==='t') dy=T-(b.y-b.h/2); if(how==='b') dy=B-(b.y+b.h/2); if(how==='cv') dy=cy-b.y;
    moveDevs([o.d.id],Math.round(dx),Math.round(dy)); }
  logEntry(`${it.length} Geräte ausgerichtet`); setDirty(true); if(view==='topo') fixRoutes(); renderCanvas();
}
function mselHTML(){
  const ds=[...msel].map(dev).filter(Boolean), ic=p=>`<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5">${p}</svg>`;
  const A=(k,t,svg)=>`<button data-align="${k}" title="${t}">${ic(svg)}${t}</button>`;
  let h=`<div class="phead"><div><h2 style="margin:0">${ds.length} Geräte ausgewählt</h2><div class="sub">${view==='plan'?'Grundriss':'Topologie'}</div></div><button class="xbtn" data-act="mclear" aria-label="Auswahl aufheben">×</button></div>`;
  h+=`<p class="sub" style="margin:6px 0 10px">Ein markiertes Gerät ziehen verschiebt alle. Pfeiltasten verschieben fein (mit Shift in großen Schritten), Esc hebt die Auswahl auf.</p>`;
  h+=`<h3 class="sec"><span>Ausrichten</span></h3><div class="algrid">`+
    A('l','Links','<path d="M2 1v14"/><rect x="4" y="3" width="9" height="4"/><rect x="4" y="9" width="6" height="4"/>')+
    A('ch','Mitte','<path d="M8 1v14"/><rect x="3" y="3" width="10" height="4"/><rect x="5" y="9" width="6" height="4"/>')+
    A('r','Rechts','<path d="M14 1v14"/><rect x="3" y="3" width="9" height="4"/><rect x="6" y="9" width="6" height="4"/>')+
    A('t','Oben','<path d="M1 2h14"/><rect x="3" y="4" width="4" height="9"/><rect x="9" y="4" width="4" height="6"/>')+
    A('cv','Mittig','<path d="M1 8h14"/><rect x="3" y="3" width="4" height="10"/><rect x="9" y="5" width="4" height="6"/>')+
    A('b','Unten','<path d="M1 14h14"/><rect x="3" y="3" width="4" height="9"/><rect x="9" y="6" width="4" height="6"/>')+
    `</div><h3 class="sec"><span>Gleichmäßig verteilen</span></h3><div class="algrid" style="grid-template-columns:1fr 1fr">`+
    A('dh','Waagerecht','<rect x="1" y="5" width="3" height="6"/><rect x="6.5" y="5" width="3" height="6"/><rect x="12" y="5" width="3" height="6"/>')+
    A('dv','Senkrecht','<rect x="5" y="1" width="6" height="3"/><rect x="5" y="6.5" width="6" height="3"/><rect x="5" y="12" width="6" height="3"/>')+`</div>`;
  if(view==='plan'&&data.floors.length>1) h+=`<div class="field"><label>Auf andere Etage verschieben</label><select data-mfloor><option value="">– Etage wählen –</option>${data.floors.filter(f=>f.id!==curFloor).map(f=>`<option value="${esc(f.id)}">${esc(f.name)}</option>`).join('')}</select></div>`;
  h+=`<h3 class="sec"><span>Auswahl</span></h3><div class="mlist">`+ds.map(d=>`<div class="conn">${icoHtml(typeOf(d),16)}<span style="flex:1">${esc(d.name)}</span><button class="xbtn" data-munsel="${esc(d.id)}" title="Aus der Auswahl nehmen">×</button></div>`).join('')+`</div>`;
  h+=`<div class="btns"><button data-act="mclear">Auswahl aufheben</button></div>`;
  return h;
}
let drag=null;
svg.addEventListener('pointerdown',e=>{
  const fp=e.target.closest('[data-fpt],[data-fins]');
  if(fp&&edit&&view==='plan'){
    const [id,i]=(fp.dataset.fpt||fp.dataset.fins).split(':'), l=link(id); let idx=+i;
    if(fp.dataset.fpt){const now=Date.now(), key=fp.dataset.fpt;
      if(lastFpt&&lastFpt.key===key&&now-lastFpt.t<450){lastFpt=null; l.fpts.splice(idx,1); if(!l.fpts.length) delete l.fpts;
        setDirty(true); renderCanvas(); renderSide(); return;}
      lastFpt={key,t:now};}
    if(fp.dataset.fins){l.fpts=l.fpts||[]; const w=toWorld(e); l.fpts.splice(idx,0,{x:Math.round(w.x),y:Math.round(w.y)});}
    drag={t:'fpt',id,i:idx,moved:!!fp.dataset.fins}; svg.setPointerCapture(e.pointerId); renderCanvas(); return;}
  const cEl=e.target.closest('[data-collapse]');
  if(cEl){toggleCollapse(cEl.dataset.collapse);return;}
  const fj=e.target.closest('[data-floorjump]');
  if(fj&&!linkFrom){curFloor=fj.dataset.floorjump; const id=fj.dataset.jumpdev; renderFloorbar(); fitView(); select({t:'dev',id}); return;}
  const zEl=e.target.closest('[data-zone]');
  if(zEl&&edit&&!linkFrom){const sk=zEl.dataset.zone, origs={};
    for(const d of data.devices) if(siteOf(d)===sk) origs[d.id]={...d.pos};
    drag={t:'zone',start:toWorld(e),origs,moved:false}; svg.setPointerCapture(e.pointerId); return;}
  const hEl=e.target.closest('[data-handle]'), dEl=e.target.closest('[data-dev]'), lEl=e.target.closest('[data-link]');
  if(hEl&&edit){drag={t:'bend',id:hEl.dataset.handle,moved:false};svg.setPointerCapture(e.pointerId);return;}
  const wgEl=e.target.closest('[data-seg],[data-wend]');
  if(wgEl&&edit&&view==='topo'){ const seg=wgEl.hasAttribute('data-seg'), [id,k]=wgEl.getAttribute(seg?'data-seg':'data-wend').split(':'), l=link(id), a=l&&dev(l.from), b=l&&dev(l.to);
    if(l&&a&&b){ const A=epBox(l,a,box(a)), B=epBox(l,b,box(b)), w=wegAus(l,A,B);
      if(seg){ const shown=route(A,B,l.bend).pts, q0=shown[+k], q1=shown[+k+1], m={x:(q0.x+q1.x)/2,y:(q0.y+q1.y)/2}, P=wegMitStummeln(A,B,w);
        let i=P.findIndex((p,j)=>j<P.length-1&&(()=>{const q=P[j+1]; return p.x===q.x?Math.abs(m.x-p.x)<1&&m.y>=Math.min(p.y,q.y)-1&&m.y<=Math.max(p.y,q.y)+1:Math.abs(m.y-p.y)<1&&m.x>=Math.min(p.x,q.x)-1&&m.x<=Math.max(p.x,q.x)+1;})());
        if(i<1) i=1; if(i>P.length-3) i=P.length-3;
        if(i>=1){ drag={t:'seg',id,i,P,w,axis:P[i].x===P[i+1].x?'x':'y',moved:false}; svg.setPointerCapture(e.pointerId); return; } }
      else { drag={t:'wend',id,k:+k,w,moved:false,last:''}; svg.setPointerCapture(e.pointerId); return; } } }
  if(dEl){const id=dEl.dataset.dev;
    if(linkFrom){if(linkFrom!==id) createLink(linkFrom,id); setLinkFrom(null); return;}
    if(edit&&(e.ctrlKey||e.metaKey||e.shiftKey||selMode)){ /* Auswahl ergänzen / verkleinern */
      if(!msel.has(id)){ if(sel&&sel.t==='dev'&&!msel.size&&sel.id!==id) msel.add(sel.id); msel.add(id); mselSync(); return; }
      if(e.ctrlKey||e.metaKey){ msel.delete(id); mselSync(); return; } }
    if(edit&&msel.size>1&&msel.has(id)){ /* ganze Auswahl ziehen; im Auswahlmodus entfernt ein Antippen */
      drag={t:'group',start:toWorld(e),dx:0,dy:0,moved:false,tap:selMode?id:null};
      svg.setPointerCapture(e.pointerId); return; }
    if(msel.size){msel.clear(); renderSide();}
    const d=dev(id), origs={};
    if(view==='plan') origs[id]={...d.fpos};
    else{origs[id]={...d.pos}; for(const g of guestsOf(id)) origs[g.id]={...g.pos};}
    drag={t:'node',id,start:toWorld(e),origs,moved:false};
  }else if(lEl){select({t:'link',id:lEl.dataset.link});return;}
  else if(edit&&!linkFrom&&(e.shiftKey||selMode)){const w=toWorld(e); drag={t:'rband',start:w,cur:w,add:e.shiftKey||e.ctrlKey||selMode,moved:false};}
  else{const c=cam[view];drag={t:'pan',sx:e.clientX,sy:e.clientY,ox:c.x,oy:c.y,moved:false};}
  svg.setPointerCapture(e.pointerId);
});
svg.addEventListener('pointermove',e=>{
  if(!drag) return;
  if(drag.t==='pan'){const dx=e.clientX-drag.sx,dy=e.clientY-drag.sy;if(Math.abs(dx)+Math.abs(dy)>3)drag.moved=true;
    cam[view].x=drag.ox+dx;cam[view].y=drag.oy+dy;renderCanvas();}
  else if(drag.t==='seg'){ const l=link(drag.id); if(!l) return; const roh=toWorld(e)[drag.axis], sn=snapValue(l.id,drag.axis,roh);
    const v=sn!==null?sn:Math.round(roh/5)*5, P=drag.P.map(p=>({...p})); drag.snap=sn!==null; drag.v=v;   // genau auf andere Leitungen oder Gerätemitten einrasten
    if(!drag.moved&&Math.abs(v-P[drag.i][drag.axis])*cam[view].k<4) return;
    P[drag.i][drag.axis]=v; P[drag.i+1][drag.axis]=v; drag.moved=true;
    l.bend={...drag.w,m:1,p:P.slice(1,-1)}; renderCanvas(); }
  else if(drag.t==='wend'){ const l=link(drag.id); if(!l) return; const g=dev(drag.k?l.to:l.from); if(!g) return;
    const E=epBox(l,g,box(g)), w=toWorld(e), dx=w.x-E.x, dy=w.y-E.y;
    const s=Math.abs(dy)/E.h>=Math.abs(dx)/E.w?(dy>0?'b':'t'):(dx>0?'r':'l'), o=Math.round((s==='t'||s==='b'?dx:dy)/5)*5, key=s+o;
    if(key===drag.last) return; drag.last=key; drag.moved=true;
    const opt={a:drag.w.a,ao:drag.w.ao,b:drag.w.b,bo:drag.w.bo}; if(drag.k){opt.b=s;opt.bo=o;} else {opt.a=s;opt.ao=o;}
    const fest={fa:drag.w.fa,fb:drag.w.fb}; fest[drag.k?'fb':'fa']=1;
    l.bend={...drag.w,m:1}; if(!wegNeu(l,opt)) l.bend={...drag.w,...opt,m:1}; Object.assign(l.bend,{m:1},fest); renderCanvas(); }
  else if(drag.t==='bend'){const l=link(drag.id),a=dev(l.from),b=dev(l.to);if(!l||!a||!b)return;
    const h=route(epBox(l,a,box(a)),epBox(l,b,box(b)),l.bend).handle, w=toWorld(e);
    let val=w[h.axis]; const s=snapValue(l.id,h.axis,val);
    snapped=s!==null; if(snapped) val=s;
    l.bend={t:h.t,v:snapped?val-h.base:Math.round((val-h.base)/5)*5,m:1,...(l.bend&&l.bend.t===h.t&&typeof l.bend.y==='number'?{y:l.bend.y}:{})}; drag.moved=true; renderCanvas();}
  else if(drag.t==='fpt'){const l=link(drag.id); if(!l||!l.fpts) return; const r=snapFpt(l,drag.i,toWorld(e));
    l.fpts[drag.i]={x:r.x,y:r.y}; fsnap=r.sn?drag.i:-1; drag.moved=true; renderCanvas();}
  else if(drag.t==='zone'){const w=toWorld(e),dx=Math.round((w.x-drag.start.x)/5)*5,dy=Math.round((w.y-drag.start.y)/5)*5;
    if(!drag.moved&&Math.hypot(dx,dy)*cam[view].k<4) return; drag.moved=true;
    for(const [id,o] of Object.entries(drag.origs)) dev(id).pos={x:o.x+dx,y:o.y+dy};
    renderCanvas();}
  else if(drag.t==='rband'){drag.cur=toWorld(e); if(Math.hypot(drag.cur.x-drag.start.x,drag.cur.y-drag.start.y)*cam[view].k>4) drag.moved=true; renderCanvas();}
  else if(drag.t==='group'){const w=toWorld(e), dx=Math.round((w.x-drag.start.x)/5)*5, dy=Math.round((w.y-drag.start.y)/5)*5;
    if(!drag.moved&&Math.hypot(w.x-drag.start.x,w.y-drag.start.y)*cam[view].k<4) return; drag.moved=true;
    if(dx!==drag.dx||dy!==drag.dy||view==='topo'){ moveDevs([...msel],dx-drag.dx,dy-drag.dy); drag.dx=dx; drag.dy=dy;
      if(view==='topo'&&!e.altKey){const sn=snapDrag([...msel]); if(sn.dx||sn.dy){const sx=Math.round(sn.dx), sy=Math.round(sn.dy); moveDevs([...msel],sx,sy); drag.dx+=sx; drag.dy+=sy;}}
      renderCanvas();}}
  else if(drag.t==='node'&&edit){const w=toWorld(e),dx=w.x-drag.start.x,dy=w.y-drag.start.y;
    if(!drag.moved&&Math.hypot(dx,dy)*cam[view].k<4) return; drag.moved=true;
    const ddx=Math.round(dx/5)*5, ddy=Math.round(dy/5)*5;
    for(const [id,o] of Object.entries(drag.origs)){const d=dev(id), p={x:o.x+ddx,y:o.y+ddy}; if(view==='plan') d.fpos=p; else d.pos=p;}
    if(view==='topo'&&!e.altKey){const sn=snapDrag([drag.id]); if(sn.dx||sn.dy) moveDevs([drag.id],Math.round(sn.dx),Math.round(sn.dy));} else guide=null;
    if(view==='topo'){const d=dev(drag.id); dragging=d.id; dropTarget=canBeGuest(d)?findDropHost(d,d.pos):null;
      dropSite=dropTarget?null:findDropSite(d,d.pos);}
    renderCanvas();}
});
svg.addEventListener('pointerup',()=>{
  if(!drag) return;
  if(drag.t==='seg'||drag.t==='wend'){ const d0=drag; drag=null; const l=link(d0.id);
    if(l&&d0.moved){
      if(d0.t==='seg'){ /* durch ein Gerät gezogen: Weg über die losgelassene Stelle suchen */
        const tv=view; view='topo'; const R=topoRoutes().find(x=>x.l===l), obs=obstacles(), sc=R&&routeScore(R,R.pts,obs,topoRoutes()); view=tv;
        if(sc&&sc.hit){ const q=l.bend.p[d0.i-1], r=l.bend.p[d0.i], via=q&&r?{x:(q.x+r.x)/2,y:(q.y+r.y)/2}:null;
          const f=l.bend, o={via}; if(f.fa){o.a=f.a;o.ao=f.ao;} if(f.fb){o.b=f.b;o.bo=f.bo;}   // nur selbst angedockte Enden bleiben
          if(via&&wegNeu(l,o)){ l.bend.fa=f.fa; l.bend.fb=f.fb; l.bend.m=1; toast('Neuen Weg über diese Stelle gesucht'); } } }
      logEntry('Linienweg von Hand gelegt'); setDirty(true); renderSide(); }
    renderCanvas(); return; }
  if(drag.t==='bend'){snapped=false;renderCanvas();if(drag.moved){setDirty(true);renderSide();}}
  else if(drag.t==='fpt'){fsnap=-1; if(drag.moved){setDirty(true); renderCanvas(); renderSide();}}
  else if(drag.t==='zone'){if(drag.moved) setDirty(true);}
  else if(drag.t==='rband'){const a=drag.start,b=drag.cur, x0=Math.min(a.x,b.x),x1=Math.max(a.x,b.x),y0=Math.min(a.y,b.y),y1=Math.max(a.y,b.y), r=drag;
    drag=null;
    if(!r.moved){ if(!selMode){msel.clear(); select(null);} renderCanvas(); return; }
    if(!r.add) msel.clear();
    if(sel&&sel.t==='dev') msel.add(sel.id);
    for(const d of data.devices){ if(HID.has(d.id)) continue; if(view==='topo'&&(rep(d)!==d||isFramed(dev(d.host)||{id:''}))) continue; /* VMs bleiben im Rahmen ihres Hosts */ if(view==='plan'&&!onFloor(d)) continue;
      const p=box(d); if(p&&p.x>=x0&&p.x<=x1&&p.y>=y0&&p.y<=y1) msel.add(d.id); }
    if(msel.size===1){const only=[...msel][0]; msel.clear(); select({t:'dev',id:only});} else {sel=null; renderCanvas(); renderSide();}
    return;}
  else if(drag.t==='group'){ if(!drag.moved&&drag.tap){msel.delete(drag.tap); mselSync();}
    if(drag.moved){ guide=null; logEntry(`${msel.size} Geräte verschoben`); if(view==='topo') tidyTopo(new Set(msel),false); setDirty(true); renderCanvas(); } }
  else if(drag.t==='node'){
    if(drag.moved){
      if(view==='topo'&&dragging){const d=dev(dragging), t=dropTarget;
        if(t&&t!==d.host){const H=dev(t), into=!H.collapsed&&frameRect(H,d.id); assignHost(d,t,!!into);}
        else if(t&&t===d.host) restack(dev(t),d.id);
        else{ if(d.host&&canBeGuest(d)){const old=hostOf(d); assignHost(d,null); restack(old);}
          if(!d.host&&dropSite) setSite(d,dropSite); }}
      const movedId=dragging; dragging=null; dropTarget=null; dropSite=null; guide=null;
      if(view==='topo'){const dd=dev(movedId); const fx=new Set([dd&&dd.host&&isFramed(dev(dd.host))?dd.host:movedId]); tidyTopo(fx,false);}
      setDirty(true); renderCanvas(); renderSide();
    } else select({t:'dev',id:drag.id});
  }
  else if(!drag.moved){ msel.clear(); select(null); }
  drag=null;
});
svg.addEventListener('wheel',e=>{e.preventDefault();const r=svg.getBoundingClientRect();zoomBy(Math.exp(-e.deltaY*0.0015),e.clientX-r.left,e.clientY-r.top);},{passive:false});
$('#zoom').addEventListener('click',e=>{const z=e.target.closest('button')?.dataset.z;if(z==='in')zoomBy(1.25);if(z==='out')zoomBy(0.8);if(z==='fit')fitView();
  if(z==='msel'){selMode=!selMode; $('#zoom [data-z=msel]').classList.toggle('on',selMode); toast(selMode?'Mehrfachauswahl an: Rahmen ziehen oder Geräte antippen':'Mehrfachauswahl aus');}});

/* ---------- Aktionen ---------- */
function select(s){if(!s||!sel||s.id!==sel.id){moreOpen=false;typeOpen=false;typeForm=null;} sel=s;renderCanvas();renderSide();
  if(view==='ips'||view==='switch'){ /* nur die Markierung umsetzen – kein Neuaufbau, damit markierter Text erhalten bleibt */
    page.querySelectorAll('tr[data-dev]').forEach(tr=>tr.classList.toggle('selrow',!!(sel&&sel.t==='dev'&&tr.dataset.dev===sel.id))); }}
function setLinkFrom(id){linkFrom=id;const h=$('#hint');const show=id&&(view==='topo'||view==='plan');h.style.display=show?'block':'none';
  if(show) h.textContent=`Jetzt das Zielgerät für „${dev(id).name}“ anklicken (Esc = abbrechen)`;}
function addDevice(){
  const c=viewCenter(), d={id:uid('d'),name:'Neues Gerät',type:'other',ip:'',photos:[],pos:view==='topo'&&c?c:{x:0,y:0},fpos:view==='plan'&&c?c:null,floor:view==='plan'&&c?curFloor:undefined};
  if(view!=='topo'){ /* aus IP-Liste/Switch-Ports/Netze: rechts neben die vorhandenen Geräte in der Topologie */
    const xs=data.devices.filter(x=>x.pos&&!x.host).map(x=>x.pos), mx=xs.length?Math.max(...xs.map(p=>p.x)):0, my=xs.length?Math.min(...xs.map(p=>p.y)):0;
    d.pos={x:mx+NW+60,y:my}; }
  /* in der IP-Liste: gleich dem gerade gewählten Netz zuordnen, damit es dort auftaucht */
  if(view==='ips'&&netById(ipNet)&&data.nets.length>1) d.ifnet=ipNet;
  data.devices.push(d); logEntry(`Gerät angelegt: ${d.name}`); setDirty(true); select({t:'dev',id:d.id});
  if(view!=='topo'&&view!=='plan') renderPage();
  setTimeout(()=>{const i=side.querySelector('[data-f=name]');i&&i.select();},30);
}
async function deleteDevice(id){const d=dev(id); if(!await uiConfirm(`„${d.name}“ und alle seine Verbindungen löschen?`)) return;
  for(const g of guestsOf(id)) delete g.host;
  data.devices=data.devices.filter(x=>x.id!==id); data.links=data.links.filter(l=>l.from!==id&&l.to!==id);
  if(fail===id) fail=null; logEntry(`Gerät gelöscht: ${d.name}`); setDirty(true); select(null); renderPage();}
function createLink(a,b,forceKind){
  const A=dev(a),B=dev(b), virt=['vm','container'];
  const kind=forceKind||(A.type==='ap'||B.type==='ap'||['phone'].includes(B.type))?'wlan':'lan';
  const l={id:uid('l'),from:a,to:b,kind,portA:'',portB:'',cable:'',notes:'',checked:true};
  const pick=d=>{if(!(d.extra||[]).length) return ''; const w=kind==='wlan'; const i=ifacesOf(d).find(x=>w?/wlan|wifi|wi-fi/i.test(ifName(d,x)):/lan|eth|kabel/i.test(ifName(d,x))&&!/wlan/i.test(ifName(d,x))); return i&&i.id!=='main'?i.id:'';};
  const fa=pick(A), fb=pick(B); if(fa) l.ifA=fa; if(fb) l.ifB=fb;
  data.links.push(l); logEntry(`Verbindung: ${A.name} ↔ ${B.name} (${KINDS[kind]})`); setDirty(true); select({t:'link',id:l.id});
}
function deleteLink(id){const l=link(id),a=dev(l.from),b=dev(l.to);
  data.links=data.links.filter(x=>x.id!==id); logEntry(`Verbindung gelöscht: ${a?.name} ↔ ${b?.name}`); setDirty(true); select(null);}

