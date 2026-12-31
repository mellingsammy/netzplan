/* Netzplan – Allgemeine Ereignisse, Drucken, Start */
"use strict";
/* ---------- Allgemein ---------- */
function renderLegend(){
  const sv=(inner,w=26)=>`<svg width="${w}" height="14" aria-hidden="true">${inner}</svg>`;
  const items=[
    ['lan','LAN-Kabel',sv('<line x1="1" y1="7" x2="25" y2="7" stroke="var(--lan)" stroke-width="2.5"/>')],
    ['fiber','Glasfaser',sv('<line x1="1" y1="7" x2="25" y2="7" stroke="var(--fiber)" stroke-width="3"/>')],
    ['wlan','WLAN',view==='plan'?sv('<g transform="translate(6,7)" fill="none" stroke="var(--wlan)" stroke-width="1.8" stroke-linecap="round"><circle r="1.8" fill="var(--wlan)" stroke="none"/><path d="M3.5 -3.5 A5 5 0 0 1 3.5 3.5"/><path d="M6.4 -6.4 A9 9 0 0 1 6.4 6.4"/></g>',18):sv('<line x1="1" y1="7" x2="25" y2="7" stroke="var(--wlan)" stroke-width="2" stroke-dasharray="5 4"/>')],
    ['vpn','VPN-Tunnel',sv('<line x1="4" y1="7" x2="22" y2="7" stroke="var(--vpn)" stroke-width="10" stroke-linecap="round" opacity=".25"/><line x1="2" y1="7" x2="24" y2="7" stroke="var(--vpn)" stroke-width="2" stroke-dasharray="5 4"/>')]];
  if(data.links.some(l=>l.kind==='virtual')) items.push(['virtual','Virtuell',sv('<line x1="1" y1="7" x2="25" y2="7" stroke="var(--virt)" stroke-width="2" stroke-dasharray="1.5 3.5"/>')]);
  const nh=data.devices.filter(d=>hideReason(d)).length;
  let h=`<span class="chip vis${nh||visOpen?' act':''}" data-vis title="Geräte im Plan ein-/ausblenden"><svg width="16" height="12" viewBox="0 0 16 12" aria-hidden="true"><path d="M1 6c2-3.3 4.4-5 7-5s5 1.7 7 5c-2 3.3-4.4 5-7 5S3 9.3 1 6z" fill="none" stroke="currentColor" stroke-width="1.4"/><circle cx="8" cy="6" r="2.2" fill="currentColor"/>${nh?'<line x1="2" y1="11" x2="14" y2="1" stroke="currentColor" stroke-width="1.4"/>':''}</svg>${nh?`${nh} ausgeblendet`:'Geräte'}</span>`;
  h+=items.map(([k,n,s])=>`<span class="chip${hiddenKinds.has(k)?' off':''}" data-kind="${k}" title="Ein-/ausblenden">${s}${n}</span>`).join('');
  if((data.nets||[]).length>1){const N=netById(netFilter); h+=`<span class="chip netf${N?' act':''}" title="Nur ein Netz hervorheben">${N?`<span class="ndot" style="background:${esc(N.color)}"></span>`:''}<select id="netFilterSel" aria-label="Netz hervorheben"><option value="">Alle Netze</option>${data.nets.map(n=>`<option value="${esc(n.id)}"${netFilter===n.id?' selected':''}>${esc(netLabel(n))}</option>`).join('')}</select></span>`;}
  const fix=(s,n)=>`<span class="chip" style="cursor:default">${s}${n}</span>`;
  if(data.links.some(isAlt)) h+=fix(sv('<line x1="1" y1="7" x2="25" y2="7" stroke="var(--wlan)" stroke-width="2" stroke-dasharray="2 4"/>'),'wechselndes WLAN (bei Auswahl)');
  if(data.devices.some(d=>d.host)) h+=fix(sv('<rect x="2" y="2" width="22" height="10" rx="3" fill="none" stroke="var(--srv)" stroke-width="1.5" stroke-dasharray="3 2"/>'),'Server mit VMs')+
    fix(sv('<circle cx="7" cy="7" r="4.5" fill="var(--lan)"/>',14),'Anschluss am Server');
  if(zonesActive()) h+=fix(sv('<rect x="2" y="2" width="22" height="10" rx="4" fill="none" stroke="var(--site)" stroke-width="1.5"/>'),'Standort');
  if(data.links.some(l=>!l.checked)) h+=fix(`<svg width="14" height="14" aria-hidden="true"><circle cx="7" cy="7" r="6" fill="var(--text)"/><text x="7" y="10.5" font-size="10" fill="var(--bg)" text-anchor="middle" font-weight="700">?</text></svg>`,'ungeprüft');
  $('#legend').innerHTML=h;
}
function visHTML(){
  const cand=data.devices.filter(d=>!INFRA.includes(d.type));
  const row=(attr,on,label,n)=>`<label class="vrow"><input type="checkbox" ${attr} ${on?'checked':''}><span>${label}</span><span class="cnt">${n}</span></label>`;
  let h=`<div class="vphead"><b>${view==='plan'?'Im Grundriss':'In der Topologie'} anzeigen</b><button class="xbtn" data-vx aria-label="Schließen">×</button></div>`;
  h+=`<h4>Gruppen</h4>`+VIS_CATS.map(c=>{const n=cand.filter(d=>typeOf(d).c===c).length; return n?row(`data-vc="${c}"`,!VS().cats.includes(c),`${icoHtml({i:{srv:'server',vm:'vm',end:'laptop',sh:'bulb',hh:'washer'}[c]||'box',c},16)} ${esc(CATS[c])}`,n):'';}).join('');
  h+=`<h4>Weitere</h4>`+row('data-vw',!VS().wlan,'Reine WLAN-Geräte',cand.filter(wlanOnly).length);
  if(scan) h+=row('data-vo',!VS().offline,'Offline-Geräte (laut Scan)',cand.filter(d=>{const s=statusOf(d);return s&&!s.on;}).length);
  const ind=data.devices.filter(d=>d[HK()]);
  if(ind.length) h+=`<h4>Einzeln ausgeblendet · ${ind.length}</h4>`+ind.map(d=>`<div class="vdev">${icoHtml(typeOf(d),16)}<span title="${esc(d.name)}">${esc(d.name)}</span><button data-vu="${esc(d.id)}">einblenden</button></div>`).join('');
  h+=`<div class="vfoot"><button data-vall>Alles einblenden</button>${edit&&view==='topo'?'<button data-vlay>Automatisch anordnen</button>':''}</div>`;
  h+=`<p class="sub">Gilt nur ${VNAME()} – ${view==='plan'?'die Topologie':'der Grundriss'} hat eigene Einstellungen. Ausgeblendete Geräte erscheinen, solange du sie suchst oder auswählst (z. B. in der IP-Liste). Einzelne Geräte blendest du über ihre Detailansicht aus. ${view==='topo'?`Damit keine Lücken bleiben, danach ${edit?'':'im Bearbeiten-Modus '}„Automatisch anordnen“.`:''}</p>`;
  return h;
}
function renderVis(){const p=$('#vispop'); p.hidden=!visOpen||!(view==='topo'||view==='plan'); if(!p.hidden){p.innerHTML=visHTML(); p.style.bottom=($('#legend').offsetHeight+20)+'px';}}
function visChanged(){saveVis(); renderCanvas(); renderVis(); if(view==='topo'||view==='plan') renderSide();}
async function setHidden(d,v){
  if(v) d[HK()]=true; else delete d[HK()];
  logEntry(`${d.name} ${VNAME()} ${v?'ausgeblendet':'eingeblendet'}`);
  if(!dirty){ if(!(await saveQuiet())) setDirty(true); } else setDirty(true);
  if(v&&sel&&sel.id===d.id){select(null); toast(`„${d.name}“ ${VNAME()} ausgeblendet – über „Geräte“ unten links wieder einblenden`);} else {renderCanvas(); renderSide();}
  renderVis();
}
$('#vispop').addEventListener('change',e=>{const t=e.target;
  if(t.dataset.vc){const c=t.dataset.vc; VS().cats=t.checked?VS().cats.filter(x=>x!==c):[...new Set([...VS().cats,c])];}
  else if('vw' in t.dataset) VS().wlan=!t.checked;
  else if('vo' in t.dataset) VS().offline=!t.checked;
  else return; visChanged();});
