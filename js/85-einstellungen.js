/* Netzplan – Einstellungen: Aufbau (Seiten, Reiter, Bausteine), Seiteninhalte, Protokolle */
"use strict";
/* ---------- Einstellungen: Aufbau (Gruppen im Menü, jede Seite gleich: Überschrift, eine Zeile Erklärung, Karten mit Zeilen „Was | Wert | Ändern“) ---------- */
const SICO={inst:'<path d="M4 7l8-4 8 4-8 4-8-4z"/><path d="M4 12l8 4 8-4M4 17l8 4 8-4"/>',user:'<circle cx="12" cy="8" r="3.5"/><path d="M5 20c1-3.5 3.8-5.5 7-5.5s6 2 7 5.5"/>',lock:'<rect x="5" y="10.5" width="14" height="9.5" rx="2"/><path d="M8 10.5V8a4 4 0 018 0v2.5"/>',
  adj:'<path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/>',pal:'<path d="M12 4a8 8 0 100 16c1.2 0 1.6-.9 1.2-1.8-.5-1 .2-2.2 1.3-2.2H17a3 3 0 003-3c0-5-3.6-9-8-9z"/><circle cx="8" cy="11" r="1"/><circle cx="12" cy="8" r="1"/><circle cx="16" cy="11" r="1"/>',
  plug:'<path d="M9 3v5M15 3v5M7 8h10v3a5 5 0 01-10 0V8zM12 16v5"/>',upd:'<path d="M20 12a8 8 0 11-2.3-5.6M20 4v4h-4"/>',users:'<circle cx="9" cy="8.5" r="3"/><path d="M3.5 19c.8-3 3-4.5 5.5-4.5s4.7 1.5 5.5 4.5"/><circle cx="17" cy="9" r="2.3"/><path d="M16 14.6c2.3.2 3.8 1.6 4.5 4.4"/>',
  globe:'<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.5 2.5 3.5 5.5 3.5 8.5s-1 6-3.5 8.5c-2.5-2.5-3.5-5.5-3.5-8.5s1-6 3.5-8.5z"/>',bell:'<path d="M6 16V11a6 6 0 0112 0v5l1.5 2h-15zM10 20a2 2 0 004 0"/>',
  radar:'<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><path d="M12 12l5-5"/>',db:'<ellipse cx="12" cy="6" rx="7" ry="2.5"/><path d="M5 6v12c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5V6M5 12c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5"/>',
  exp:'<path d="M14 3H7a2 2 0 00-2 2v14a2 2 0 002 2h10a2 2 0 002-2V8zM14 3v5h5M12 11v6M9 14l3 3 3-3"/>',pkg:'<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9"/>',
  hist:'<path d="M4 12a8 8 0 102.3-5.6M4 4v4h4M12 8v4l3 2"/>',login:'<path d="M14 4h4a2 2 0 012 2v12a2 2 0 01-2 2h-4M10 16l4-4-4-4M14 12H4"/>'};
const sIco=k=>`<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${SICO[k]||''}</svg>`;
/* Seiten der Einstellungen. Jede Seite besteht aus Teilen (den früheren Einzelseiten); ein Teil erscheint nur, wenn das
   Konto ihn sehen darf, eine Seite nur, wenn mindestens ein Teil übrig bleibt. */
function setTeile(){
  const qr=!!KONTO.qr;
  if(KONTO.admin&&!qr&&!srvBefehl) ladeSrvBefehl();
  return {konto:true, anmeldung:!qr, geraete:!qr, versand:can('admin')&&!qr, mailtexte:can('admin')&&!qr, ha:KONTO.admin&&!qr, wiederherstellen:can('backup'), neustart:KONTO.admin&&!qr&&!!(srvBefehl&&srvBefehl.ok&&srvBefehl.moeglich), https:KONTO.admin&&!qr&&!!(srvBefehl&&srvBefehl.ok&&srvBefehl.moeglich), general:can('einstellungen'), look:true, scan:true, unbekannt:true, sources:can('einstellungen'), updates:true,
    konten:can('admin')&&!qr, zugriff:can('einstellungen'), mail:can('admin')&&!qr, backup:can('backup'), export:true,
    version:(KONTO.admin||can('update'))&&!qr, install:true, log:true, login:can('admin')&&!qr, kontoprot:can('admin')&&!qr};
}
const SET_SEITEN=[['konto','Mein Konto','user',['konto','anmeldung','geraete'],'Dein Konto, Passwort, Passkeys, Code-App und angemeldete Geräte.'],
  ['netzplan','Netzplan','pal',['general','look'],'Name, Standort, Farbe und Logo.'],
  ['scan','Scan & Geräte','radar',['scan','unbekannt','sources','updates'],'Netzwerk-Scan, Datenquellen, unbekannte Geräte und Geräte-Updates.'],
  ['zugang','Konten & Zugriff','users',['konten','zugriff'],'Wer den Netzplan benutzen darf und von wo aus er erreichbar ist.'],
  ['mail','Benachrichtigungen','bell',['mail','versand','mailtexte','ha'],''],
  ['daten','Sicherung & Export','db',['backup','wiederherstellen','export'],'Sicherungen, Wiederherstellen, Export und Drucken.'],
  ['system','System','pkg',['version','https','neustart','install'],'Version, Updates, HTTPS, Neustart und Anleitungen.'],
  ['protokolle','Protokolle','hist',['log','login','kontoprot'],'']];
/* frühere Seitennamen (Links, ?einst=…) → neue Seite; der Teil wird nach dem Öffnen angesprungen */
const SET_ALT={daten:'daten',skript:'scan',verlauf:'protokolle',backup:'daten',export:'daten',anmeldung:'konto',general:'netzplan',look:'netzplan',
  sources:'scan',updates:'scan',unbekannt:'scan',geraete:'konto',versand:'mail',mailtexte:'mail',ha:'mail',wiederherstellen:'daten',neustart:'system',https:'system',konten:'zugang',zugriff:'zugang',version:'system',install:'system',log:'protokolle',login:'protokolle',kontoprot:'protokolle'};
let setTeilZiel=null; const setTeilWahl={};   // je Seite: welcher Reiter offen ist
const TEIL_NAMEN={konto:'Konto',anmeldung:'Anmeldung',geraete:'Geräte',mail:'Hinweise',versand:'Versand',mailtexte:'Texte',ha:'Home Assistant',wiederherstellen:'Wiederherstellen',neustart:'Neustart',https:'HTTPS',general:'Allgemein',look:'Darstellung',scan:'Scan',unbekannt:'Unbekannte Geräte',sources:'Datenquellen',
  updates:'Updates',konten:'Konten',zugriff:'Erreichbarkeit',backup:'Sicherung',export:'Export & Drucken',version:'Version & Update',install:'Anleitungen',log:'Änderungen am Plan',login:'Anmeldungen',kontoprot:'Konten & Zugänge'};
