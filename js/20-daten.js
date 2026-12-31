/* Netzplan – Laden, Speichern, Netzwerk-Scan, Rückgängig, Bilder */
"use strict";
/* ---------- Laden / Speichern ---------- */
function normalize(){
  data.meta??={}; data.meta.title??='Netzplan'; data.meta.subnet??='192.168.1.0/24';
  /* Etagen (früher ein einzelner Grundriss) */
  if(!Array.isArray(data.floors)||!data.floors.length){const fp=data.floorplan||{};
    data.floors=[{id:'f1',name:'Erdgeschoss',image:fp.image||'',w:fp.w||0,h:fp.h||0,opacity:fp.opacity??1}];}
  delete data.floorplan;
  if(!data.floors.some(f=>f.id===curFloor)) curFloor=data.floors[0].id;
  data.devices??=[]; data.links??=[]; data.log??=[]; data.sites??=[];
  /* Netze (früher nur ein einzelnes meta.subnet) */
  if(!Array.isArray(data.nets)||!data.nets.length){const n={id:'net1',name:'Hauptnetz',vlan:'',subnet:data.meta.subnet||'192.168.1.0/24',gw:'',dhcp:data.meta.dhcp||'',color:NETCOLORS[0],site:'home',scan:true,notes:''};
    const fw=data.devices.filter(d=>['firewall','router'].includes(d.type)&&inNet(d.ip,n)).sort((a,b)=>(a.type==='firewall'?0:1)-(b.type==='firewall'?0:1)||ipNum(a.ip)-ipNum(b.ip))[0]; if(fw) n.gw=fw.ip;
    data.nets=[n];}
  for(const n of data.nets){n.id??=uid('n'); n.name??='Netz'; n.subnet??=''; n.color??=NETCOLORS[0]; n.site??='home'; n.scan??=true;}
  syncMeta();
  for(const d of data.devices){d.photos??=[]; d.pos??={x:0,y:0}; d.fpos??=null; d.type??='other'; if(d.fpos&&!data.floors.some(f=>f.id===d.floor)) d.floor=data.floors[0].id;}
  for(const l of data.links){l.kind??='lan'; l.checked??=true;}
}
/* ---------- Netzwerk-Scan (scan.json, wird von tools/netzplan_scan.sh auf der NAS geschrieben) ---------- */
let scan=null, scanGeladen=false, bkGeladen=false;   // geladen = mindestens einmal gefragt (vorher: „wird geladen“, nicht „läuft nicht“)
const nmac=m=>String(m||'').trim().toLowerCase().replace(/-/g,':');
async function fetchScan(){
  /* Nur „gibt es nicht“ (404) setzt den Scan zurück; ein kurzer Fehler (Netz, Server beschäftigt) behält den letzten Stand */
  try{const r=await fetch('daten.php?was=scan&ts='+Date.now(),BG); if(r.status===404){ scan=null; } else { if(!r.ok) throw 0; const s=await r.json(); if(!Array.isArray(s.online)) throw 0; scan=s; } }
  catch{}
  scanGeladen=true;
}
/* Netzwerkanschlüsse: Hauptanschluss (d.ip/d.mac) + weitere in d.extra */
function ifacesOf(d){return [{id:'main',name:d.ifname||'',ip:d.ip||'',mac:d.mac||''},...(d.extra||[])];}
const ifName=(d,i)=>i.name||(i.id==='main'?((d.extra||[]).length?'Anschluss 1':''):'Anschluss');
function scanFindI(i,list){
  if(!list) return null; const m=nmac(i.mac);
  if(m) return list.find(e=>e.mac===m)||null;
  return i.ip?list.find(e=>e.ip===i.ip)||null:null;
}
/* Liegt eine IP in einem Netz, das der letzte Scan durchsucht hat? (ältere scan.json: nur „subnetz“) */
function scanCovers(ip){ if(!scan||!ip) return false;
  if(Array.isArray(scan.netze)&&scan.netze.length) return scan.netze.some(c=>inNet(ip,{subnet:c}));
  return ip.startsWith(scan.subnetz+'.');}
