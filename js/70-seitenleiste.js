/* Netzplan – Seitenleiste: Übersicht, Gerät, Verbindung */
"use strict";
/* ---------- Seitenleiste ---------- */
function connsOf(id){return data.links.filter(l=>l.from===id||l.to===id).map(l=>{const other=dev(l.from===id?l.to:l.from);
  const myPort=l.from===id?l.portA:l.portB, otherPort=l.from===id?l.portB:l.portA;return {l,other,myPort,otherPort};}).filter(c=>c.other);}
/* An welchem Anschluss eines Geräts hängt diese Verbindung? Ausdrücklich gesetzt (ifA/ifB) oder sinnvoll geraten (WLAN-Verbindung → WLAN-Anschluss) */
const ifKey=(l,d)=>l.from===d.id?'ifA':'ifB';
function linkIf(l,d){
  const ifs=ifacesOf(d), set=l[ifKey(l,d)];
  if(set&&ifs.some(i=>i.id===set)) return set;
  if(ifs.length>1){const nm=i=>ifName(d,i)||'', w=/wlan|wifi|wi-fi|funk/i;
    const g=l.kind==='wlan'?ifs.find(i=>w.test(nm(i))):l.kind==='fiber'?(ifs.find(i=>/glas|fiber|faser|sfp|lwl/i.test(nm(i)))||ifs.find(i=>/lan|eth/i.test(nm(i))&&!w.test(nm(i)))):ifs.find(i=>/lan|eth|kabel|dock|usb/i.test(nm(i))&&!w.test(nm(i)));
    if(g) return g.id;}
  return 'main';
}
const linkIfName=(l,d)=>{const i=ifacesOf(d).find(x=>x.id===linkIf(l,d)); return i?(ifName(d,i)||'Anschluss'):'';};
function ifPick(l,d){ /* Auswahl direkt in der Verbindungsliste eines Geräts mit mehreren Anschlüssen */
  const cur=linkIf(l,d);
  return `<select class="lifsel" data-lif="${esc(l.id)}" title="An welchem Anschluss von ${esc(d.name)}?">${ifacesOf(d).map(i=>`<option value="${esc(i.id)}"${i.id===cur?' selected':''}>${esc(ifName(d,i)||'Anschluss')}</option>`).join('')}</select>`;
}
/* Neu starten über eine Datenquelle: FRITZ!Box selbst (TR-064) oder ein vom UniFi-Server verwaltetes Gerät – nur Admins */
function neustartWeg(d){
  if(!KONTO.admin||KONTO.qr||!d) return null;
  const hostIp=h=>String(h||'').replace(/^\w+:\/\//,'').split('/')[0].replace(/:\d+$/,'');
  for(const e of infoFor(d)){ const q=(data.meta.sources||[]).find(x=>x.id===e.quelle); if(!q||q.enabled===false||e.art!=='geraet') continue;
    const typ=q.type||'fritzbox';
    if(typ==='fritzbox'&&e.ip&&e.ip===hostIp(q.host)) return {q,e,typ};
    if(typ==='unifi'&&e.mac) return {q,e,typ}; }
  return null;
}
async function devNeustart(d){
  const w=neustartWeg(d); if(!w) return;
  const folge=w.typ==='fritzbox'?'Internet, WLAN und Telefon sind dabei ein paar Minuten weg – auch für dich, falls du gerade darüber verbunden bist.':'Geräte, die darüber verbunden sind, verlieren kurz die Verbindung.';
  if(!await uiDialog({title:`${d.name} neu starten?`,text:`Der Neustart läuft über die Datenquelle „${w.q.name||w.typ}“ und dauert meist 1–3 Minuten. ${folge}`,ok:'Neu starten',danger:true})) return;
  try{ const r=await fetch('aktion.php?geraet',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({quelle:w.q.id,mac:w.e.mac||'',ip:w.e.ip||'',name:d.name})});
    const j=await r.json(); if(!j.ok) throw new Error(j.error||'Fehler'); toast(`${d.name} wird neu gestartet`); }
  catch(err){ if(err.message) toast(err.message,true); }
}
function renderSide(){
  if(!sel) return side.innerHTML=edit&&msel.size>1&&(view==='topo'||view==='plan')?mselHTML():overviewHTML();
  if(sel.t==='dev'){const d=dev(sel.id); if(!d){sel=null;return renderSide();} side.innerHTML=edit?devEditHTML(d):devViewHTML(d); if(edit) side.querySelectorAll('textarea.iv').forEach(ivGrow);}
  else{const l=link(sel.id); if(!l){sel=null;return renderSide();} side.innerHTML=edit?linkEditHTML(l):linkViewHTML(l); if(edit) side.querySelectorAll('textarea.iv').forEach(ivGrow);}
}
/* Belegung des Netzes: eingetragene Geräte + alles, was der Scan in den letzten 30 Tagen gesehen hat + DHCP-Bereich */
function ipUsage(n){ n=n||data.nets[0]; return memo('ipu:'+(n&&n.id), ()=>_ipUsage(n)); }
function _ipUsage(n){
  n=n||data.nets[0]; const c=n&&cidr(n.subnet);
  const dev=new Set(data.devices.flatMap(d=>ifacesOf(d).filter(i=>i.ip&&ifNet(d,i)===n).map(i=>i.ip)));
  const scanned=new Set(); if(scan){const lim=forgetLimit(Date.now()/1000);
    for(const e of scan.online) scanned.add(e.ip); for(const e of scan.bekannt||[]) if((e.zuletzt||0)>=lim) scanned.add(e.ip);}
  const scanOnly=new Set([...scanned].filter(ip=>inNet(ip,n)&&netOfIp(ip)===n&&!dev.has(ip)));
  const r=netDhcp(n), inDhcp=v=>!!r&&v>=r[0]&&v<=r[1];
  let free=0, dhcpFree=0;
  if(c&&c.size<=65536) for(let v=c.first;v<=c.last;v++){const ip=numIp(v); if(dev.has(ip)||scanOnly.has(ip)) continue; if(inDhcp(v)) dhcpFree++; else free++;}
  return {net:n,c,dev,scanOnly,range:r,inDhcp,free,dhcpFree,used:dev.size+scanOnly.size};
}
/* „Zu erledigen“: alles, was Aufmerksamkeit braucht, an einer Stelle – jeder Punkt führt dorthin, wo man es erledigt */
function todoHTML(unchecked){ const L=[], add=(lvl,txt,attr)=>L.push(`<a href="#" class="todoi ${lvl}" ${attr}><span class="tdot"></span><span>${txt}</span></a>`);
  const bw=backupWarnung(); if(bw) add('err',`Backup: ${esc(bw)}`,'data-setsec="daten"');
  const qf=scan&&Array.isArray(scan.quellen)?scan.quellen.filter(q=>!q.ok&&((data.meta.sources||[]).find(x=>x.id===q.id)||{}).enabled!==false):[];
  for(const q of qf) add('err',`Datenquelle „${esc(q.name)}“: ${esc(q.fehler||'Fehler')}`,`data-srcerr="${esc(q.id)}"`);
  if(!scan) add('err','Das Server-Skript läuft noch nicht – ohne es gibt es keinen Scan, keine Datenquellen und kein Backup','data-setsec="skript"');
  else if(Date.now()/1000-scan.zeit>1800) add('err',`Das Server-Skript ist seit ${esc(seitTxt(scan.zeit))} nicht mehr gelaufen`,'data-setsec="skript"');
  const vi=vlanIssues().length; if(vi) add('warn',`${vi} ${vi===1?'Unstimmigkeit':'Unstimmigkeiten'} bei Netzen/VLANs`,'data-goto="nets"');
  const cnt={}; for(const d of data.devices) for(const i of ifacesOf(d)) if(i.ip) cnt[i.ip]=(cnt[i.ip]||0)+1; const dup=Object.values(cnt).filter(n=>n>1).length;
  if(dup) add('warn',`${dup} doppelt vergebene IP${dup===1?'':'s'}`,'data-goto="ips"');
  const up=geraeteInfo().filter(x=>x.update===true).length; if(up) add('warn',`${up} ${up===1?'Update steht':'Updates stehen'} bereit`,'data-setsec="updates"');
  const un=scan?unknownHosts().filter(e=>e.on).length:0; if(un) add('info',`${un} unbekannte${un===1?'s Gerät':' Geräte'} online`,'data-goto="ips"');
  if(unchecked){ const l=data.links.find(x=>!x.checked); add('info',`${unchecked} ${unchecked===1?'Verbindung ist':'Verbindungen sind'} noch ungeprüft (oranges ?)`,`data-sel-link="${esc(l.id)}"`); }
  return L.length?`<h3 class="sec"><span>Zu erledigen · ${L.length}</span></h3><div class="todo">${L.join('')}</div>`:'<div class="okbox" style="margin:0 0 12px">Nichts zu erledigen – alles im grünen Bereich.</div>'; }