const teilVon=k=>{ const S=setGruppen()[0][1].find(x=>x[0]===k); if(!S) return null; const w=setTeilWahl[k]; return S[3].includes(w)?w:S[3][0]; };
function setGruppen(){ const T=setTeile();
  return [['',SET_SEITEN.map(([k,t,ic,teile])=>[k,t,ic,teile.filter(x=>T[x])]).filter(x=>x[3].length)]]; }
/* Ist dieser Teil gerade zu sehen? (für Nachladen: nur neu zeichnen, wenn er auf der offenen Seite steht) */
function setZeigt(teil){ return view==='settings'&&teilVon(setSec)===teil; }
/* Bausteine */
const sKopf=(t,s)=>`<button class="setzurueck" data-setliste>‹ Einstellungen</button><h2>${t}</h2>${s?`<p class="sub setintro">${s}</p>`:''}`;
const sZeile=(l,sub,wert,akt)=>`<div class="zrow"><div class="zl">${l}${sub?`<small>${sub}</small>`:''}</div><div class="zv">${wert??''}</div>${akt?`<div class="za">${akt}</div>`:''}</div>`;
const sKarte=(zeilen,titel,rechts)=>`<div class="setcard zk">${titel?`<div class="zkopf"><b>${titel}</b>${rechts||''}</div>`:''}${zeilen.filter(Boolean).join('')}</div>`;
const sKnopf=(attr,txt='Ändern',cls='link')=>`<button class="${cls}" ${attr}>${txt}</button>`;
const sMehr=(titel,inhalt,offen)=>`<details class="hilfe zmehr"${offen?' open':''}><summary>${titel}</summary><div class="zmehrin">${inhalt}</div></details>`;
const sTag=(ok,txt)=>`<span class="tag ${ok===true?'okt':ok===false?'warn':''}">${txt}</span>`;
/* Listenzeile: Titel (+ Kennzeichen), darunter eine graue Zeile mit Angaben, rechts eine leise Aktion */
const sEintrag=(titel,meta,rechts,ico)=>`<div class="eintrag">${ico?`<span class="eico">${ico}</span>`:''}<div class="et"><div class="ett">${titel}</div>${meta?`<small>${meta}</small>`:''}</div>${rechts?`<div class="er">${rechts}</div>`:''}</div>`;
const sListe=(titel,rechts,eintraege,leer)=>`<div class="setcard zk"><div class="zkopf"><b>${titel}</b>${rechts||''}</div>${eintraege.length?eintraege.join(''):`<p class="sub zleer">${leer||'Keine.'}</p>`}</div>`;
const sHilfe=(inhalt)=>sMehr('Hilfe zu dieser Seite',inhalt);
const dDatum=t=>t?new Date(t*1000).toLocaleDateString('de-DE',{day:'numeric',month:'numeric',year:'2-digit'}):'—';
const dZeit=t=>t?new Date(t*1000).toLocaleString('de-DE',{day:'numeric',month:'numeric',year:'2-digit',hour:'2-digit',minute:'2-digit'}):'—';
const istAnmeldung=t=>/angemeldet|^abgemeldet|^falsche|^neues Gerät|^Passkey abgelehnt|^Passwort per Notfall|^Bestätigung|^QR-Anmeldung (freigegeben|abgelehnt)|^erstes Konto|^eigenes Passwort/i.test(t||'');
/* „neues Gerät“ gehört zur Anmeldung davor/danach – als Kennzeichen zusammenfassen */
function protZusammen(L){ const out=[]; const neu=[];
  for(const x of L){ if(/^neues Gerät/i.test(x.text||'')){ neu.push(x); continue; } out.push({...x}); }
  for(const n of neu){ const a=out.find(y=>!y.neu&&Math.abs(y.zeit-n.zeit)<=15&&y.ip===n.ip&&(y.name===n.name||!n.name)&&/angemeldet/i.test(y.text)); if(a) a.neu=true; else out.push({...n}); }
  return out.sort((a,b)=>b.zeit-a.zeit); }
const protTitel=x=>`${x.ok?'':'<span class="tag warn">✗</span> '}${esc((x.text||'').charAt(0).toUpperCase()+(x.text||'').slice(1))}${x.neu?' <span class="tag">neues Gerät</span>':''}`;
let updSuche=null, autoUpd=null, autoUpdLaedt=false;
/* Frühere Versionen (Programm-Sicherungen auf dem Server) – nur Admins */
let altVers=null;
async function ladeAltVers(){ altVers=[]; try{ const j=await (await fetch('paket.php?zurueck')).json(); if(j.ok) altVers=j.versionen; }catch{} if(altVers.length&&setZeigt('version')) renderPage(); }
function altVersZeile(){ if(!KONTO.admin||KONTO.qr) return ''; if(!altVers){ ladeAltVers(); return ''; }
  return altVers.length?sZeile('Frühere Version','falls nach einem Update etwas nicht geht',`Version ${esc(altVers[0].version)}`,sKnopf('data-updzurueck','Zurückgehen')):''; }
page.addEventListener('click',async e=>{ if(!e.target.closest('[data-updzurueck]')||!altVers||!altVers.length) return;
  const v=await uiDialog({title:'Zu einer früheren Version zurückgehen',danger:true,ok:'Zurückgehen',
    html:`<label for="altv" style="display:block;margin:0 0 4px;font-size:13px;color:var(--muted)">Version</label><select id="altv" name="datei" style="width:auto">${altVers.map(x=>`<option value="${esc(x.datei)}">${esc(x.version)} – lief bis ${esc(dZeit(x.zeit))}</option>`).join('')}</select>
      <p class="sub" style="margin:10px 0 0">Plan, Konten und Einstellungen bleiben, wie sie sind. Version ${esc(KONTO.version||'?')} wird nicht automatisch wieder eingespielt, erst die nächste neuere. Von Hand geht sie jederzeit.</p>`});
  if(!v) return; toast('Frühere Version wird zurückgeholt …');
  let k; try{ const r=await fetch('paket.php?zurueck',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({datei:v.datei})}); k=await r.json().catch(()=>({ok:false,error:'Unerwartete Antwort ('+r.status+')'})); }catch{ toast('Server nicht erreichbar.',true); return; }
  if(!k.ok){ toast(k.error||'Zurückgehen fehlgeschlagen',true); return; }
  location.reload(); });