function ifStatus(i){
  if(!scan||(!i.mac&&!scanCovers(i.ip))) return null;
  const o=scanFindI(i,scan.online); if(o) return {on:true,ping:!!o.ping,last:scan.zeit};
  const k=scanFindI(i,scan.bekannt); return {on:false,last:k?k.zuletzt:null};
}
/* null = unbekannt, sonst {on, ping, last} – online, sobald irgendein Anschluss online ist */
function statusOf(d){
  const st=ifacesOf(d).map(ifStatus).filter(Boolean); if(!st.length) return null;
  const on=st.find(s=>s.on); if(on) return on;
  return {on:false,last:Math.max(0,...st.map(s=>s.last||0))||null};
}
/* Zeitangabe zum Einsetzen in Sätze: „gerade eben“, „vor 5 Min.“, „vor 3 Std.“, „gestern, 03:00“, „vor 4 Tagen“, „am 22.12.26“ */
const agoTxt=s=>{ if(!s) return 'noch nie gesehen'; const m=Math.round((Date.now()/1000-s)/60), d=new Date(s*1000);
  if(m<2) return 'gerade eben'; if(m<60) return `vor ${m} Min.`; if(m<1440) return `vor ${Math.round(m/60)} Std.`;
  const heute=new Date(); heute.setHours(0,0,0,0); const tag=new Date(d); tag.setHours(0,0,0,0); const tage=Math.round((heute-tag)/864e5);
  if(tage<=1) return `gestern, ${d.toLocaleTimeString('de-DE',{hour:'2-digit',minute:'2-digit'})}`;
  if(tage<7) return `vor ${tage} Tagen`;
  return 'am '+d.toLocaleDateString('de-DE',{day:'numeric',month:'numeric',year:'2-digit'}); };
/* nur die ungefähre Angabe – für Stellen, an denen Datum und Uhrzeit schon danebenstehen (sonst stünde das Datum doppelt) */
const agoKurz=s=>{ const a=agoTxt(s); return a.startsWith('am ')?'':a.replace(/^gestern, .*$/,'gestern'); };
/* „seit …“: „seit 3 Std.“, „seit gestern, 03:00“, „seit 4 Tagen“, „seit dem 22.12.26“ */
const seitTxt=s=>agoTxt(s).replace(/^vor /,'').replace(/^am /,'dem ');
function allMacs(skipIface){const s=new Set(); for(const d of data.devices) for(const i of ifacesOf(d)) if(i!==skipIface&&nmac(i.mac)) s.add(nmac(i.mac)); return s;}
/* DHCP: IP per MAC nachführen, fehlende MAC per IP ergänzen – für jeden Anschluss */
function applyScan(){
  if(!scan) return 0; let n=0;
  for(const d of data.devices){
    const list=ifacesOf(d);
    list.forEach((i,k)=>{
      const set=(f,v)=>{if(i.id==='main') d[f]=v; else d.extra[k-1][f]=v;};
      const lab=ifName(d,i)?` (${ifName(d,i)})`:'';
      const m=nmac(i.mac);
      if(m){const o=scan.online.find(e=>e.mac===m); if(o&&o.ip!==i.ip){logEntry(`${d.name}${lab}: IP ${i.ip||'—'} → ${o.ip} (Scan/DHCP)`); set('ip',o.ip); n++;}}
      else if(i.ip){const o=scan.online.find(e=>e.ip===i.ip&&e.mac); if(o&&!allMacs(i).has(o.mac)){set('mac',o.mac); logEntry(`${d.name}${lab}: MAC ${o.mac} aus Scan übernommen`); n++;}}
    });
    /* Modell einmalig aus der Datenquelle eintragen, wenn das Feld leer ist – danach gehört es dir */
    if(!d.model){ const x=infoFor(d).find(i=>i.modell&&i.art!=='controller'); if(x){d.model=x.modell; logEntry(`${d.name}: Modell ${x.modell} aus ${srcName(x.quelle)} übernommen`); n++;} }
  }
  return n;
}
function vendorOfI(i){ if(!scan) return ''; const m=nmac(i.mac); if(!m){const o=scan.online.find(e=>e.ip===i.ip); return o?o.hersteller||'':'';}
  const e=scan.online.find(x=>x.mac===m)||(scan.bekannt||[]).find(x=>x.mac===m); return e?e.hersteller||'':''; }
