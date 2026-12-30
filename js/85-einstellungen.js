/* Netzplan – Einstellungen: Allgemein, Datenquellen, Updates, Verlauf */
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
/* ---------- Backup: Ziel auf dem Server, täglich automatisch, manuell, Versionen, Status ---------- */
const bkCfg=()=>({ziel:'',taeglich:false,stunde:3,behalten:14,geheim:true,...(data.meta.backup||{})});
/* Wo läuft der Netzplan, und welcher Sicherungsordner passt? (ermittelt von tools/backup.py als root; vorher eine Schätzung aus dem Ordner) */
function bkUmgebung(){ const u=bkStatus&&bkStatus.umgebung; if(u&&u.vorschlag) return u;
  const o=(scan&&scan.ordner)||srvOrdner||'', v=(o.match(/^\/volume\d+/)||[])[0];
  return v?{art:'synology',vorschlag:v+'/Netzplan-Sicherung',freigabe:false}:{art:'linux',vorschlag:'/var/backups/netzplan',freigabe:false}; }
const bkBeispiel=()=>bkUmgebung().vorschlag;
function bkPfadFehler(z){ if(!z) return ''; if(/^[A-Za-z]:|\\/.test(z)||z.includes('\\')) return `Das ist ein Pfad auf einem Windows-PC. Gebraucht wird ein Ordner auf dem Server, z. B. ${bkBeispiel()} – sonst klappt die Sicherung nicht, wenn der PC aus ist.`; if(!z.startsWith('/')) return `Bitte den vollständigen Pfad auf dem Server angeben, beginnend mit „/“, z. B. ${bkBeispiel()}.`; return ''; }
function backupWarnung(){ const c=bkCfg(), s=bkStatus||{}, l=s.letzte; if(bkPending) return '';   // läuft gerade: erst das Ergebnis abwarten
  if(l&&l.ok===false) return `Die letzte Sicherung ist fehlgeschlagen – ${l.fehler||'unbekannter Fehler'}`;
  if(c.taeglich&&c.ziel){ const ok=s.letzte_ok||0; if(!ok) return 'Die tägliche Sicherung ist eingeschaltet, hat aber noch nie geklappt.'; if(Date.now()/1000-ok>36*3600) return `Die letzte erfolgreiche Sicherung ist ${agoTxt(ok)} – die tägliche Sicherung läuft offenbar nicht.`; }
  return ''; }
function backupHTML(){ const c=bkCfg(), s=bkStatus||{}, l=s.letzte, t=s.test, pf=bkPfadFehler(c.ziel), w=backupWarnung();
  const mb=b=>b>=1048576?(b/1048576).toFixed(1).replace('.',',')+' MB':Math.max(1,Math.round(b/1024))+' KB';
  const status=!c.ziel?sTag(null,'nicht eingerichtet'):l&&l.ok===false?sTag(false,'✗ fehlgeschlagen'):w?sTag(false,'Achtung'):l?sTag(true,'✓ in Ordnung'):sTag(null,'noch keine Sicherung');
  const letzte=l?(l.ok?`${esc(agoTxt(l.zeit))} · ${mb(l.groesse||0)} · ${l.anzahl||1} ${l.anzahl===1?'Version':'Versionen'} im Ziel`:`${esc(agoTxt(l.zeit))} – ${esc(l.fehler||'unbekannter Fehler')}`):'noch keine';
  const tst=t&&(!l||t.zeit>=l.zeit)&&(t.ziel===undefined||t.ziel===c.ziel)?(t.ok?`<div class="okbox">✓ Ziel getestet ${esc(agoTxt(t.zeit))}: erreichbar und beschreibbar.${t.hinweis?`<br><span class="warnt">${esc(t.hinweis)}</span>`:''}</div>`:`<div class="errbox">✗ Ziel-Test ${esc(agoTxt(t.zeit))}: ${esc(t.fehler)}</div>`):'';
  const pend=bkPending&&bkPending.art!=='wiederherstellen'?`<div class="infobox">⏳ ${bkPending.art==='test'?'Test':'Sicherung'} angefordert ${esc(agoTxt(bkPending.zeit/1000))} – läuft in wenigen Sekunden (spätestens nach 10 Minuten). Die Seite aktualisiert sich von selbst.</div>`:'';
  return sKopf('Sicherung','Jeden Tag automatisch in einen Ordner auf dem Server – auch wenn kein PC an ist.')+
    (w&&!(l&&l.ok===false)?`<div class="warnbox">${esc(w)}</div>`:'')+(l&&l.ok===false?`<div class="errbox">Die letzte Sicherung ist fehlgeschlagen: ${esc(l.fehler||'unbekannter Fehler')}</div>`:'')+
    sKarte([sZeile('Status',l&&l.ok&&l.datei?`<span class="mono">${esc(l.datei)}</span>`:'',status,''),
      sZeile('Letzte Sicherung','',letzte,''),
      (()=>{ const u=bkUmgebung(), imGast=u.lokal===true&&(u.art==='container'||u.art==='vm');
        if(!c.ziel) return sZeile('Zielordner',`Vorschlag: <span class="mono">${esc(u.vorschlag)}</span>${u.art==='synology'&&!u.freigabe?' – nicht in der File Station sichtbar; für Hyper Backup lieber einen freigegebenen Ordner wählen':''}`,'<span class="sub">keiner</span>',
          `${sKnopf('data-bkvor','Übernehmen','primary')} ${sKnopf('data-bkx="ziel"','Anderer …')}`);
        return sZeile('Zielordner',pf?`<span class="warnt">${esc(pf)}</span>`:imGast?`liegt im ${u.art==='vm'?'System der VM':'Container'} – geht er verloren, hilft das Proxmox-Backup`:'ein Ordner auf dem Server, nicht im Web-Ordner',`<span class="mono">${esc(c.ziel)}</span>`,sKnopf('data-bkx="ziel"')); })(),
      sZeile('Automatisch','',c.taeglich?`täglich ${String(c.stunde).padStart(2,'0')}:00 Uhr · ${c.behalten} behalten`:'aus',sKnopf('data-bkx="auto"')),
      sZeile('Passwörter mitsichern','die der Datenquellen – nötig für eine vollständige Wiederherstellung',c.geheim?'ja':'nein',sKnopf('data-bkx="geheim"'))])+
    `<div class="btns"><button class="primary" data-bk="jetzt"${!c.ziel||pf?' disabled':''}>Jetzt sichern</button><button data-bk="test"${!c.ziel||pf?' disabled':''}>Ziel testen</button>${KONTO.admin&&!KONTO.qr?'<button data-act3="dlsicherung">Herunterladen …</button>':''}</div>
    ${pend}${tst}${restoreHTML(mb)}`; }
page.addEventListener('click',async e=>{ if(!e.target.closest('[data-bkvor]')) return; const c=bkCfg(), u=bkUmgebung();
  data.meta.backup={...c,ziel:u.vorschlag,...(c.ziel?{}:{taeglich:true})}; logEntry('Backup: Zielordner '+u.vorschlag+' (Vorschlag übernommen)');
  await commitSettings('Sicherung eingerichtet'); toast(`Gesichert wird ab jetzt täglich nach ${u.vorschlag} – die erste Sicherung läuft gleich`); renderPage();
  page.querySelector('[data-bk="jetzt"]')?.click(); });   // gleich einmal sichern – dann ist sofort klar, ob der Ordner passt
page.addEventListener('click',async e=>{ const b=e.target.closest('[data-bkx]'); if(!b) return; const x=b.dataset.bkx, c=bkCfg(); let neu=null, txt='';
  if(x==='ziel'){ const u=bkUmgebung(); const v=await uiDialog({title:'Zielordner',fields:[{k:'ziel',l:'Ordner auf dem Server',value:c.ziel||u.vorschlag,ph:u.vorschlag,mono:true,
      hint:(u.art==='synology'?'Am besten ein freigegebener Ordner wie „Backup“ auf der NAS.':'Ein Ordner auf dem Server, z. B. der vorgeschlagene; fehlende Ordner werden angelegt.')+' Nicht im Web-Ordner – sonst wären die Sicherungen über den Browser abrufbar.'}],ok:'Speichern',check:y=>bkPfadFehler(y.ziel.trim())?{ziel:bkPfadFehler(y.ziel.trim())}:null});
    if(!v) return; neu={ziel:v.ziel.trim().replace(/\/+$/,'')}; txt=`Zielordner ${neu.ziel||'—'}`; }
  if(x==='auto'){ const v=await uiDialog({title:'Automatisch sichern',html:`<label style="display:block;margin:0 0 4px;font-size:13px;color:var(--muted)">Uhrzeit</label><select name="stunde" style="width:auto">${Array.from({length:24},(_,h)=>`<option value="${h}"${+c.stunde===h?' selected':''}>${String(h).padStart(2,'0')}:00 Uhr</option>`).join('')}</select>`,
      fields:[{k:'behalten',l:'Versionen behalten',value:String(c.behalten),mono:true,hint:'Ältere Sicherungen werden gelöscht.'}],checks:[{k:'taeglich',l:'Täglich automatisch sichern',checked:c.taeglich}],ok:'Speichern',
      check:y=>/^\d{1,3}$/.test(y.behalten.trim())&&+y.behalten>=1&&+y.behalten<=365?null:{behalten:'Bitte eine Zahl zwischen 1 und 365.'}});
    if(!v) return; neu={taeglich:!!v.taeglich,behalten:+v.behalten,stunde:Math.max(0,Math.min(23,+(v.stunde??c.stunde)||0))};
    txt=neu.taeglich?`täglich ${neu.stunde}:00, ${neu.behalten} behalten`:'automatisch aus'; }
  if(x==='geheim'){ const v=await uiDialog({title:'Passwörter mitsichern',text:'Sollen die Passwörter der Datenquellen (FRITZ!Box, UniFi, SNMP) mit in die Sicherung? Ohne sie musst du sie nach einem Umzug oder einer Wiederherstellung neu eintragen.',checks:[{k:'geheim',l:'Passwörter mitsichern',checked:c.geheim}],ok:'Speichern'});
    if(!v) return; neu={geheim:!!v.geheim}; txt=`Passwörter mitsichern ${neu.geheim?'an':'aus'}`; }
  if(!neu) return; data.meta.backup={...c,...neu}; logEntry('Backup: '+txt); await commitSettings('Sicherung geändert'); renderPage(); });