const testsWarnung=t=>t==='fehler'?'Die automatischen Tests sind bei dieser Version fehlgeschlagen. Besser auf die nächste warten.':t==='laeuft'?'Die automatischen Tests für diese Version laufen noch. In ein paar Minuten noch einmal suchen.':'';
async function ladeAutoUpd(){ if(autoUpdLaedt) return; autoUpdLaedt=true; try{ const r=await fetch('paket.php?auto',{credentials:'same-origin'}); const j=await r.json(); if(j.ok) autoUpd=j; }catch{} autoUpdLaedt=false; if(setZeigt('version')&&autoUpd) renderPage(); }
page.addEventListener('click',async e=>{ if(!e.target.closest('[data-updauto]')||!autoUpd) return; const c=autoUpd.cfg;
  const v=await uiDialog({title:'Automatisch aktualisieren',text:'Neue Versionen von github.com/mellingsammy/netzplan werden einmal am Tag zur gewählten Uhrzeit eingespielt – das Server-Skript (Netzwerk-Scan) erledigt das, auch wenn niemand den Netzplan offen hat. Das bisherige Programm wird vorher gesichert, deine Daten bleiben unberührt.',
    html:`<label style="display:block;margin:0 0 4px;font-size:13px;color:var(--muted)">Uhrzeit</label><select name="stunde" style="width:auto">${Array.from({length:24},(_,h)=>`<option value="${h}"${+c.stunde===h?' selected':''}>${String(h).padStart(2,'0')}:00 Uhr</option>`).join('')}</select>`,
    checks:[{k:'auto',l:'Updates automatisch installieren',checked:!!c.auto}],ok:'Speichern'});
  if(!v) return;
  try{ const r=await fetch('paket.php?auto',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({auto:!!v.auto,stunde:+v.stunde})}); const j=await r.json(); if(!j.ok) throw new Error(j.error||'Fehler'); autoUpd=j; toast(j.cfg.auto?'Automatische Updates an':'Automatische Updates aus'); }
  catch(err){ if(err.message) toast(err.message,true); } renderPage(); });
page.addEventListener('click',async e=>{
  if(e.target.closest('[data-updsuche]')){ updSuche={laeuft:true}; renderPage();
    try{ const r=await fetch('paket.php?update_suchen',{credentials:'same-origin'}); updSuche=await r.json(); }catch{ updSuche={ok:false,error:'Server nicht erreichbar'}; } renderPage(); return; }
  if(e.target.closest('[data-updgh]')&&updSuche&&updSuche.ok){ const n=updSuche.neu;
    const ok=await uiDialog({title:`Update auf Version ${n.version}`,html:`<p style="margin:0 0 8px">Installiert ist <b>${esc(updSuche.installiert)}</b>.</p>${testsWarnung(updSuche.tests)?`<div class="warnbox">${esc(testsWarnung(updSuche.tests))}</div>`:''}${n.aenderungen.length?`<p class="sub" style="margin:0 0 4px">Neu:</p><ul style="margin:0 0 10px;padding-left:20px">${n.aenderungen.map(a=>`<li>${esc(a)}</li>`).join('')}</ul>`:''}<p class="sub" style="margin:0">Plan, Konten und Einstellungen bleiben. Das bisherige Programm wird vorher gesichert.</p>`,ok:'Update starten'});
    if(!ok) return; toast('Update wird geladen und eingespielt …');
    let k; try{ const r=await fetch('paket.php?update_github',{method:'POST'}); k=await r.json().catch(()=>({ok:false,error:'Unerwartete Antwort ('+r.status+')'})); }catch{ toast('Server nicht erreichbar.',true); return; }
    if(!k.ok){ toast(k.error||'Update fehlgeschlagen',true); return; }
    try{ sessionStorage.setItem('np-update-ok',k.version); }catch{} location.reload(); return; }
});
let setListe=true;   // Handy: erst die Liste der Seiten, dann die Seite

function settingsHTML(){
  if(SET_ALT[setSec]&&!SET_SEITEN.some(x=>x[0]===setSec)){ setTeilWahl[SET_ALT[setSec]]=setSec; setSec=SET_ALT[setSec]; }
  const G=setGruppen(), alle=G.flatMap(g=>g[1]);
  if(!alle.some(x=>x[0]===setSec)){ setSec=alle[0][0]; }
  const n=(k)=>{
    if(k==='scan'&&scanGeladen&&(!scan||Date.now()/1000-scan.zeit>1800)) return ' <span class="sdot err" title="Scan läuft nicht"></span>';
    if(k==='scan'){ const u=geraeteInfo().filter(x=>x.update===true).length; if(u) return ` <span class="tag warn snum" title="Geräte mit Update">${u}</span>`; }
    if(k==='daten'&&can('backup')&&backupWarnung()) return ' <span class="sdot err" title="Sicherung: Achtung"></span>';
    return ''; };
  const nav=G.map(([gn,L])=>`${gn?`<div class="sgruppe">${esc(gn)}</div>`:''}${L.map(([k,t,ic])=>`<button data-setsec="${k}" class="${setSec===k?'on':''}">${sIco(ic)}<span>${esc(t)}</span>${n(k)}</button>`).join('')}`).join('');
  const suche=`<div class="setsuche"><input type="search" id="setSucheFeld" placeholder="Einstellungen durchsuchen …" aria-label="Einstellungen durchsuchen" autocomplete="off" value="${esc(setSucheText)}"></div>`;
  return `<div class="setwrap${setListe?' liste':''}"><nav class="setnav" aria-label="Einstellungen">${suche}<div class="setnavliste">${setSucheText.trim()?setSucheErgebnisse():nav}</div></nav><div class="setmain">${setSeite(setSec)}</div></div>`;
}
/* Eine Seite: Überschrift, Reiter für ihre Teile, darunter nur der gewählte Teil (ohne eigene Überschrift) */
const teilOhneKopf=html=>html.replace(/<button class="setzurueck" data-setliste>‹ Einstellungen<\/button>/,'').replace(/<h2>[\s\S]*?<\/h2>/,'');
function teilMarke(t){
  if(t==='scan'&&scanGeladen&&(!scan||Date.now()/1000-scan.zeit>1800)) return ' <span class="sdot err" title="Läuft nicht"></span>';
  if(t==='updates'){ const u=geraeteInfo().filter(x=>x.update===true).length; return u?` <span class="tag warn snum">${u}</span>`:''; }
  if(t==='unbekannt'&&scan){ const n=unknownHosts().filter(e=>!e.on).length; return n?` <span class="snum">${n}</span>`:''; }
  if(t==='sources'&&(data.meta.sources||[]).length) return ` <span class="snum">${data.meta.sources.length}</span>`;
  if(t==='backup'&&backupWarnung()) return ' <span class="sdot err" title="Achtung"></span>';
  if(t==='https'&&httpsInfo&&httpsInfo.cfg&&httpsInfo.cfg.an&&httpsInfo.status&&httpsInfo.status.ok===false&&!httpsInfo.status.laeuft) return ' <span class="sdot err" title="Achtung"></span>';
  return ''; }