function vendorOf(d){ for(const i of ifacesOf(d)){const v=vendorOfI(i); if(v&&!/zufällig/.test(v)) return v;} return vendorOfI(ifacesOf(d)[0]); }
/* Nach wie vielen Tagen unbekannte Geräte aus der IP-Liste verschwinden (0 = nie). Das Scan-Skript räumt seen.tsv genauso auf. */
const forgetDays=()=>{const v=data.meta.forgetDays; return v===undefined||v===null||v===''?30:Math.max(0,parseInt(v,10)||0);};
/* Ab wann zählt ein unbekanntes Gerät noch: „vergessen nach X Tagen“ und „Jetzt aufräumen“ (meta.forgetBefore = Zeit des
   Scans beim Aufräumen – alles, was damals offline war, fällt weg; kommt es wieder, taucht es neu auf) */
const forgetLimit=(jetzt)=>{const fd=forgetDays(); return Math.max(fd?jetzt-fd*86400:-Infinity, +data.meta.forgetBefore||-Infinity);};
function unknownHosts(){
  if(!scan) return [];
  const macs=allMacs(), ips=new Set(); for(const d of data.devices) for(const i of ifacesOf(d)) if(!i.mac&&i.ip) ips.add(i.ip);
  const ign=new Set(data.meta.ignoredMacs||[]), on=new Map(scan.online.map(e=>[e.mac||e.ip,e]));
  const all=new Map(); for(const e of [...(scan.bekannt||[]),...scan.online]) all.set(e.mac||'ip:'+e.ip,e);
  const lim=forgetLimit(scan.zeit);
  /* alte Einträge ohne MAC ausblenden, wenn es für dieselbe IP inzwischen einen neueren mit MAC gibt (räumt der Scan auch auf) */
  const macZ=new Map(); for(const e of all.values()) if(e.mac) macZ.set(e.ip,Math.max(macZ.get(e.ip)||0,e.zuletzt||scan.zeit));
  for(const [k,e] of [...all]) if(!e.mac&&macZ.has(e.ip)&&macZ.get(e.ip)>=(e.zuletzt||scan.zeit)) all.delete(k);
  return [...all.values()].filter(e=>!(e.mac&&macs.has(e.mac))&&!ips.has(e.ip)&&!ign.has(e.mac||e.ip)&&(on.has(e.mac||e.ip)||(e.zuletzt||scan.zeit)>=lim))
    .map(e=>({...e,on:on.has(e.mac||e.ip),zuletzt:e.zuletzt||scan.zeit})).sort((a,b)=>(b.on-a.on)||ipNum(a.ip)-ipNum(b.ip));
}
/* unbekannte Adresse als weiteren Anschluss an ein vorhandenes Gerät hängen (z. B. WLAN vom Surface) */
function attachHost(key,devId){
  const e=unknownHosts().find(x=>(x.mac||x.ip)===key), d=dev(devId); if(!e||!d) return;
  if(!d.ip&&!d.mac){d.ip=e.ip; d.mac=e.mac||''; logEntry(`${d.name}: IP/MAC ${e.ip} aus Scan`); setDirty(true); select({t:'dev',id:d.id}); renderPage(); toast(`IP und MAC bei ${d.name} eingetragen`); return;}
  d.extra??=[]; const guess=/zufällig/.test(e.hersteller||'')?'WLAN':`Anschluss ${d.extra.length+2}`;
  d.extra.push({id:uid('i'),name:guess,ip:e.ip,mac:e.mac||''});
  logEntry(`${d.name}: weiterer Anschluss ${e.ip} aus Scan`); setDirty(true);
 
  select({t:'dev',id:d.id}); renderPage(); toast(`Als Anschluss „${guess}“ zu ${d.name} hinzugefügt`);
}
/* Geräte-Infos aus den Datenquellen (scan.geraeteinfo): Modell, Firmware, Laufzeit, Update – über MAC oder IP zugeordnet */
const geraeteInfo=()=>scan&&Array.isArray(scan.geraeteinfo)?scan.geraeteinfo:[];
function infoFor(d){ const ifs=ifacesOf(d), macs=new Set(ifs.map(i=>nmac(i.mac)).filter(Boolean)), ips=new Set(ifs.map(i=>i.ip).filter(Boolean));
  const byMac=geraeteInfo().filter(x=>x.mac&&macs.has(x.mac)); return byMac.length?byMac:geraeteInfo().filter(x=>x.ip&&ips.has(x.ip)); }