$('#vispop').addEventListener('click',async e=>{const t=e.target.closest('button'); if(!t) return;
  if('vx' in t.dataset){visOpen=false; renderVis(); renderLegend();}
  else if(t.dataset.vu) setHidden(dev(t.dataset.vu),false);
  else if('vall' in t.dataset){visAll[VK()]=VIS0(); const ind=data.devices.filter(d=>d[HK()]);
    if(ind.length){ind.forEach(d=>delete d[HK()]); logEntry(`${ind.length} Geräte wieder eingeblendet`);
      if(!dirty){saveQuiet().then(ok=>{if(!ok)setDirty(true);});} else setDirty(true);}
    visChanged();}
  else if('vlay' in t.dataset&&await uiConfirm('Alle sichtbaren Geräte in der Topologie neu anordnen? (Grundriss bleibt unverändert)')){
    const tv=view; view='topo'; autoLayout(); view=tv; logEntry('Topologie automatisch angeordnet'); setDirty(true); fitView(); toast(layoutLeft?`Angeordnet – ${layoutLeft} Linie${layoutLeft>1?'n laufen':' läuft'} noch durch ein Gerät, bitte von Hand verschieben`:'Angeordnet, alle Linien frei – zum Übernehmen speichern');}
});
$('#legend').addEventListener('change',e=>{if(e.target.id!=='netFilterSel') return; netFilter=e.target.value||null; renderCanvas();});
$('#legend').addEventListener('click',e=>{if(e.target.closest('[data-vis]')){visOpen=!visOpen; renderVis(); renderLegend(); return;}});
$('#legend').addEventListener('click',e=>{const k=e.target.closest('[data-kind]')?.dataset.kind;if(!k)return;hiddenKinds.has(k)?hiddenKinds.delete(k):hiddenKinds.add(k);renderLegend();renderCanvas();});
function renderFloorbar(){
  const fb=$('#floorbar'); fb.hidden=view!=='plan'; if(view!=='plan') return;
  fb.innerHTML=data.floors.map(f=>`<button data-floor="${esc(f.id)}" class="${f.id===curFloor?'on':''}">${esc(f.name)} <span class="sub">${data.devices.filter(d=>onPlan(d)&&d.fpos&&d.floor===f.id).length}</span></button>`).join('')+
    (edit?'<button data-floor="__new" title="Etage hinzufügen">＋ Etage</button>':'');
}
$('#floorbar').addEventListener('click',async e=>{const b=e.target.closest('[data-floor]'); if(!b) return;
  if(b.dataset.floor==='__new'){const n=(await uiPrompt('Name der neuen Etage (z. B. Obergeschoss, Keller):')||'').trim(); if(!n) return;
    const f={id:uid('f'),name:n,image:'',w:0,h:0,opacity:1}; data.floors.push(f); curFloor=f.id; logEntry(`Etage angelegt: ${n}`); setDirty(true);}
  else curFloor=b.dataset.floor;
  renderFloorbar(); fitView(); renderSide();});