function overviewHTML(){
  const unchecked=data.links.filter(l=>!l.checked).length;
  const U=ipUsage();
  let h=`<h2>${esc(data.meta.title)}</h2><div class="sub">${data.nets.length>1?`${data.nets.length} Netze`:esc(data.meta.subnet)}${data.meta.updated?' · gespeichert '+fmtTime(data.meta.updated):''}</div>
  <div class="stats"><div class="stat"><b>${data.devices.length}</b><span>Geräte</span></div><div class="stat"><b>${data.links.length}</b><span>Verbindungen</span></div><div class="stat" title="${esc(U.net?U.net.name+' '+U.net.subnet:'')} – ${U.range?'ohne DHCP-Bereich':'DHCP-Bereich in der IP-Liste eintragen'}"><b>${U.free}</b><span>IPs frei${data.nets.length>1?' ('+esc(U.net.name)+')':U.range?' (fest)':''}</span></div></div>`;
  if(scan){const on=scan.online.length, un=unknownHosts().filter(e=>e.on).length, old=(Date.now()/1000-scan.zeit)>1800;
    h+=`<div class="sub scanzeile" style="margin:0 0 12px"><span>Letzter Scan ${agoTxt(scan.zeit)} · <b>${on}</b> online${un?` · <a href="#" data-goto="ips">${un} unbekannt</a>`:''}</span>${scanKnopf('link')}</div>`;}
  else h+=`<p class="sub" style="margin:0 0 12px">Netzwerk-Scan noch nicht eingerichtet – <a href="#" data-setsec="skript">so geht’s</a>.</p>`;
  h+=todoHTML(unchecked);
  if(edit) h+=`<div class="btns"><button class="primary" data-act="addDev">＋ Gerät hinzufügen</button></div>${view==='topo'?'<div class="btns"><button data-act="tidy" title="Anordnung bleibt – nur Reihen ausrichten, Überlappungen lösen, Linien neu führen">Aufräumen</button><button data-act="autoLayout" title="Alles komplett neu anordnen">Komplett neu anordnen</button></div>':''}`;
  if(view==='plan'){
    const F=FP(), un=data.devices.filter(d=>onPlan(d)&&!d.fpos);
    h+=`<h3 class="sec"><span>Etage: ${esc(F.name)}</span>${edit?`<span><button class="link" data-act="floorRen">umbenennen</button>${data.floors.length>1?'<button class="link danger" data-act="floorRemove">löschen</button>':''}</span>`:''}</h3>`;
    if(!F.image) h+=`<p class="sub">Für diese Etage ist noch kein Grundriss hinterlegt.${edit?' Ein Foto einer Skizze reicht.':' Im Bearbeiten-Modus kannst du ein Bild hochladen.'}</p>`;
    if(edit){h+=`<div class="btns"><button data-act="floor">${F.image?'Grundriss ersetzen':'Grundriss hochladen'}</button>${F.image?'<button data-act="floorDel" class="danger">Bild entfernen</button>':''}</div>`;
      if(F.image) h+=`<div class="field" style="margin-top:10px"><label>Größe des Grundrisses · <span id="fscv">${Math.round((F.scale||1)*100)} %</span></label><input type="range" min="0.05" max="1.5" step="0.01" value="${F.scale||1}" data-act="floorScale"><div class="sub" style="font-size:12px">Kleiner = Symbole wirken größer.</div><label class="check" style="margin-top:4px"><input type="checkbox" data-act="floorMove"${floorMove?' checked':''}> <span>Geräte und Kabel mitbewegen<br><span class="sub" style="font-size:12px">wenn sie schon richtig auf dem Bild liegen</span></span></label></div>`;
      if(F.image) h+=`<div class="field" style="margin-top:10px"><label>Deckkraft des Grundrisses</label><input type="range" min="0.15" max="1" step="0.05" value="${F.opacity??1}" data-act="floorOp"></div>`;
      h+=`<p class="sub" style="margin-top:8px">Weitere Etagen oben über „＋ Etage“ anlegen. Verbindungen in eine andere Etage erscheinen als kurzer Stummel mit Hinweis – anklicken wechselt dorthin.</p>`;}
    if(un.length) h+=`<h3 class="sec"><span>Noch nicht platziert · ${un.length}</span></h3><p class="sub" style="margin:0 0 8px">${edit?`Antippen setzt das Gerät auf „${esc(F.name)}“ – gern mehrere nacheinander. Danach an seinen Platz ziehen, anklicken öffnet die Einstellungen.`:'Zum Platzieren in den Bearbeiten-Modus wechseln.'}</p>`+
      `<div class="chips">${un.map(d=>`<button data-place="${esc(d.id)}">${edit?'＋ ':''}${esc(d.name)}</button>`).join('')}</div>`;
  }
  if(edit&&view==='topo') h+=`<details class="more"><summary>Standorte <span class="sub">${data.sites.length?data.sites.map(s=>esc(s.name)).join(', '):'nur Zuhause'}</span></summary><div class="esec">
    <p class="sub" style="margin:0 0 8px">Geräte an einem anderen Ort (z. B. per VPN) stehen in einem eigenen Bereich. Zuordnen: Gerät in den Bereich ziehen oder beim Gerät „Standort“ wählen.</p>`+
    data.sites.map(s=>`<div class="conn"><span style="flex:1">${esc(s.name)} <span class="sub">· ${data.devices.filter(d=>siteOf(d)===s.id).length} Geräte</span></span><button class="link" data-site-ren="${esc(s.id)}">umbenennen</button><button class="link danger" data-site-del="${esc(s.id)}">löschen</button></div>`).join('')+
    `<div class="btns"><button data-act="addSite">＋ Standort</button></div></div></details>`;
  h+=`<details class="more"><summary>Hilfe</summary><div class="esec sub">Gerät oder Verbindung anklicken für Details. Mausrad = Zoom, Hintergrund ziehen = verschieben.${edit?'<br><br>Im Bearbeiten-Modus: Geräte per Drag &amp; Drop verschieben, VMs in einen Server-Rahmen ziehen, Linien über den runden Anfasser verschieben.':''}</div></details>`;
  return h;
}
function photosHTML(d,editable){
  /* Ansicht und Bearbeiten sehen gleich aus: großes quadratisches Bild + kleine Vorschauen.
     Im Bearbeiten-Modus erscheinen beim Darüberfahren kleine Knöpfe (entfernen, als Hauptbild, hinzufügen). */
  const ph=d.photos||[]; if(!ph.length) return '';
  const B=(cls,attr,t,lab)=>editable?`<button class="pbtn ${cls}" ${attr} title="${lab}" aria-label="${lab}">${t}</button>`:'';
  let h=`<div class="herobox"><img class="hero" src="${esc(safeUrl(ph[0]))}" data-lb="${esc(safeUrl(ph[0]))}" alt="">${B('pdel','data-delphoto="0"','×','Bild entfernen')}${B('padd','data-act="addPhoto"','＋','Weiteres Bild hinzufügen')}</div>`;
  if(ph.length>1) h+=`<div class="photos">${ph.slice(1).map((p,k)=>`<div class="ph"><img src="${esc(safeUrl(p))}" data-lb="${esc(safeUrl(p))}" alt="">${B('pdel',`data-delphoto="${k+1}"`,'×','Bild entfernen')}${B('pmain',`data-mainphoto="${k+1}"`,'★','Als Hauptbild')}</div>`).join('')}</div>`;
  return h;
}
function devViewHTML(d){
  const H=hostOf(d), gs=guestsOf(d.id), cs=connsOf(d.id), web=safeUrl(d.url)&&/^https?:/i.test(d.url)?d.url:'';
  /* Kopf: Titel, Typ, Hinweise; Schließen oben rechts */
  let h=`<div class="phead"><div style="min-width:0"><h2>${esc(d.name)}</h2><div class="sub">${esc(typeOf(d).n)}</div></div><button class="xbtn" data-act="close" aria-label="Schließen">×</button></div>`;
  const tags=[];
  if(H) tags.push(`<a href="#" class="tag" data-sel-dev="${esc(H.id)}">läuft auf ${esc(H.name)}</a>`);
  if(siteOf(d)!=='home') tags.push(`<span class="tag site">${esc(siteName(siteOf(d)))}</span>`);
  if(d.vtag) tags.push(`<span class="tag nettag" style="--nc:${esc(vlanColor(d.vtag))}">VLAN-Tag ${esc(d.vtag)}</span>`);
  if(data.nets.length>1) for(const n of netsOfDev(d)) tags.push(`<a href="#" class="tag nettag" data-gonet="${esc(n.id)}" style="--nc:${esc(n.color)}">${esc(netLabel(n))}</a>`);
  if(onPlan(d)&&d.fpos&&data.floors.length>1) tags.push(`<span class="tag kind">${esc(floorName(d.floor))}</span>`);
  const hr=hideReason(d); if(hr) tags.push(`<span class="tag" style="background:var(--chip);color:var(--muted)" title="${esc(hr)} – nur sichtbar, solange ausgewählt">ausgeblendet</span>`);
  if(tags.length) h+=`<div class="tags">${tags.join('')}</div>`;
  h+=issuesHTML(vlanIssues().filter(x=>x.id===d.id||(x.msg.includes(d.name)&&x.id&&x.id!==d.id)),false);
  h+=photosHTML(d,false);
  /* Hauptaktion */
  if(web) h+=`<a class="bigbtn" href="${esc(web)}" target="_blank" rel="noopener"><span>Weboberfläche öffnen</span><span class="arrow">↗</span></a><div class="urlhint mono">${esc(web.replace(/^https?:\/\//,''))}</div>`;
  const st=statusOf(d);
  const hv=vendorOf(d);
  if(hv&&!/zufällig/.test(hv)&&hv!==d.model) h+=`<div class="sub" style="margin-top:10px">Hersteller laut MAC: ${esc(hv)}</div>`;
  if(st) h+=`<div class="status ${st.on?'on':'off'}"><span class="dotc"></span>${st.on?`online${st.ping?'':' <span class="sub">(antwortet nicht auf Ping)</span>'}`:`offline · zuletzt gesehen ${agoTxt(st.last)}`}</div>`;
  h+=verlaufHTML(d,false);
  /* Daten */
  const rows=DEV_FIELDS.filter(([f])=>f!=='url'&&d[f]!==undefined&&d[f]!==''&&d[f]!==null&&!(f==='ports'&&!PORT_TYPES.includes(d.type))&&!(f==='firmware'&&srcFirmware(d)));
  if(rows.length) h+=`<div class="rows">`+rows.map(([f,label,kind])=>{
    let v=esc(d[f]);
    if(kind==='url'&&safeUrl(d[f])) v=`<a href="${esc(safeUrl(d[f]))}" target="_blank" rel="noopener">öffnen ↗</a>`;
    if(kind==='date') v=esc(new Date(d[f]).toLocaleDateString('de-DE'));
    if(f==='ip'||f==='mac'||f==='hostname') v+=copyBtn(d[f],f==='ip'?'IP':f==='mac'?'MAC':'Hostname');
    if(kind==='url'&&safeUrl(d[f])) v+=copyBtn(d[f],'Adresse');
    if((f==='ip'||f==='mac')&&(d.extra||[]).length) label+=` (${esc(ifName(d,ifacesOf(d)[0]))})`;
    return `<div class="row"><span>${label}</span><span class="${kind==='mono'?'mono':''}">${v}</span></div>`;}).join('')+`</div>`;
  if(H&&(d.hports||[]).length){const ps=hostPorts(H).filter(p=>d.hports.includes(p.id)); if(ps.length) h+=`<div class="rows" style="margin-top:0"><div class="row"><span>Am Server angeschlossen an</span><span>${ps.map(p=>esc(portLabel(p))).join(', ')}</span></div></div>`;}
  if((d.extra||[]).length) h+=`<h3 class="sec"><span>Netzwerkanschlüsse · ${ifacesOf(d).length}</span></h3>`+ifacesOf(d).map(i=>{const s=ifStatus(i);
    return `<div class="conn" style="cursor:default"><span class="sdotc${s&&s.on?' on':''}" title="${s?(s.on?'online':'zuletzt '+esc(agoTxt(s.last))):'kein Scan'}"></span><span style="flex:1"><b>${esc(ifName(d,i)||'Anschluss')}</b></span><span class="sub mono">${esc(i.ip||'—')}</span>${copyBtn(i.ip,'IP')}</div>`+(()=>{const on=cs.filter(c=>linkIf(c.l,d)===i.id); return on.length?`<div class="sub" style="margin:-4px 0 2px 16px;font-size:12px">→ ${on.map(c=>esc(c.other.name)+' ('+esc(KINDS[c.l.kind]||c.l.kind)+')').join(', ')}</div>`:'';})()+(i.mac?`<div class="sub mono" style="margin:-4px 0 6px 16px;font-size:11px">${esc(i.mac)}${vendorOfI(i)?' · '+esc(vendorOfI(i)):''}</div>`:'');}).join('');
  h+=infoHTML(d);
  /* Gäste */
  if(gs.length) h+=`<h3 class="sec"><span>Darauf laufen · ${gs.length}</span><button class="link" data-act="toggleCollapse">${d.collapsed?'ausklappen':'einklappen'}</button></h3>`+
    gs.map(g=>`<div class="conn" data-sel-dev="${esc(g.id)}"><span style="flex:1">${esc(g.name)}</span><span class="sub mono">${esc(g.ip||'')}</span></div>`).join('');
  /* Verbindungen */
  h+=`<h3 class="sec"><span>Verbindungen · ${cs.length}</span></h3>`+(cs.length?cs.map(c=>`<div class="conn" data-sel-link="${esc(c.l.id)}"><span class="sw ${esc(c.l.kind)}"></span><span style="flex:1">${esc(c.other.name)}${isAlt(c.l)?' <span class="sub">(wechselnd)</span>':''}${hideReason(c.other)?' <span class="sub">(ausgeblendet)</span>':''}${(d.extra||[]).length?` <span class="sub">über ${esc(linkIfName(c.l,d))}</span>`:''}${c.l.checked?'':' <span style="color:var(--warn)">(ungeprüft)</span>'}</span><span class="sub">${c.myPort?'Port '+esc(c.myPort):''}${c.myPort&&c.otherPort?' → ':''}${c.otherPort?esc(c.otherPort):''}</span></div>`).join(''):'<p class="sub">Keine.</p>');
  if(d.notes) h+=`<h3 class="sec"><span>Notizen</span></h3><div class="notes">${esc(d.notes)}</div>`;
  /* Ausfall */
  const ns=neustartWeg(d);
  h+=`<div class="btns">${d.ip&&can('werkzeuge')?`<button class="ghost" data-wzpruef="${esc(d.ip)}">Ping und mehr</button>`:''}${ns?`<button class="ghost" data-act="devNeustart">Neu starten</button>`:''}<button class="ghost" data-act="hideDev">${d[HK()]?'Wieder einblenden':(view==='plan'?'Im Grundriss ausblenden':'In der Topologie ausblenden')}</button><button class="ghost" data-act="fail">${fail===d.id?'Ausfall-Simulation beenden':'Was fällt aus, wenn das weg ist?'}</button></div>`;
  if(fail===d.id){const a=[...affectedBy(d.id)].filter(x=>x!==d.id).map(dev).filter(Boolean);
    h+=`<div class="warnbox">${a.length?`Ohne <b>${esc(d.name)}</b> sind <b>${a.length}</b> Geräte nicht mehr erreichbar: ${a.map(x=>esc(x.name)).join(', ')}`:`Wenn <b>${esc(d.name)}</b> ausfällt, sind keine anderen Geräte betroffen.`}</div>`;}
  return h;
}
let moreOpen=false;
function typePickerHTML(d){
  if(typeForm){const f=typeForm;
    return `<div class="typepick"><div class="field"><label>Name des Typs</label><input data-tf="n" value="${esc(f.n)}" placeholder="z. B. Fernseher"></div>
      <div class="field"><label>Symbol</label><div class="icogrid">${Object.keys(ICONS).map(k=>`<button data-tfi="${k}" class="${f.i===k?'on':''}" aria-label="${k}">${icoHtml({i:k,c:f.c},20)}</button>`).join('')}</div></div>
      <div class="field"><label>Farbe / Gruppe</label><div class="chips">${Object.entries(CATS).map(([k,n])=>`<button data-tfc="${k}" class="${f.c===k?'on':''}">${icoHtml({i:f.i,c:k},14)} ${n}</button>`).join('')}</div></div>
      <div class="btns"><button class="primary" data-act="typeSave">${f.id?'Speichern':'Anlegen'}</button><button data-act="typeCancel">Abbrechen</button>${f.id?'<button class="danger" data-act="typeDelete">Löschen</button>':''}</div></div>`;}
  const list=Object.entries(allTypes()).sort((a,b)=>a[1].n.localeCompare(b[1].n,'de'));
  return `<div class="typepick"><input data-typesearch placeholder="Typ suchen …" autocomplete="off">
    <div class="typegrid">${list.map(([k,t])=>`<div class="topt${d.type===k?' on':''}" data-name="${esc(t.n.toLowerCase())}"><button data-settype="${esc(k)}" title="${esc(t.n)}">${icoHtml(t)}<span>${esc(t.n)}</span></button>${t.custom?`<button class="tedit" data-edittype="${esc(k)}" title="Bearbeiten" aria-label="Typ bearbeiten">✎</button>`:''}</div>`).join('')}</div>
    <div class="btns"><button data-act="newType">＋ Eigener Typ</button></div></div>`;
}
/* Platzhalter für IP-Felder aus dem Hauptnetz, z. B. „192.168.1.x“ */
function ipPh(){const c=cidr((data.nets&&data.nets[0]||{}).subnet); return c?numIp(c.base).split('.').slice(0,3).join('.')+'.x':'z. B. 192.168.1.20';}
/* geöffnete/geschlossene Abschnitte der Seitenleiste merken (sonst klappt alles beim Neuzeichnen zurück) */
const OPENSTATE={};
side.addEventListener('toggle',e=>{const k=e.target&&e.target.dataset&&e.target.dataset.okey; if(k) OPENSTATE[k]=e.target.open;},true);
/* Bearbeiten im selben Aufbau wie die Ansicht: dieselben Abschnitte an derselben Stelle, Werte direkt änderbar,
   leere Angaben stehen grau zum Nachtragen da. Auswahlfelder (läuft auf, Standort, Netz, VLAN) stecken in den Schildchen oben. */