const infoForHost=e=>geraeteInfo().find(x=>(e.mac&&x.mac===e.mac)||(!x.mac&&x.ip===e.ip))||null;
const srcName=id=>((data.meta.sources||[]).find(q=>q.id===id)||{}).name||'Datenquelle';
function dauerTxt(sek){ if(sek==null) return ''; const t=Math.floor(sek/86400), h=Math.floor(sek%86400/3600), m=Math.floor(sek%3600/60);
  return t>=2?`${t} Tage`:t===1?`1 Tag ${h} Std.`:h?`${h} Std. ${m} Min.`:`${m} Min.`; }
function updTag(x){ return x.update===true?`<span class="tag warn" title="Update verfügbar">Update${x.update_auf?' auf '+esc(x.update_auf):' verfügbar'}</span>`:x.update===false?'<span class="tag okt">aktuell</span>':''; }
/* Firmware: kennt eine Datenquelle das Gerät, gilt deren aktueller Stand – das Feld „Firmware / OS“ ist nur Rückfall */
function srcFirmware(d){ const x=infoFor(d).find(i=>i.firmware&&i.art!=='controller'); return x?{fw:x.firmware,q:srcName(x.quelle)}:null; }
const effFirmware=d=>{const s=srcFirmware(d); return s?s.fw:(d.firmware||'');};
function infoHTML(d){ const L=infoFor(d); if(!L.length) return '';
  return `<h3 class="sec"><span>Aus der Datenquelle</span></h3>`+L.map(x=>`<div class="rows dinfo">${x.art==='controller'?`<div class="row"><span>Dienst</span><span>${esc(x.modell||'')}</span></div>`:x.modell?`<div class="row"><span>Modell</span><span>${esc(x.modell)}</span></div>`:''}
    ${x.firmware?`<div class="row"><span>Firmware</span><span class="mono">${esc(x.firmware)}</span></div>`:''}${x.update!=null?`<div class="row"><span>Update</span><span>${x.update?`<b class="warnt">verfügbar${x.update_auf?' – '+esc(x.update_auf):''}</b>`:'aktuell'}</span></div>`:''}${x.laufzeit!=null?`<div class="row"><span>Läuft seit</span><span>${esc(dauerTxt(x.laufzeit))}</span></div>`:''}
    <div class="row"><span>Quelle</span><span class="sub">${esc(srcName(x.quelle))} · Stand ${esc(agoTxt(scan.zeit))}</span></div></div>`).join(''); }