const BK_TEILE={plan:'Plan-Daten',bilder:'Bilder',geheim:'Konten und Passwörter',programm:'Programm'};
function restoreHTML(mb){ const s=bkStatus||{}, L=Array.isArray(s.liste)?s.liste:[], w0=s.wiederherstellung, w=w0&&Date.now()/1000-w0.zeit<3*86400?w0:null;   // Meldung nach 3 Tagen nicht mehr zeigen
  const res=w?(w.ok?`<div class="okbox">✓ ${esc(agoTxt(w.zeit))} wiederhergestellt aus <span class="mono">${esc(w.datei)}</span>: ${w.teile.map(t=>esc(BK_TEILE[t]||t)).join(', ')}. Der Stand davor liegt als <span class="mono">${esc(w.sicherung_vorher||'')}</span> im Zielordner.</div>`
    :`<div class="errbox">✗ Wiederherstellen ${esc(agoTxt(w.zeit))} fehlgeschlagen: ${esc(w.fehler||'unbekannter Fehler')}</div>`):'';
  const pend=bkPending&&bkPending.art==='wiederherstellen'?`<div class="infobox">⏳ Wiederherstellen von <span class="mono">${esc(bkPending.datei)}</span> angefordert – läuft in wenigen Sekunden (spätestens nach 10 Minuten).</div>`:'';
  return pend+res+sListe('Wiederherstellen',L.length?`<span class="sub" style="font-size:12.5px">${L.length} im Zielordner</span>`:'',
    L.map(x=>sEintrag(esc(new Date(x.zeit*1000).toLocaleString('de-DE',{dateStyle:'medium',timeStyle:'short'})),`${agoKurz(x.zeit)?esc(agoKurz(x.zeit))+' · ':''}${mb(x.groesse)} · ${(x.inhalt||[]).map(t=>esc(BK_TEILE[t]||t)).join(', ')}`,`<button class="link" data-bkrest="${esc(x.datei)}">Wiederherstellen …</button>`)),
    (s.ziel||bkCfg().ziel)?'Noch keine Sicherungen im Zielordner.':'Erst einen Zielordner eintragen und sichern.'); }
page.addEventListener('click',async e=>{ const b=e.target.closest('[data-bkrest]'); if(!b) return; const datei=b.dataset.bkrest;
  const x=((bkStatus||{}).liste||[]).find(y=>y.datei===datei); if(!x) return; const has=t=>(x.inhalt||[]).includes(t);
  const v=await uiDialog({title:'Sicherung wiederherstellen',wide:true,ok:'Wiederherstellen',danger:true,
    text:`Sicherung vom ${new Date(x.zeit*1000).toLocaleString('de-DE',{dateStyle:'full',timeStyle:'short'})}. Was soll zurückgeholt werden?`,
    checks:[{k:'plan',l:'Plan-Daten',hint:'Geräte, Verbindungen, Netze, Einstellungen',checked:has('plan'),disabled:!has('plan')},
      {k:'bilder',l:'Bilder',hint:'Fotos, Grundrisse, Logo – gehören zu den Plan-Daten',checked:has('bilder'),disabled:!has('bilder')},
      {k:'geheim',l:'Konten und Passwörter',hint:!KONTO.admin?'nur für Admins':has('geheim')?'Konten, Mail-Einstellungen und Passwörter der Datenquellen – ersetzt die jetzigen':'nicht in dieser Sicherung',disabled:!has('geheim')||!KONTO.admin},
      {k:'programm',l:'Programmdateien',hint:!KONTO.admin?'nur für Admins':'Seite, Skripte – nur nötig, wenn das Programm selbst kaputt ist',disabled:!has('programm')||!KONTO.admin}],
    html:'<p class="sub" style="margin:4px 0 0">Läuft in wenigen Sekunden auf dem Server (spätestens nach 10 Minuten). Ungespeicherte Änderungen hier im Browser gehen dabei verloren.</p>',
    check:v=>Object.keys(BK_TEILE).some(k=>v[k])?null:{_checks:'Bitte mindestens einen Teil auswählen.'}});
  if(!v) return; const teile=Object.keys(BK_TEILE).filter(k=>v[k]);
  try{ const r=await fetch('save.php?action=backup',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({art:'wiederherstellen',datei,teile})}); const j=await r.json().catch(()=>({})); if(!r.ok||!j.ok) throw new Error(j.error||'HTTP '+r.status);
    bkPending={art:'wiederherstellen',datei,zeit:Date.now()}; logEntry(`Wiederherstellen angefordert: ${datei} (${teile.map(t=>BK_TEILE[t]).join(', ')})`); toast('Wiederherstellen angefordert'); renderPage(); }
  catch(err){ toast('Anfordern ging nicht: '+err.message,true); } });
page.addEventListener('click',async e=>{ const b=e.target.closest('[data-bk]'); if(!b) return; const art=b.dataset.bk;
  if(dirty&&!await uiConfirm('Es gibt ungespeicherte Änderungen. Die Sicherung nimmt den zuletzt gespeicherten Stand. Trotzdem fortfahren?',{title:'Ungespeicherte Änderungen',ok:'Fortfahren'})) return;
  try{ const r=await fetch('save.php?action=backup',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({art})}); const j=await r.json().catch(()=>({})); if(!r.ok||!j.ok) throw new Error(j.error||'HTTP '+r.status);
    bkPending={art,zeit:Date.now()}; toast(art==='test'?'Test angefordert':'Sicherung angefordert'); renderPage(); }
  catch(err){ toast('Anfordern ging nicht: '+err.message,true); } });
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
  return {konto:true, anmeldung:!qr, general:can('einstellungen'), look:true, scan:true, unbekannt:true, sources:can('einstellungen'), updates:true,
    konten:can('admin')&&!qr, zugriff:can('einstellungen'), mail:can('admin')&&!qr, backup:can('backup'), export:true,
    version:(KONTO.admin||can('update'))&&!qr, install:true, log:true, login:can('admin')&&!qr};
}
const SET_SEITEN=[['konto','Mein Konto','user',['konto','anmeldung'],'Dein Konto, Passwort, Passkeys, Code-App und angemeldete Geräte.'],
  ['netzplan','Netzplan','pal',['general','look'],'Name, Standort, Farbe und Logo.'],
  ['scan','Scan & Geräte','radar',['scan','unbekannt','sources','updates'],'Netzwerk-Scan, Datenquellen, unbekannte Geräte und Geräte-Updates.'],
  ['zugang','Konten & Zugriff','users',['konten','zugriff'],'Wer den Netzplan benutzen darf und von wo aus er erreichbar ist.'],
  ['mail','Benachrichtigungen','bell',['mail'],''],
  ['daten','Sicherung & Export','db',['backup','export'],'Sicherungen, Wiederherstellen, Export und Drucken.'],
  ['system','System','pkg',['version','install'],'Version, Updates, Neustart und Anleitungen.'],
  ['protokolle','Protokolle','hist',['log','login'],'']];
/* frühere Seitennamen (Links, ?einst=…) → neue Seite; der Teil wird nach dem Öffnen angesprungen */
const SET_ALT={daten:'daten',skript:'scan',verlauf:'protokolle',backup:'daten',export:'daten',anmeldung:'konto',general:'netzplan',look:'netzplan',
  sources:'scan',updates:'scan',unbekannt:'scan',konten:'zugang',zugriff:'zugang',version:'system',install:'system',log:'protokolle',login:'protokolle'};
let setTeilZiel=null, protTeil='log';
function setGruppen(){ const T=setTeile();
  return [['',SET_SEITEN.map(([k,t,ic,teile])=>[k,t,ic,teile.filter(x=>T[x])]).filter(x=>x[3].length)]]; }
