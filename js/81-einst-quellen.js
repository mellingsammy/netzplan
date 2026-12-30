/* Netzplan – Einstellungen: Datenquellen (FRITZ!Box, UniFi, SNMP …) und ihre Passwörter */
"use strict";
/* ---------- Einstellungen: Allgemein · Datenquellen · Verlauf ---------- */
let setSec='netzplan', secretIds=null;
async function loadSecretIds(){ try{const r=await fetch('save.php?action=secretlist',{method:'POST'}); const j=await r.json(); if(j.ok){secretIds=new Set(j.ids); if(view==='settings') renderPage();}}catch{} }
async function setSecret(id,pw){
  try{const r=await fetch('save.php?action=secret',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id,password:pw||''})});
    const j=await r.json().catch(()=>({ok:false,error:'Antwort vom Server unverständlich'})); if(!j.ok) throw new Error(j.error||'Fehler'); secretIds=new Set(j.ids); return true;}
  catch(e){toast('Passwort: '+(e.message||'konnte nicht gespeichert werden'),true); return false;} }
function srcStatus(q){ const st=scan&&Array.isArray(scan.quellen)?scan.quellen.find(x=>x.id===q.id):null;
  if(q.enabled===false) return '<span class="tag">abgeschaltet</span>';
  if(!st) return '<span class="tag" title="Die Quelle wird beim nächsten Lauf des Scans (alle 10 Minuten) abgefragt – vorher speichern">noch nicht abgefragt</span>';
  return st.ok?`<span class="tag okt" title="Zuletzt ${esc(agoTxt(st.zeit))}">✓ ${st.anzahl} Geräte · ${esc(agoTxt(st.zeit))}</span>`:`<button class="tag warn tagbtn" data-srcerr="${esc(q.id)}" title="Details zum Fehler anzeigen">✗ ${esc(st.fehler||'Fehler')} <span class="tdet">Details</span></button>`;}
/* Fehler einer Datenquelle im Detail: was, wo, seit wann, und was man tun kann */
function srcTipp(f){ f=String(f||'');
  if(/Anmeldung abgelehnt/.test(f)) return 'Benutzername und Passwort in der Datenquelle prüfen (Bearbeiten → Passwort neu eingeben). Bei der FRITZ!Box muss der Benutzer das Recht „FRITZ!Box-Einstellungen“ haben, bei UniFi ein lokales Konto sein.';
  if(/Adresse nicht gefunden/.test(f)) return 'Die Adresse ist falsch geschrieben oder der Name lässt sich nicht auflösen. Am besten die IP-Adresse eintragen.';
  if(/Zeitüberschreitung|keine Antwort/.test(f)) return 'Das Gerät antwortet nicht. Ist es eingeschaltet und erreichbar? Bei Geräten hinter einem Tunnel: VPN prüfen. Bei SNMP: Ist SNMP am Gerät an und die Adresse des Servers dort freigegeben?';
  if(/Netz nicht erreichbar/.test(f)) return 'Der Server erreicht das Netz nicht. Läuft der VPN-Tunnel? Gibt es eine Route vom Server dorthin?';
  if(/Zeitüberschreitung|keine Antwort/.test(f)) return 'Das Gerät antwortet nicht. Ist es eingeschaltet und erreichbar? Bei Geräten hinter einem Tunnel: VPN prüfen. Bei SNMP: Ist SNMP am Gerät an und die Adresse des Servers dort freigegeben?';
  if(/abgelehnt|falscher Port/.test(f)) return 'Am Gerät läuft auf diesem Port kein passender Dienst. Port in der Adresse prüfen (UniFi selbst betrieben meist :8443).';
  if(/Schnittstelle nicht gefunden/.test(f)) return 'Die Adresse stimmt, aber die Schnittstelle fehlt. FRITZ!Box: „Zugriff für Anwendungen zulassen“ einschalten. UniFi: Adresse mit https:// und richtigem Port.';
  if(/Zertifikat|SSL/.test(f)) return 'Problem mit der verschlüsselten Verbindung. Adresse mit https:// bzw. http:// prüfen.';
  if(/snmpwalk/.test(f)) return 'Für SNMP v3 braucht der Server das Programm snmpwalk – oder auf v2c umstellen.';
  return 'Einstellungen der Datenquelle prüfen. Bleibt der Fehler, hilft die technische Meldung unten weiter.'; }