function adoptHost(key){
  const e=unknownHosts().find(x=>(x.mac||x.ip)===key); if(!e) return;
  const nm=(e.name||'').split('.')[0];
  let maxY=0,minX=Infinity; for(const d of data.devices){if(d.pos){maxY=Math.max(maxY,d.pos.y);minX=Math.min(minX,d.pos.x);}}
  const k=data.devices.filter(d=>d.fromScan).length;
  const hv=e.hersteller&&!/zufällig/.test(e.hersteller)?e.hersteller:'';
  const gi=infoForHost(e);
  const d={id:uid('d'),name:(gi&&gi.name)||nm||(hv?`${hv.split(/[ ,]/)[0]} .${e.ip.split('.').pop()}`:`Gerät .${e.ip.split('.').pop()}`),type:'other',ip:e.ip,mac:e.mac||'',model:hv,photos:[],fromScan:true,pos:{x:(isFinite(minX)?minX:0)+(k%6)*(NW+20),y:maxY+140+Math.floor(k/6)*(NH+20)},fpos:null};
  if(gi&&gi.modell) d.model=gi.modell;
  const nt=netOfIp(e.ip); if(nt&&nt.site&&nt.site!=='home'&&data.sites.some(x=>x.id===nt.site)) d.site=nt.site; /* gleich am richtigen Standort */
  data.devices.push(d); logEntry(`Aus Scan angelegt: ${d.name} (${d.ip})`); setDirty(true);
 
  select({t:'dev',id:d.id}); renderPage(); toast('Angelegt – Name und Typ rechts anpassen');
}
/* Backup-Status (backup-status.json, schreibt tools/backup.py auf dem Server) */
let bkStatus=null, bkPending=null;
async function fetchBackupStatus(){ try{const r=await fetch('daten.php?was=backup&ts='+Date.now(),BG); if(r.status===404) bkStatus=null; else if(r.ok) bkStatus=await r.json();}catch{} bkGeladen=true;
  if(bkPending&&bkStatus){const t=bkPending.art==='test'?(bkStatus.test||{}).zeit:bkPending.art==='wiederherstellen'?(bkStatus.wiederherstellung||{}).zeit:(bkStatus.letzte||{}).zeit; if(t&&t*1000>=bkPending.zeit-60000) bkPending=null;}
  /* Wurde nach dem Laden dieser Seite etwas wiederhergestellt? Dann ist der Stand hier veraltet – neu laden */
  const w=bkStatus&&bkStatus.wiederherstellung;
  if(w&&w.ok&&w.zeit*1000>PAGE_LOADED&&!restoreShown&&(w.teile||[]).some(t=>t==='plan'||t==='programm')){ restoreShown=true;
    showBanner('Der Netzplan wurde aus einer Sicherung wiederhergestellt. Bitte neu laden, sonst würdest du beim Speichern den alten Stand zurückschreiben.',[['Neu laden',()=>{try{clearDraft();}catch{} dirty=false; location.reload();}]]); } }
const PAGE_LOADED=Date.now(); let restoreShown=false;
async function refreshScan(first){
  const vorher=JSON.stringify([scanGeladen&&scan?scan.zeit:0,bkGeladen,bkStatus]);
  await fetchScan(); await fetchBackupStatus(); if(typeof fetchVerlauf==='function') await fetchVerlauf();
  /* Einstellungen zeigen Scan- und Sicherungsstand: neu zeichnen, wenn sich daran etwas geändert hat (sonst bleiben z. B. aufgeklappte Abschnitte offen) */
  if(view==='settings'&&JSON.stringify([scan?scan.zeit:0,bkGeladen,bkStatus])!==vorher&&!document.querySelector('.setmain input:focus,.setmain textarea:focus')) renderPage();
  /* IP/MAC/Modell nachziehen: macht inzwischen das Scan-Skript auf der NAS (scan.pflege) – nur bei älteren Skripten noch hier */
  const wasDirty=dirty, n=can('bearbeiten')&&!(scan&&scan.pflege)?applyScan():0;
  if(n){ /* Scan-Änderungen (IP/MAC) direkt speichern, solange nichts anderes ungespeichert ist */
    if(!wasDirty&&await saveQuiet()) toast(`Netzwerk-Scan: ${n} Änderung${n>1?"en":""} (IP/MAC/Modell) automatisch gespeichert`);
    else{setDirty(true); if(first) showBanner(`Netzwerk-Scan: ${n} Änderung${n>1?'en':''} übernommen (IP/MAC). Wird beim nächsten Speichern mitgesichert.`,[['OK',hideBanner]]);}}
  renderCanvas(); if(view==='ips'&&!textSelected()) renderPage(); if((!sel||sel.t==='dev')&&!(textSelected()&&side.contains(document.getSelection().anchorNode))) renderSide();
}
setInterval(()=>{if(!drag) refreshScan(false);},60000);