function renderAll(){
  applyLook();
  const canvasView=view==='topo'||view==='plan';
  svg.style.display=canvasView?'block':'none'; page.hidden=canvasView;
  $('#legend').style.display=$('#zoom').style.display=canvasView?'flex':'none';
  document.querySelectorAll('#tabs button').forEach(b=>b.classList.toggle('on',b.dataset.view===view));
  document.body.classList.toggle('imset',view==='settings'||view==='werkzeuge');
  $('#setBtn').classList.toggle('on',view==='settings'); if(view==='settings'&&secretIds===null&&(can('einstellungen')||can('zugangsdaten'))) loadSecretIds();
  renderLegend(); renderFloorbar(); renderVis();
  if(canvasView){if(!fitted[view]){fitted[view]=true;requestAnimationFrame(fitView);} renderCanvas();} else renderPage();
  renderSide();
}
function showBanner(text,actions){const b=$('#banner');b.innerHTML=`<span style="flex:1">${esc(text)}</span>`;
  for(const [label,fn] of actions){const btn=document.createElement('button');btn.textContent=label;btn.onclick=fn;b.appendChild(btn);} b.style.display='flex';document.body.classList.add('hasbanner');}
function hideBanner(){$('#banner').style.display='none';document.body.classList.remove('hasbanner');}
let toastT; function toast(msg,err){const t=$('#toast');t.textContent=msg;t.className=err?'err':'';t.style.display='block';clearTimeout(toastT);toastT=setTimeout(()=>t.style.display='none',err?7000:2200);}
function openLb(src){if(!src)return;$('#lb img').src=src;$('#lb').style.display='flex';}
$('#lb').onclick=()=>$('#lb').style.display='none';