function devEditHTML(d){
  const gs=guestsOf(d.id), cs=connsOf(d.id), Hh=d.host&&dev(d.host), web=safeUrl(d.url)&&/^https?:/i.test(d.url)?d.url:'';
  const ex=(d.extra||[]).length, I=ifacesOf(d), i0=I[0];
  const TA=(attr,v,ph,label,mono)=>`<textarea rows="1" ${attr} class="iv${mono?' mono':''}${v===''?' empty':''}" placeholder="${esc(ph||'— eintragen')}" aria-label="${esc(label)}" spellcheck="false">${esc(v)}</textarea>`;
  const IV=(f,label,kind,ph)=>{ const v=d[f]??'';
    if(kind==='date') return `<input type="${v===''?'text':'date'}" data-date data-f="${f}" class="iv${v===''?' empty':''}" value="${esc(v)}" placeholder="${esc(ph||'— eintragen')}" aria-label="${esc(label)}">`;
    if(kind==='number') return `<input type="number" data-f="${f}" class="iv${v===''?' empty':''}" value="${esc(v)}" placeholder="${esc(ph||'— eintragen')}" aria-label="${esc(label)}">`;
    return TA(`data-f="${f}"`,String(v),ph,label,kind==='mono'); };
  const R=(label,inner)=>`<div class="row erow"><span>${label}</span><span>${inner}</span></div>`;
  const TS=(cls,style,label,attr,opts,title)=>`<span class="${cls==='subsel'?'subsel':'tag '+cls} tagsel"${style?` style="${style}"`:''} title="${esc(title)} ändern">${label}<select ${attr} aria-label="${esc(title)}">${opts}</select></span>`;
  /* Kopf */
  const tags=[], subs=[]; /* gesetzte Zuordnungen als Schildchen (wie in der Ansicht), leere klein im Untertitel – so verschiebt sich nichts */
  if(d.host||GUEST_TYPES.includes(d.type)){ const hosts=data.devices.filter(x=>x.id!==d.id&&canHost(x));
    (Hh?tags:subs).push(TS(Hh?'':'subsel','',Hh?`läuft auf ${esc(Hh.name)}`:'läuft auf …','data-act="setHost"',`<option value="">— eigenes Gerät —</option>${hosts.map(x=>`<option value="${esc(x.id)}"${d.host===x.id?' selected':''}>${esc(x.name)}</option>`).join('')}`,'Läuft auf (Server)')); }
  if(!d.host) (siteOf(d)==='home'?subs:tags).push(TS(siteOf(d)==='home'?'subsel':'site','',esc(siteName(siteOf(d))),'data-act="setSite"',`<option value="home">${esc(siteName('home'))}</option>${data.sites.map(x=>`<option value="${esc(x.id)}"${siteOf(d)===x.id?' selected':''}>${esc(x.name)}</option>`).join('')}<option value="__new">＋ Neuer Standort …</option>`,'Standort'));
  else if(siteOf(d)!=='home') tags.push(`<span class="tag site">${esc(siteName(siteOf(d)))}</span>`);
  if(Hh&&vlanNets().length) (d.vtag?tags:subs).push(TS(d.vtag?'nettag':'subsel',d.vtag?`--nc:${esc(vlanColor(d.vtag))}`:'',d.vtag?`VLAN-Tag ${esc(d.vtag)}`:'VLAN-Tag …','data-vtag',`<option value="">— kein Tag —</option>${vlanNets().map(n=>`<option value="${esc(vlanOf(n))}"${String(d.vtag||'')===vlanOf(n)?' selected':''}>${esc(vlanOf(n))} · ${esc(n.name)}</option>`).join('')}${d.vtag&&!netOfVlan(d.vtag)?`<option value="${esc(d.vtag)}" selected>${esc(d.vtag)}</option>`:''}`,'VLAN-Tag der Netzwerkkarte'));
  else if(d.vtag) tags.push(`<span class="tag nettag" style="--nc:${esc(vlanColor(d.vtag))}">VLAN-Tag ${esc(d.vtag)}</span>`);
  const netOpts=(cur,i)=>{const auto=i.ip?netOfIp(i.ip):null; return `<option value="">automatisch${auto?' ('+esc(netLabel(auto))+')':' (keins)'}</option>${data.nets.map(n=>`<option value="${esc(n.id)}"${cur===n.id?' selected':''}>${esc(netLabel(n))}</option>`).join('')}`;};
  if(data.nets.length>1){ if(!ex){ const n=netsOfDev(d)[0]; (n?tags:subs).push(TS(n?'nettag':'subsel',n?`--nc:${esc(n.color)}`:'',n?esc(netLabel(n)):'Netz …','data-ifnet="main"',netOpts(d.ifnet,i0),'Netz')); }
    else for(const n of netsOfDev(d)) tags.push(`<a href="#" class="tag nettag" data-gonet="${esc(n.id)}" style="--nc:${esc(n.color)}">${esc(netLabel(n))}</a>`); }
  if(onPlan(d)&&d.fpos&&data.floors.length>1) tags.push(TS('kind','',esc(floorName(d.floor)),'data-act="setFloor"',data.floors.map(f=>`<option value="${esc(f.id)}"${d.floor===f.id?' selected':''}>${esc(f.name)}</option>`).join(''),'Etage'));
  const hr=hideReason(d); if(hr) tags.push(`<span class="tag" style="background:var(--chip);color:var(--muted)" title="${esc(hr)}">ausgeblendet</span>`);
  if(!(d.photos||[]).length) subs.push(`<button class="subsel subbtn" data-act="addPhoto" title="Bild hinzufügen">＋ Bild</button>`);
  let h=`<div class="phead"><div style="min-width:0;flex:1"><textarea rows="1" data-f="name" class="iv ivh" placeholder="Name des Geräts" aria-label="Name" spellcheck="false">${esc(d.name)}</textarea>
    <div class="sub esub"><button class="ivtype${typeOpen?' open':''}" data-act="typePick" title="Typ ändern">${esc(typeOf(d).n)}</button>${subs.map(x=>'<span class="esitem"><span class="esep">·</span>'+x+'</span>').join('')}</div></div>
    <button class="xbtn" data-act="close" aria-label="Schließen">×</button></div>`;
  if(typeOpen) h+=`<div class="typepopwrap">${typePickerHTML(d)}</div>`; /* schwebt über dem Inhalt, schiebt nichts weg */
  if(tags.length) h+=`<div class="tags">${tags.join('')}</div>`;
  h+=issuesHTML(vlanIssues().filter(x=>x.id===d.id||(x.msg.includes(d.name)&&x.id&&x.id!==d.id)),false);
  h+=photosHTML(d,true);
  if(web) h+=`<a class="bigbtn" href="${esc(web)}" target="_blank" rel="noopener"><span>Weboberfläche öffnen</span><span class="arrow">↗</span></a><div class="urlhint">${TA('data-f="url" wrap="off"',d.url,'https://…','Weboberfläche (URL)',true)}</div>`;
  const st=statusOf(d), hv=vendorOf(d);
  if(hv&&!/zufällig/.test(hv)&&hv!==d.model) h+=`<div class="sub" style="margin-top:10px">Hersteller laut MAC: ${esc(hv)}</div>`;
  if(st) h+=`<div class="status ${st.on?'on':'off'}"><span class="dotc"></span>${st.on?`online${st.ping?'':' <span class="sub">(antwortet nicht auf Ping)</span>'}`:`offline · zuletzt gesehen ${agoTxt(st.last)}`}</div>`;
  h+=verlaufHTML(d,true);
  /* Angaben – Reihenfolge wie in der Ansicht, leere grau */
  let rows='';
  for(const [f,label,kind] of DEV_FIELDS){
    if(f==='ports'&&!PORT_TYPES.includes(d.type)) continue;
    if(f==='url'&&web) continue; /* steht schon unter dem Knopf „Weboberfläche öffnen“ */
    let lab=label; if((f==='ip'||f==='mac')&&ex) lab+=` (${esc(ifName(d,i0))})`;
    if(f==='firmware'){const sf=srcFirmware(d); if(sf){rows+=R(lab,`<span title="Kommt automatisch aus der Datenquelle und ist immer aktuell">${esc(sf.fw)} <span class="sub">· ${esc(sf.q)}</span></span>`); continue;}}
    const cp=(f==='ip'||f==='mac'||f==='hostname')&&d[f]?copyBtn(d[f],f==='ip'?'IP':f==='mac'?'MAC':'Hostname'):(kind==='url'&&d[f]?copyBtn(d[f],'Adresse'):'');
    rows+=R(lab,IV(f,label,kind,'')+cp);
  }
  if(Hh&&hostPorts(Hh).length) rows+=R('Am Server angeschlossen an',`<span class="gpl">${hostPorts(Hh).map(p=>`<label class="check"><input type="checkbox" data-gport="${esc(p.id)}"${(d.hports||[]).includes(p.id)?' checked':''}> ${esc(portLabel(p))}</label>`).join('')}</span>`);
  h+=`<div class="rows erows">${rows}</div>`;
  /* Netzwerkanschlüsse – wie in der Ansicht, Name/IP/MAC direkt änderbar */
  if(ex){ h+=`<h3 class="sec"><span>Netzwerkanschlüsse · ${I.length}</span><button class="link" data-act="addIface">＋ Anschluss</button></h3>`;
    h+=I.map((i,n)=>{ const s=ifStatus(i), k=n-1, main=n===0;
      const nm=main?TA('data-f="ifname"',d.ifname||'','Name','Name des Anschlusses'):TA(`data-xf="${k}:name"`,i.name||'','Name','Name des Anschlusses');
      const ip=main?`<span class="sub mono">${esc(i.ip||'—')}</span>${copyBtn(i.ip,'IP')}`:TA(`data-xf="${k}:ip"`,i.ip||'',ipPh(),'IP-Adresse',true);
      const mac=main?(i.mac?`<span class="mono">${esc(i.mac)}</span>`:''):TA(`data-xf="${k}:mac"`,i.mac||'','MAC-Adresse','MAC-Adresse',true);
      const on=cs.filter(c=>linkIf(c.l,d)===i.id);
      return `<div class="conn eif" style="cursor:default"><span class="sdotc${s&&s.on?' on':''}"></span><span class="eifn">${nm}</span><span class="eifip">${ip}</span>${main?'':`<button class="xbtn eifdel" data-xdel="${k}" title="Anschluss entfernen" aria-label="Anschluss entfernen">×</button>`}</div>`+
        (on.length?`<div class="sub" style="margin:-4px 0 2px 16px;font-size:12px">→ ${on.map(c=>esc(c.other.name)+' ('+esc(KINDS[c.l.kind]||c.l.kind)+')').join(', ')}</div>`:'')+
        `<div class="sub eifmac">${mac}${vendorOfI(i)?' · '+esc(vendorOfI(i)):''}${data.nets.length>1?`<select class="iv eifnet" data-ifnet="${main?'main':k}" aria-label="Netz">${netOpts(main?d.ifnet:i.net,i)}</select>`:''}</div>`; }).join(''); }
  else h+=`<div class="btns" style="margin:8px 0 0"><button class="link" data-act="addIface">＋ weiterer Netzwerkanschluss (z. B. WLAN)</button></div>`;
  h+=infoHTML(d);
  /* Gäste */
  if(gs.length) h+=`<h3 class="sec"><span>Darauf laufen · ${gs.length}</span><button class="link" data-act="toggleCollapse">${d.collapsed?'ausklappen':'einklappen'}</button></h3>`+
    gs.map(g=>`<div class="conn" data-sel-dev="${esc(g.id)}"><span style="flex:1">${esc(g.name)}</span><span class="sub mono">${esc(g.ip||'')}</span></div>`).join('');
  /* Physische Ports eines Servers */
  if(gs.length||canHost(d)||hostPorts(d).length){ const hl=data.links.filter(l=>l.kind!=='vpn'&&(l.from===d.id||l.to===d.id));
    const so=OPENSTATE['srv:'+d.id]??(hostPorts(d).length>0);
    h+=`<details class="more" data-okey="srv:${esc(d.id)}"${so?' open':''}><summary>Server &amp; VMs <span class="sub">${hostPorts(d).length} Port${hostPorts(d).length===1?'':'s'}${gs.length?` · ${gs.length} VM${gs.length===1?'':'s'}/Container`:''}</span></summary><div class="esec">`+
      `<div class="btns" style="margin:0 0 8px"><button data-act="addHostPort" title="Netzwerkkarte des Servers, z. B. Port 1 (WAN), Port 2 (LAN). VMs wählen dann, an welchem Port bzw. welcher Bridge sie hängen.">＋ Physischer Port</button> <span class="sub" title="Netzwerkkarten des Servers, z. B. Port 1 (WAN), Port 2 (LAN). VMs wählen dann, an welchem Port bzw. welcher Bridge sie hängen.">ⓘ</span></div>`+
      hostPorts(d).map((p,k)=>`<div class="ifbox"><div class="ifhead"><input data-hp="${k}:name" value="${esc(p.name||'')}" placeholder="z. B. Port 1" aria-label="Name des Ports"><button class="xbtn" data-hpdel="${k}" aria-label="Port entfernen" title="Port entfernen">×</button></div>
        <label class="check" style="margin:0 0 6px"><input type="checkbox" data-hpva="${k}"${p.vaware?' checked':''}> Bridge ist VLAN-aware</label>
        <div class="grid2"><div class="field"><label>Bridge</label><input class="mono" data-hp="${k}:bridge" value="${esc(p.bridge||'')}" placeholder="vmbr0"></div>
        <div class="field"><label>Kabel zu</label><select data-hplink="${k}"><option value="">— nichts —</option>${hl.map(l=>{const o=dev(l.from===d.id?l.to:l.from); const on=(hpOf(l,d)||{}).p===p; return `<option value="${esc(l.id)}"${on?' selected':''}>${esc(o?.name||'?')}</option>`;}).join('')}</select></div></div>
        ${portGuests(d,p).length?`<div class="sub" style="font-size:12px;margin:-4px 0 6px">VMs: ${portGuests(d,p).map(g=>esc(g.name)).join(', ')}</div>`:''}</div>`).join('')+`</div></details>`;
  }
  /* Verbindungen */
  h+=`<h3 class="sec"><span>Verbindungen · ${cs.length}</span><button class="link" data-act="linkFrom">＋ neue Verbindung</button></h3>`;
  if(linkFrom===d.id){const linked=new Set(cs.map(c=>c.other.id)), cand=data.devices.filter(x=>x.id!==d.id&&!linked.has(x.id)).sort((a,b)=>a.name.localeCompare(b.name,'de'));
    h+=`<div class="typepick"><div class="grid2"><div class="field"><label>Verbinden mit</label><select data-nl="to"><option value="">— Gerät wählen —</option>${cand.map(x=>`<option value="${esc(x.id)}">${esc(x.name)}${x.ip?' · '+esc(x.ip):''}</option>`).join('')}</select></div>
      <div class="field"><label>Art</label><select data-nl="kind">${Object.entries(KINDS).map(([k,n])=>`<option value="${k}">${n}</option>`).join('')}</select></div></div>
      <p class="sub" style="margin:0 0 8px">${view==='topo'||view==='plan'?'Oder einfach das Zielgerät im Plan anklicken.':'Oder in der Liste auf das Zielgerät klicken.'}</p>
      <div class="btns"><button class="primary" data-act="nlCreate">Verbindung anlegen</button><button data-act="nlCancel">Abbrechen</button></div></div>`;}
  h+=(cs.length?cs.map(c=>`<div class="conn" data-sel-link="${esc(c.l.id)}"><span class="sw ${esc(c.l.kind)}"></span><span style="flex:1">${esc(c.other.name)}${c.l.checked?'':' <span style="color:var(--warn)">(ungeprüft)</span>'}</span>${ex?ifPick(c.l,d)+'<span class="sub" style="margin-left:8px">›</span>':`<span class="sub">${c.myPort?'Port '+esc(c.myPort):''}${c.myPort&&c.otherPort?' → ':''}${c.otherPort?esc(c.otherPort):''}</span>`}</div>`).join(''):(linkFrom===d.id?'':'<p class="sub">Keine.</p>'));
  h+=`<h3 class="sec"><span>Notizen</span></h3><textarea data-f="notes" class="iv ivnotes${d.notes?'':' empty'}" placeholder="— Notizen eintragen" aria-label="Notizen">${esc(d.notes??'')}</textarea>`;
  if(view==='plan'&&onPlan(d)) h+=`<div class="btns">${d.fpos?`<button data-act="unplace">Vom Grundriss nehmen</button>`:`<button data-place="${esc(d.id)}">Auf Grundriss setzen</button>`}</div>`;
  h+=`<div class="btns"><button class="ghost" data-act="hideDev">${d[HK()]?'Wieder einblenden':(view==='plan'?'Im Grundriss ausblenden':'In der Topologie ausblenden')}</button><button class="ghost danger" data-act="delDev">Gerät löschen</button></div>`;
  return h;
}
/* Textfelder wachsen mit dem Inhalt (lange Werte brechen um wie in der Ansicht) */
function ivGrow(el){ el.style.height='auto'; el.style.height=el.scrollHeight+'px'; }
new MutationObserver(()=>side.querySelectorAll('textarea.iv').forEach(ivGrow)).observe(side,{childList:true});
side.addEventListener('input',e=>{ if(e.target.matches('textarea.iv')) ivGrow(e.target); });
side.addEventListener('keydown',e=>{ if(e.key==='Enter'&&e.target.matches('textarea.iv:not(.ivnotes)')){ e.preventDefault(); e.target.blur(); } });
function linkViewHTML(l){
  const a=dev(l.from),b=dev(l.to);
  let h=`<div class="phead"><div style="min-width:0"><h2>Verbindung</h2><div class="sub">${esc(a?.name)} ↔ ${esc(b?.name)}</div></div><button class="xbtn" data-act="close" aria-label="Schließen">×</button></div>`;
  h+=`<div class="tags"><span class="tag kind"><span class="sw ${esc(l.kind)}"></span>${esc(KINDS[l.kind]||l.kind)}</span>${l.checked?'':'<span class="tag warn">ungeprüft</span>'}</div>`;
  const ifLab=(d,id)=>{if(!d||!(d.extra||[]).length) return ''; const i=ifacesOf(d).find(x=>x.id===(id||'main')); return i?(ifName(d,i)||'Anschluss')+(i.ip?' · '+i.ip:''):'';};
  const rows=[[`Anschluss bei ${a?.name}`,a?ifLab(a,linkIf(l,a)):''],[`Anschluss bei ${b?.name}`,b?ifLab(b,linkIf(l,b)):''],['Tunnel',l.kind==='vpn'?(l.tunnel||''):''],[`Port bei ${a?.name}`,l.portA],[`Port bei ${b?.name}`,l.portB],[`Port am Server`,(()=>{const r=(a&&hpOf(l,a))||(b&&hpOf(l,b)); return r?r.H.name+': '+portLabel(r.p):(l.hpA||l.hpB||'');})()],['Kabel / SSID',l.cable]].filter(r=>r[1]);
  if(rows.length) h+=`<div class="rows">`+rows.map(r=>`<div class="row"><span>${esc(r[0])}</span><span>${esc(r[1])}</span></div>`).join('')+`</div>`;
  if(l.notes) h+=`<h3 class="sec"><span>Notizen</span></h3><div class="notes">${esc(l.notes)}</div>`;
  h+=`<h3 class="sec"><span>Geräte</span></h3>`+[a,b].filter(Boolean).map(d=>`<div class="conn" data-sel-dev="${esc(d.id)}"><span style="flex:1">${esc(d.name)}</span><span class="sub mono">${esc(d.ip||'')}</span></div>`).join('');
  return h;
}
/* Verbindung bearbeiten im selben Aufbau wie die Ansicht: Art im Schildchen, Angaben direkt in den Zeilen, leere grau */
function linkEditHTML(l){
  const a=dev(l.from),b=dev(l.to);
  const TA=(f,label,ph)=>{const v=String(l[f]??''); return `<textarea rows="1" data-f="${f}" class="iv${v===''?' empty':''}" placeholder="${esc(ph||'— eintragen')}" aria-label="${esc(label)}" spellcheck="false">${esc(v)}</textarea>`;};
  const R=(label,inner)=>`<div class="row erow"><span>${esc(label)}</span><span>${inner}</span></div>`;
  let h=`<div class="phead"><div style="min-width:0"><h2>Verbindung</h2><div class="sub">${esc(a?.name)} ↔ ${esc(b?.name)}</div></div><button class="xbtn" data-act="close" aria-label="Schließen">×</button></div>`;
  h+=`<div class="tags"><span class="tag kind tagsel" title="Art ändern"><span class="sw ${esc(l.kind)}"></span>${esc(KINDS[l.kind]||l.kind)}<select data-f="kind" aria-label="Art der Verbindung">${Object.entries(KINDS).map(([k,n])=>`<option value="${k}"${l.kind===k?' selected':''}>${n}</option>`).join('')}</select></span>${l.checked?'':'<button class="tag warn tagbtn" data-act="toggleChecked" title="Als geprüft markieren – stimmt so">ungeprüft</button>'}</div>`;
  let rows='';
  /* Auswahl, die aussieht wie der Text in der Ansicht: der Text steht da, die (unsichtbare) Auswahl liegt darüber */
  const OS=(text,sel)=>`<span class="osel"><span class="${text?'':'oselph'}">${text?esc(text):'— eintragen'}</span>${sel}</span>`;
  const ifTxt=(d,id)=>{const i=ifacesOf(d).find(x=>x.id===(id||'main')); return i?(ifName(d,i)||'Anschluss')+(i.ip?' · '+i.ip:''):'';};
  const ifSel=d=>(d&&(d.extra||[]).length)?R(`Anschluss bei ${d.name}`,OS(ifTxt(d,linkIf(l,d)),`<select data-f="${d===a?'ifA':'ifB'}" aria-label="Anschluss bei ${esc(d.name)}">${ifacesOf(d).map(i=>`<option value="${esc(i.id)}"${linkIf(l,d)===i.id?' selected':''}>${esc(ifName(d,i)||'Anschluss')}${i.ip?' · '+esc(i.ip):''}</option>`).join('')}</select>`)):'';
  rows+=ifSel(a)+ifSel(b);
  if(l.kind==='vpn') rows+=R('Tunnel',TA('tunnel','Tunnel','z. B. WireGuard'));
  rows+=R(`Port bei ${a?.name}`,TA('portA',`Port bei ${a?.name}`))+R(`Port bei ${b?.name}`,TA('portB',`Port bei ${b?.name}`));
  for(const [g,f,o] of [[a,'hpA',b],[b,'hpB',a]]){ if(!g) continue; const H=hostPorts(g).length?g:hostOf(g); if(!H||o&&(o.id===H.id||o.host===H.id)) continue;
    if(hostPorts(H).length){ const cur=(hpOf(l,g)||{}).p;
      const auto=g!==H&&(g.hports||[]).length;
      rows+=R('Port am Server',OS(cur&&(l[f]||auto)?H.name+': '+portLabel(cur):'',`<select data-f="${f}" aria-label="Port am Server"><option value="">${auto?'automatisch (wie VM)':'— keiner —'}</option>${hostPorts(H).map(p=>`<option value="${esc(p.id)}"${cur===p&&l[f]?' selected':''}>${esc(portLabel(p))}</option>`).join('')}</select>`)); }
    else if(g!==H) rows+=R('Port am Server',TA(f,'Port am Server','z. B. eth0, vmbr0')); }
  rows+=R('Kabel / SSID',TA('cable','Kabel / SSID',l.kind==='wlan'?'z. B. Heim, 5 GHz':''));
  if(l.kind==='wlan') rows+=R('Wechselnde Verbindung',`<label class="check" style="margin:0"><input type="checkbox" data-act="altToggle"${isAlt(l)?' checked':''}> nur zeigen, wenn ausgewählt</label>`);
  rows+=R('Geprüft',`<label class="check" style="margin:0"><input type="checkbox" data-f="checked"${l.checked?' checked':''}> stimmt so</label>`);
  if(view==='topo') rows+=R('Linienweg',l.bend&&l.bend.m?`von Hand gelegt <button class="link" data-act="wegZurueck" title="Weg wieder automatisch suchen lassen">Zurücksetzen</button>`:'<span class="sub">automatisch – Griffe an der Linie ziehen zum Ändern</span>');
  h+=`<div class="rows erows">${rows}</div>`;
  h+=`<h3 class="sec"><span>Notizen</span></h3><textarea data-f="notes" class="iv ivnotes${l.notes?'':' empty'}" placeholder="— Notizen eintragen" aria-label="Notizen">${esc(l.notes??'')}</textarea>`;
  h+=`<h3 class="sec"><span>Geräte</span></h3>`+[a,b].filter(Boolean).map(d=>`<div class="conn" data-sel-dev="${esc(d.id)}"><span style="flex:1">${esc(d.name)}</span><span class="sub mono">${esc(d.ip||'')}</span></div>`).join('');
  if(view==='topo'&&l.kind!=='vpn') h+=`<details class="more"><summary>Darstellung <span class="sub">Linienform, Verlauf</span></summary><div class="esec">
    <div class="field"><label>Linienform</label><select data-act="lineStyle"><option value="">Standard – unten raus, um die Ecke</option><option value="trunk"${l.bend&&l.bend.t==='trunk'?' selected':''}>Baum-Stil – seitliche Leitung</option></select></div>
    <p class="sub" style="margin:0 0 8px">Verlauf ändern: den runden Anfasser auf der Linie ziehen.</p>
    <div class="btns">${l.bend&&typeof l.bend.v==='number'?'<button data-act="resetBend">Verlauf zurücksetzen</button>':''}<button data-act="swap">Richtung tauschen</button></div></div></details>`;
  if(view==='plan'&&l.kind!=='wlan'&&l.kind!=='vpn') h+=`<div class="esec"><h3 class="sec" style="margin-top:0"><span>Kabelverlauf im Grundriss</span></h3>
    <p class="sub" style="margin:0 0 8px">So legen, wie das Kabel wirklich verläuft: das <b>＋</b> auf einem Abschnitt ziehen fügt einen Knick ein, Knickpunkte lassen sich verschieben und rasten an Nachbarpunkten und anderen Kabeln ein. Doppelklick auf einen Punkt entfernt ihn.</p>
    ${(l.fpts||[]).length?`<div class="btns"><button data-act="resetFpts">Gerade Linie (${l.fpts.length} Knick${l.fpts.length>1?'e':''} entfernen)</button></div>`:''}</div>`;
  if(view==='plan'&&l.kind==='wlan') h+=`<p class="sub" style="margin:8px 0">Im Grundriss wird WLAN als Funk-Symbol am Gerät gezeigt, das in Richtung ${esc(isAP(a)?a.name:b?.name)} zeigt.</p>`;
  h+=`<div class="btns"><button class="ghost danger" data-act="delLink">Verbindung löschen</button></div>`;
  return h;
}
side.addEventListener('input',e=>{
  const f=e.target.dataset.f; if(!f||!sel) return;
  const o=sel.t==='dev'?dev(sel.id):link(sel.id);
  if(e.target.type==='checkbox') o[f]=e.target.checked;
  else if(e.target.type==='number') o[f]=e.target.value===''?'':+e.target.value;
  else o[f]=e.target.value;
  setDirty(true); renderCanvas(); if(view!=='topo'&&view!=='plan') renderPage();
  if(['type','kind','checked','ifA','ifB','hpA','hpB'].includes(f)) renderSide();
  if(e.target.dataset.act==='floorOp'){}
});
side.addEventListener('change',async e=>{
  const f=e.target.dataset.f;
  if(e.target.dataset.act==='floorOp'){FP().opacity=+e.target.value;setDirty(true);renderCanvas();return;}
  if(e.target.dataset.act==='floorMove'){floorMove=e.target.checked; return;}
  if(e.target.dataset.act==='floorScale'){logEntry(`Grundriss ${FP().name}: Größe ${Math.round(FP().scale*100)} %`); fitView(); return;}
  if(e.target.matches('[data-mfloor]')&&e.target.value){const f=e.target.value, ids=[...msel];
    for(const id of ids){const d=dev(id); d.floor=f;} logEntry(`${ids.length} Geräte auf ${floorName(f)} verschoben`); setDirty(true);
    curFloor=f; renderFloorbar(); fitView(); renderCanvas(); renderSide(); toast(`${ids.length} Geräte nach „${floorName(f)}“ verschoben`); return;}
  if(e.target.dataset.lif){const l=link(e.target.dataset.lif), d=dev(sel.id), k=ifKey(l,d), v=e.target.value;
    l[k]=v; const o=dev(l.from===d.id?l.to:l.from);
    logEntry(`${d.name}: Verbindung zu ${o?.name} über ${linkIfName(l,d)}`); setDirty(true); renderCanvas(); renderSide(); return;}
  if(e.target.dataset.act==='altToggle'){const l=link(sel.id); l.alt=e.target.checked; logEntry(`Verbindung ${dev(l.from)?.name} ↔ ${dev(l.to)?.name}: ${l.alt?'wechselnd':'fest'}`); setDirty(true); renderCanvas(); return;}
  if(e.target.dataset.act==='setFloor'){const d=dev(sel.id); d.floor=e.target.value; curFloor=d.floor; logEntry(`${d.name}: Etage → ${floorName(d.floor)}`); setDirty(true); renderFloorbar(); fitView(); renderSide(); return;}
  if(e.target.dataset.act==='setSite'){const d=dev(sel.id); let v=e.target.value; if(v==='__new'){v=await addSite(); if(!v){renderSide();return;}}
    setSite(d,v); setDirty(true); renderCanvas(); renderSide(); return;}
  if(e.target.dataset.act==='setHost'){const d=dev(sel.id); assignHost(d,e.target.value||null); setDirty(true); renderCanvas(); renderSide(); return;}
  if(e.target.dataset.act==='lineStyle'){const l=link(sel.id); if(e.target.value==='trunk') l.bend={t:'trunk'}; else delete l.bend; logEntry(`Verbindung ${dev(l.from)?.name} ↔ ${dev(l.to)?.name}: Linienform geändert`); setDirty(true); renderCanvas(); renderSide(); return;}
  if(!f||!sel) return;
  if(sel.t==='dev'){const d=dev(sel.id);const label=f==='name'?'Name':f==='notes'?'Notizen':f==='type'?'Typ':(DEV_FIELDS.find(x=>x[0]===f)||[])[1];
    logEntry(`${d.name}: ${label} geändert${['notes'].includes(f)?'':' → '+(f==='type'?typeOf(d).n:String(d[f]??''))}`);}
  else{const l=link(sel.id);logEntry(`Verbindung ${dev(l.from)?.name} ↔ ${dev(l.to)?.name}: ${f} geändert`);}
});
side.addEventListener('input',e=>{
  if(e.target.matches('[data-typesearch]')){const q=e.target.value.trim().toLowerCase(); side.querySelectorAll('.topt').forEach(o=>o.style.display=o.dataset.name.includes(q)?'':'none');}
  if(e.target.matches('[data-tf=n]')&&typeForm) typeForm.n=e.target.value;
});
side.addEventListener('input',e=>{const hp=e.target.dataset.hp; if(!hp||!sel) return; const [k,f]=hp.split(':'), d=dev(sel.id); d.hostports[+k][f]=e.target.value; setDirty(true); renderCanvas();});
side.addEventListener('change',e=>{const t=e.target, d=sel&&sel.t==='dev'&&dev(sel.id); if(!d) return;
  if(t.dataset.hplink!==undefined){ const p=d.hostports[+t.dataset.hplink];
    for(const l of data.links){ const k=l.from===d.id?'hpA':l.to===d.id?'hpB':null; if(k&&l[k]===p.id) l[k]=''; }
    const l=link(t.value); if(l) l[l.from===d.id?'hpA':'hpB']=p.id;
    logEntry(`${d.name}: ${p.name||'Port'} → ${l?(dev(l.from===d.id?l.to:l.from)||{}).name:'nichts'}`); setDirty(true); fixRoutes(); renderCanvas(); renderSide(); }
  if(t.dataset.gport){ const id=t.dataset.gport; d.hports=(d.hports||[]).filter(x=>x!==id); if(t.checked) d.hports.push(id); if(!d.hports.length) delete d.hports;
    logEntry(`${d.name}: Ports am Server geändert`); setDirty(true); fixRoutes(); renderCanvas(); renderSide(); }
  if(t.dataset.hp) logEntry(`${d.name}: Port geändert`);
  if(t.dataset.ifnet!==undefined){ const k=t.dataset.ifnet, v=t.value, x=k==='main'?null:d.extra[+k];
    if(x){ if(v) x.net=v; else delete x.net; } else { if(v) d.ifnet=v; else delete d.ifnet; }
    logEntry(`${d.name}: Netz ${v?netById(v).name:'automatisch'}`); setDirty(true); renderSide(); if(view!=='topo'&&view!=='plan') renderPage(); }
  if('vtag' in t.dataset){ if(t.value) d.vtag=t.value; else delete d.vtag; logEntry(`${d.name}: VLAN-Tag ${t.value||'keiner'}`); setDirty(true); renderSide(); }
  if(t.dataset.hpva!==undefined){ const p=d.hostports[+t.dataset.hpva]; if(t.checked) p.vaware=true; else delete p.vaware;
    logEntry(`${d.name}: ${p.bridge||p.name} VLAN-aware ${t.checked?'an':'aus'}`); setDirty(true); renderSide(); }
});
side.addEventListener('click',e=>{const g=e.target.closest('[data-gonet]'); if(!g) return; e.preventDefault(); ipNet=g.dataset.gonet; view='ips'; renderAll();});
side.addEventListener('input',e=>{const xf=e.target.dataset.xf; if(!xf||!sel) return; const [k,f]=xf.split(':'), d=dev(sel.id); d.extra[+k][f]=e.target.value; setDirty(true); renderCanvas(); if(view!=='topo'&&view!=='plan') renderPage();});
side.addEventListener('change',e=>{if(e.target.dataset.xf){const d=dev(sel.id); logEntry(`${d.name}: Anschluss geändert`);}});
side.addEventListener('keydown',e=>{if(e.target.matches('[data-typesearch]')&&e.key==='Enter'){const b=[...side.querySelectorAll('.topt')].find(o=>o.style.display!=='none'); b&&b.querySelector('[data-settype]').click();}});
side.addEventListener('toggle',e=>{if(e.target.matches&&e.target.matches('details[data-more]')) moreOpen=e.target.open;},true);
side.addEventListener('input',e=>{if(e.target.dataset.act==='floorOp'){FP().opacity=+e.target.value;renderCanvas();}
  if(e.target.dataset.act==='floorScale'){setFloorScale(FP(),+e.target.value); const v=$('#fscv'); if(v) v.textContent=Math.round(FP().scale*100)+' %'; renderCanvas();}});