function setSeite(k){
  const G=setGruppen()[0][1], S=G.find(x=>x[0]===k)||G[0]; if(!S) return '';
  const [sk,titel,,teile]=S;
  if(teile.length===1) return teilHTML(teile[0]);
  const w=teilVon(sk);
  const reiter=`<div class="settabs" role="tablist">${teile.map(t=>`<button role="tab" data-setteil="${t}" class="${t===w?'on':''}" aria-selected="${t===w}">${esc(TEIL_NAMEN[t]||t)}${teilMarke(t)}</button>`).join('')}</div>`;
  return sKopf(titel,'')+reiter+`<div class="setteil" data-teilwrap="${w}">${teilOhneKopf(teilHTML(w))}</div>`;
}
page.addEventListener('click',e=>{ const b=e.target.closest('[data-setteil]'); if(!b||b.closest('.settreffer')) return; setTeilWahl[setSec]=b.dataset.setteil; renderPage(); });
function teilHTML(k){
  if(k==='konto') return meinKontoHTML('konto');
  if(k==='anmeldung') return meinKontoHTML('anmeldung');
  if(k==='geraete') return meinKontoHTML('geraete');
  if(k==='ha') return haHTML();
  if(k==='versand'||k==='mailtexte') return mailHTML(k);
  if(k==='wiederherstellen') return sKopf('Wiederherstellen','')+restoreHTML(bkMB);
  if(k==='https') return httpsHTML();
  if(k==='neustart') return sKopf('Neustart','Nur auf einem Server, der allein für den Netzplan da ist.')+serverKarteHTML();
  if(k==='konten') return kontenHTML();
  if(k==='login') return loginHTML('anm');
  if(k==='kontoprot') return loginHTML('aend');
  if(k==='mail') return mailHTML();
  if(k==='zugriff') return zugriffSeiteHTML();
  if(k==='look') return sKopf('Darstellung','Hell oder dunkel gilt nur für dieses Gerät.')+lookHTML();
  if(k==='general')
    return sKopf('Allgemein','')+sKarte([
      sZeile('Titel','oben links, im Browser-Tab und in Mails',`<b>${esc(data.meta.title||'Netzplan')}</b>`,sKnopf('data-gx="title"')),
      sZeile('Hauptstandort','Name des Standorts im Plan',esc(data.meta.homeName||'Zuhause'),sKnopf('data-gx="home"'))]);
  if(k==='unbekannt'){ const fd=forgetDays();
    return sKopf('Unbekannte Geräte','Aus dem Scan, nicht im Plan eingetragen.')+sKarte([
      sZeile('Automatisch vergessen','nach so vielen Tagen offline',fd?`nach ${fd} Tagen`:'nie',can('einstellungen')?sKnopf('data-gx="forget"'):''),
      sZeile('Jetzt aufräumen','alle unbekannten Geräte entfernen, die gerade offline sind – übrig bleibt, was jetzt online ist',
        (()=>{const n=unknownHosts().filter(e=>!e.on).length; return n?`${n} offline`:'nichts aufzuräumen';})()+(data.meta.forgetBefore?` · zuletzt ${esc(agoTxt(+data.meta.forgetBefore))}`:''),
        can('einstellungen')?`<button data-gx="aufraeumen"${scan&&unknownHosts().some(e=>!e.on)?'':' disabled'}>Aufräumen</button>`:'')]); }
  if(k==='sources'){ const S=data.meta.sources||[];
    return sKopf('Datenquellen','')+
      sListe('Angebunden','<button class="link" data-srcadd="fritzbox">＋ Datenquelle</button>',S.map(srcCard),'Noch keine. Mit „＋ Datenquelle“ legst du eine FRITZ!Box, einen UniFi-Server oder ein SNMP-Gerät an.'); }
  if(k==='updates') return updatesHTML();
  if(k==='scan') return scanSeiteHTML();
  if(k==='backup') return backupHTML();
  if(k==='export'){ const imp=can('bearbeiten')&&can('einstellungen');
    return sKopf('Export & Drucken','')+sKarte([
      sZeile('Daten exportieren','Geräte, Verbindungen, Netze und Einstellungen als JSON-Datei – ohne Passwörter','',sKnopf('data-act3="export"','Exportieren','')),
      imp?sZeile('Daten importieren','eine solche Datei einspielen – ersetzt die aktuellen Daten (vorher wird gefragt)','',sKnopf('data-act3="import"','Importieren …','')):'',
      sZeile('Drucken / PDF','Topologie, Grundriss, Listen und Switch-Ports – Teile wählbar','',sKnopf('data-act3="print"','Drucken','')) ])+
      `<p class="sub" style="font-size:12.5px">Für einen kompletten Umzug mit Konten und Bildern nimm lieber „Sicherung herunterladen“ unter <a href="#" data-setsec="backup">Sicherung</a>.</p>`; }
  if(k==='install') return installHTML();
  if(k==='version') return sKopf('Version & Update','')+sKarte([
      sZeile('Installiert','',`<b>Version ${esc(KONTO.version||'?')}</b>`,''),rootTeilZeile(),
      sZeile('Neue Version',updSuche&&updSuche.ok&&updSuche.vergleich>0&&updSuche.neu.aenderungen.length?esc(updSuche.neu.aenderungen.slice(0,3).join(' · ')):'von github.com/mellingsammy/netzplan',
        !updSuche?'<span class="sub">noch nicht gesucht</span>':updSuche.laeuft?'<span class="sub">wird gesucht …</span>':!updSuche.ok?`<span class="warnt">${esc(updSuche.error)}</span>`:updSuche.vergleich>0?`${sTag(false,'Version '+esc(updSuche.neu.version)+' verfügbar')}${testsWarnung(updSuche.tests)?`<br><span class="warnt">${esc(testsWarnung(updSuche.tests))}</span>`:''}`:sTag(true,'aktuell'),
        updSuche&&updSuche.ok&&updSuche.vergleich>0?sKnopf('data-updgh','Jetzt aktualisieren','primary'):sKnopf('data-updsuche','Nach Updates suchen','')),
      autoUpd?sZeile('Automatisch aktualisieren',autoUpd.cfg.auto?'neue Versionen von GitHub werden nachts von selbst eingespielt':'aus – du spielst Updates selbst ein',
        autoUpd.cfg.auto?`${sTag(true,'an')} täglich ${String(autoUpd.cfg.stunde).padStart(2,'0')}:00 Uhr`:'aus',sKnopf('data-updauto')):(ladeAutoUpd(),sZeile('Automatisch aktualisieren','','<span class="sub">wird geladen …</span>','')),
      autoUpd&&autoUpd.status&&autoUpd.status.geprueft?sZeile('Zuletzt automatisch',autoUpd.status.meldung==='aktualisiert'?`von ${esc(autoUpd.status.von)} auf ${esc(autoUpd.status.nach)}`:'',
        autoUpd.status.meldung==='uebersprungen'?`Version ${esc(autoUpd.status.neueste)} übersprungen – wartet auf die nächste`:autoUpd.status.meldung==='tests'?`Version ${esc(autoUpd.status.neueste)} nicht eingespielt – Tests fehlgeschlagen`:autoUpd.status.meldung==='wartet'?`Version ${esc(autoUpd.status.neueste)} wartet auf die Tests`:autoUpd.status.meldung==='fehler'?`<span class="warnt">${esc(autoUpd.status.fehler||'Fehler')}</span>`:autoUpd.status.meldung==='aktualisiert'?`aktualisiert ${esc(agoTxt(autoUpd.status.zeit))}`:`geprüft ${esc(agoTxt(autoUpd.status.geprueft))} – aktuell`,''):'',
      altVersZeile(),
      /* eigene Installer-Datei einspielen = beliebigen Programmcode auf den Server bringen: nur Admins */
      KONTO.admin?sZeile('Update aus Datei','ohne Internet: die Installationshilfe oder eine Installer-Datei auswählen','',sKnopf('data-act3="update"','Datei wählen …','')):'',
      ''])+'';
  return sKopf('Änderungen','')+logHTML();
}
function updatesHTML(){
  const L=geraeteInfo().slice().sort((a,b)=>(b.update===true)-(a.update===true)||(a.art==='controller')-(b.art==='controller')||String(a.name).localeCompare(String(b.name),'de'));
  const planDev=x=>data.devices.find(d=>ifacesOf(d).some(i=>x.mac&&nmac(i.mac)===x.mac))||data.devices.find(d=>ifacesOf(d).some(i=>x.ip&&i.ip===x.ip));
  const n=L.filter(x=>x.update===true).length;
  return sKopf('Geräte & Updates',`Stand: ${scan?esc(agoTxt(scan.zeit)):'noch kein Scan'}`)+
    (!L.length?`<div class="setcard sub">Noch keine Angaben. Sie kommen von den <a href="#" data-setsec="sources">Datenquellen</a> (FRITZ!Box, UniFi, SNMP) beim nächsten Scan-Lauf.</div>`:
    `${n?`<div class="warnbox"><b>${n}</b> ${n>1?'Updates stehen':'Update steht'} bereit.</div>`:'<div class="okbox">✓ Alles auf dem neuesten Stand, soweit die Quellen es melden.</div>'}
    <div class="tblwrap"><table class="iptbl" data-sortkey="upd"><thead><tr><th>Gerät</th><th>Modell</th><th>Firmware</th><th>Update</th><th>Läuft seit</th><th>Quelle</th></tr></thead><tbody>${L.map(x=>{const pd=planDev(x);
      return `<tr${pd?` data-sel-dev2="${esc(pd.id)}" style="cursor:pointer" title="Im Netzplan: ${esc(pd.name)}"`:''}><td><b>${esc(pd?pd.name:x.name||'?')}</b>${pd&&x.name&&x.name!==pd.name?` <span class="sub">(${esc(x.name)})</span>`:''}${!pd?' <span class="sub" title="Nicht im Netzplan eingetragen">· nicht im Plan</span>':''}<div class="sub mono" style="font-size:11.5px">${esc(x.ip||'')}${x.mac?' · '+esc(x.mac):''}</div></td>
        <td>${esc(x.art==='controller'?x.modell||'Dienst':x.modell||'—')}</td><td class="mono">${esc(x.firmware||'—')}</td><td>${updTag(x)||'<span class="sub">unbekannt</span>'}</td><td data-sv="${x.laufzeit??''}">${esc(dauerTxt(x.laufzeit))||'—'}</td><td class="sub">${esc(srcName(x.quelle))}</td></tr>`;}).join('')}</tbody></table></div>`); }