/* Der gespeicherte Plan konnte nicht geladen werden: nichts anzeigen, was wie ein Plan aussieht, und nichts speichern –
   sonst würden Startdaten den echten Plan ersetzen. Alle paar Sekunden erneut versuchen, dann Seite neu laden. */
let planFehlt=false;
const PLAN_FEHLT='Der Plan konnte nicht geladen werden – dein gespeicherter Plan ist unverändert.';
async function planHolen(){ const r=await fetch('daten.php?was=plan&ts='+Date.now(),{cache:'no-store'});
  if(r.status===404) return null;   /* es gibt noch keinen Plan */
  if(!r.ok) throw new Error('HTTP '+r.status); const p=await r.json(); if(!istObj(p)) throw new Error('kein Plan'); return p; }
function planFehltMelden(){
  showBanner(PLAN_FEHLT+' Bearbeiten ist solange gesperrt, der Netzplan versucht es von selbst weiter.',[['Neu laden',()=>location.reload()]]);
  const t=setInterval(async()=>{ if(document.hidden) return; try{ await planHolen(); clearInterval(t); location.reload(); }catch{} },5000);
}
async function load(){
  let source='server';
  try{ data=await planHolen(); if(!data){ data=structuredClone(DEFAULT_DATA); source='default'; } }
  catch{ if(window.NP_KONTO){ data={version:1,meta:{},devices:[],links:[],log:[]}; source='fehler'; planFehlt=true; } else { data=structuredClone(DEFAULT_DATA); source='default'; } }
  normalize(); if(source==='server') basisSetzen();
  let draft=null; if(!planFehlt) try{draft=JSON.parse(localStorage.getItem(draftKey)||'null')}catch{}
  /* Zwischenstand verwerfen, wenn er nichts Neues enthält: gleich wie der gespeicherte Stand oder älter als die letzte Speicherung */
  if(draft&&draft.data&&source==='server'){ const strip=o=>JSON.stringify({...o,meta:{...(o.meta||{}),updated:0}});
    const upd=Date.parse(data.meta&&data.meta.updated||'')||0;
    let same=false; try{const dd=structuredClone(draft.data); same=strip(dd)===strip(data);}catch{}
    if(same||(upd&&draft.t<=upd+1500)){ clearDraft(); draft=null; } }
  if(draft&&draft.data) showBanner(`Ungespeicherte Änderungen vom ${fmtTime(draft.t)} gefunden.`,[['Wiederherstellen',()=>{data=draft.data;normalize();setDirty(true);hideBanner();renderAll();}],['Verwerfen',()=>{clearDraft();hideBanner();}]]);
  else if(planFehlt) planFehltMelden();
  else if(source==='default') showBanner('Vorschau mit Startdaten – netzplan.json konnte nicht geladen werden (auf dem Webserver passiert das automatisch).',[['OK',hideBanner]]);
  const mig=migrateVirtual();
  if(mig){const tv=view; view='topo'; autoLayout(); view=tv; logEntry(`${mig} virtuelle Verbindungen in „läuft auf“ umgewandelt`); setDirty(true);
    showBanner(`${mig} VMs/Container werden jetzt im Rahmen ihres Servers gezeigt und die Topologie wurde neu angeordnet. Zum Übernehmen speichern.`,[['OK',hideBanner]]);}
  $('#title').textContent=data.meta.title; document.title=data.meta.title;
  fixRoutes(); /* Tunnel ohne eigenen Weg: frei führen */
  histReset();
  renderAll();
  refreshScan(true);
}
/* ---------- Rückgängig / Wiederholen: Schnappschuss vor jeder Änderung ---------- */
let undoSt=[], redoSt=[], lastSnap=null, lastPush=0, lastLogLen=0;
function histReset(){undoSt=[]; redoSt=[]; lastSnap=JSON.stringify(data); lastLogLen=data.log.length; histUi();}
function histUi(){document.body.classList.toggle('canundo',undoSt.length>0); document.body.classList.toggle('canredo',redoSt.length>0);
  const u=$('#undoBtn'); if(u) u.title=undoSt.length?`Rückgängig: ${undoSt[undoSt.length-1].what} (Strg+Z)`:'Rückgängig';}