/* Grundriss-Bild vergrößern/verkleinern – Geräte und Kabel-Knicke auf dieser Etage bleiben an derselben Stelle im Bild */
let floorMove=false;
function setFloorScale(F,s){
  const k=s/(F.scale||1); if(!isFinite(k)||Math.abs(k-1)<1e-6) return;
  const on=d=>floorMove&&d&&d.fpos&&d.floor===F.id;
  for(const d of data.devices) if(on(d)) d.fpos={x:Math.round(d.fpos.x*k),y:Math.round(d.fpos.y*k)};
  for(const l of data.links) if(l.fpts&&(on(dev(l.from))||on(dev(l.to)))) l.fpts=l.fpts.map(p=>({x:Math.round(p.x*k),y:Math.round(p.y*k)}));
  F.scale=s; setDirty(true);
}
side.addEventListener('click',async e=>{
  const t=e.target;
  const lb=t.closest('[data-lb]'); if(lb){openLb(lb.dataset.lb);return;}
  const cp=t.closest('[data-copy]'); if(cp){copyText(cp.dataset.copy,cp.dataset.copywhat||'Text');return;}
  if(t.closest('select')) return;
  const al=t.closest('[data-align]'); if(al){alignSel(al.dataset.align); return;}
  const mu=t.closest('[data-munsel]'); if(mu){msel.delete(mu.dataset.munsel); if(msel.size===1){const only=[...msel][0]; msel.clear(); select({t:'dev',id:only});} else {renderCanvas(); renderSide();} return;}
  const sl=t.closest('[data-sel-link]'); if(sl){select({t:'link',id:sl.dataset.selLink});return;}
  const sd=t.closest('[data-sel-dev]'); if(sd){select({t:'dev',id:sd.dataset.selDev});return;}
  const pl=t.closest('[data-place]'); if(pl){const d=dev(pl.dataset.place);
    if(!edit){select({t:'dev',id:d.id});return;}
    /* Platzieren ohne in die Geräte-Ansicht zu springen – so lassen sich mehrere nacheinander setzen; Plätze nicht übereinander */
    const c=viewCenter()||{x:0,y:0}, busy=p=>data.devices.some(o=>o!==d&&onFloor(o)&&o.fpos&&Math.hypot(o.fpos.x-p.x,o.fpos.y-p.y)<40);
    let pos={...c}; for(let k=1;busy(pos)&&k<60;k++){const r=60*Math.ceil(k/8), a=k*Math.PI/4; pos={x:Math.round(c.x+Math.cos(a)*r),y:Math.round(c.y+Math.sin(a)*r)};}
    d.fpos=pos; d.floor=curFloor; logEntry(`${d.name} auf ${floorName(curFloor)} gesetzt`); setDirty(true); renderFloorbar(); renderCanvas(); renderSide();
    toast(`„${d.name}“ gesetzt – an seinen Platz ziehen, anklicken zum Bearbeiten`); return;}
  const mp=t.closest('[data-mainphoto]'); if(mp){const d=dev(sel.id),k=+mp.dataset.mainphoto; d.photos.unshift(...d.photos.splice(k,1)); logEntry(`${d.name}: Hauptbild geändert`); setDirty(true); renderSide(); return;}
  const dp=t.closest('[data-delphoto]'); if(dp){const d=dev(sel.id);d.photos.splice(+dp.dataset.delphoto,1);logEntry(`${d.name}: Bild entfernt`);setDirty(true);renderSide();return;}
  const sr=t.closest('[data-site-ren]'); if(sr){const s=data.sites.find(x=>x.id===sr.dataset.siteRen); const n=(await uiPrompt('Neuer Name:',s.name)||'').trim(); if(n&&n!==s.name){logEntry(`Standort umbenannt: ${s.name} → ${n}`); s.name=n; setDirty(true); renderCanvas(); renderSide();} return;}
  const sd2=t.closest('[data-site-del]'); if(sd2){const s=data.sites.find(x=>x.id===sd2.dataset.siteDel); if(!await uiConfirm(`Standort „${s.name}“ löschen? Die Geräte darin gehören dann wieder zu „${siteName("home")}“.`)) return;
    for(const d of data.devices) if(d.site===s.id) delete d.site; data.sites=data.sites.filter(x=>x!==s); logEntry(`Standort gelöscht: ${s.name}`); setDirty(true); renderCanvas(); renderSide(); return;}
  const gt=t.closest('[data-goto]'); if(gt){e.preventDefault(); view=gt.dataset.goto; renderAll(); return;}
  const hpd=t.closest('[data-hpdel]'); if(hpd){const d=dev(sel.id), k=+hpd.dataset.hpdel, p=d.hostports[k]; if(!await uiConfirm(`Port „${p.name||'ohne Namen'}“ entfernen?`)) return;
    d.hostports.splice(k,1); if(!d.hostports.length) delete d.hostports;
    for(const l of data.links) for(const f of ['hpA','hpB']) if(l[f]===p.id) l[f]='';
    for(const g of guestsOf(d.id)) if(g.hports){g.hports=g.hports.filter(x=>x!==p.id); if(!g.hports.length) delete g.hports;}
    logEntry(`${d.name}: ${p.name||'Port'} entfernt`); setDirty(true); fixRoutes(); renderCanvas(); renderSide(); return;}
  const xd=t.closest('[data-xdel]'); if(xd){const d=dev(sel.id), k=+xd.dataset.xdel, x=d.extra[k]; if(!await uiConfirm(`Anschluss „${x.name||x.ip||'ohne Namen'}“ entfernen?`)) return;
    d.extra.splice(k,1); for(const l of data.links){if(l.from===d.id&&l.ifA===x.id) delete l.ifA; if(l.to===d.id&&l.ifB===x.id) delete l.ifB;} logEntry(`${d.name}: Anschluss ${x.name||x.ip} entfernt`); setDirty(true); renderCanvas(); renderSide(); return;}
  const stp=t.closest('[data-settype]'); if(stp){const d=dev(sel.id); if(d.type!==stp.dataset.settype){d.type=stp.dataset.settype; logEntry(`${d.name}: Typ → ${typeOf(d).n}`); setDirty(true); renderCanvas();} typeOpen=false; renderSide(); return;}
  const etp=t.closest('[data-edittype]'); if(etp){const c=data.customTypes.find(x=>x.id===etp.dataset.edittype); typeForm={...c}; renderSide(); return;}
  const tfi=t.closest('[data-tfi]'); if(tfi){typeForm.i=tfi.dataset.tfi; renderSide(); return;}
  const tfc=t.closest('[data-tfc]'); if(tfc){typeForm.c=tfc.dataset.tfc; renderSide(); return;}
  const act=t.closest('[data-act]')?.dataset.act; if(!act) return;
  if(act==='toggleChecked'){const l=link(sel.id); l.checked=!l.checked; logEntry(`Verbindung ${dev(l.from)?.name} ↔ ${dev(l.to)?.name}: ${l.checked?'geprüft':'ungeprüft'}`); setDirty(true); renderCanvas(); renderSide(); if(view!=='topo'&&view!=='plan') renderPage(); return;}
  if(act==='typePick'){typeOpen=!typeOpen; typeForm=null; renderSide(); if(typeOpen) setTimeout(()=>side.querySelector('[data-typesearch]')?.focus(),20); return;}
  if(act==='newType'){typeForm={n:'',i:'dot',c:'end'}; renderSide(); setTimeout(()=>side.querySelector('[data-tf=n]')?.focus(),20); return;}
  if(act==='typeCancel'){typeForm=null; renderSide(); return;}
  if(act==='typeSave'){const f=typeForm; f.n=(f.n||'').trim(); if(!f.n){toast('Bitte einen Namen eingeben',true); return;}
    data.customTypes??=[];
    if(f.id){Object.assign(data.customTypes.find(x=>x.id===f.id),f); logEntry(`Typ geändert: ${f.n}`);}
    else{f.id=uid('c_'); data.customTypes.push(f); logEntry(`Eigener Typ angelegt: ${f.n}`); const d=dev(sel.id); d.type=f.id;}
    typeForm=null; typeOpen=false; setDirty(true); renderCanvas(); renderSide(); return;}
  if(act==='typeDelete'){const f=typeForm, used=data.devices.filter(x=>x.type===f.id);
    if(!await uiConfirm(`Typ „${f.n}“ löschen?${used.length?` ${used.length} Gerät(e) bekommen dann „Sonstiges“.`:''}`)) return;
    for(const x of used) x.type='other'; data.customTypes=data.customTypes.filter(x=>x.id!==f.id); logEntry(`Typ gelöscht: ${f.n}`); typeForm=null; setDirty(true); renderCanvas(); renderSide(); return;}
  if(act==='close') select(null);
  if(act==='wegZurueck'&&sel&&sel.t==='link'){ const l=link(sel.id); if(l){ delete l.bend; fixRoutes(new Set([l.id]),true); logEntry('Linienweg zurückgesetzt'); setDirty(true); renderCanvas(); renderSide(); } }
  if(act==='addDev') addDevice();
  if(act==='addIface'){const d=dev(sel.id); d.extra??=[]; if(!d.extra.length&&!d.ifname) d.ifname='LAN'; d.extra.push({id:uid('i'),name:d.extra.length?'':'WLAN',ip:'',mac:''}); logEntry(`${d.name}: weiterer Anschluss`); setDirty(true); renderSide(); return;}
  if(act==='addSite'){if(await addSite()){renderCanvas();renderSide();}}
  if(act==='toggleCollapse') toggleCollapse(sel.id);
  if(act==='autoLayout'&&await uiConfirm('Alle Geräte in der Topologie komplett neu anordnen? Deine eigene Anordnung geht dabei verloren – „Aufräumen“ behält sie. (Grundriss bleibt unverändert)')){autoLayout();logEntry('Topologie automatisch angeordnet');setDirty(true);fitView();toast(layoutLeft?`Angeordnet – ${layoutLeft} Linie${layoutLeft>1?'n laufen':' läuft'} noch durch ein Gerät, bitte von Hand verschieben`:'Angeordnet, alle Linien frei – zum Übernehmen speichern');}
  if(act==='mclear'){clearMsel(); return;}
  if(act==='addHostPort'){const d=dev(sel.id); d.hostports=d.hostports||[]; d.hostports.push({id:uid('p'),name:'Port '+(d.hostports.length+1),bridge:''}); logEntry(`${d.name}: Port hinzugefügt`); setDirty(true); renderCanvas(); renderSide(); return;}
  if(act==='tidy'){const left=tidyTopo(new Set(),true); logEntry('Topologie aufgeräumt'); setDirty(true); renderCanvas();
    const hand=data.links.filter(l=>l.bend&&l.bend.m).length, hTxt=hand?` · ${hand} von Hand gelegte Linie${hand>1?'n':''} nicht verändert (Linie antippen → „Zurücksetzen“)`:'';
    toast((left?`Aufgeräumt – ${left} Linie${left>1?'n laufen':' läuft'} noch durch ein Gerät, bitte von Hand verschieben`:'Aufgeräumt – Anordnung behalten, alle Linien frei')+hTxt); return;}
  if(act==='delDev') deleteDevice(sel.id);
  if(act==='resetFpts'){const l=link(sel.id); delete l.fpts; setDirty(true); renderCanvas(); renderSide();}
  if(act==='hideDev') setHidden(dev(sel.id),!dev(sel.id)[HK()]);
  if(act==='devNeustart'){ devNeustart(dev(sel.id)); return; }
  if(act==='delLink') deleteLink(sel.id);
  if(act==='linkFrom'){setLinkFrom(linkFrom===sel.id?null:sel.id); renderSide(); if(linkFrom){const s=side.querySelector('[data-nl=to]'); s&&s.scrollIntoView({block:'center',behavior:'smooth'});} return;}
  if(act==='nlCancel'){setLinkFrom(null); renderSide(); return;}
  if(act==='nlCreate'){const to=side.querySelector('[data-nl=to]').value, kind=side.querySelector('[data-nl=kind]').value;
    if(!to){toast('Bitte ein Gerät auswählen',true); return;}
    const from=sel.id; setLinkFrom(null); createLink(from,to,kind); renderPage(); return;}
  if(act==='unplace'){const d=dev(sel.id); d.fpos=null; delete d.floor; setDirty(true); renderFloorbar(); select(sel);}
  if(act==='resetBend'){const l=link(sel.id); if(l.bend.t==='trunk') l.bend={t:'trunk'}; else delete l.bend;setDirty(true);renderSide();renderCanvas();}
  if(act==='swap'){const l=link(sel.id);[l.from,l.to]=[l.to,l.from];[l.portA,l.portB]=[l.portB,l.portA];setDirty(true);renderSide();renderCanvas();}
  if(act==='fail'){fail=fail===sel.id?null:sel.id;renderCanvas();renderSide();}
  if(act==='addPhoto'){const f=await pickFile('image/*');if(!f)return;toast('Bild wird verarbeitet …');
    try{const {blob}=await resizeImage(f,1400);const d=dev(sel.id);d.photos.push(await storeImage(blob));logEntry(`${d.name}: Bild hinzugefügt`);setDirty(true);renderSide();toast('Bild hinzugefügt');}
    catch{toast('Bild konnte nicht gelesen werden',true);}}
  if(act==='floor'){const f=await pickFile('image/*,.svg');if(!f)return;toast('Grundriss wird verarbeitet …');
    try{const {blob,w,h}=isSvgFile(f)?await svgToPng(f,3000):await resizeImage(f,2400);const F=FP(); const ns=F.image&&F.w?Math.round((F.w*(F.scale||1)/w)*100)/100:Math.min(1,Math.round(1400/Math.max(w,h)*100)/100);
      Object.assign(F,{image:await storeImage(blob),w,h,scale:ns}); F.opacity??=1;
      logEntry(`Grundriss für ${F.name} hochgeladen`);setDirty(true);fitView();renderSide();toast('Grundriss hinterlegt');}
    catch{toast('Bild konnte nicht gelesen werden',true);}}
  if(act==='floorRen'){const F=FP(); const n=(await uiPrompt('Neuer Name der Etage:',F.name)||'').trim(); if(n&&n!==F.name){logEntry(`Etage umbenannt: ${F.name} → ${n}`); F.name=n; setDirty(true); renderFloorbar(); renderSide();}}
  if(act==='floorRemove'){const F=FP(); if(await uiConfirm(`Etage „${F.name}“ löschen? Die Geräte darauf sind danach „noch nicht platziert“.`)){
    for(const d of data.devices) if(d.floor===F.id){d.fpos=null; delete d.floor;}
    data.floors=data.floors.filter(x=>x!==F); curFloor=data.floors[0].id; logEntry(`Etage gelöscht: ${F.name}`); setDirty(true); renderFloorbar(); fitView(); renderSide();}}
  if(act==='floorDel'&&await uiConfirm('Grundriss-Bild dieser Etage entfernen? (Positionen bleiben erhalten)')){FP().image='';logEntry(`Grundriss von ${FP().name} entfernt`);setDirty(true);renderCanvas();renderSide();}
});


side.addEventListener('focusin',e=>{ if(e.target.matches('input.iv[data-date]')&&e.target.type!=='date') e.target.type='date'; });
side.addEventListener('focusout',e=>{ if(e.target.matches('input.iv[data-date]')&&!e.target.value) e.target.type='text'; });
side.addEventListener('keydown',e=>{ if(e.key==='Enter'&&e.target.matches('input.iv')){ e.preventDefault(); e.target.blur(); } });
side.addEventListener('input',e=>{ if(e.target.matches('.iv')) e.target.classList.toggle('empty',e.target.value===''); });

/* Typ-Auswahl schließen: Klick daneben oder Esc */
document.addEventListener('pointerdown',e=>{ if(!typeOpen||typeForm) return; if(e.target.closest('.typepopwrap,[data-act="typePick"]')) return; typeOpen=false; renderSide(); },true);
document.addEventListener('keydown',e=>{ if(e.key==='Escape'&&typeOpen){ typeOpen=false; typeForm=null; renderSide(); } });