function zugriffSeiteHTML(){
  const ids=Array.isArray(data.meta.editNets)?data.meta.editNets:[data.nets[0]&&data.nets[0].id];
  const erlaubt=data.nets.filter(nn=>ids.includes(nn.id));
  let h=sKopf('Erreichbarkeit','Aus dem Internet ist der Netzplan nie erreichbar.');
  if(KONTO.admin&&!KONTO.qr){
    if(!zugriffCfg){ ladeZugriff(); h+=sKarte([sZeile('Erreichbar aus','','<span class="sub">wird geladen …</span>','')],'Wer den Netzplan öffnen kann'); }
    else if(zugriffCfg.fehler) h+=`<div class="errbox">${esc(zugriffCfg.fehler)}</div>`;
    else h+=sKarte([sZeile('Erreichbar aus','alle anderen bekommen „Zugriff verweigert“',zugriffCfg.netze.map(x=>`<span class="tag mono">${esc(x)}</span>`).join(' '),sKnopf('data-zg="1"')),
      sZeile('Deine Adresse',zugriffCfg.ueber&&zugriffCfg.ueber!==zugriffCfg.ip?`über den Reverse Proxy ${esc(zugriffCfg.ueber)}`:'',`<span class="mono">${esc(zugriffCfg.ip)}</span>`,''),
      sZeile('Reverse Proxy','z. B. die NAS vor dem Netzplan: von dort gilt die mitgeschickte Adresse des Geräts – für Protokoll, Mails und die Sperre nach Fehlversuchen',
        `${(zugriffCfg.proxy||[]).map(x=>`<span class="tag mono">${esc(x)}</span>`).join(' ')||'<span class="sub">keiner</span>'}`,
        (zugriffCfg.proxy_vorschlag?sKnopf(`data-zgp="${esc(zugriffCfg.proxy_vorschlag)}"`,`${esc(zugriffCfg.proxy_vorschlag)} eintragen`)+' · ':'')+sKnopf('data-zgp=""')),
      sZeile('Gemeinsame Adressen','z. B. Firewall oder Reverse Proxy, hinter denen mehrere Geräte stecken – dort sperrt ein Vertipper nur das Konto, nicht die Adresse',
        `${(zugriffCfg.geteilt||[]).map(x=>`<span class="tag mono">${esc(x)}</span>`).join(' ')||'<span class="sub">keine</span>'}${zugriffCfg.geteilt_auto?' <span class="sub">(automatisch: Router der Netze)</span>':''}`,sKnopf('data-zgt="1"')),
      zugriffCfg.apache?'':sZeile('Achtung','','<span class="warnt">Der Webserver scheint die .htaccess nicht zu beachten (z. B. nginx) – dann wirkt „Erreichbar aus“ nicht.</span>','')],'Wer den Netzplan öffnen kann');
  }
  h+=sKarte([sZeile('Bearbeiten erlaubt aus','aus anderen Netzen kann man den Plan nur ansehen',erlaubt.map(nn=>`<span class="ndot" style="background:${esc(nn.color)}"></span>${esc(nn.name)}`).join(', ')||'—',sKnopf('data-zx="edit"'))],'Wer ändern darf');
  return h; }