function histPush(){
  const now=JSON.stringify(data); if(now===lastSnap) return;
  const what=data.log.length>lastLogLen?(data.log[data.log.length-1].msg||'Änderung'):(dragging||drag?'Verschieben':'Änderung'); lastLogLen=data.log.length;
  if(Date.now()-lastPush<900&&undoSt.length&&undoSt[undoSt.length-1].typing) { /* Tippen in einem Feld: zu einem Schritt zusammenfassen */ }
  else { undoSt.push({snap:lastSnap,what,typing:document.activeElement&&/^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName)}); if(undoSt.length>40) undoSt.shift(); }
  lastPush=Date.now(); redoSt=[]; lastSnap=now; histUi();
}
function histGo(back){
  const from=back?undoSt:redoSt, to=back?redoSt:undoSt; if(!from.length) return;
  const st=from.pop(); to.push({snap:JSON.stringify(data),what:st.what}); data=JSON.parse(st.snap); lastSnap=st.snap; lastLogLen=data.log.length;
  msel.clear(); if(sel&&!(sel.t==='dev'?dev(sel.id):link(sel.id))) sel=null; if(linkFrom) setLinkFrom(null);
  setDirty(true,true); renderAll(); histUi(); toast(`${back?'Rückgängig':'Wiederholt'}: ${st.what}`);
}
async function discard(){
  if(!dirty) return; if(!await uiConfirm('Alle Änderungen seit dem letzten Speichern verwerfen?')) return;
  try{const r=await fetch('daten.php?was=plan&ts='+Date.now(),{cache:'no-store'}); if(!r.ok) throw 0; data=await r.json();}catch{toast('Gespeicherter Stand konnte nicht geladen werden'); return;}
  normalize(); basisSetzen(); clearDraft(); sel=null; msel.clear(); setLinkFrom(null); fail=null; setDirty(false); histReset(); renderAll(); toast('Änderungen verworfen – gespeicherter Stand geladen');
}
let draftTimer;
/* Zwischenspeicher für aufwendige Berechnungen (VLAN-Prüfung, IP-Belegung): erst rechnen, wenn gebraucht,
   und nur neu, wenn sich Daten oder Scan geändert haben */
let REV=0; const MEMO=new Map();
function memo(key,fn){ const c=MEMO.get(key); if(c&&c.rev===REV&&c.data===data&&c.scan===scan) return c.v; const v=fn(); MEMO.set(key,{rev:REV,data,scan,v}); return v; }
function setDirty(v,noHist){ if(v&&planFehlt){ toast(PLAN_FEHLT,true); return; } dirty=v; REV++;document.body.classList.toggle('dirty',v); if(v&&!noHist) histPush();
  if(!v) clearTimeout(draftTimer); /* gespeichert: einen noch ausstehenden Zwischenstand nicht mehr schreiben */
  if(v){clearTimeout(draftTimer);draftTimer=setTimeout(()=>{try{localStorage.setItem(draftKey,JSON.stringify({t:Date.now(),data}))}catch{}},600);}}
function clearDraft(){try{localStorage.removeItem(draftKey)}catch{}}
function logEntry(msg){data.log.push({t:new Date().toISOString(),msg}); if(data.log.length>200) data.log.splice(0,data.log.length-200);}   // das ganze Protokoll liegt auf dem Server
async function save(){
  const r=await serverSpeichern(false);
  if(r.ok){ setDirty(false); clearDraft(); lastSnap=JSON.stringify(data); toast(r.zusammen?'Gespeichert – zusammengeführt mit den Änderungen, die inzwischen gespeichert wurden':'Gespeichert'); return; }
  if(r.netz){ download('netzplan.json',JSON.stringify(data,null,2)); toast('Server nicht erreichbar ('+r.error+'). netzplan.json wurde stattdessen heruntergeladen.',true); }
  else toast('Nicht gespeichert: '+r.error,true);
}
async function saveQuiet(){
  const r=await serverSpeichern(true);
  if(r.ok){ setDirty(false); clearDraft(); lastSnap=JSON.stringify(data); return true; }
  return false;
}
function download(name,text){const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([text],{type:'application/json'}));a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000);}