/* Ist dieser Teil gerade zu sehen? (für Nachladen: nur neu zeichnen, wenn er auf der offenen Seite steht) */
function setZeigt(teil){ if(view!=='settings') return false; const S=SET_SEITEN.find(x=>x[0]===setSec); return !!S&&S[3].includes(teil)&&(setSec!=='protokolle'||protTeil===teil); }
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
    const ok=await uiDialog({title:`Update auf Version ${n.version}`,html:`<p style="margin:0 0 8px">Installiert ist <b>${esc(updSuche.installiert)}</b>.</p>${n.aenderungen.length?`<p class="sub" style="margin:0 0 4px">Neu:</p><ul style="margin:0 0 10px;padding-left:20px">${n.aenderungen.map(a=>`<li>${esc(a)}</li>`).join('')}</ul>`:''}<p class="sub" style="margin:0">Plan, Konten und Einstellungen bleiben. Das bisherige Programm wird vorher gesichert.</p>`,ok:'Update starten'});
    if(!ok) return; toast('Update wird geladen und eingespielt …');
    let k; try{ const r=await fetch('paket.php?update_github',{method:'POST'}); k=await r.json().catch(()=>({ok:false,error:'Unerwartete Antwort ('+r.status+')'})); }catch{ toast('Server nicht erreichbar.',true); return; }
    if(!k.ok){ toast(k.error||'Update fehlgeschlagen',true); return; }
    try{ sessionStorage.setItem('np-update-ok',k.version); }catch{} location.reload(); return; }
});
let setListe=true;   // Handy: erst die Liste der Seiten, dann die Seite

function settingsHTML(){
  if(SET_ALT[setSec]&&!SET_SEITEN.some(x=>x[0]===setSec)){ setTeilZiel=setSec; if(setSec==='login'||setSec==='log') protTeil=setSec; setSec=SET_ALT[setSec]; }
  else if(setSec==='daten'&&setTeilZiel==='daten') setTeilZiel=null;
  if(setTeilZiel){ const z=setTeilZiel; setTeilZiel=null; setTimeout(()=>{ const el=page.querySelector(`[data-teilwrap="${z}"]`); if(el&&el.previousElementSibling&&el.previousElementSibling.classList.contains('setteil')) el.scrollIntoView({block:'start',behavior:'smooth'}); },30); }
  const G=setGruppen(), alle=G.flatMap(g=>g[1]);
  if(!alle.some(x=>x[0]===setSec)){ setSec=alle[0][0]; }
  const n=(k)=>{
    if(k==='scan'&&(!scan||Date.now()/1000-scan.zeit>1800)) return ' <span class="sdot err" title="Scan läuft nicht"></span>';
    if(k==='scan'){ const u=geraeteInfo().filter(x=>x.update===true).length; if(u) return ` <span class="tag warn snum" title="Geräte mit Update">${u}</span>`; }
    if(k==='daten'&&can('backup')&&backupWarnung()) return ' <span class="sdot err" title="Sicherung: Achtung"></span>';
    return ''; };
  const nav=G.map(([gn,L])=>`${gn?`<div class="sgruppe">${esc(gn)}</div>`:''}${L.map(([k,t,ic])=>`<button data-setsec="${k}" class="${setSec===k?'on':''}">${sIco(ic)}<span>${esc(t)}</span>${n(k)}</button>`).join('')}`).join('');
  const suche=`<div class="setsuche"><input type="search" id="setSucheFeld" placeholder="Einstellungen durchsuchen …" aria-label="Einstellungen durchsuchen" autocomplete="off" value="${esc(setSucheText)}"></div>`;
  return `<div class="setwrap${setListe?' liste':''}"><nav class="setnav" aria-label="Einstellungen">${suche}<div class="setnavliste">${setSucheText.trim()?setSucheErgebnisse():nav}</div></nav><div class="setmain">${setSeite(setSec)}</div></div>`;
}
/* Eine Seite: Überschrift, dann ihre Teile mit Zwischenüberschrift */
const teilAlsAbschnitt=(k,html)=>html.replace(/<button class="setzurueck" data-setliste>‹ Einstellungen<\/button>/,'')
  .replace(/<h2>([\s\S]*?)<\/h2>/,`<h3 class="setabschnitt" data-teil="${k}">$1</h3>`);