async function srcErrDialog(id){ const q=(data.meta.sources||[]).find(x=>x.id===id), st=scan&&(scan.quellen||[]).find(x=>x.id===id); if(!st) return;
  const T=srcT((q&&q.type)||st.typ), dt=t=>t?`${esc(new Date(t*1000).toLocaleString('de-DE',{dateStyle:'medium',timeStyle:'short'}))}${agoKurz(t)?` <span class="sub">(${esc(agoKurz(t))})</span>`:''}`:'';
  const host=(q&&q.host)||st.host||'';
  const pd=host&&data.devices.find(d=>ifacesOf(d).some(i=>i.ip&&host.replace(/^https?:\/\//,'').split(/[:/]/)[0]===i.ip));
  const html=`<div class="rows">
    <div class="row"><span>Datenquelle</span><span><b>${esc((q&&q.name)||st.name)}</b> <span class="sub">· ${esc(T?T.n:st.typ)}</span></span></div>
    <div class="row"><span>Adresse</span><span class="mono">${esc(host||'—')}</span></div>
    ${pd?`<div class="row"><span>Gerät im Plan</span><span><a href="#" data-errdev="${esc(pd.id)}">${esc(pd.name)}</a></span></div>`:''}
    ${q&&q.user?`<div class="row"><span>Benutzer</span><span class="mono">${esc(q.user)}</span></div>`:''}
    <div class="row"><span>Letzter Versuch</span><span>${dt(st.zeit)}${st.dauer!=null?` <span class="sub">· ${String(st.dauer).replace('.',',')} s</span>`:''}</span></div>
    <div class="row"><span>Fehler seit</span><span>${dt(st.seit)||'<span class="sub">unbekannt</span>'}</span></div>
    <div class="row"><span>Zuletzt erfolgreich</span><span>${dt(st.zuletztOk)||'<span class="sub">noch nie (seit es diese Angabe gibt)</span>'}</span></div></div>
    <div class="errbox" style="margin-top:12px"><b>Fehler:</b> ${esc(st.fehler||'unbekannt')}</div>
    <div class="infobox"><b>Was tun?</b> ${esc(srcTipp(st.fehler))}</div>
    ${st.technisch?`<details class="more"><summary>Technische Meldung</summary><div class="mono sub" style="white-space:pre-wrap;word-break:break-all;font-size:12px;padding:6px 0">${esc(st.technisch)}</div></details>`:''}
    <p class="sub" style="font-size:12px;margin:8px 0 0">Die Quelle wird bei jedem Lauf des Skripts (alle 10 Minuten) neu abgefragt.</p>`;
  const v=await uiDialog({title:'Fehler bei der Datenquelle',html,wide:true,ok:q?'Datenquelle bearbeiten':'Schließen',cancel:q?'Schließen':false});
  if(v&&q){ if(!setZeigt('sources')){view='settings'; setSec='sources'; renderAll();} openSrcDialog(q.type||'fritzbox',q); } }
document.addEventListener('click',e=>{ const b=e.target.closest('[data-srcerr]'); if(b){ e.preventDefault(); e.stopPropagation(); srcErrDialog(b.dataset.srcerr); return; }
  const d=e.target.closest('[data-errdev]'); if(d){ e.preventDefault(); const dlg=d.closest('dialog'); if(dlg) dlg.querySelector('[data-x]')?.click()||dlg.close(); if(view==='settings'){view='topo'; renderAll();} select({t:'dev',id:d.dataset.errdev}); } },true);
/* Datenquellen-Typen: jeder Typ beschreibt seine Felder selbst – Fenster, Prüfung und Karte richten sich danach.
   Neuer Typ = Eintrag hier + Funktion in tools/quellen_abfrage.py (TYPEN).
   Feld: k=Schlüssel, l=Beschriftung, kind=text|host|select|secret, ph, hint, def, opts=[[wert,text]], req (true|Funktion(v)),
         show (Funktion(v) → sichtbar?), half (halbe Breite), mono, re (neu zeichnen bei Änderung), sid (secret: Zusatz zur Passwort-ID) */
const ICO=p=>`<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${p}</svg>`;
const SRC_TYPES={
  fritzbox:{n:'FRITZ!Box',d:'Geräteliste der FRITZ!Box (TR-064)',icon:ICO('<rect x="3" y="13" width="18" height="7" rx="2"/><path d="M7 16.5h.01M10.5 16.5h.01M8 13l-2-7M16 13l2-7"/>'),
    fields:[{k:'name',l:'Name',ph:'z. B. FRITZ!Box Büro'},
      {k:'host',l:'Adresse',kind:'host',ph:'192.168.178.1',hint:'IP-Adresse der FRITZ!Box (Port 49000 wird automatisch genommen)',req:true,mono:true},
      {k:'user',l:'Benutzer',ph:'netzplan',half:true,mono:true},
      {k:'pw',l:'Passwort',kind:'secret',sid:'',half:true}],
    help:`<ol><li>In der FRITZ!Box: <b>Heimnetz → Netzwerk → Netzwerkeinstellungen</b> → „Zugriff für Anwendungen zulassen“ anhaken.</li><li><b>System → FRITZ!Box-Benutzer → Benutzer hinzufügen</b>, z. B. „netzplan“, mit Passwort. Recht: nur „FRITZ!Box-Einstellungen“, ohne Zugang aus dem Internet.</li><li>Hier Adresse, Benutzer und Passwort eintragen. Der Rechner, auf dem der Scan läuft, muss die FRITZ!Box erreichen – bei einem anderen Standort z. B. über VPN.</li></ol>`},
  unifi:{n:'UniFi-Server',d:'verbundene Geräte vom UniFi-Controller',icon:ICO('<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="2.2"/><path d="M8.5 8.5a5 5 0 017 0M15.5 15.5a5 5 0 01-7 0"/>'),
    fields:[{k:'name',l:'Name',ph:'z. B. UniFi Controller'},
      {k:'host',l:'Adresse',kind:'host',ph:'https://192.168.1.2:8443',hint:'mit https:// und Port (selbst betrieben meist :8443, UniFi-OS-Geräte ohne Port)',req:true,mono:true},
      {k:'user',l:'Benutzer',ph:'netzplan',half:true,mono:true,req:true},
      {k:'pw',l:'Passwort',kind:'secret',sid:'',half:true,req:true},
      {k:'site',l:'Site',def:'default',ph:'default',mono:true,hint:'Interner Name der Site – fast immer „default“ (steht sonst in der Adresszeile: …/manage/<b>name</b>/…)'}],
    help:`<ol><li>Im UniFi-Controller: <b>Admins &amp; Benutzer → Add New Person</b>: Admin, Rolle „View Only“, <b>Local Account Only</b> an, Benutzername + Passwort.</li><li>Hier Adresse, Benutzer und Passwort eintragen.</li><li>Liefert alle verbundenen WLAN-/LAN-Geräte mit MAC, IP und Namen.</li></ol>`},
  snmp:{n:'SNMP-Gerät',d:'ARP-Tabelle von Router, Firewall (z. B. Sophos, LANCOM, OPNsense) oder Switch',icon:ICO('<rect x="3" y="4" width="18" height="6" rx="1.5"/><rect x="3" y="14" width="18" height="6" rx="1.5"/><path d="M7 7h.01M7 17h.01M11 7h6M11 17h6"/>'),
    fields:[{k:'name',l:'Name',ph:'z. B. Firewall'},
      {k:'host',l:'Adresse',kind:'host',ph:'192.168.1.1',hint:'IP-Adresse des Geräts (SNMP-Port 161 wird automatisch genommen, sonst z. B. 192.168.1.1:1161)',req:true,mono:true},
      {k:'version',l:'SNMP-Version',kind:'select',def:'2c',opts:[['2c','v2c – Community (empfohlen, läuft überall)'],['3','v3 – Benutzer + Passwort (braucht snmpwalk auf der NAS)']],re:true},
      {k:'pw',l:'Community',kind:'secret',sid:'',req:true,show:v=>v.version!=='3',hint:'Wie ein Passwort behandeln – nicht „public“ lassen'},
      {k:'user',l:'Benutzer',ph:'netzplan',mono:true,req:true,show:v=>v.version==='3'},
      {k:'auth',l:'Anmeldung',kind:'select',def:'SHA',opts:[['SHA','SHA'],['MD5','MD5']],half:true,show:v=>v.version==='3'},
      {k:'priv',l:'Verschlüsselung',kind:'select',def:'AES',opts:[['AES','AES'],['DES','DES'],['KEINE','keine']],half:true,show:v=>v.version==='3',re:true},
      {k:'pw',l:'Passwort (Anmeldung)',kind:'secret',sid:'',req:true,half:true,show:v=>v.version==='3'},
      {k:'pw2',l:'Passwort (Verschlüsselung)',kind:'secret',sid:'-priv',half:true,show:v=>v.version==='3'&&v.priv!=='KEINE',hint:'leer = wie Anmeldung'}],
    help:`<ol><li>Im Gerät SNMP einschalten und eine Community anlegen (v2c) bzw. einen SNMPv3-Benutzer. Als „Manager“/erlaubte Adresse <b>nur den Rechner zulassen, auf dem der Scan läuft</b> (z. B. die NAS). Bei Firewalls (z. B. Sophos, OPNsense) SNMP zusätzlich für die Zone bzw. Schnittstelle freigeben, aus der dieser Rechner kommt.</li><li>Hier Adresse und Community (bzw. Benutzer und Passwörter) eintragen.</li><li>Gelesen werden nur die ARP-Tabelle (welche IP gehört zu welcher MAC) und die Systemangaben (Name, Beschreibung, Laufzeit) – das kann jeder Router, egal welcher Hersteller.</li></ol>`}};
const SRC_ICON=Object.fromEntries(Object.entries(SRC_TYPES).map(([k,t])=>[k,t.icon]));
const srcT=t=>SRC_TYPES[t]||SRC_TYPES.fritzbox;
const fShown=(f,v)=>!f.show||f.show(v), fReq=(f,v)=>typeof f.req==='function'?f.req(v):!!f.req;
const hasSecret=(q,sid)=>!!(q&&secretIds&&secretIds.has(q.id+(sid||'')));
function srcCard(q){ const T=srcT(q.type), off=q.enabled===false, v={...q};
  const sec=T.fields.filter(f=>f.kind==='secret'&&fShown(f,v)&&fReq(f,v));
  const info=[`<span class="mono">${esc(q.host||'keine Adresse')}</span>`];
  if(q.type==='snmp') info.push(`SNMP v${esc(q.version||'2c')}`);
  const uf=T.fields.find(f=>f.k==='user'&&fShown(f,v)); if(uf) info.push(q.user?`Benutzer <span class="mono">${esc(q.user)}</span>`:(fReq(uf,v)?'<span class="warnt">kein Benutzer</span>':'ohne Benutzer'));
  for(const f of sec.length?sec:T.fields.filter(f=>f.kind==='secret'&&fShown(f,v)).slice(0,1)) info.push(secretIds===null?`${esc(f.l)} ?`:hasSecret(q,f.sid)?`${esc(f.l.replace(/ \(.*\)/,''))} ✓`:`<span class="warnt">${esc(f.l.replace(/ \(.*\)/,''))} fehlt</span>`);
  return sEintrag(`${esc(q.name||T.n)} <span class="tag">${esc(T.n)}</span>${off?' <span class="tag">aus</span>':''}`,`${info.join(' · ')}<br>${srcStatus(q)}`,
    `<label class="switch" title="${off?'Abgeschaltet – anklicken zum Einschalten':'Aktiv – anklicken zum Abschalten'}"><input type="checkbox" data-srcon="${esc(q.id)}"${off?'':' checked'} aria-label="${esc(q.name)} aktiv"><span></span></label><button class="link" data-srcedit="${esc(q.id)}">Bearbeiten</button>`,T.icon);}
/* Änderungen an Einstellungen gleich speichern – außer es gibt noch andere ungespeicherte Änderungen, dann über „Speichern“ */
/* Datenquelle gleich abfragen lassen statt bis zu 10 Minuten zu warten */
function scanJetzt(){ fetch('save.php?action=scanjetzt',{method:'POST',credentials:'same-origin'}).catch(()=>{}); }
async function commitSettings(msg){ const was=dirty; setDirty(true);
  if(was){toast(`${msg} – oben „Speichern“ klicken (es gibt noch andere ungespeicherte Änderungen)`); return;}
  if(await saveQuiet()) toast(`${msg} · gespeichert`); else toast(`${msg} – automatisch speichern ging nicht, bitte oben „Speichern“`,true);}
let srcDlg=null;
function openSrcDialog(type,q,keep){
  if(!srcDlg){srcDlg=document.createElement('dialog'); srcDlg.className='dlg'; srcDlg.id='srcDlg'; document.body.appendChild(srcDlg); srcDlg.addEventListener('close',()=>{srcDlg.innerHTML='';});}
  const T=srcT(type);
  const v=keep||(()=>{const o={on:q?q.enabled!==false:true}; for(const f of T.fields) if(f.kind!=='secret') o[f.k]=q&&q[f.k]!=null&&q[f.k]!==''?q[f.k]:(f.def??''); return o;})();
  const inp=f=>{ const id='dq-'+f.k, val=v[f.k]??'', req=fReq(f,v)?' <span class="reqm" title="Pflichtfeld">*</span>':'';
    if(f.kind==='select') return `<div class="field"><label for="${id}">${esc(f.l)}</label><select id="${id}" name="${f.k}"${f.re?' data-re':''}>${f.opts.map(([o,t])=>`<option value="${esc(o)}"${String(val)===o?' selected':''}>${esc(t)}</option>`).join('')}</select>${f.hint?`<div class="fhint">${f.hint}</div>`:''}</div>`;
    if(f.kind==='secret'){ const has=hasSecret(q,f.sid);
      return `<div class="field"><label for="${id}">${esc(f.l)}${q?(secretIds===null?'':has?' <span class="tag okt">gespeichert</span>':''):req}</label><div class="pwbox"><input id="${id}" name="${f.k}" type="password" value="${esc(v['_'+f.k]||'')}" placeholder="${has?'leer lassen = unverändert':esc(f.l)}" autocomplete="new-password"><button type="button" class="pweye" data-pweye="${f.k}" aria-label="${esc(f.l)} anzeigen" title="anzeigen">👁</button></div>
        ${has?`<label class="check dsmall"><input type="checkbox" name="${f.k}del"> gespeicherte${f.l.startsWith('Community')?'':'s'} ${esc(f.l)} entfernen</label>`:''}${f.hint?`<div class="fhint">${f.hint}</div>`:''}<div class="ferr" data-err="${f.k}"></div></div>`;}
    return `<div class="field"><label for="${id}">${esc(f.l)}${req}</label><input id="${id}" name="${f.k}" class="${f.mono?'mono':''}" value="${esc(val)}" placeholder="${esc(f.ph||'')}" autocomplete="off" spellcheck="false">${f.hint?`<div class="fhint">${f.hint}</div>`:''}<div class="ferr" data-err="${f.k}"></div></div>`; };
  let fh='', half=[]; const flush=()=>{ if(half.length) fh+=half.length>1?`<div class="grid2">${half.join('')}</div>`:half[0]; half=[]; };
  for(const f of T.fields){ if(!fShown(f,v)) continue; if(f.half) half.push(inp(f)); else {flush(); fh+=inp(f);} if(half.length===2) flush(); } flush();
  srcDlg.innerHTML=`<form class="dlgf" novalidate>
    <div class="dlghead"><div class="srcicon">${T.icon}</div><h3>${q?esc(q.name||T.n)+' bearbeiten':'Datenquelle hinzufügen'}</h3><button type="button" class="xbtn" data-dx aria-label="Schließen">×</button></div>
    ${q?'':`<div class="dtlabel">Art der Datenquelle</div><div class="dtypes" role="radiogroup" aria-label="Art der Datenquelle">${Object.entries(SRC_TYPES).map(([k,t])=>`<button type="button" role="radio" data-dtype="${k}" class="dtile${k===type?' on':''}" aria-checked="${k===type}"><span class="dti">${t.icon}</span><b>${esc(t.n)}</b><span class="dtd">${esc(t.d)}</span></button>`).join('')}</div>`}
    ${fh}
    <label class="check"><input type="checkbox" name="on"${v.on?' checked':''}> aktiv – bei jedem Scan abfragen</label>
    <details class="srchelp"><summary>So richtest du ${esc(T.n)} dafür ein</summary>${T.help}</details>
    <div class="dlgnote sub">Passwörter werden getrennt vom Netzplan auf der NAS abgelegt und nie wieder an den Browser geschickt. Ob die Verbindung klappt, siehst du kurz nach dem Speichern an der Karte.</div>
    <div class="dlgerr" hidden></div>
    <div class="dlgfoot">${q?'<button type="button" class="link danger" data-ddel>Datenquelle löschen</button>':''}<span class="spacer"></span><button type="button" data-dx>Abbrechen</button><button type="submit" class="primary">${q?'Speichern':'Hinzufügen'}</button></div></form>`;
  const f=srcDlg.querySelector('form'), E=f.elements;
  const val=()=>{ const o={...v,on:E['on'].checked}; for(const fd of T.fields){ const el=E[fd.k]; if(!el||!fShown(fd,v)) continue;
      if(fd.kind==='secret'){o['_'+fd.k]=el.value; o['_'+fd.k+'del']=!!(E[fd.k+'del']&&E[fd.k+'del'].checked);} else o[fd.k]=el.value.trim(); } return o; };
  f.addEventListener('click',e=>{const b=e.target.closest('button'); if(!b) return;
    if('dx' in b.dataset) srcDlg.close();
    else if(b.dataset.dtype&&b.dataset.dtype!==type){const x=val(), nt=srcT(b.dataset.dtype), keepV={on:x.on}; for(const fd of nt.fields) if(fd.kind!=='secret') keepV[fd.k]=(fd.k in x&&x[fd.k]!==''&&!(fd.k==='name'&&x.name===T.n))?x[fd.k]:(fd.def??''); openSrcDialog(b.dataset.dtype,null,keepV);}
    else if(b.dataset.pweye){const i=E[b.dataset.pweye]; i.type=i.type==='password'?'text':'password'; i.focus();}
    else if('ddel' in b.dataset) deleteSrc(q);});
  f.addEventListener('change',e=>{ if(e.target.matches('select[data-re]')) openSrcDialog(type,q,val()); });
  f.addEventListener('input',e=>{const k=e.target.name; const er=f.querySelector(`[data-err="${k}"]`); if(er) er.textContent=''; e.target.classList.remove('bad');});
  f.addEventListener('submit',e=>{e.preventDefault(); submitSrc(type,q,val(),f);});
  if(!srcDlg.open) srcDlg.showModal();
  if(!keep||!keep._refocus) setTimeout(()=>{(q||E['name'].value?E['host']:E['name']).focus();},20);
}
function hostError(h,ph){
  if(!/^(https?:\/\/)?[A-Za-z0-9.-]+(:\d{1,5})?(\/\S*)?$/.test(h)) return 'Das sieht nicht nach einer Adresse aus – z. B. '+ph;
  const hn=h.replace(/^https?:\/\//,'').split(/[:/]/)[0];
  if(/^[\d.]+$/.test(hn)&&!/^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(hn)) return `„${hn}“ ist keine gültige IP-Adresse – sie hat ${hn.split('.').length} statt 4 Zahlenblöcke.`;
  if(/^[\d.]+$/.test(hn)&&hn.split('.').some(n=>+n>255)) return `„${hn}“ ist keine gültige IP-Adresse – jede Zahl darf höchstens 255 sein.`;
  return '';}
function srcValidate(type,x,q){ const err={}, T=srcT(type);
  for(const f of T.fields){ if(!fShown(f,x)) continue;
    if(f.kind==='secret'){ if(fReq(f,x)&&!x['_'+f.k]&&!(hasSecret(q,f.sid)&&!x['_'+f.k+'del'])) err[f.k]=`Bitte ${f.l.startsWith('Community')?'eine Community':'ein Passwort'} eingeben.`; continue; }
    const val=x[f.k]||'';
    if(fReq(f,x)&&!val){err[f.k]=f.kind==='host'?'Bitte eine Adresse eintragen.':`Bitte ${f.l} eintragen.`; continue;}
    if(f.kind==='host'&&val){const m=hostError(val,f.ph); if(m) err[f.k]=m;} }
  return err;}
async function submitSrc(type,q,x,f){
  const T=srcT(type), err=srcValidate(type,x,q), box=f.querySelector('.dlgerr'), E=f.elements;
  for(const [k,m] of Object.entries(err)){const el=f.querySelector(`[data-err="${k}"]`); if(el) el.textContent=m; E[k]&&E[k].classList.add('bad');}
  if(Object.keys(err).length){const k=Object.keys(err)[0]; (E[k]||E['host']).focus(); return;}
  const btns=f.querySelectorAll('button'); btns.forEach(b=>b.disabled=true); box.hidden=true;
  const id=q?q.id:uid('q'), ch=[];
  for(const fd of T.fields){ if(fd.kind!=='secret'||!fShown(fd,x)) continue; const sid=id+(fd.sid||'');
    if(x['_'+fd.k]){ if(!(await setSecret(sid,x['_'+fd.k]))){box.textContent=`${fd.l} konnte nicht auf der NAS gespeichert werden. Es wurde nichts weiter geändert.`; box.hidden=false; btns.forEach(b=>b.disabled=false); return;} ch.push(`${fd.l} geändert`);}
    else if(x['_'+fd.k+'del']){ await setSecret(sid,''); ch.push(`${fd.l} entfernt`);} }
  const upd={}; for(const fd of T.fields) if(fd.kind!=='secret'&&fShown(fd,x)) upd[fd.k]=x[fd.k]||(fd.def??''); upd.name=upd.name||T.n;
  if(q){ for(const fd of T.fields) if(fd.kind!=='secret'&&fd.k in upd&&String(q[fd.k]??'')!==String(upd[fd.k]??'')) ch.push(`${fd.l} ${q[fd.k]||'—'} → ${upd[fd.k]||'—'}`);
    if((q.enabled!==false)!==x.on) ch.push(x.on?'aktiv':'abgeschaltet');
    const old=q.name; Object.assign(q,upd); if(x.on) delete q.enabled; else q.enabled=false;
    srcDlg.close(); if(ch.length){logEntry(`Datenquelle ${old}: ${ch.join(', ')}`); await commitSettings(`„${upd.name}“ geändert`); scanJetzt();} renderPage(); }
  else { const n={id,type,...upd}; if(!x.on) n.enabled=false; (data.meta.sources??=[]).push(n);
    logEntry(`Datenquelle angelegt: ${upd.name} (${T.n}, ${upd.host||''})`); srcDlg.close(); await commitSettings(`„${upd.name}“ hinzugefügt`); scanJetzt(); renderPage(); }
}
async function deleteSrc(q){ if(!q||!await uiConfirm(`Datenquelle „${q.name}“ wirklich löschen? Gespeicherte Passwörter werden ebenfalls entfernt.`)) return;
  data.meta.sources=(data.meta.sources||[]).filter(x=>x!==q); if(srcDlg&&srcDlg.open) srcDlg.close();
  for(const sid of new Set(srcT(q.type).fields.filter(f=>f.kind==='secret').map(f=>f.sid||''))) if(hasSecret(q,sid)) await setSecret(q.id+sid,'');
  logEntry(`Datenquelle gelöscht: ${q.name}`); await commitSettings(`„${q.name}“ gelöscht`); renderPage();}