/* ---------- Bilder ---------- */
function pickFile(accept){return new Promise(res=>{const i=document.createElement('input');i.type='file';i.accept=accept;i.onchange=()=>res(i.files[0]||null);i.click();});}
async function resizeImage(file,max){
  const img=await createImageBitmap(file); const s=Math.min(1,max/Math.max(img.width,img.height));
  const c=document.createElement('canvas'); c.width=Math.round(img.width*s); c.height=Math.round(img.height*s);
  const g=c.getContext('2d'); g.drawImage(img,0,0,c.width,c.height);
  /* Bilder mit durchsichtigen Stellen als PNG speichern – als JPEG würden diese Stellen schwarz */
  let alpha=false;
  { const px=g.getImageData(0,0,c.width,c.height).data; for(let i=3;i<px.length;i+=4) if(px[i]<250){alpha=true;break;} }
  const blob=await new Promise(r=>alpha?c.toBlob(r,'image/png'):c.toBlob(r,'image/jpeg',0.86)); return {blob,w:c.width,h:c.height};
}
/* SVG-Grundriss (z. B. aus einem Zeichenprogramm) in ein scharfes PNG umrechnen – weißer Hintergrund, damit Linien auch im Dunkelmodus sichtbar sind */
const isSvgFile=f=>f&&(f.type==='image/svg+xml'||/\.svgz?$/i.test(f.name||''));
async function svgToPng(file,max){
  let txt=await file.text();
  const doc=new DOMParser().parseFromString(txt,'image/svg+xml'), el=doc.documentElement;
  if(!el||el.nodeName.toLowerCase()!=='svg') throw new Error('keine SVG');
  let w=parseFloat(el.getAttribute('width')), h=parseFloat(el.getAttribute('height'));
  const vb=(el.getAttribute('viewBox')||'').trim().split(/[\s,]+/).map(Number);
  if(/%$/.test(el.getAttribute('width')||'')||!(w>0&&h>0)){ if(vb.length===4&&vb[2]>0&&vb[3]>0){w=vb[2];h=vb[3];} else {w=1000;h=1000;} }
  if(!el.getAttribute('viewBox')) el.setAttribute('viewBox',`0 0 ${w} ${h}`);
  const k=max/Math.max(w,h), W=Math.round(w*k), H=Math.round(h*k);
  el.setAttribute('width',W); el.setAttribute('height',H);
  const url=URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(el)],{type:'image/svg+xml'}));
  try{
    const img=await new Promise((res,rej)=>{const i=new Image(); i.onload=()=>res(i); i.onerror=rej; i.src=url;});
    const c=document.createElement('canvas'); c.width=W; c.height=H; const g=c.getContext('2d');
    g.fillStyle='#fff'; g.fillRect(0,0,W,H); g.drawImage(img,0,0,W,H);
    const blob=await new Promise(r=>c.toBlob(r,'image/png')); return {blob,w:W,h:H};
  } finally { URL.revokeObjectURL(url); }
}
const blobToDataURL=b=>new Promise(r=>{const f=new FileReader();f.onload=()=>r(f.result);f.readAsDataURL(b);});
async function storeImage(blob){
  try{const fd=new FormData();fd.append('file',blob,'bild.jpg');
    const r=await fetch('save.php?action=upload',{method:'POST',body:fd}); const j=await r.json();
    if(!r.ok||!j.ok) throw 0; return j.path;}
  catch{return await blobToDataURL(blob);}  /* Fallback: Bild direkt in der JSON speichern */
}