function setSeite(k){
  const G=setGruppen()[0][1], S=G.find(x=>x[0]===k)||G[0]; if(!S) return '';
  const [sk,titel,,teile]=S, info=(SET_SEITEN.find(x=>x[0]===sk)||[])[4]||'';
  if(teile.length===1) return teilHTML(teile[0]);
  if(sk==='protokolle'){ if(!teile.includes(protTeil)) protTeil=teile[0];
    const seg=(v,n)=>`<button data-protteil="${v}" class="${protTeil===v?'on':''}" aria-pressed="${protTeil===v}">${n}</button>`;
    return sKopf(titel,'Was am Netzplan geändert wurde und wer sich wann angemeldet hat.')+`<div class="seg" style="margin:0 0 6px">${seg('log','Änderungen am Plan')}${seg('login','Anmeldungen')}</div>`+teilAlsAbschnitt(protTeil,teilHTML(protTeil)); }
  const einklappen=(t,h)=>{ if(t!=='install') return h;   // lange Anleitungen: eingeklappt, die Suche klappt sie bei einem Treffer auf
    const m=h.match(/^([\s\S]*?<\/h3>(?:\s*<p class="sub setintro">[\s\S]*?<\/p>)?)([\s\S]*)$/); return m?m[1]+sMehr('Anleitungen anzeigen',m[2]):h; };
  const ohneDoppel=h=>h.replace(new RegExp(`<h3 class="setabschnitt"([^>]*)>${titel.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}</h3>(\\s*<p class="sub setintro">[\\s\\S]*?</p>)?`),'<span class="setabschnitt"$1 hidden></span>');   // Teil heißt wie die Seite: Überschrift nicht doppelt
  return sKopf(titel,info)+teile.map(t=>`<section class="setteil" data-teilwrap="${t}">${ohneDoppel(einklappen(t,teilAlsAbschnitt(t,teilHTML(t))))}</section>`).join('');
}
page.addEventListener('click',e=>{ const b=e.target.closest('[data-protteil]'); if(!b) return; protTeil=b.dataset.protteil; renderPage(); });
function teilHTML(k){
  if(k==='konto') return meinKontoHTML('konto');
  if(k==='anmeldung') return meinKontoHTML('anmeldung');
  if(k==='konten') return kontenHTML();
  if(k==='login') return loginHTML();
  if(k==='mail') return mailHTML();
  if(k==='zugriff') return zugriffSeiteHTML();
  if(k==='look') return sKopf('Darstellung','Farbe und Logo gelten für alle, hell oder dunkel nur für dieses Gerät.')+lookHTML();
  if(k==='general')
    return sKopf('Allgemein','Name des Netzplans und des Standorts.')+sKarte([
      sZeile('Titel','oben links, im Browser-Tab und in Mails',`<b>${esc(data.meta.title||'Netzplan')}</b>`,sKnopf('data-gx="title"')),
      sZeile('Hauptstandort','Name des Standorts im Plan',esc(data.meta.homeName||'Zuhause'),sKnopf('data-gx="home"'))]);
  if(k==='unbekannt'){ const fd=forgetDays();
    return sKopf('Unbekannte Geräte','Geräte aus dem Scan, die nicht im Plan eingetragen sind.')+sKarte([
      sZeile('Automatisch vergessen','nach so vielen Tagen offline',fd?`nach ${fd} Tagen`:'nie',can('einstellungen')?sKnopf('data-gx="forget"'):''),
      sZeile('Jetzt aufräumen','alle unbekannten Geräte entfernen, die gerade offline sind – übrig bleibt, was jetzt online ist',
        (()=>{const n=unknownHosts().filter(e=>!e.on).length; return n?`${n} offline`:'nichts aufzuräumen';})()+(data.meta.forgetBefore?` · zuletzt ${esc(agoTxt(+data.meta.forgetBefore))}`:''),
        can('einstellungen')?`<button data-gx="aufraeumen"${scan&&unknownHosts().some(e=>!e.on)?'':' disabled'}>Aufräumen</button>`:'')]); }
  if(k==='sources'){ const S=data.meta.sources||[];
    return sKopf('Datenquellen','Router und Controller liefern Namen, MAC-Adressen und Online-Status – auch von Geräten, die der Server selbst nicht sieht.')+
      sListe('Angebunden','<button class="link" data-srcadd="fritzbox">＋ Datenquelle</button>',S.map(srcCard),'Noch keine. Mit „＋ Datenquelle“ legst du eine FRITZ!Box, einen UniFi-Server oder ein SNMP-Gerät an.'); }
  if(k==='updates') return updatesHTML();
  if(k==='scan') return scanSeiteHTML();
  if(k==='backup') return backupHTML();
  if(k==='export'){ const imp=can('bearbeiten')&&can('einstellungen');
    return sKopf('Export & Drucken','Den Plan als Datei herunterladen oder ausdrucken.')+sKarte([
      sZeile('Daten exportieren','Geräte, Verbindungen, Netze und Einstellungen als JSON-Datei – ohne Passwörter','',sKnopf('data-act3="export"','Exportieren','')),
      imp?sZeile('Daten importieren','eine solche Datei einspielen – ersetzt die aktuellen Daten (vorher wird gefragt)','',sKnopf('data-act3="import"','Importieren …','')):'',
      sZeile('Drucken / PDF','Plan, IP-Liste und Geräte auf Papier oder als PDF','',sKnopf('data-act3="print"','Drucken','')) ])+
      `<p class="sub" style="font-size:12.5px">Für einen kompletten Umzug mit Konten und Bildern nimm lieber „Sicherung herunterladen“ unter <a href="#" data-setsec="backup">Sicherung</a>.</p>`; }
  if(k==='install') return installHTML();
  if(k==='version') return sKopf('Version & Update','Welche Version läuft, und wie du den Netzplan aktualisierst oder auf einen anderen Server bringst.')+sKarte([
      sZeile('Installiert','',`<b>Version ${esc(KONTO.version||'?')}</b>`,''),
      sZeile('Neue Version',updSuche&&updSuche.ok&&updSuche.vergleich>0&&updSuche.neu.aenderungen.length?esc(updSuche.neu.aenderungen.slice(0,3).join(' · ')):'von github.com/mellingsammy/netzplan',
        !updSuche?'<span class="sub">noch nicht gesucht</span>':updSuche.laeuft?'<span class="sub">wird gesucht …</span>':!updSuche.ok?`<span class="warnt">${esc(updSuche.error)}</span>`:updSuche.vergleich>0?`${sTag(false,'Version '+esc(updSuche.neu.version)+' verfügbar')}`:sTag(true,'aktuell'),
        updSuche&&updSuche.ok&&updSuche.vergleich>0?sKnopf('data-updgh','Jetzt aktualisieren','primary'):sKnopf('data-updsuche','Nach Updates suchen','')),
      autoUpd?sZeile('Automatisch aktualisieren',autoUpd.cfg.auto?'neue Versionen von GitHub werden nachts von selbst eingespielt':'aus – du spielst Updates selbst ein',
        autoUpd.cfg.auto?`${sTag(true,'an')} täglich ${String(autoUpd.cfg.stunde).padStart(2,'0')}:00 Uhr`:'aus',sKnopf('data-updauto')):(ladeAutoUpd(),sZeile('Automatisch aktualisieren','','<span class="sub">wird geladen …</span>','')),
      autoUpd&&autoUpd.status&&autoUpd.status.geprueft?sZeile('Zuletzt automatisch',autoUpd.status.meldung==='aktualisiert'?`von ${esc(autoUpd.status.von)} auf ${esc(autoUpd.status.nach)}`:'',
        autoUpd.status.meldung==='fehler'?`<span class="warnt">${esc(autoUpd.status.fehler||'Fehler')}</span>`:autoUpd.status.meldung==='aktualisiert'?`aktualisiert ${esc(agoTxt(autoUpd.status.zeit))}`:`geprüft ${esc(agoTxt(autoUpd.status.geprueft))} – aktuell`,''):'',
      /* eigene Installer-Datei einspielen = beliebigen Programmcode auf den Server bringen: nur Admins */
      KONTO.admin?sZeile('Update aus Datei','ohne Internet: die Installationshilfe oder eine Installer-Datei auswählen','',sKnopf('data-act3="update"','Datei wählen …','')):'',
      KONTO.admin?sZeile('Installationshilfe herunterladen','die laufende Version als eine Datei zum Doppelklicken – für eine neue Installation oder ein Update aus Datei, ohne deine Daten','',`<a class="btn" href="paket.php?installhilfe&amp;t=${encodeURIComponent(KONTO.csrf)}" download>Herunterladen</a>`):''])+serverKarteHTML()+`<p class="sub" style="margin-top:12px">Neu installieren oder umziehen: Anleitungen unter <a href="#" data-setsec="install">Installation</a>.</p>`;
  return sKopf('Änderungen','Alle Änderungen am Netzplan, neueste oben.')+logHTML();
}
function updatesHTML(){
  const L=geraeteInfo().slice().sort((a,b)=>(b.update===true)-(a.update===true)||(a.art==='controller')-(b.art==='controller')||String(a.name).localeCompare(String(b.name),'de'));
  const planDev=x=>data.devices.find(d=>ifacesOf(d).some(i=>x.mac&&nmac(i.mac)===x.mac))||data.devices.find(d=>ifacesOf(d).some(i=>x.ip&&i.ip===x.ip));
  const n=L.filter(x=>x.update===true).length;
  return sKopf('Geräte & Updates',`Modell, Firmware und Updates der Geräte, die deine Datenquellen kennen. Stand: ${scan?esc(agoTxt(scan.zeit)):'noch kein Scan'}.`)+
    (!L.length?`<div class="setcard sub">Noch keine Angaben. Sie kommen von den <a href="#" data-setsec="sources">Datenquellen</a> (FRITZ!Box, UniFi, SNMP) beim nächsten Scan-Lauf.</div>`:
    `${n?`<div class="warnbox"><b>${n}</b> ${n>1?'Updates stehen':'Update steht'} bereit.</div>`:'<div class="okbox">✓ Alles auf dem neuesten Stand, soweit die Quellen es melden.</div>'}
    <div class="tblwrap"><table class="iptbl" data-sortkey="upd"><thead><tr><th>Gerät</th><th>Modell</th><th>Firmware</th><th>Update</th><th>Läuft seit</th><th>Quelle</th></tr></thead><tbody>${L.map(x=>{const pd=planDev(x);
      return `<tr${pd?` data-sel-dev2="${esc(pd.id)}" style="cursor:pointer" title="Im Netzplan: ${esc(pd.name)}"`:''}><td><b>${esc(pd?pd.name:x.name||'?')}</b>${pd&&x.name&&x.name!==pd.name?` <span class="sub">(${esc(x.name)})</span>`:''}${!pd?' <span class="sub" title="Nicht im Netzplan eingetragen">· nicht im Plan</span>':''}<div class="sub mono" style="font-size:11.5px">${esc(x.ip||'')}${x.mac?' · '+esc(x.mac):''}</div></td>
        <td>${esc(x.art==='controller'?x.modell||'Dienst':x.modell||'—')}</td><td class="mono">${esc(x.firmware||'—')}</td><td>${updTag(x)||'<span class="sub">unbekannt</span>'}</td><td data-sv="${x.laufzeit??''}">${esc(dauerTxt(x.laufzeit))||'—'}</td><td class="sub">${esc(srcName(x.quelle))}</td></tr>`;}).join('')}</tbody></table></div>`); }
function zugriffSeiteHTML(){
  const ids=Array.isArray(data.meta.editNets)?data.meta.editNets:[data.nets[0]&&data.nets[0].id];
  const erlaubt=data.nets.filter(nn=>ids.includes(nn.id));
  let h=sKopf('Erreichbarkeit','Wer den Netzplan überhaupt öffnen kann – und aus welchen Netzen geändert werden darf. Aus dem Internet ist er nie erreichbar.');
  if(KONTO.admin&&!KONTO.qr){
    if(!zugriffCfg){ ladeZugriff(); h+=sKarte([sZeile('Erreichbar aus','','<span class="sub">wird geladen …</span>','')],'Wer den Netzplan öffnen kann'); }
    else if(zugriffCfg.fehler) h+=`<div class="errbox">${esc(zugriffCfg.fehler)}</div>`;
    else h+=sKarte([sZeile('Erreichbar aus','alle anderen bekommen „Zugriff verweigert“',zugriffCfg.netze.map(x=>`<span class="tag mono">${esc(x)}</span>`).join(' '),sKnopf('data-zg="1"')),
      sZeile('Deine Adresse','',`<span class="mono">${esc(zugriffCfg.ip)}</span>`,''),
      sZeile('Gemeinsame Adressen','z. B. Firewall oder Reverse Proxy, hinter denen mehrere Geräte stecken – dort sperrt ein Vertipper nur das Konto, nicht die Adresse',
        `${(zugriffCfg.geteilt||[]).map(x=>`<span class="tag mono">${esc(x)}</span>`).join(' ')||'<span class="sub">keine</span>'}${zugriffCfg.geteilt_auto?' <span class="sub">(automatisch: Router der Netze)</span>':''}`,sKnopf('data-zgt="1"')),
      zugriffCfg.apache?'':sZeile('Achtung','','<span class="warnt">Der Webserver scheint die .htaccess nicht zu beachten (z. B. nginx) – dann wirkt „Erreichbar aus“ nicht.</span>','')],'Wer den Netzplan öffnen kann');
  }
  h+=sKarte([sZeile('Bearbeiten erlaubt aus','aus anderen Netzen kann man den Plan nur ansehen',erlaubt.map(nn=>`<span class="ndot" style="background:${esc(nn.color)}"></span>${esc(nn.name)}`).join(', ')||'—',sKnopf('data-zx="edit"'))],'Wer ändern darf');
  return h; }