$('#setBtn').addEventListener('click',()=>{view='settings'; fail=null; msel.clear(); setLinkFrom(null); renderAll();});
$('#tabs').addEventListener('click',e=>{const v=e.target.closest('button')?.dataset.view;if(!v)return;view=v;fail=null;msel.clear();setLinkFrom(null);renderAll();});
$('#search').addEventListener('input',e=>{search=e.target.value;renderCanvas();if(view==='ips')renderPage();});
if(!can('bearbeiten')) $('#editBtn').hidden=true;
kontoKopf();
$('#editBtn').onclick=()=>{if(!can('bearbeiten')) return; edit=!edit; setTimeout(anwesenheit,0);
  if(edit){const n=andere.filter(a=>a.edit); if(n.length) toast(`${[...new Set(n.map(a=>a.ich?'Du in einem anderen Fenster':a.name))].join(', ')} bearbeitet gerade auch – Änderungen werden beim Speichern zusammengeführt`);} msel.clear(); if(!edit){selMode=false; $('#zoom [data-z=msel]').classList.remove('on');}renderFloorbar();document.body.classList.toggle('edit',edit);$('#editBtn').classList.toggle('on',edit);$('#editBtn').textContent=edit?'Fertig':'Bearbeiten'; $('#editBtn').title=edit?'Bearbeiten beenden':'Bearbeiten';setLinkFrom(null);renderSide();renderPage();};
$('#saveBtn').onclick=save; $('#discardBtn').onclick=discard; $('#undoBtn').onclick=()=>histGo(true); $('#redoBtn').onclick=()=>histGo(false);
function exportData(){(()=>{download('netzplan-export-'+new Date().toISOString().slice(0,10)+'.json',JSON.stringify(data,null,2));})();}
async function importData(){ await (async()=>{const f=await pickFile('application/json,.json');if(!f)return;
  try{const d=JSON.parse(await f.text());if(!Array.isArray(d.devices))throw 0;if(!await uiConfirm('Aktuelle Daten durch die importierte Datei ersetzen?'))return;
    data=d;normalize();logEntry('Daten importiert');setDirty(true);sel=null;fitted.topo=fitted.plan=false;renderAll();toast('Importiert – zum Übernehmen speichern');}
  catch{toast('Das ist keine gültige Netzplan-Datei',true);}})();}