function scanSeiteHTML(){
  if(!scanGeladen) return sKopf('Netzwerk-Scan','')+'<p class="sub">Wird geladen …</p>';
  const alt=scan?Date.now()/1000-scan.zeit:Infinity, laeuft=scan&&alt<=1800;
  const stat=!scan?`<div class="errbox"><b>Der Scan läuft noch nicht.</b> Ohne das Skript auf dem Server gibt es keinen Online-Status, keine Datenquellen und keine Sicherung. Der Plan selbst funktioniert trotzdem.</div>`
    :!laeuft?`<div class="errbox"><b>Seit ${esc(seitTxt(scan.zeit))} nicht mehr gelaufen.</b> Normal ist alle ${scanAbstand()} Minuten. Ist die Aufgabe noch aktiviert? Läuft der Server?</div>`:'';
  let h=sKopf('Netzwerk-Scan','')+stat;
  if(scan) h+=sKarte([sZeile('Status','',laeuft?sTag(true,'✓ läuft'):sTag(false,'läuft nicht'),scanKnopf()),
    sZeile('Wie oft',scan.abstand_einstellbar?'auf diesem Server einstellbar':'auf diesem Server fest (Cron)',`alle ${scanAbstand()} Minuten`,scan.abstand_einstellbar&&can('einstellungen')?sKnopf('data-scanabst'):''),
    sZeile('Letzter Lauf','',`${esc(agoTxt(scan.zeit))}${scan.dauer!=null?` <span class="sub">· dauerte ${scan.dauer} s</span>`:''}`,''),
    sZeile('Geräte online','',String(scan.online.length),''),
    scan.erkennung?sZeile('Erkennung',scan.erkennung.includes('arp-scan')?'findet auch Geräte, die keinen Ping beantworten':'arp-scan fehlt – im eigenen Container wird es automatisch nachinstalliert',esc(scan.erkennung.join(' · ')),''):'',
    sZeile('Gescannte Netze','welche, stellst du unter Netze ein',esc((scan.netze||[scan.subnetz+'.0/24']).join(', ')),`<a href="#" class="link" data-goview="nets">Netze</a>`),
    scan.python===false?sZeile('Python 3','','<span class="warnt">fehlt auf dem Server – ohne Python keine Datenquellen, keine Namen, keine Sicherung</span>',''):''] );
  if(can('einstellungen')) h+=sMehr(laeuft?'Anleitung zum Einrichten (läuft schon)':'So richtest du den Scan ein',skriptAnleitungHTML(),false);
  return h; }
function loginHTML(loginFilter='anm'){ const T=loginFilter==='aend'?'Konten & Zugänge':'Anmeldungen';
  if(!protokoll){ ladeProtokoll(); return sKopf(T)+'<p class="sub">Wird geladen …</p>'; }
  if(protokoll.fehler) return sKopf(T)+`<div class="errbox">${esc(protokoll.fehler)}</div>`;
  const alle=protZusammen(protokoll.eintraege), E=alle.filter(x=>loginFilter==='alle'||(loginFilter==='anm')===istAnmeldung(x.text)).slice(0,150);
  let h=sKopf(T,loginFilter==='aend'?'Wer an Konten, Passwörtern und Zugängen etwas geändert hat.':'');
  if(protokoll.gesperrt.length) h+=`<div class="warnbox zwarn"><span>Gesperrt nach zu vielen Fehlversuchen: ${protokoll.gesperrt.map(g=>esc(g.was.replace(/^ip:/,'IP ').replace(/^konto:/,'Konto '))+' bis '+esc(new Date(g.bis*1000).toLocaleTimeString('de-DE',{hour:'2-digit',minute:'2-digit'}))+' Uhr').join(', ')}</span><button data-kentsperren>Sperren aufheben</button></div>`;
  h+=sListe(loginFilter==='anm'?'Anmeldungen':loginFilter==='aend'?'Änderungen an Konten und Zugängen':'Alle Einträge',`<span class="sub" style="font-size:12.5px">${E.length}</span>`,
    E.map(x=>sEintrag(`${x.name?`${esc(x.name)} · `:''}${protTitel(x)}`,`${esc(x.geraet)} · <span class="mono">${esc(x.ip)}</span>${x.ueber?' · über die Firewall':''}`,`<span class="sub zzeit">${dZeit(x.zeit)}</span>`)),'Keine Einträge.');
  return h; }