function scanSeiteHTML(){
  const alt=scan?Date.now()/1000-scan.zeit:Infinity, laeuft=scan&&alt<=1800;
  const stat=!scan?`<div class="errbox"><b>Der Scan läuft noch nicht.</b> Ohne das Skript auf dem Server gibt es keinen Online-Status, keine Datenquellen und keine Sicherung. Der Plan selbst funktioniert trotzdem.</div>`
    :!laeuft?`<div class="errbox"><b>Seit ${esc(seitTxt(scan.zeit))} nicht mehr gelaufen.</b> Normal ist alle ${scanAbstand()} Minuten. Ist die Aufgabe noch aktiviert? Läuft der Server?</div>`:'';
  let h=sKopf('Netzwerk-Scan',`Ein Skript auf dem Server prüft alle ${scanAbstand()} Minuten, welche Geräte online sind, fragt die Datenquellen ab und macht die Sicherung. Mit „Jetzt scannen“ läuft es sofort.`)+stat;
  if(scan) h+=sKarte([sZeile('Status','',laeuft?sTag(true,'✓ läuft'):sTag(false,'läuft nicht'),scanKnopf()),
    sZeile('Wie oft',scan.abstand_einstellbar?'auf diesem Server einstellbar':'auf diesem Server fest (Aufgabenplaner bzw. Cron)',`alle ${scanAbstand()} Minuten`,scan.abstand_einstellbar&&can('einstellungen')?sKnopf('data-scanabst'):''),
    sZeile('Letzter Lauf','',`${esc(agoTxt(scan.zeit))}${scan.dauer!=null?` <span class="sub">· dauerte ${scan.dauer} s</span>`:''}`,''),
    sZeile('Geräte online','',String(scan.online.length),''),
    sZeile('Gescannte Netze','welche, stellst du unter Netze ein',esc((scan.netze||[scan.subnetz+'.0/24']).join(', ')),`<a href="#" class="link" data-goview="nets">Netze</a>`),
    scan.python===false?sZeile('Python 3','','<span class="warnt">fehlt auf dem Server – ohne Python keine Datenquellen, keine Namen, keine Sicherung</span>',''):''] );
  if(can('einstellungen')) h+=sMehr(laeuft?'Anleitung zum Einrichten (läuft schon)':'So richtest du den Scan ein',skriptAnleitungHTML(),!laeuft);
  return h; }
let loginFilter='anm';
function loginHTML(){
  if(!protokoll){ ladeProtokoll(); return sKopf('Anmeldungen')+'<p class="sub">Wird geladen …</p>'; }
  if(protokoll.fehler) return sKopf('Anmeldungen')+`<div class="errbox">${esc(protokoll.fehler)}</div>`;
  const alle=protZusammen(protokoll.eintraege), E=alle.filter(x=>loginFilter==='alle'||(loginFilter==='anm')===istAnmeldung(x.text)).slice(0,150);
  const seg=(v,n)=>`<button data-lf="${v}" class="${loginFilter===v?'on':''}" aria-pressed="${loginFilter===v}">${n}</button>`;
  let h=sKopf('Anmeldungen','Wer sich wann angemeldet hat – und wer an Konten und Zugängen etwas geändert hat.');
  if(protokoll.gesperrt.length) h+=`<div class="warnbox zwarn"><span>Gesperrt nach zu vielen Fehlversuchen: ${protokoll.gesperrt.map(g=>esc(g.was.replace(/^ip:/,'IP ').replace(/^konto:/,'Konto '))+' bis '+esc(new Date(g.bis*1000).toLocaleTimeString('de-DE',{hour:'2-digit',minute:'2-digit'}))+' Uhr').join(', ')}</span><button data-kentsperren>Sperren aufheben</button></div>`;
  h+=`<div class="seg" style="margin:0 0 4px">${seg('anm','Anmeldungen')}${seg('aend','Änderungen')}${seg('alle','Alle')}</div>`;
  h+=sListe(loginFilter==='anm'?'Anmeldungen':loginFilter==='aend'?'Änderungen an Konten und Zugängen':'Alle Einträge',`<span class="sub" style="font-size:12.5px">${E.length}</span>`,
    E.map(x=>sEintrag(`${x.name?`${esc(x.name)} · `:''}${protTitel(x)}`,`${esc(x.geraet)} · <span class="mono">${esc(x.ip)}</span>${x.ueber?' · über die Firewall':''}`,`<span class="sub zzeit">${dZeit(x.zeit)}</span>`)),'Keine Einträge.');
  return h; }
page.addEventListener('click',e=>{ const b=e.target.closest('[data-lf]'); if(!b) return; loginFilter=b.dataset.lf; renderPage(); });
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
function logHTML(){
  if(!data.log.length) return '<p class="sub">Noch keine Änderungen protokolliert. Jede Änderung im Bearbeiten-Modus landet hier.</p>';
  return `<div class="setcard zk logkarte">`+
    data.log.slice().reverse().map(l=>`<div class="logitem"><time>${fmtTime(l.t)}</time>${esc(l.msg)}</div>`).join('')+`</div>`;
}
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
function swOrder(){const ids=[...page.querySelectorAll('[data-swid]')].map(e=>e.dataset.swid); return ids;}
function setSwOrder(ids){data.meta.switchOrder=ids; setDirty(true); renderPage();}
page.addEventListener('click',e=>{const b=e.target.closest('[data-swmove]'); if(!b) return;
  const ids=swOrder(), i=ids.indexOf(b.dataset.swmove), j=i+(+b.dataset.dir); if(j<0||j>=ids.length) return;
  [ids[i],ids[j]]=[ids[j],ids[i]]; setSwOrder(ids);});
let swDrag=null;
page.addEventListener('dragstart',e=>{const b=e.target.closest('[data-swid]'); if(!b||e.target.closest('select')) return; swDrag=b.dataset.swid; b.classList.add('dragging'); e.dataTransfer.effectAllowed='move'; try{e.dataTransfer.setData('text/plain',swDrag);}catch{}});
page.addEventListener('dragover',e=>{const b=e.target.closest('[data-swid]'); if(!swDrag||!b) return; e.preventDefault();
  page.querySelectorAll('.dropabove,.dropbelow').forEach(x=>x.classList.remove('dropabove','dropbelow'));
  if(b.dataset.swid===swDrag) return; const r=b.getBoundingClientRect(); b.classList.add(e.clientY<r.top+r.height/2?'dropabove':'dropbelow');});
page.addEventListener('drop',e=>{const b=e.target.closest('[data-swid]'); if(!swDrag||!b) return; e.preventDefault();
  const ids=swOrder().filter(x=>x!==swDrag), r=b.getBoundingClientRect(); let i=ids.indexOf(b.dataset.swid); if(i<0){swDrag=null;renderPage();return;}
  if(e.clientY>=r.top+r.height/2) i++; ids.splice(i,0,swDrag); swDrag=null; setSwOrder(ids);});
/* Netze in der Liste per Ziehen sortieren */
let netDrag=null;
page.addEventListener('dragstart',e=>{const g=e.target.closest('[data-netgrip]'); if(!g) return; netDrag=g.dataset.netgrip; g.closest('tr').classList.add('dragging'); e.dataTransfer.effectAllowed='move'; try{e.dataTransfer.setData('text/plain',netDrag); e.dataTransfer.setDragImage(g.closest('tr'),20,16);}catch{}});
page.addEventListener('dragover',e=>{const r=e.target.closest('tr[data-netid]'); if(!netDrag||!r) return; e.preventDefault();
  page.querySelectorAll('.dropabove,.dropbelow').forEach(x=>x.classList.remove('dropabove','dropbelow'));
  if(r.dataset.netid===netDrag) return; const b=r.getBoundingClientRect(); r.classList.add(e.clientY<b.top+b.height/2?'dropabove':'dropbelow');});
page.addEventListener('drop',e=>{const r=e.target.closest('tr[data-netid]'); if(!netDrag||!r) return; e.preventDefault();
  const n=netById(netDrag), rest=data.nets.filter(x=>x!==n), b=r.getBoundingClientRect(); let i=rest.findIndex(x=>x.id===r.dataset.netid); netDrag=null;
  if(!n||i<0){renderPage(); return;} if(e.clientY>=b.top+b.height/2) i++; rest.splice(i,0,n);
  if(rest.some((x,k)=>x!==data.nets[k])){ data.nets=rest; syncMeta(); logEntry(`Netze umsortiert (${n.name})`); setDirty(true); renderSide(); }
  renderPage();});