/* ---------- Drucken / PDF: Teile wählbar (Topologie, Grundriss je Etage, Geräte, Verbindungen, Switch-Ports, Netze) ---------- */
const DRUCK_KEY='netzplan-druck';
function druckTeile(){
  const swAll=data.devices.filter(d=>PORT_TYPES.includes(d.type));
  const hatPorts=swAll.some(s=>+s.ports>0||connsOf(s.id).some(c=>(c.l.kind==='lan'||c.l.kind==='fiber')&&String(c.myPort||'').trim()));
  const T=[{k:'topo',l:'Topologie',an:true}];
  for(const f of data.floors){ const n=data.devices.filter(d=>onPlan(d)&&d.fpos&&d.floor===f.id).length;
    if(f.image||n) T.push({k:'plan_'+f.id,l:data.floors.length>1?'Grundriss · '+f.name:'Grundriss',hint:n===1?'1 Gerät':n+' Geräte',an:true}); }
  T.push({k:'geraete',l:'Geräteliste',hint:'IP, MAC, Anschluss, Raum, Modell',an:true});
  if(data.links.length) T.push({k:'verb',l:'Verbindungen',hint:'Ports, Kabel, Tunnel',an:true});
  if(hatPorts) T.push({k:'ports',l:'Switch-Ports',hint:'Belegung je Port',an:true});
  if(data.nets.length) T.push({k:'netze',l:'Netze',hint:'Subnetz, Gateway, DHCP, VLAN',an:data.nets.length>1});
  let w={}; try{ w=JSON.parse(localStorage.getItem(DRUCK_KEY)||'{}')||{}; }catch{}
  for(const t of T) if(typeof w[t.k]==='boolean') t.an=w[t.k];
  return T;
}
function druckSvg(sicht,floorId){
  const keep={view,edit,sel,fail,search,curFloor,c:{...cam[sicht]},dragging};
  view=sicht; edit=false; sel=null; fail=null; search=''; if(floorId) curFloor=floorId; cam[sicht]={x:0,y:0,k:1};
  renderCanvas(); renderLegend();
  let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;
  for(const d of data.devices){const b=box(d); if(!b) continue; x0=Math.min(x0,b.x-b.w/2);x1=Math.max(x1,b.x+b.w/2);y0=Math.min(y0,b.y-b.h/2);y1=Math.max(y1,b.y+b.h/2);}
  if(sicht==='plan'){ const f=FP(); if(f.image&&f.w){ x0=Math.min(x0,0); y0=Math.min(y0,0); x1=Math.max(x1,f.w*(f.scale||1)); y1=Math.max(y1,f.h*(f.scale||1)); } }
  else if(zonesActive()){x0-=ZPAD;x1+=ZPAD;y0-=ZPAD+ZHEAD;y1+=ZPAD;}
  if(!isFinite(x0)){x0=0;y0=0;x1=400;y1=300;}
  const pad=sicht==='plan'?60:20; x0-=pad;y0-=pad;x1+=pad;y1+=pad+20;
  /* Mindestgröße, damit wenige Geräte nicht riesig aufgeblasen werden */
  const mw=900,mh=560; if(x1-x0<mw){const m=(x0+x1)/2; x0=m-mw/2; x1=m+mw/2;} if(y1-y0<mh){const m=(y0+y1)/2; y0=m-mh/2; y1=m+mh/2;}
  const out={svg:`<svg class="ptopo" xmlns="http://www.w3.org/2000/svg" viewBox="${x0} ${y0} ${x1-x0} ${y1-y0}" preserveAspectRatio="xMidYMid meet">${svg.innerHTML}</svg>`,legend:$('#legend').innerHTML};
  ({view,edit,sel,fail,search,curFloor}=keep); cam[sicht]=keep.c; renderCanvas(); renderLegend();
  return out;
}
function buildPrint(wahl){
  if(!wahl){ wahl={}; for(const t of druckTeile()) wahl[t.k]=t.an; }
  const multi=zonesActive(), teile=[];
  const kopf=(t)=>`${(()=>{const L=logoCfg(); return L&&L.druck?`<img class="plogo" src="${esc(safeUrl(L.src))}" alt="">`:'';})()}<h1>${esc(data.meta.title)}${t?' · '+esc(t):''}</h1><div class="psub">${esc(data.meta.subnet)} · Stand ${esc(new Date().toLocaleString('de-DE',{dateStyle:'medium',timeStyle:'short'}))} · ${data.devices.length} Geräte</div>`;
  if(wahl.topo){ const r=druckSvg('topo'); teile.push(`${kopf('Topologie')}${r.svg}<div class="plegend">${r.legend}</div>`); }
  for(const f of data.floors) if(wahl['plan_'+f.id]){ const r=druckSvg('plan',f.id); teile.push(`${kopf(data.floors.length>1?'Grundriss · '+f.name:'Grundriss')}${r.svg}<div class="plegend">${r.legend}</div>`); }
  if(wahl.geraete){
    const byIp=(a,b)=>siteOf(a).localeCompare(siteOf(b))||ipNum(a.ip)-ipNum(b.ip)||a.name.localeCompare(b.name);
    const anschluss=d=>{const H=hostOf(d); if(H) return 'läuft auf '+H.name; const c=connsOf(d.id)[0]; return c?c.other.name+(c.myPort?' · Port '+c.myPort:''):'';};
    const rows=data.devices.slice().sort(byIp).map(d=>`<tr><td><b>${esc(d.name)}</b></td><td>${esc(typeOf(d).n)}</td><td class="mono">${esc(d.ip||'')}</td><td class="mono">${esc(d.mac||'')}</td><td>${esc(anschluss(d))}</td>${multi?`<td>${esc(siteName(siteOf(d)))}</td>`:''}<td>${esc(d.room||'')}</td><td>${esc(d.model||'')}${effFirmware(d)?`<br><span class="psub">${esc(effFirmware(d))}</span>`:''}</td><td>${esc((d.notes||'').slice(0,120))}</td></tr>`).join('');
    teile.push(`<h2>Geräte</h2><table><thead><tr><th>Gerät</th><th>Typ</th><th>IP</th><th>MAC</th><th>Anschluss</th>${multi?'<th>Standort</th>':''}<th>Raum</th><th>Modell</th><th>Notizen</th></tr></thead><tbody>${rows}</tbody></table>`); }
  if(wahl.verb){
    const rows=data.links.map(l=>{const a=dev(l.from),b=dev(l.to); if(!a||!b) return '';
      return `<tr><td>${esc(a.name)}</td><td>${esc(l.portA||'')}</td><td>${esc(b.name)}</td><td>${esc(l.portB||'')}</td><td>${esc(KINDS[l.kind]||l.kind)}</td><td>${esc(l.kind==='vpn'?(l.tunnel||''):(l.cable||''))}</td><td>${esc(l.notes||'')}</td></tr>`;}).join('');
    if(rows) teile.push(`<h2>Verbindungen</h2><table><thead><tr><th>Von</th><th>Port</th><th>Nach</th><th>Port</th><th>Art</th><th>Kabel / Tunnel</th><th>Notizen</th></tr></thead><tbody>${rows}</tbody></table>`); }
  if(wahl.ports){
    const ord=data.meta.switchOrder||[], oi=id=>{const i=ord.indexOf(id);return i<0?1e6:i;};
    const sw=data.devices.filter(d=>PORT_TYPES.includes(d.type)).sort((a,b)=>oi(a.id)-oi(b.id));
    const bl=sw.map(s=>{ const cs=connsOf(s.id).filter(c=>c.l.kind==='lan'||c.l.kind==='fiber'), used={};
      for(const c of cs){const p=String(c.myPort||'').trim(); if(p) (used[p]??=[]).push(c);}
      const n=Math.max(0,Math.min(96,+s.ports||0)); if(!n&&!Object.keys(used).length) return '';
      const ps=[]; for(let i=1;i<=n;i++) ps.push(String(i)); for(const p of Object.keys(used)) if(!ps.includes(p)) ps.push(p);
      const vl=p=>{ if(!s.vlanok) return ''; const pc=portCfg(s,p)||{}; return [effU(pc)?'U '+effU(pc):'',...(pc.t||[]).map(v=>'T '+v)].filter(Boolean).join(', '); };
      return `<div class="pblock"><h3>${esc(s.name)}${s.ip?` <span class="psub mono">${esc(s.ip)}</span>`:''}</h3><table><thead><tr><th style="width:12%">Port</th><th>Gerät</th>${s.vlanok?'<th>VLAN</th>':''}</tr></thead><tbody>${ps.map(p=>`<tr><td>${esc(p)}</td><td>${used[p]?used[p].map(c=>esc(c.other.name)).join(', '):'<span class="psub">frei</span>'}</td>${s.vlanok?`<td class="mono">${esc(vl(p))}</td>`:''}</tr>`).join('')}</tbody></table></div>`; }).join('');
    if(bl) teile.push(`<h2>Switch-Ports</h2><div class="pports">${bl}</div>`); }
  if(wahl.netze){
    const rows=data.nets.map(n=>{const r=netDhcp(n), U=ipUsage(n), c=cidr(n.subnet), cnt=data.devices.filter(d=>netsOfDev(d).includes(n)).length;
      return `<tr><td><span class="ndot" style="background:${esc(n.color)}"></span> <b>${esc(n.name)}</b></td><td>${esc(n.vlan??'')}</td><td class="mono">${esc(n.subnet||'')}</td><td class="mono">${esc(n.gw||'')}</td><td class="mono">${r?esc(numIp(r[0]))+' – '+esc(numIp(r[1])):''}</td>${multi?`<td>${esc(siteName(n.site||'home'))}</td>`:''}<td>${cnt}</td><td>${c?`${U.used} belegt · ${U.free} frei`:''}</td><td>${esc(n.notes||'')}</td></tr>`;}).join('');
    teile.push(`<h2>Netze</h2><table><thead><tr><th>Name</th><th>VLAN</th><th>Subnetz</th><th>Gateway</th><th>DHCP</th>${multi?'<th>Standort</th>':''}<th>Geräte</th><th>IPs</th><th>Notiz</th></tr></thead><tbody>${rows}</tbody></table>`); }
  if(!teile.length) teile.push(kopf(''));
  /* Grafiken je eine Seite, Listen mit eigenem Kopf ab einer neuen Seite */
  $('#printArea').innerHTML=teile.map((t,i)=>`<div class="${i?'ppage':''}">${/^<h2>/.test(t)&&!i?kopf('')+t:t}</div>`).join('');
}
async function printPlan(){
  const T=druckTeile();
  const v=await uiDialog({title:'Drucken / PDF',text:'Was soll auf Papier bzw. ins PDF?',checks:T.map(t=>({k:t.k,l:t.l,hint:t.hint,checked:t.an})),ok:'Drucken',
    check:v=>T.some(t=>v[t.k])?null:{_checks:'Bitte mindestens einen Teil auswählen.'}});
  if(!v) return;
  try{ localStorage.setItem(DRUCK_KEY,JSON.stringify(v)); }catch{}
  buildPrint(v);
  const bilder=[...$('#printArea').querySelectorAll('image')];
  setTimeout(()=>window.print(),bilder.length?400:50);
}
$('#printBtn').onclick=printPlan;
page.addEventListener('click',e=>{const b=e.target.closest('[data-act3]'); if(!b) return; ({export:exportData,import:importData,print:printPlan,dlsicherung:sicherungLaden,update:updateEinspielen})[b.dataset.act3]();});
/* Sicherung herunterladen: erst bestätigen (Passkey/Code), dann die Datei holen */
async function sicherungLaden(){
  try{ const r=await fetch('paket.php?pruefen',{method:'POST'}); if(!r.ok){ toast('Nicht bestätigt – keine Sicherung heruntergeladen.',true); return; } }
  catch{ toast('Server nicht erreichbar.',true); return; }
  const g=document.getElementById('dlGeheim');
  location.href=await mitFrischemToken('paket.php?sicherung&t=')+(g&&g.checked?'&geheim=1':'');
  toast('Sicherung wird erstellt …'); }