/* Allgemein und Erreichbarkeit: Ändern über kleine Fenster */
page.addEventListener('click',async e=>{
  const g=e.target.closest('[data-gx]'); if(g){ const x=g.dataset.gx;
    if(x==='title'){ const v=await uiPrompt('Titel des Netzplans:',data.meta.title||'Netzplan',{title:'Titel'}); if(v===null) return; const t=v.trim()||'Netzplan';
      if(t!==data.meta.title){ logEntry(`Titel: ${data.meta.title} → ${t}`); data.meta.title=t; $('#title').textContent=t; document.title=t; await commitSettings('Titel geändert'); } renderPage(); renderSide(); return; }
    if(x==='home'){ const v=await uiPrompt('Name des Hauptstandorts:',data.meta.homeName||'',{title:'Hauptstandort'}); if(v===null) return; const t=v.trim();
      if(t!==(data.meta.homeName||'')){ logEntry(`Hauptstandort: ${data.meta.homeName||'Zuhause'} → ${t||'Zuhause'}`); if(t) data.meta.homeName=t; else delete data.meta.homeName; await commitSettings('Name des Hauptstandorts geändert'); renderCanvas(); } renderPage(); renderSide(); return; }
    if(x==='aufraeumen'){ if(!scan) return; const weg=unknownHosts().filter(e=>!e.on);
      if(!weg.length){ toast('Nichts aufzuräumen – alle unbekannten Geräte sind gerade online.'); return; }
      if(!await uiConfirm(`${weg.length} unbekannte${weg.length===1?'s Gerät':' Geräte'}, die gerade offline ${weg.length===1?'ist':'sind'}, aus der IP-Liste entfernen? Eingetragene Geräte im Plan bleiben unberührt. Kommt eines davon wieder online, taucht es neu auf.`,{title:'Unbekannte Geräte aufräumen',ok:'Aufräumen'})) return;
      data.meta.forgetBefore=Math.floor(scan.zeit); logEntry(`Aufgeräumt: ${weg.length} unbekannte Geräte (offline) entfernt`);
      await commitSettings(`${weg.length} Geräte aufgeräumt`); scanJetzt(); renderPage(); renderSide(); return; }
    if(x==='forget'){ const v=await uiDialog({title:'Unbekannte Geräte vergessen',fields:[{k:'tage',l:'Nach wie vielen Tagen offline?',value:String(forgetDays()),mono:true,hint:'0 = nie. Gilt nur für Geräte aus dem Scan, die nicht im Plan eingetragen sind – eingetragene Geräte werden nie automatisch entfernt.'}],ok:'Speichern',
        check:y=>/^\d{1,4}$/.test(y.tage.trim())?null:{tage:'Bitte eine Zahl zwischen 0 und 3650.'}});
      if(!v) return; const d=Math.max(0,Math.min(3650,parseInt(v.tage,10)||0)); if(d!==forgetDays()){ data.meta.forgetDays=d; logEntry(`Unbekannte Geräte vergessen nach: ${d?d+' Tagen':'nie'}`); await commitSettings('Einstellung geändert'); } renderPage(); renderSide(); return; }
  }
  if(e.target.closest('[data-zx="edit"]')){ const ids=Array.isArray(data.meta.editNets)?data.meta.editNets:[data.nets[0]&&data.nets[0].id];
    const v=await uiDialog({title:'Bearbeiten erlaubt aus',text:'Aus welchen Netzen darf gespeichert werden? Aus allen anderen kann man den Plan nur ansehen.',
      checks:data.nets.map(nn=>({k:'n_'+nn.id,l:`${nn.name}${nn.subnet?' ('+nn.subnet+')':''}`,checked:ids.includes(nn.id),disabled:!cidr(nn.subnet),hint:cidr(nn.subnet)?'':'kein Subnetz eingetragen'})),ok:'Speichern',
      check:y=>data.nets.some(nn=>y['n_'+nn.id])?null:{_checks:'Mindestens ein Netz muss erlaubt bleiben.'}});
    if(!v) return; const nxt=data.nets.filter(nn=>v['n_'+nn.id]).map(nn=>nn.id);
    data.meta.editNets=nxt; logEntry(`Bearbeiten erlaubt aus: ${nxt.map(x=>(netById(x)||{}).name).filter(Boolean).join(', ')}`); await commitSettings('Erlaubte Netze geändert'); renderPage(); return; }
  const zp=e.target.closest('[data-zgp]');
  if(zp&&zugriffCfg&&!zugriffCfg.fehler){ let liste;
    if(zp.dataset.zgp) liste=[...(zugriffCfg.proxy||[]),zp.dataset.zgp];
    else { const v=await uiDialog({title:'Reverse Proxy',text:'Läuft der Netzplan hinter einem Reverse Proxy (z. B. der NAS), sieht er sonst bei allen nur dessen Adresse. Trag hier die Adresse des Proxys ein – nur ihm glaubt der Netzplan die mitgeschickte Geräteadresse.',
        fields:[{k:'ips',l:'Adressen (eine pro Zeile, leer = keiner)',type:'textarea',value:(zugriffCfg.proxy||[]).join('\n'),mono:true}],ok:'Speichern',
        check:y=>{ const bad=y.ips.split(/[\s,;]+/).filter(Boolean).find(x=>!/^(\d{1,3}\.){3}\d{1,3}$|:/.test(x)); return bad?{ips:`„${bad}“ ist keine IP-Adresse.`}:null; }});
      if(!v) return; liste=v.ips.split(/[\s,;]+/).filter(Boolean); }
    try{ zugriffCfg=await kontoApi('zugriff_speichern',{proxy:liste}); toast('Gespeichert'); }catch(err){ if(err.message) toast(err.message,true); } renderPage(); return; }
  if(e.target.closest('[data-zgt]')&&zugriffCfg&&!zugriffCfg.fehler){
    const v=await uiDialog({title:'Gemeinsame Adressen',text:'Kommen Anmeldungen mehrerer Geräte über dieselbe Adresse (z. B. die Firewall, wenn der Name über das Internet aufgelöst wird), sperrt der Netzplan dort bei Fehlversuchen nur das Konto – sonst wären alle ausgesperrt.',
      fields:[{k:'ips',l:'Adressen (eine pro Zeile)',type:'textarea',value:(zugriffCfg.geteilt||[]).join('\n'),mono:true}],checks:[{k:'auto',l:'Automatisch: die Router der Netze aus dem Plan',checked:!!zugriffCfg.geteilt_auto}],ok:'Speichern',
      check:y=>{ if(y.auto) return null; const bad=y.ips.split(/[\s,;]+/).filter(Boolean).find(x=>!/^(\d{1,3}\.){3}\d{1,3}$|:/.test(x)); return bad?{ips:`„${bad}“ ist keine IP-Adresse.`}:null; }});
    if(!v) return;
    try{ zugriffCfg=await kontoApi('zugriff_speichern',{geteilt:v.auto?null:v.ips.split(/[\s,;]+/).filter(Boolean)}); toast('Gespeichert'); }catch(err){ if(err.message) toast(err.message,true); } renderPage(); return; }
  if(e.target.closest('[data-setliste]')){ setListe=true; renderPage(); page.scrollTop=0; return; }
});
page.addEventListener('click',e=>{
  const sec=e.target.closest('[data-setsec]'); if(sec){e.preventDefault(); setSec=sec.dataset.setsec; setListe=false; if(view!=='settings'){view='settings'; renderAll();} else { renderPage(); page.scrollTop=0; window.scrollTo(0,0); } return;}
  const ad=e.target.closest('[data-srcadd]'); if(ad){openSrcDialog(ad.dataset.srcadd,null); return;}
  if(e.target.closest('[data-srcon],label.switch')) return;
  const ed=e.target.closest('[data-srcedit]'); if(ed){const q=(data.meta.sources||[]).find(x=>x.id===ed.dataset.srcedit); if(q) openSrcDialog(q.type,q); return;}
});
/* Änderungen am Plan: das ganze Protokoll (ein Jahr) kommt aus der Datenbank, je 500; dazu, was hier noch nicht gespeichert ist */
let planLog=null, planLogLaedt=false;
async function ladePlanLog(mehr){ if(planLogLaedt) return; planLogLaedt=true;
  try{ const vor=mehr&&planLog&&planLog.log.length?planLog.log[0].t:''; const r=await fetch('daten.php?was=log'+(vor?'&vor='+encodeURIComponent(vor):''),BG); const j=await r.json();
    if(j.ok) planLog=mehr&&planLog?{...j,log:[...j.log,...planLog.log]}:j; }catch{}
  planLogLaedt=false; if(setZeigt('log')) renderPage(); }