page.addEventListener('dragend',()=>{netDrag=null; page.querySelectorAll('tr.dragging,tr.dropabove,tr.dropbelow').forEach(x=>x.classList.remove('dragging','dropabove','dropbelow'));});
page.addEventListener('dragend',()=>{swDrag=null; page.querySelectorAll('.dragging,.dropabove,.dropbelow').forEach(x=>x.classList.remove('dragging','dropabove','dropbelow'));});
page.addEventListener('change',e=>{
  if(e.target.id==='freeCb'){showFree=e.target.checked;renderPage();return;}
  if(e.target.dataset.srcon){const q=(data.meta.sources||[]).find(x=>x.id===e.target.dataset.srcon); if(!q) return; if(e.target.checked) delete q.enabled; else q.enabled=false;
    logEntry(`Datenquelle ${q.name}: ${e.target.checked?'aktiv':'abgeschaltet'}`); commitSettings(`„${q.name}“ ${e.target.checked?'aktiviert':'abgeschaltet'}`); renderPage(); return;}
  const nf=e.target.dataset.netf; if(nf){const [id,f]=nf.split(':'), n=netById(id); if(!n) return;
    let v=e.target.type==='checkbox'?e.target.checked:e.target.value.trim();
    if(f==='vlan'&&v!==''&&!(/^\d+$/.test(v)&&+v>=1&&+v<=4094)){toast('VLAN-ID muss zwischen 1 und 4094 liegen',true); e.target.value=n.vlan||''; return;}
    if(f==='subnet'&&v&&!cidr(v)){toast('Subnetz bitte so eintragen: 192.168.20.0/24',true);}
    if(f==='subnet'&&cidr(v)){const c=cidr(v); v=numIp(c.base)+'/'+c.bits;}
    if(f==='dhcp'&&v&&!netDhcp({subnet:n.subnet,dhcp:v})){toast('DHCP bitte als „100-199“ oder „192.168.20.100-192.168.20.199“',true); e.target.value=n.dhcp||''; return;}
    if(n[f]===v) return; const old=n[f]; n[f]=v; if(f==='name'&&!v) n.name='Netz';
    syncMeta(); logEntry(`Netz ${n.name}: ${({name:'Name',vlan:'VLAN',subnet:'Subnetz',gw:'Gateway',dhcp:'DHCP',color:'Farbe',site:'Standort',scan:'Scannen',notes:'Notiz'})[f]||f} ${f==='scan'?(v?'an':'aus'):`${old||'—'} → ${v||'—'}`}`);
    setDirty(true); renderPage(); renderSide(); return;}
  if(e.target.matches('[data-attach]')&&e.target.value){attachHost(e.target.dataset.attach,e.target.value);return;}
  if(e.target.dataset.swvlan){const sw=dev(e.target.dataset.swvlan); if(e.target.checked) sw.vlanok=true; else delete sw.vlanok;
    logEntry(`${sw.name}: VLAN-fähig ${e.target.checked?'an':'aus'}`); setDirty(true); renderPage(); return;}
  if(e.target.dataset.pvu){const [id,port]=e.target.dataset.pvu.split(':'), sw=dev(id); sw.portvlan??={}; const pc=sw.portvlan[port]??={u:'1',t:[]};
    pc.u=e.target.value; pc.t=(pc.t||[]).filter(v=>v!==pc.u); if(pc.u==='1'&&!pc.t.length) delete sw.portvlan[port];
    logEntry(`${sw.name} Port ${port}: untagged VLAN ${pc.u}`); setDirty(true); renderPage(); return;}
  if(e.target.dataset.pvt){const [id,port,v]=e.target.dataset.pvt.split(':'), sw=dev(id); sw.portvlan??={}; const pc=sw.portvlan[port]??={u:'1',t:[]};
    pc.t=(pc.t||[]).filter(x=>x!==v); if(e.target.checked) pc.t.push(v); pc.t.sort((a,b)=>+a-+b); if(effU(pc)==='1'&&!pc.t.length) delete sw.portvlan[port];
    logEntry(`${sw.name} Port ${port}: VLAN ${v} getaggt ${e.target.checked?'an':'aus'}`); setDirty(true); renderPage(); return;}
  const ps=e.target.closest('.portsel'); if(!ps) return;
  const sw=dev(ps.dataset.sw), port=ps.dataset.port, v=ps.value;
  const side=l=>l.from===sw.id?'portA':'portB';
  /* Port erst überall freigeben, dann neu belegen */
  for(const l of data.links) if((l.from===sw.id||l.to===sw.id)&&(l.kind==='lan'||l.kind==='fiber')&&String(l[side(l)]||'').trim()===port) l[side(l)]='';
  if(v.startsWith('l:')){const l=link(v.slice(2)); l[side(l)]=port; logEntry(`${sw.name} Port ${port}: ${dev(l.from===sw.id?l.to:l.from).name}`);}
  else if(v.startsWith('d:')){const d=dev(v.slice(2)); data.links.push({id:uid('l'),from:sw.id,to:d.id,kind:'lan',portA:port,portB:'',cable:'',notes:'',checked:true}); logEntry(`${sw.name} Port ${port}: ${d.name} neu angeschlossen`);}
  else logEntry(`${sw.name} Port ${port}: frei`);
  setDirty(true); renderPage(); renderCanvas();
});

/* Links „Einstellungen“ aus der Seitenleiste (z. B. Backup-Warnung) */
side.addEventListener('click',e=>{ const s=e.target.closest('[data-setsec]'); if(!s) return; e.preventDefault(); setSec=s.dataset.setsec; setListe=false; view='settings'; renderAll(); });

/* ---------- Server-Skript: Status und Anleitung zum Einrichten ---------- */
let srvOrdner=null, skriptOS='synology';
async function loadOrdner(){ if(srvOrdner!==null) return; srvOrdner='';
  try{const r=await fetch('save.php?action=pfad',{method:'POST'}); const j=await r.json(); if(j.ok&&j.ordner){srvOrdner=j.ordner; if(setZeigt('scan')) renderPage();}}catch{} }
/* ---------- Installation: Anleitungen für alle Wege an einer Stelle ---------- */
const NP_REPO='https://github.com/mellingsammy/netzplan', NP_PROXMOX=`bash -c "$(wget -qLO - https://raw.githubusercontent.com/mellingsammy/netzplan/main/proxmox/netzplan.sh)"`;
/* Server neu starten / herunterfahren – nur auf einem Server „nur für den Netzplan“ (tools/eigener_server.sh), nur Admins */
let srvBefehl=null;
async function ladeSrvBefehl(){ srvBefehl={laedt:true}; try{ const r=await fetch('aktion.php?server'); srvBefehl=await r.json(); }catch{ srvBefehl={ok:false}; } if(setZeigt('version')) renderPage(); }
function serverKarteHTML(){
  if(!KONTO.admin||KONTO.qr) return '';
  if(!srvBefehl){ ladeSrvBefehl(); return ''; }
  if(!srvBefehl.ok||!srvBefehl.moeglich) return '';
  return sKarte([sZeile('Neu starten','der Netzplan ist dabei etwa eine Minute nicht erreichbar','',sKnopf('data-srvbef="neustart"','Neu starten','')),
    sZeile('Herunterfahren','danach ist der Netzplan aus, bis du den Container bzw. die VM in Proxmox wieder startest','',sKnopf('data-srvbef="aus"','Herunterfahren','danger'))],'Server');
}
page.addEventListener('click',async e=>{ const b=e.target.closest('[data-srvbef]'); if(!b) return; const art=b.dataset.srvbef;
  const ok=await uiDialog({title:art==='aus'?'Server herunterfahren?':'Server neu starten?',
    text:art==='aus'?'Der Container bzw. die VM wird ausgeschaltet. Der Netzplan ist danach nicht mehr erreichbar – wieder einschalten geht nur in Proxmox (Start).':'Der Server startet neu. Nach etwa einer Minute ist der Netzplan wieder da – die Seite bitte dann neu laden.',
    ok:art==='aus'?'Herunterfahren':'Neu starten',danger:true});
  if(!ok) return;
  try{ const r=await fetch('aktion.php?server',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({art})}); const j=await r.json(); if(!j.ok) throw new Error(j.error||'Fehler');
    toast(art==='aus'?'Server wird heruntergefahren …':'Server startet neu – in einer Minute die Seite neu laden'); }
  catch(err){ if(err.message) toast(err.message,true); } });