window.addEventListener('beforeprint',()=>{if(!$('#printArea').innerHTML) buildPrint();});
window.addEventListener('afterprint',()=>{$('#printArea').innerHTML='';});
document.addEventListener('keydown',e=>{
  const inField=/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName||'');
  if(edit&&!inField&&(view==='topo'||view==='plan')&&e.key.startsWith('Arrow')){
    const ids=msel.size?[...msel]:sel&&sel.t==='dev'?[sel.id]:[];
    if(ids.length){e.preventDefault(); const st=e.shiftKey?25:5, dx=e.key==='ArrowLeft'?-st:e.key==='ArrowRight'?st:0, dy=e.key==='ArrowUp'?-st:e.key==='ArrowDown'?st:0;
      moveDevs(ids,dx,dy); setDirty(true); renderCanvas(); clearTimeout(window._arrT); window._arrT=setTimeout(()=>{if(view==='topo'){fixRoutes();renderCanvas();}},400);} }
  if(e.key==='Escape'&&msel.size){clearMsel(); return;}
  if(e.key==='Escape'){if(linkFrom)setLinkFrom(null);else if(fail){fail=null;renderCanvas();renderSide();}else if($('#lb').style.display==='flex')$('#lb').style.display='none';}
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'){e.preventDefault();if(dirty)save();}
  if((e.ctrlKey||e.metaKey)&&!inField&&(e.key.toLowerCase()==='z'||e.key.toLowerCase()==='y')){e.preventDefault(); histGo(e.key.toLowerCase()==='z'&&!e.shiftKey);}
});
window.addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue='';}});
window.addEventListener('resize',()=>renderCanvas());