function logHTML(){
  if(!planLog){ ladePlanLog(false); return '<p class="sub">Wird geladen …</p>'; }
  const seen=new Set(), L=[];
  for(const l of [...planLog.log,...data.log]){ const k=l.t+'|'+l.msg; if(!seen.has(k)){ seen.add(k); L.push(l); } }
  L.sort((a,b)=>String(a.t).localeCompare(String(b.t)));
  if(!L.length) return '<p class="sub">Noch keine Änderungen protokolliert. Jede Änderung im Bearbeiten-Modus landet hier.</p>';
  return `<div class="setcard zk logkarte">`+
    L.reverse().map(l=>`<div class="logitem"><time>${fmtTime(l.t)}</time>${esc(l.msg)}${l.user?` <span class="sub">· ${esc(l.user)}</span>`:''}</div>`).join('')+`</div>`+
    (planLog.mehr?`<div class="btns"><button data-logmehr>Ältere anzeigen</button></div>`:'');
}
page.addEventListener('click',e=>{ if(e.target.closest('[data-logmehr]')) ladePlanLog(true); });
page.addEventListener('click',async e=>{
  const cpy=e.target.closest('[data-copy]'); if(cpy){copyText(cpy.dataset.copy,cpy.dataset.copywhat||'Text'); return;}
  if(textSelected()) return; /* gerade Text markiert (z. B. zum Kopieren) → nicht auswählen */
  if(e.detail>1) return;   /* Doppelklick markiert ein Wort */
  const r=e.target.closest('tr[data-dev]'); if(r&&!e.target.closest('a,button,select,input')){ if(linkFrom&&linkFrom!==r.dataset.dev){const f=linkFrom; setLinkFrom(null); createLink(f,r.dataset.dev); renderPage(); return;} select({t:'dev',id:r.dataset.dev});return;}
  const s=e.target.closest('[data-sel-dev2]'); if(s){e.preventDefault();select({t:'dev',id:s.dataset.selDev2});return;}
  const ipf=e.target.closest('[data-ipf]'); if(ipf){ipFilter=ipf.dataset.ipf; renderPage(); return;}
  if(e.target.closest('[data-act2=addDev]')) addDevice();
  const ipn=e.target.closest('[data-ipnet]'); if(ipn){ipNet=ipn.dataset.ipnet; renderPage(); return;}
  const gv=e.target.closest('[data-goview]'); if(gv){view=gv.dataset.goview; renderAll(); return;}
  if(e.target.closest('[data-act2=dhcp]')){const N=netById(ipNet)||data.nets[0];
    const v=await uiPrompt(`DHCP-Bereich in „${N.name}“: letzte Stelle der IP (z. B. 100-199) oder ganze Adressen (z. B. 192.168.20.100-192.168.20.199).\nLeer lassen, wenn es keinen gibt:`,N.dhcp||'');
    if(v===null) return; const s=v.trim(); if(s&&!netDhcp({subnet:N.subnet,dhcp:s})){toast('Bitte im Format „100-199“ oder „192.168.20.100-192.168.20.199“ eingeben',true); return;}
    N.dhcp=s; syncMeta(); logEntry(`${N.name}: DHCP-Bereich ${s||'keiner'}`); setDirty(true); renderPage(); renderSide(); return;}
  /* Seite „Netze“ */
  const ns=e.target.closest('[data-netshow]'); if(ns){netFilter=ns.dataset.netshow; view='topo'; renderAll(); return;}
  const nr=e.target.closest('tr[data-netrow]'); if(nr&&!edit&&!e.target.closest('a,button,input,select')){ipNet=nr.dataset.netrow; view='ips'; renderAll(); return;}
  if(e.target.closest('[data-netadd]')){const used=new Set(data.nets.map(n=>n.color)); const n={id:uid('n'),name:`Netz ${data.nets.length+1}`,vlan:'',subnet:'',gw:'',dhcp:'',color:NETCOLORS.find(c=>!used.has(c))||NETCOLORS[data.nets.length%NETCOLORS.length],site:'home',scan:true,notes:''};
    data.nets.push(n); logEntry(`Netz angelegt: ${n.name}`); setDirty(true); renderPage(); setTimeout(()=>{const i=page.querySelector(`[data-netf="${n.id}:name"]`); i&&i.select();},30); return;}
  const nd=e.target.closest('[data-netdel]'); if(nd){const n=netById(nd.dataset.netdel); if(!n||data.nets.length<2) return;
    if(!await uiConfirm(`Netz „${n.name}“ löschen? Die Geräte bleiben, sie gehören danach zu keinem bzw. einem anderen passenden Netz.`)) return;
    data.nets=data.nets.filter(x=>x!==n); for(const d of data.devices){if(d.ifnet===n.id) delete d.ifnet; for(const x of d.extra||[]) if(x.net===n.id) delete x.net;}
    syncMeta(); logEntry(`Netz gelöscht: ${n.name}`); setDirty(true); renderPage(); renderSide(); return;}
  const nm=e.target.closest('[data-netmove]'); if(nm){const i=data.nets.findIndex(x=>x.id===nm.dataset.netmove), j=i+(+nm.dataset.dir); if(i<0||j<0||j>=data.nets.length) return;
    [data.nets[i],data.nets[j]]=[data.nets[j],data.nets[i]]; syncMeta(); setDirty(true); renderPage(); renderSide(); return;}
  const ad=e.target.closest('[data-adopt]'); if(ad){adoptHost(ad.dataset.adopt);return;}
  const ig=e.target.closest('[data-ignore]'); if(ig){(data.meta.ignoredMacs??=[]).push(ig.dataset.ignore); logEntry(`Scan: ${ig.dataset.ignore} ignoriert`); setDirty(true); renderPage(); return;}
  if(e.target.closest('[data-unignore]')){data.meta.ignoredMacs=[]; setDirty(true); renderPage(); return;}
});
/* Reihenfolge der Switch-Kästen */