function installHTML(){
  const box=(t,what)=>`<div class="cmdbox"><code class="mono">${esc(t)}</code><button data-copy="${esc(t)}" data-copywhat="${esc(what||'Befehl')}">Kopieren</button></div>`;
  const inst=`${NP_REPO}/raw/main/dist/netzplan-installer.php`;
  if(srvOrdner===null) loadOrdner();
  const ord=(scan&&scan.ordner)||srvOrdner||'/volume1/web/Netzplan';
  const lnx=[['Programme installieren','sudo apt update && sudo apt install -y apache2 libapache2-mod-php php-curl php-mbstring python3 iputils-ping wget cron'],
    ['.htaccess erlauben',"sudo a2enmod headers rewrite && sudo sed -i '/<Directory \\/var\\/www\\/>/,/<\\/Directory>/ s/AllowOverride None/AllowOverride All/' /etc/apache2/apache2.conf"],
    ['Installer laden',`wget -O /tmp/netzplan-installer.php ${inst}`],
    ['Netzplan installieren','sudo rm -f /var/www/html/index.html && sudo php /tmp/netzplan-installer.php --ziel /var/www/html'],
    ['Rechte setzen, Webserver neu starten','sudo chown -R www-data:www-data /var/www/html && sudo systemctl restart apache2'],
    ['Netzwerk-Scan alle 10 Minuten',"echo '0-59/10 * * * * root bash /var/www/html/tools/netzplan_scan.sh >/dev/null 2>&1' | sudo tee /etc/cron.d/netzplan"]];
  const proxmox=`<ol class="steps">
      <li>In Proxmox links den <b>Server (Node)</b> anklicken → oben <b>„&gt;_ Shell“</b>.${bspBild('px_shell')}</li>
      <li>Diese Zeile einfügen und Enter drücken:${box(NP_PROXMOX)}${bspBild('px_befehl')}</li>
      <li>Das Skript fragt nacheinander: <b>Container oder VM</b> (Container reicht, ist kleiner und schneller – 512 MB Arbeitsspeicher und 4 GB Speicherplatz genügen), <b>ID</b> und <b>Name</b> (die Vorschläge passen meist), <b>Root-Passwort</b> (zweimal – damit meldest du dich später an der Konsole an), <b>Bridge</b> (das Netz, dessen Geräte der Netzplan sehen soll), <b>feste IP</b> mit Netzmaske und Gateway (empfohlen) oder DHCP, optional <b>VLAN</b>, dann <b>Speicher</b> und <b>Größe</b>.${bspBild('px_frage')}</li>
      <li>Nach der Zusammenfassung „Ja“: Das Skript legt alles an, installiert den Netzplan, richtet den Netzwerk-Scan ein (alle 10 Minuten) und erlaubt, den Container bzw. die VM aus dem Netzplan neu zu starten und herunterzufahren.</li>
      <li>Am Ende steht die Adresse da, z. B. <span class="mono">http://192.168.1.50/</span> – im Browser öffnen, der Einrichtungsassistent führt durch den Rest. Später zeigt die <b>Konsole</b> des Containers bzw. der VM in Proxmox die Adresse jederzeit wieder an, dazu Version und Zustand.${bspBild('px_fertig')}${bspBild('px_konsole')}</li></ol>
    <p class="sub">Updates kommen danach wie gewohnt über <a href="#" data-setsec="version">Version &amp; Update</a>.</p>`;
  const synology=`<ol class="steps">
      <li><b>Paket-Zentrum</b>: nach „web“ suchen → <b>Web Station</b> installieren. Dann Web Station → <b>Überblick</b>: „Apache HTTP Server 2.4“ und „PHP 8.2“ müssen auf „Normal“ stehen, sonst über das Symbol rechts installieren.${bspBild('syn_paket')}${bspBild('syn_ueberblick')}</li>
      <li><b>File Station</b> → <span class="mono">web</span> → <b>Erstellen → Ordner erstellen</b> (nicht „Freigegebenen Ordner“) → z. B. <span class="mono">Netzplan</span>.${bspBild('syn_ordner')}</li>
      <li>Rechtsklick auf den Ordner → <b>Eigenschaften → Berechtigung → Erstellen</b>: Gruppe <b>http</b>, Typ Zulassen, Anwenden auf Alle, <b>Lesen</b> und <b>Schreiben</b> anhaken → Fertig. Dann unten „Auf diesen Ordner, die Unterordner und Dateien anwenden“ anhaken → Speichern. („http“ mit nur „Lesen“ reicht nicht.)${bspBild('syn_rechte')}${bspBild('syn_rechte2')}</li>
      <li><b>Web Station → Skript-Spracheinstellungen</b> → Reiter PHP → das Profil markieren, das du beim Webdienst wählst (frische NAS: „Default Profile“) → <b>Bearbeiten → Erweiterungen</b> → <b>curl</b> anhaken → Speichern. Nötig für Updates von GitHub, Google-Mail und Geräte-Neustarts.${bspBild('syn_curl')}</li>
      <li><b>Web Station → Webdienst → Erstellen</b>: „Website für native Skript-Sprachen“, Dienst <b>PHP 8.2</b> + das <b>PHP-Profil</b> von eben → Name „Netzplan“, Dokument-Root <span class="mono">web/Netzplan</span>, <b>HTTP-Backend-Server auf „Apache HTTP Server 2.4“ umstellen</b> (steht anfangs auf Nginx – nur Apache beachtet die Schutzregeln des Netzplans) → Erstellen; die Frage nach der Leseberechtigung der HTTP-Gruppe mit OK bestätigen.${bspBild('syn_dienst1')}${bspBild('syn_dienst2')}${bspBild('syn_dienst3')}</li>
      <li><b>Webportal anlegen</b> (DSM fragt meist direkt danach, sonst Web Station → Webportal → Erstellen → <b>„Webdienstportal“</b>): Dienst = „Netzplan“, Portaltyp <b>Portbasiert</b> (statt „Namensbasiert“), bei Port den <b>Haken „HTTP“</b> setzen und z. B. <b>7777</b> eintragen, Rest so lassen → Erstellen.${bspBild('syn_portaltyp')}${bspBild('syn_portal')}</li>
      <li>Die <a href="${esc(inst)}" target="_blank" rel="noopener">Installer-Datei von GitHub</a> herunterladen und mit der File Station in den Ordner legen.</li>
      <li>Im Browser öffnen: <span class="mono">http://&lt;IP-der-NAS&gt;:&lt;Port&gt;/netzplan-installer.php</span> → „Installieren“ → Einrichtungsassistent.${bspBild('syn_browser')}</li>
      <li><b>Netzwerk-Scan einrichten</b> – ohne ihn gibt es keine Online-Punkte, Datenquellen, Sicherungen und automatischen Updates: <b>Systemsteuerung → Aufgabenplaner → Erstellen → Geplante Aufgabe → Benutzerdefiniertes Skript</b>. Reiter Allgemein: Benutzer <b>root</b>. Reiter Zeitplan: Täglich, Start 00:00, <b>„Weiterhin innerhalb desselben Tages ausführen“</b> anhaken, <b>Alle 10 Minuten</b>, <b>Letzte Ausführungszeit 23:50</b>.
        <div class="warnbox">⚠ <b>Letzte Ausführungszeit unbedingt auf 23:50 stellen</b> – bleibt sie auf 00:00, läuft der Scan nur einmal am Tag.</div>
        Reiter Aufgabeneinstellungen → Feld „Benutzerdefiniertes Skript“: <b>diesen Befehl kopieren und einfügen</b> (er enthält schon den Ordner dieses Netzplans):${box(`bash ${ord}/tools/netzplan_scan.sh`)}
        Mit OK speichern und die Warnung zur Root-Berechtigung mit <b>OK</b> bestätigen.${bspBild('syn_aufgabe0')}${bspBild('syn_aufgabe1')}${bspBild('syn_aufgabe2')}${bspBild('syn_aufgabe3')}${bspBild('syn_warnung')}</li>
      <li>Optional <b>HTTPS mit eigenem Namen</b> (eigene Domain nötig):
        <b>a)</b> Der Name muss im Heimnetz auf die NAS zeigen – DNS-Eintrag beim Domain-Anbieter oder im Router/Pi-hole; bei einer FRITZ!Box den Namen beim <b>DNS-Rebind-Schutz</b> als Ausnahme eintragen.
        <b>b)</b> <b>Systemsteuerung → Sicherheit → Zertifikat → Hinzufügen → „Zertifikat von Let’s Encrypt abrufen“</b> → Domainname, E-Mail. Let’s Encrypt prüft über Port 80 aus dem Internet (Weiterleitung im Router nötig, auch zum Verlängern); mit einem vorhandenen Zertifikat für <span class="mono">*.beispiel.de</span> entfällt das.
        <b>c)</b> <b>Anmeldeportal → Erweitert → Reverse Proxy → Erstellen</b>: Quelle HTTPS, Hostname, Port 443, HSTS an, <b>Zugangskontrollprofil „nur Heimnetz“</b> → Ziel HTTP, <span class="mono">localhost</span>, Port <b>7777</b>.
        <b>d)</b> <b>Sicherheit → Zertifikat → Einstellungen</b> → in der Zeile des neuen Namens das Zertifikat auswählen → OK.${bspBild('syn_zert1')}${bspBild('syn_zert2')}${bspBild('syn_proxy')}${bspBild('syn_zert3')}</li></ol>`;
  const linux=`<p class="sub" style="margin-top:0">Debian, Ubuntu oder Raspberry Pi OS – per SSH am Server, nacheinander:</p>
      <ol class="steps">${lnx.map(([t,c])=>`<li>${esc(t)}:${box(c)}</li>`).join('')}
      <li>Im Browser <span class="mono">http://&lt;IP-des-Servers&gt;/</span> öffnen → Einrichtungsassistent.</li>
      <li><i>Nur wenn das Gerät allein für den Netzplan da ist</i> (z. B. ein Raspberry Pi nur dafür – nicht, wenn darauf noch Pi-hole, Home Assistant o. Ä. laufen): Neustart und Herunterfahren aus dem Netzplan erlauben, danach unter Version &amp; Update. Rückgängig mit <span class="mono">--aus</span>:${box('sudo bash /var/www/html/tools/eigener_server.sh')}</li></ol>`;
  const pxbak=`<p class="sub" style="margin-top:0">Am sichersten: Proxmox sichert den ganzen Container bzw. die ganze VM – samt Netzplan, Einstellungen und Konten. Läuft bei dir schon eine Sicherung „aller“ Gäste, ist der Netzplan automatisch dabei.</p>
    <ol class="steps">
      <li>Falls noch kein Sicherungsziel da ist: <b>Rechenzentrum → Speicher → Hinzufügen</b> → „SMB/CIFS“ (Synology-Freigabe) oder „NFS“, bei <b>Inhalt</b> „VZDump-Sicherungsdatei“ auswählen.</li>
      <li><b>Rechenzentrum → Backup → Hinzufügen</b>: Speicher = dieses Ziel, Zeitplan z. B. täglich 02:00, Auswahl „Alle“ oder nur den Netzplan, Modus <b>Snapshot</b> (läuft ohne Unterbrechung).${bspBild('px_backup')}</li>
      <li>Reiter <b>Aufbewahrung</b>: z. B. 7 tägliche und 4 wöchentliche behalten.</li>
      <li>Zurückholen: den Container bzw. die VM anklicken → <b>Backup</b> → Stand auswählen → <b>Wiederherstellen</b>.</li>
      <li>Zusätzlich lohnt die Netzplan-eigene <a href="#" data-setsec="backup">Sicherung</a> (dort „Übernehmen“ drücken): Mit ihr holst du einzelne ältere Stände des Plans zurück, ohne den ganzen Container zurückzusetzen.</li></ol>`;
  const umzug=`<ol class="steps">
      <li>Im alten Netzplan unter <a href="#" data-setsec="backup">Sicherung</a> → „Herunterladen“ (mit den Passwörtern der Datenquellen, wenn du sie mitnehmen willst).${bspBild('np_sicherung')}</li>
      <li>Den neuen Server mit einem der Wege oben einrichten, bis der Einrichtungsassistent erscheint.</li>
      <li>Im Assistenten <b>„Sicherung einspielen“</b> wählen und die Datei hochladen – Plan, Bilder, Konten und Einstellungen sind dann wieder da.${bspBild('np_einspielen')}</li>
      <li>Den alten Netzplan abschalten bzw. seinen Ordner löschen, damit nicht zwei Stände nebeneinander laufen.</li></ol>`;
  const notfall=`<ol class="steps">
      <li>Per SSH auf den Server (Synology: Systemsteuerung → Terminal &amp; SNMP → SSH aktivieren).</li>
      <li>Konten anzeigen:${box(`sudo python3 ${ord}/tools/notfall_zugang.py`)}</li>
      <li>Notfall-Code für dein Konto erzeugen (NAME ersetzen, 1 Stunde gültig):${box(`sudo python3 ${ord}/tools/notfall_zugang.py NAME`)}<span class="sub">Nur gesperrt nach Fehlversuchen? Dann reicht <span class="mono">--entsperren</span> statt NAME.</span></li>
      <li>Im Browser <span class="mono">…/anmelden.php?notfall</span> öffnen, den Code eingeben, neues Passwort setzen und die Code-App neu einrichten.</li></ol>`;
  const hilfe=KONTO.admin&&!KONTO.qr?sKarte([sZeile('Installationshilfe','eine Datei zum Doppelklicken: führt Schritt für Schritt durch die Installation und enthält den Installer – auch ohne Internet','',
      `<a class="btn" href="paket.php?installhilfe&amp;t=${encodeURIComponent(KONTO.csrf)}" download>Herunterladen</a>`)]):'';
  return sKopf('Installation','Anleitungen für alle Wege, den Netzplan einzurichten oder umzuziehen. Abschnitt antippen zum Aufklappen.')+hilfe+
    sMehr('Proxmox – Container oder VM (am einfachsten)',proxmox)+
    sMehr('Synology NAS',synology)+
    sMehr('Linux-Server oder Raspberry Pi',linux)+
    sMehr('Sicherung bei Proxmox',pxbak)+
    sMehr('Auf einen anderen Server umziehen',umzug)+
    sMehr('Zugang verloren (Notfall)',notfall)+
    `<p class="sub" style="margin-top:14px">Alles auch auf <a href="${NP_REPO}" target="_blank" rel="noopener">GitHub</a> nachzulesen.</p>`;
}
function skriptAnleitungHTML(){
  const ord=(scan&&scan.ordner)||srvOrdner||''; if(!ord) loadOrdner();
  const O=ord||'/volume1/web/Netzplan', cmd=`bash ${O}/tools/netzplan_scan.sh`;
  const box=(t,what)=>`<div class="cmdbox"><code class="mono">${esc(t)}</code><button data-copy="${esc(t)}" data-copywhat="${esc(what)}">Kopieren</button></div>`;
  const seg=(v,n)=>`<button data-skos="${v}" class="${skriptOS===v?'on':''}">${n}</button>`;
  const syn=`<ol class="steps">
      <li>Im DSM: <b>Systemsteuerung → Aufgabenplaner</b> → <b>Erstellen → Geplante Aufgabe → Benutzerdefiniertes Skript</b>.${bspBild('syn_aufgabe0')}</li>
      <li>Reiter <b>Allgemein</b>: Vorgang <b>Netzplan-Scan</b>, Benutzer <b>root</b>, „Aktiviert“ angehakt.<br><span class="sub">root ist nötig, damit das Skript pingen und die MAC-Adressen lesen kann.</span>${bspBild('syn_aufgabe1')}</li>
      <li>Reiter <b>Zeitplan</b>: „An folgenden Tagen ausführen“ → <b>Täglich</b> · Start <b>00:00</b> · <b>„Weiterhin innerhalb desselben Tages ausführen“</b> anhaken · Wiederholen <b>Alle 10 Minuten</b> · <b>Letzte Ausführungszeit 23:50</b>.
        <div class="warnbox">⚠ <b>Letzte Ausführungszeit unbedingt auf 23:50 stellen</b> – bleibt sie auf 00:00, läuft der Scan nur einmal am Tag.</div>${bspBild('syn_aufgabe2')}</li>
      <li>Reiter <b>Aufgabeneinstellungen</b> → Feld „Benutzerdefiniertes Skript“: <b>diesen Befehl kopieren und einfügen</b> – er enthält schon den richtigen Ordner:${box(cmd,'Befehl')}${bspBild('syn_aufgabe3')}</li>
      <li><b>OK</b> und die Warnung zur Root-Berechtigung mit <b>OK</b> bestätigen. Dann die Aufgabe in der Liste markieren und einmal <b>Ausführen</b> klicken. Nach etwa einer Minute steht oben „✓ Läuft“.${bspBild('syn_warnung')}</li></ol>`;
  const lin=`<ol class="steps">
      <li>Auf dem Server als root eine Datei anlegen: <span class="mono">/etc/cron.d/netzplan</span> mit diesem Inhalt:${box(`*/10 * * * * root ${cmd} >/dev/null 2>&1`,'Cron-Zeile')}</li>
      <li>Oder per <span class="mono">sudo crontab -e</span> diese Zeile ergänzen:${box(`*/10 * * * * ${cmd} >/dev/null 2>&1`,'Crontab-Zeile')}</li>
      <li>Einmal von Hand starten zum Testen (zeigt, was gefunden wird):${box(`sudo ${cmd} --zeigen`,'Testbefehl')}</li></ol>`;
  return `<div class="seg" style="margin-bottom:12px">${seg('synology','Synology (DSM)')}${seg('linux','Anderer Linux-Server')}</div>
      ${skriptOS==='synology'?syn:lin}
      <p class="sub" style="margin:10px 0 0;font-size:12px">Ordner des Netzplans auf dem Server: <span class="mono">${esc(O)}</span>${ord?'':' <span class="warnt">(Beispiel – der echte Ordner ließ sich nicht ermitteln, bitte anpassen)</span>'}</p>
      <p class="sub" style="margin:10px 0 0;font-size:12px">Das Skript braucht root-Rechte (für Ping und MAC-Adressen), Python 3 (bei Synology ab DSM 7 vorhanden) und Schreibrecht im Netzplan-Ordner.</p>`; }
page.addEventListener('click',e=>{ const b=e.target.closest('[data-skos]'); if(!b) return; skriptOS=b.dataset.skos; renderPage(); });

/* Wiederherstellen: wer die Plan-Daten zurückholt, braucht auch deren Bilder (sie werden beim Speichern sonst gelöscht) */
document.addEventListener('change',e=>{ const t=e.target; if(!t.matches('.uidlg input[name=plan]')||!t.checked) return;
  const b=t.form&&t.form.elements.bilder; if(b&&!b.disabled) b.checked=true; });