load(); setTimeout(anwesenheit,1500);
/* Ende des Einrichtungsassistenten: gewünschten Einstellungs-Bereich öffnen (?einst=quellen|daten|mail|konten) */
(function einstOeffnen(){ const w=new URLSearchParams(location.search).get('einst')||'', s=({quellen:'sources'})[w]||(/^[a-z]{2,12}$/.test(w)?w:''); if(!s) return;
  if(typeof data==='undefined'||!data||!data.meta) return setTimeout(einstOeffnen,200);
  history.replaceState(null,'',location.pathname); view='settings'; setSec=s; setListe=false; renderAll(); })();
/* Rücksprung von „Mit Google verbinden“ (oauth.php): Einstellungen → Benachrichtigungen mit Meldung öffnen */
(function mailRueck(){ const q=new URLSearchParams(location.search), ok=q.get('mailok'), f=q.get('mailfehler'); if(ok===null&&f===null) return;
  if(typeof data==='undefined'||!data||!data.meta) return setTimeout(mailRueck,200);   // erst wenn der Plan geladen ist
  history.replaceState(null,'',location.pathname); view='settings'; setSec='mail'; mailCfg=null; renderAll();
  if(ok) toast(ok); else uiDialog({title:'Google-Konto nicht verbunden',text:f,ok:'OK',cancel:false}); })();

/* Update über die Einstellungen: Installer-Datei auswählen → Server prüft sie (ohne sie auszuführen) → anzeigen → einspielen */
function updateEinspielen(){
  const inp=document.createElement('input'); inp.type='file'; inp.accept='.php,.html';   // Installer oder Installationshilfe (enthält den Installer)
  inp.onchange=async()=>{ const f=inp.files[0]; if(!f) return;
    if(!/^netzplan-installer.*\.php$|^netzplan-installation.*\.html$/i.test(f.name)&&!(await uiConfirm(`„${f.name}“ sieht nicht wie eine Netzplan-Installer-Datei aus. Trotzdem prüfen?`,{ok:'Prüfen'}))) return;
    const fd=new FormData(); fd.append('datei',f); toast('Datei wird geprüft …');
    let j; try{ const r=await fetch('paket.php?update_pruefen',{method:'POST',body:fd}); j=await r.json().catch(()=>({ok:false,error:'Unerwartete Antwort vom Server ('+r.status+')'})); }catch{ toast('Server nicht erreichbar.',true); return; }
    if(!j.ok){ toast(j.error||'Prüfung fehlgeschlagen',true); return; }
    const titel=j.vergleich>0?`Update auf Version ${j.version}`:j.vergleich===0?`Version ${j.version} neu einspielen`:`Zurück auf Version ${j.version}`;
    const ok=await uiDialog({title:titel,
      html:`<p style="margin:0 0 8px">Installiert ist Version <b>${esc(j.installiert)}</b>, die Datei enthält <b>${esc(j.version)}</b>${j.datum?` vom ${esc(j.datum.split('-').reverse().join('.'))}`:''} (${j.dateien} Dateien).</p>
        ${j.aenderungen.length?`<p class="sub" style="margin:0 0 4px">Neu:</p><ul style="margin:0 0 10px;padding-left:20px">${j.aenderungen.map(a=>`<li>${esc(a)}</li>`).join('')}</ul>`:''}
        ${j.vergleich<0?'<div class="errbox" style="margin-bottom:8px">Achtung: Die Datei ist <b>älter</b> als die installierte Version.</div>':''}
        <p class="sub" style="margin:0">Plan, Bilder, Konten und Einstellungen bleiben. Das bisherige Programm wird vorher im Ordner backups gesichert. Andere, die gerade im Netzplan sind, sollten danach neu laden.</p>`,
      ok:j.vergleich<0?'Trotzdem einspielen':'Update starten'});
    if(!ok) return;
    toast('Update wird eingespielt …');
    let k; try{ const r=await fetch('paket.php?update_ausfuehren',{method:'POST'}); k=await r.json().catch(()=>({ok:false,error:'Unerwartete Antwort vom Server ('+r.status+')'})); }catch{ toast('Server nicht erreichbar.',true); return; }
    if(!k.ok){ toast(k.error||'Update fehlgeschlagen',true); return; }
    try{ sessionStorage.setItem('np-update-ok',k.version); }catch{}
    location.reload(); };
  inp.click(); }
/* Nach einem Update (auch automatisch in der Nacht): einmal zeigen, dass eine neue Version läuft */
try{ const zuletzt=localStorage.getItem('np-version'), jetzt=KONTO&&KONTO.version;
  if(jetzt&&zuletzt&&zuletzt!==jetzt&&!sessionStorage.getItem('np-update-ok')) setTimeout(()=>toast(`Netzplan läuft jetzt in Version ${jetzt} – was neu ist: ⚙ Einstellungen → Version & Update`),900);
  if(jetzt) localStorage.setItem('np-version',jetzt); }catch{}
try{ const v=sessionStorage.getItem('np-update-ok'); if(v){ sessionStorage.removeItem('np-update-ok'); setTimeout(()=>toast(`Update auf Version ${v} eingespielt`),600); } }catch{}
