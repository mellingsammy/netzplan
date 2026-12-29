/* Netzplan – angemeldetes Konto: Rechte, Sicherheits-Token, Abmelden, „Mein Konto“, Konten-Verwaltung, Anmelde-Protokoll */
"use strict";
/* Kommt von index.php. Fehlt es (z. B. Testseite), gilt: alles erlaubt */
const KONTO=window.NP_KONTO||{id:'',name:'',admin:true,rechte:['ansehen','bearbeiten','einstellungen','zugangsdaten','backup','admin'],csrf:'',gemerkt:''};
const can=r=>KONTO.rechte.includes(r);
const RECHTE_NAMEN={bearbeiten:'Bearbeiten',einstellungen:'Einstellungen',zugangsdaten:'Zugangsdaten',backup:'Backup'};

/* Jede Anfrage an den Server: Sicherheits-Token mitschicken; abgemeldet → zur Anmeldung (Änderungen bleiben als Zwischenstand im Browser) */
let abgemeldet=false;
{ const of=window.fetch.bind(window);
  window.fetch=async(u,o={})=>{
    const url=String(u), eigen=!/^[a-z]+:\/\//i.test(url)||url.startsWith(location.origin);
    if(eigen&&KONTO.csrf){ o={...o,headers:{...(o.headers||{}),'X-CSRF-Token':KONTO.csrf}}; }
    const r=await of(u,o);
    /* Sicherheitsänderung: Server will eine frische Bestätigung → abfragen und die Anfrage dann wiederholen */
    if(eigen&&r.status===403&&r.headers.get('X-NP-Bestaetigen')){ if(await bestaetigen()) return of(u,o); return r; }
    if(eigen&&r.status===401&&!abgemeldet&&window.NP_KONTO){ abgemeldet=true;
      try{ if(typeof dirty!=='undefined'&&dirty&&typeof data!=='undefined') localStorage.setItem(draftKey,JSON.stringify({t:Date.now(),data})); }catch{}
      dirty=false; location.href='anmelden.php'; }
    return r; };
}
/* „Bitte bestätige, dass du es bist“ – mit Passkey (nur HTTPS) oder Code aus der Code-App. Gilt dann 5 Minuten. */
let bestaetigenLaeuft=null;
function bestaetigen(){ return bestaetigenLaeuft||(bestaetigenLaeuft=bestaetigenDialog().finally(()=>{bestaetigenLaeuft=null;})); }
async function bestaetigenDialog(){
  const pkGeht=location.protocol==='https:'&&!!window.PublicKeyCredential&&KONTO.passkey&&(KONTO.pkAnzahl||0)>0;
  let fehler='';
  for(;;){
    let pkOk=false;
    const v=await uiDialog({title:'Bitte bestätige, dass du es bist',
      html:`<p style="margin:0 0 10px">Zur Sicherheit vor dieser Änderung. Danach kannst du 5 Minuten lang weitere Sicherheitseinstellungen ändern, ohne erneut gefragt zu werden.</p>
        ${pkGeht?'<button type="button" class="primary" data-kx="pk" style="width:100%;padding:10px">🔑 Mit Passkey bestätigen</button><p class="sub" style="margin:12px 0 0;text-align:center">oder mit dem Code aus der Code-App:</p>':''}
        ${fehler?`<div class="ferr" style="margin-top:8px">${esc(fehler)}</div>`:''}`,
      fields:[{k:'code',l:pkGeht?'':'Code aus der Code-App',ph:'123456',mono:true}],ok:'Bestätigen',
      check:x=>/^\d{6}$/.test(x.code.replace(/\s/g,''))?null:{code:'Bitte den 6-stelligen Code eingeben.'},
      onclick:async(btn,close)=>{ if(btn.dataset.kx!=='pk') return;
        try{ const j=await pkApi('bestaetigen_start'); const o=j.optionen; o.challenge=b64d(o.challenge); o.allowCredentials=o.allowCredentials.map(c=>({...c,id:b64d(c.id)}));
          const c=await navigator.credentials.get({publicKey:o});
          await pkApi('bestaetigen_ende',{id:c.id,clientDataJSON:b64e(c.response.clientDataJSON),authenticatorData:b64e(c.response.authenticatorData),signature:b64e(c.response.signature)});
          pkOk=true; close();
        }catch(e){ toast(e.name==='NotAllowedError'?'Abgebrochen – du kannst auch den Code eingeben.':e.message,true); } }});
    if(pkOk) return true;
    if(!v) return false;
    try{ await kontoApi('bestaetigen_code',{code:v.code.replace(/\s/g,'')}); return true; }catch(e){ fehler=e.message; }
  }
}
/* Hintergrund-Abfragen (regelmäßiges Nachladen) zählen nicht als Aktivität – sonst würde man nie automatisch abgemeldet */
const BG={headers:{'X-NP-Hintergrund':'1'},cache:'no-store'};
const draftKey='netzplan-draft'+(KONTO.id?':'+KONTO.id:'');

async function kontoApi(aktion,body={}){
  const r=await fetch('konten.php?aktion='+encodeURIComponent(aktion),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  const j=await r.json().catch(()=>({ok:false,error:'Antwort vom Server unverständlich'}));
  if(!j.ok) throw new Error(j.error||('Fehler '+r.status)); return j; }

function abmelden(){
  const go=()=>{ dirty=false; location.href='anmelden.php?abmelden&t='+encodeURIComponent(KONTO.csrf); };
  if(dirty) uiConfirm('Es gibt ungespeicherte Änderungen. Trotzdem abmelden? Die Änderungen gehen verloren.',{title:'Abmelden?',ok:'Abmelden',danger:true}).then(v=>{if(v){try{localStorage.removeItem(draftKey);}catch{} go();}});
  else go(); }

/* Kopfzeile: Konto-Knopf mit kleinem Menü */
function kontoKopf(){
  const b=$('#kontoBtn'); if(!b) return;
  if(!KONTO.name){ b.hidden=true; return; }
  document.body.classList.toggle('isadmin',!!KONTO.admin&&!KONTO.qr);
  const bis=KONTO.qr?new Date(KONTO.qr*1000).toLocaleTimeString('de-DE',{hour:'2-digit',minute:'2-digit'}):'';
  b.querySelector('span').textContent=KONTO.name+(KONTO.qr?' · QR':''); b.title=`Angemeldet als ${KONTO.name}${KONTO.admin?' (Admin)':''}${KONTO.qr?` – per QR-Code, längstens bis ${bis} Uhr`:''}`; }
document.addEventListener('click',e=>{
  const b=e.target.closest('#kontoBtn'), m=$('#kontoMenu');
  if(b){ m.hidden=!m.hidden; b.setAttribute('aria-expanded',String(!m.hidden)); return; }
  if(m&&!m.hidden&&!e.target.closest('#kontoMenu')){ m.hidden=true; $('#kontoBtn').setAttribute('aria-expanded','false'); }
  const a=e.target.closest('[data-konto]'); if(!a) return; m.hidden=true;
  if(a.dataset.konto==='ab') abmelden();
  else { view='settings'; setSec=a.dataset.konto; renderAll(); } });

/* ---------- Einstellungen: Mein Konto ---------- */
let meinKonto=null, kontenListe=null, protokoll=null;
async function ladeMeinKonto(){ try{ meinKonto=await kontoApi('ich'); if(KONTO.passkey&&location.protocol==='https:'){ try{ meinKonto.passkeys=(await pkApi('liste')).passkeys; }catch{ meinKonto.passkeys=[]; } } }catch(e){ meinKonto={fehler:e.message}; } if(view==='settings'&&(setSec==='konto'||setSec==='anmeldung')) renderPage(); }
/* ---------- Passkeys ---------- */
async function pkApi(aktion,body={}){
  const r=await fetch('passkey.php?aktion='+aktion,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  const j=await r.json().catch(()=>({ok:false,error:'Antwort vom Server unverständlich'})); if(!j.ok) throw new Error(j.error||('Fehler '+r.status)); return j; }
const b64d=s=>{s=s.replace(/-/g,'+').replace(/_/g,'/'); while(s.length%4) s+='='; return Uint8Array.from(atob(s),c=>c.charCodeAt(0));};
const b64e=b=>{const a=new Uint8Array(b); let s=''; for(const x of a) s+=String.fromCharCode(x); return btoa(s).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');};
async function passkeyNeu(){
  if(!window.PublicKeyCredential){ toast('Dieser Browser kann keine Passkeys.',true); return; }
  const v=await uiDialog({title:'Passkey hinzufügen',fields:[{k:'name',l:'Name (woran du ihn erkennst)',value:pkGeraet(),hint:'z. B. „Handy“, „Surface“, „Bitwarden“'}],ok:'Weiter',
    text:'Gleich fragt der Browser bzw. dein Passwort-Manager nach, wo der Passkey gespeichert werden soll. Danach kannst du dich ohne Passwort und Code anmelden – mit Fingerabdruck, Gesicht oder PIN.'});
  if(!v) return;
  try{
    const o=(await pkApi('reg_start')).optionen;
    o.challenge=b64d(o.challenge); o.user.id=b64d(o.user.id); o.excludeCredentials=(o.excludeCredentials||[]).map(c=>({...c,id:b64d(c.id)}));
    let c; try{ c=await navigator.credentials.create({publicKey:o}); }catch(e){ toast(e.name==='InvalidStateError'?'Auf diesem Gerät ist schon ein Passkey für dein Konto gespeichert.':'Abgebrochen.',true); return; }
    await pkApi('reg_ende',{name:v.name,clientDataJSON:b64e(c.response.clientDataJSON),attestationObject:b64e(c.response.attestationObject)});
    toast('Passkey hinzugefügt'); KONTO.pkAnzahl=(KONTO.pkAnzahl||0)+1; meinKonto=null; if(view==='settings') renderPage();
  }catch(e){ toast(e.message,true); } }
function pkGeraet(){ const u=navigator.userAgent; return /Android/.test(u)?'Android-Handy':/iPhone|iPad/.test(u)?'iPhone/iPad':/Windows/.test(u)?'Windows-PC':/Mac/.test(u)?'Mac':'Passkey'; }
function passkeysHTML(P){
  if(!(KONTO.passkey&&location.protocol==='https:')) return `<div class="setcard zk"><div class="zkopf"><b>Passkeys</b></div><p class="sub" style="margin:0">Passkeys (Anmelden mit Fingerabdruck, Gesicht oder PIN statt Passwort und Code) gehen nur über die HTTPS-Adresse des Netzplans (z. B. https://netzplan.beispiel.de).</p></div>`;
  return `<div class="setcard zk"><div class="zkopf"><b>Passkeys</b><button class="link" data-pk="neu">＋ Passkey hinzufügen</button></div>
    <p class="sub" style="margin:0 0 8px">Mit einem Passkey meldest du dich ohne Passwort und Code an – Handy, Windows Hello oder Passwort-Manager bestätigen per Fingerabdruck, Gesicht oder PIN.</p>
    ${(P||[]).length?`<div class="tblwrap kt"><table class="iptbl"><thead><tr><th>Name</th><th>Hinzugefügt</th><th>Zuletzt benutzt</th><th></th></tr></thead><tbody>${P.map(p=>`<tr><td><b>${esc(p.name)}</b></td><td>${esc(new Date(p.erstellt*1000).toLocaleDateString('de-DE'))}</td><td>${p.zuletzt?esc(agoTxt(p.zuletzt)):'<span class="sub">noch nie</span>'}</td><td class="acts"><button data-pk="ren" data-pkid="${esc(p.id)}">Umbenennen</button> <button class="danger" data-pk="del" data-pkid="${esc(p.id)}">Löschen</button></td></tr>`).join('')}</tbody></table></div>`:'<p class="sub" style="margin:0">Noch keiner.</p>'}</div>`; }
page.addEventListener('click',async e=>{ const b=e.target.closest('[data-pk]'); if(!b) return; const a=b.dataset.pk;
  if(a==='neu') return passkeyNeu();
  const p=(meinKonto&&meinKonto.passkeys||[]).find(x=>x.id===b.dataset.pkid); if(!p) return;
  try{
    if(a==='del'){ if(!await uiConfirm(`Passkey „${p.name}“ löschen? Damit kann man sich nicht mehr anmelden – im Passwort-Manager bzw. am Gerät kannst du ihn danach auch entfernen.`)) return; await pkApi('loeschen',{id:p.id}); toast('Passkey gelöscht'); }
    if(a==='ren'){ const n=await uiPrompt('Neuer Name:',p.name,{title:'Passkey umbenennen'}); if(!n||!n.trim()) return; await pkApi('umbenennen',{id:p.id,name:n.trim()}); }
    meinKonto=null; renderPage();
  }catch(err){ toast(err.message,true); } });
function meinKontoHTML(teil='konto'){ const T=teil==='anmeldung'?'Anmeldung':'Mein Konto';
  if(!meinKonto){ ladeMeinKonto(); return sKopf(T)+'<p class="sub">Wird geladen …</p>'; }
  if(meinKonto.fehler) return sKopf(T)+`<div class="errbox">${esc(meinKonto.fehler)}</div>`;
  const k=meinKonto.konto, G=meinKonto.geraete||[];
  const t=themeGet(), seg=(v,n)=>`<button data-theme-set="${v}" class="${t===v?'on':''}" aria-pressed="${t===v}">${n}</button>`;
  const Q=meinKonto.qr||[];
  const qrHTML=`<div class="setcard zk"><div class="zkopf"><b>Per QR-Code angemeldet</b></div>
      <p class="sub" style="margin:0 0 8px">So geht es: An einem anderen Gerät bei der Anmeldung „Mit dem Handy anmelden (QR-Code)“ aufklappen, mit dem angemeldeten Handy scannen und dort bestätigen. Gilt nur für diese Browser-Sitzung, endet nach ${NP_QR_IDLE_MIN} Minuten Pause, spätestens nach ${NP_QR_MAX_MIN} Minuten – oder hier mit „Abmelden“.${KONTO.admin?' Als Admin siehst du alle.':''}</p>
      ${Q.length?`<div class="tblwrap kt"><table class="iptbl"><thead><tr><th>Gerät</th>${KONTO.admin?'<th>Konto</th>':''}<th>Seit</th><th>Längstens bis</th><th></th></tr></thead><tbody>${Q.map(q=>`<tr><td><b>${esc(q.geraet)}</b>${q.dieses?' <span class="tag okt">dieses Gerät</span>':''}<div class="sub mono" style="font-size:11.5px">${esc(q.ip)}</div></td>${KONTO.admin?`<td>${esc(q.konto)}</td>`:''}<td>${esc(new Date(q.start*1000).toLocaleTimeString('de-DE',{hour:'2-digit',minute:'2-digit'}))} Uhr</td><td>${esc(new Date(q.ende*1000).toLocaleTimeString('de-DE',{hour:'2-digit',minute:'2-digit'}))} Uhr</td><td class="acts"><button data-qrab="${esc(q.id)}">Abmelden</button></td></tr>`).join('')}</tbody></table></div>`:'<p class="sub" style="margin:0">Zurzeit keine Geräte.</p>'}</div>`;
  if(KONTO.qr) return `${sKopf('Mein Konto')}
    <div class="warnbox">Du bist hier nur kurz per QR-Code angemeldet (längstens bis ${esc(new Date(KONTO.qr*1000).toLocaleTimeString('de-DE',{hour:'2-digit',minute:'2-digit'}))} Uhr). Passwort, Passkeys, Code-Apps und Konten lassen sich so nicht ändern – dafür bitte richtig anmelden.</div>
    <div class="btns" style="margin:12px 0 0"><button data-ka="ab">Abmelden</button></div>${qrHTML}`;
  if(teil==='anmeldung') return anmeldungHTML(G,Q);
  return `${sKopf('Mein Konto','Dein Name, deine Rechte und wohin Hinweise gehen.')}
    ${sKarte([sZeile('Name','',`<b>${esc(k.name)}</b>`,''),
      sZeile('Rechte','',k.admin?'Admin – alles':esc(['Ansehen',...(k.rechte||[]).map(r=>RECHTE_NAMEN[r]||r)].join(', ')),''),
      sZeile('E-Mail für Hinweise','z. B. bei Anmeldung von einem neuen Gerät',k.email?esc(k.email):'<span class="sub">keine</span>',`<button class="link" data-ka="email">${k.email?'Ändern':'Eintragen'}</button>`),
      sZeile('Passwort','','••••••••••••','<button class="link" data-ka="pw">Ändern</button>'),
      sZeile('Zuletzt angemeldet','',k.letzte_anmeldung?esc(new Date(k.letzte_anmeldung*1000).toLocaleString('de-DE',{dateStyle:'medium',timeStyle:'short'})):'—','')])}
    <div class="btns"><button data-ka="ab">Abmelden</button></div>
    <p class="sub" style="font-size:12.5px">Passkeys, Code-Apps und angemeldete Geräte findest du unter <a href="#" data-setsec="anmeldung">Anmeldung</a>, hell oder dunkel unter <a href="#" data-setsec="look">Darstellung</a>.</p>`; }
const NP_MERKEN_TAGE_TXT='jeweils 30 Tage';
/* Seite „Anmeldung“: Anmeldewege, angemeldete Geräte, letzte Anmeldungen – ruhige Listen, Details im Fenster */
const ICO_USER='<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="3.5"/><path d="M5 20c1-3.5 3.8-5.5 7-5.5s6 2 7 5.5"/></svg>';
const ICO_KEY='<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="15" r="4"/><path d="M11 12l8-8M16 7l3 3M14 9l2 2"/></svg>';
const ICO_CODE='<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="3" width="12" height="18" rx="2.5"/><path d="M10 18h4M9 9h1M12 9h1M15 9h0"/></svg>';
const ICO_PW='<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="7" width="18" height="10" rx="2.5"/><path d="M7.5 12h.01M11 12h.01M14.5 12h.01M18 12h.01"/></svg>';
const ICO_GER='<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/></svg>';
const ICO_QR='<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="6" height="6" rx="1"/><rect x="14" y="4" width="6" height="6" rx="1"/><rect x="4" y="14" width="6" height="6" rx="1"/><path d="M14 14h2v2M20 14v6h-6M17 17h.01"/></svg>';
let anmAlle=false;
function anmeldungHTML(G,Q){
  const P=meinKonto.passkeys, T=meinKonto.totps||[], pkGeht=KONTO.passkey&&location.protocol==='https:';
  const zul=t=>t?'zuletzt '+esc(agoTxt(t)):'noch nie benutzt';
  const wege=[
    ...(pkGeht?(P||[]).map(p=>sEintrag(`${esc(p.name)}`,`Passkey · ${zul(p.zuletzt)}`,`<button class="link" data-pkx="${esc(p.id)}">Bearbeiten</button>`,ICO_KEY)):[]),
    ...T.map(t=>sEintrag(esc(t.name),`Code-App · ${zul(t.zuletzt)}`,`<button class="link" data-ttx="${esc(t.id)}">Bearbeiten</button>`,ICO_CODE)),
    sEintrag('Passwort','zusammen mit Passkey oder Code','<button class="link" data-ka="pw">Ändern</button>',ICO_PW)];
  const plus=`<span class="zplus">${pkGeht?'<button class="link" data-pk="neu">＋ Passkey</button>':''}<button class="link" data-ka="totp">＋ Code-App</button></span>`;
  const ger=[...G.map(g=>sEintrag(`${esc(g.geraet)}${g.dieses?' <span class="tag okt">dieses Gerät</span>':''}`,`<span class="mono">${esc(g.ip)}</span>${g.ueber?' · über die Firewall':''} · ${esc(agoTxt(g.zuletzt))} · bis ${dDatum(g.bis)}`,`<button class="link" data-kgab="${esc(g.sel)}">Abmelden</button>`,ICO_GER)),
    ...Q.map(q=>sEintrag(`${esc(q.geraet)} <span class="tag">per QR-Code</span>${q.dieses?' <span class="tag okt">dieses Gerät</span>':''}`,`${KONTO.admin&&q.konto?esc(q.konto)+' · ':''}<span class="mono">${esc(q.ip)}</span> · bis ${esc(new Date(q.ende*1000).toLocaleTimeString('de-DE',{hour:'2-digit',minute:'2-digit'}))} Uhr`,`<button class="link" data-qrab="${esc(q.id)}">Abmelden</button>`,ICO_QR))];
  const A=protZusammen((meinKonto.anmeldungen||[]).filter(x=>istAnmeldung(x.text))), AZ=anmAlle?A:A.slice(0,5);
  const anm=AZ.map(x=>sEintrag(protTitel(x),`${esc(x.geraet)} · <span class="mono">${esc(x.ip)}</span>${x.ueber?' · über die Firewall':''}`,`<span class="sub zzeit">${dZeit(x.zeit)}</span>`));
  return `${sKopf('Anmeldung','Womit du dich anmeldest und wo du gerade angemeldet bist.')}
    ${!pkGeht?'<div class="infobox">Passkeys (Anmelden per Fingerabdruck, Gesicht oder PIN) gehen nur über die HTTPS-Adresse, z. B. https://netzplan.beispiel.de.</div>':''}
    ${sListe('Anmeldewege',plus,wege)}
    ${sListe('Angemeldete Geräte',G.length>1?'<button class="link" data-kgab="*">Alle abmelden</button>':'',ger,'Kein Gerät gemerkt – du meldest dich jedes Mal neu an.')}
    ${sListe('Letzte Anmeldungen',A.length>5?`<button class="link" data-anmalle>${anmAlle?'Weniger':'Alle '+A.length+' zeigen'}</button>`:'',anm,'Noch keine.')}
    ${sHilfe(`<ul class="steps"><li><b>Passkey</b> – der bequemste und sicherste Weg: Handy, Windows Hello oder Passwort-Manager bestätigen per Fingerabdruck, Gesicht oder PIN. Kein Passwort, kein Code.</li>
      <li><b>Code-App</b> – der Ersatzweg: Passwort plus 6-stelliger Code. Mehrere Code-Apps sind möglich (z. B. Handy und Passwort-Manager), mindestens eine muss bleiben.</li>
      <li><b>Angemeldete Geräte</b> – dort hast du „angemeldet bleiben“ gewählt (${NP_MERKEN_TAGE_TXT}). Ein fremdes oder verlorenes Gerät hier abmelden.</li>
      <li><b>Per QR-Code</b> – an einem fremden Gerät bei der Anmeldung „Mit dem Handy anmelden“ wählen, mit dem angemeldeten Handy scannen und bestätigen. Gilt nur für diese Sitzung: endet nach ${NP_QR_IDLE_MIN} Minuten Pause, spätestens nach ${NP_QR_MAX_MIN} Minuten.</li>
      <li>Kommt dir bei den letzten Anmeldungen etwas fremd vor: Passwort ändern und unbekannte Geräte abmelden.</li></ul>`)}`;
}
page.addEventListener('click',async e=>{
  if(e.target.closest('[data-anmalle]')){ anmAlle=!anmAlle; renderPage(); return; }
  const pb=e.target.closest('[data-pkx]'), tb=e.target.closest('[data-ttx]'); if(!pb&&!tb) return;
  const pk=!!pb, L=pk?(meinKonto.passkeys||[]):(meinKonto.totps||[]), x=L.find(y=>y.id===(pk?pb.dataset.pkx:tb.dataset.ttx)); if(!x) return;
  const darfWeg=pk||L.length>1;
  const v=await uiDialog({title:pk?'Passkey':'Code-App',fields:[{k:'name',l:'Name',value:x.name}],ok:'Speichern',
    text:`Hinzugefügt am ${dDatum(x.erstellt)} · ${x.zuletzt?'zuletzt benutzt '+agoTxt(x.zuletzt):'noch nie benutzt'}`,
    htmlNach:darfWeg?`<div class="btns" style="margin:6px 0 0"><button type="button" class="danger" data-kx="weg">${pk?'Passkey':'Code-App'} löschen …</button></div>`:'<p class="sub" style="margin:6px 0 0;font-size:12.5px">Die letzte Code-App kann nicht gelöscht werden.</p>',
    onclick:async(btn,close)=>{ if(btn.dataset.kx!=='weg') return;
      if(!await uiConfirm(pk?`Passkey „${x.name}“ löschen? Damit kann man sich nicht mehr anmelden – am Gerät bzw. im Passwort-Manager kannst du ihn danach auch entfernen.`:`Code-App „${x.name}“ löschen? Ihre Codes gelten danach nicht mehr.`)) return;
      try{ if(pk) await pkApi('loeschen',{id:x.id}); else await kontoApi('totp_loeschen',{id:x.id}); toast(pk?'Passkey gelöscht':'Code-App gelöscht'); close(); meinKonto=null; renderPage(); }catch(err){ toast(err.message,true); } }});
  if(!v||!v.name.trim()||v.name.trim()===x.name) return;
  try{ if(pk) await pkApi('umbenennen',{id:x.id,name:v.name.trim()}); else await kontoApi('totp_umbenennen',{id:x.id,name:v.name.trim()}); toast('Gespeichert'); meinKonto=null; renderPage(); }catch(err){ toast(err.message,true); } });

/* Code-Apps: mehrere möglich (z. B. Handy und Passwort-Manager) – jede einzelne gilt als zweiter Faktor */
function totpsHTML(T){
  return `<div class="setcard zk"><div class="zkopf"><b>Code-Apps</b><button class="link" data-ka="totp">＋ Code-App hinzufügen</button></div>
    <p class="sub" style="margin:0 0 8px">Der 6-stellige Code ist der Ersatzweg, falls kein Passkey zur Hand ist. Du kannst mehrere Code-Apps eintragen, z. B. auf dem Handy und im Passwort-Manager – jede gilt. Mindestens eine muss bleiben.</p>
    ${T.length?`<div class="tblwrap kt"><table class="iptbl"><thead><tr><th>Name</th><th>Hinzugefügt</th><th>Zuletzt benutzt</th><th></th></tr></thead><tbody>${T.map(t=>`<tr><td><b>${esc(t.name)}</b></td><td>${t.erstellt?esc(new Date(t.erstellt*1000).toLocaleDateString('de-DE')):'—'}</td><td>${t.zuletzt?esc(agoTxt(t.zuletzt)):'<span class="sub">noch nie</span>'}</td><td class="acts"><button data-tt="ren" data-ttid="${esc(t.id)}">Umbenennen</button> ${T.length>1?`<button class="danger" data-tt="del" data-ttid="${esc(t.id)}">Löschen</button>`:''}</td></tr>`).join('')}</tbody></table></div>`:'<p class="sub" style="margin:0">Keine.</p>'}</div>`; }
page.addEventListener('click',async e=>{ const b=e.target.closest('[data-tt]'); if(!b) return;
  const t=(meinKonto&&meinKonto.totps||[]).find(x=>x.id===b.dataset.ttid); if(!t) return;
  try{
    if(b.dataset.tt==='del'){ if(!await uiConfirm(`Code-App „${t.name}“ löschen? Ihre Codes gelten danach nicht mehr – den Eintrag in der App kannst du dann auch entfernen.`)) return; await kontoApi('totp_loeschen',{id:t.id}); toast('Code-App gelöscht'); }
    else { const n=await uiPrompt('Neuer Name:',t.name,{title:'Code-App umbenennen'}); if(!n||!n.trim()) return; await kontoApi('totp_umbenennen',{id:t.id,name:n.trim()}); }
    meinKonto=null; renderPage();
  }catch(err){ toast(err.message,true); } });
/* Passwort-Regeln – gleich wie np_passwort_luecken in _konto.php */
const PW_MIN=12, PW_LEICHT=['passwort','password','netzplan','qwertz','qwerty','asdfgh','yxcvb','123456','234567','345678','456789','987654','654321','abcdef','admin','willkommen','letmein','iloveyou'];
function pwRegeln(p,name){ const k=p.toLowerCase(), n=(name||'').trim().toLowerCase(), leicht=/(.)\1\1\1/u.test(p)||PW_LEICHT.some(w=>k.includes(w));
  return [{ok:p.length>=PW_MIN,t:`mind. ${PW_MIN} Zeichen`},{ok:/\p{Lu}/u.test(p),t:'Großbuchstabe'},{ok:/\p{Ll}/u.test(p),t:'Kleinbuchstabe'},{ok:/\p{N}/u.test(p),t:'Zahl'},
    {ok:/[^\p{L}\p{N}]/u.test(p),t:'Sonderzeichen'},{ok:!(n.length>=3&&k.includes(n)),t:'enthält nicht den Namen'},{ok:p!==''&&!leicht,t:'nicht leicht zu erraten',breit:1}]; }
const pwFehler=(p,name)=>{ const f=pwRegeln(p,name).filter(r=>!r.ok); return f.length?'Noch offen: '+f.map(r=>r.t).join(', ')+'.':null; };
const NP_QR_IDLE_MIN=10, NP_QR_MAX_MIN=60;
page.addEventListener('click',async e=>{ const b=e.target.closest('[data-qrab]'); if(!b) return;
  try{ await kontoApi('qr_beenden',{id:b.dataset.qrab}); toast('Abgemeldet'); meinKonto=null; renderPage(); }catch(err){ toast(err.message,true); } });
/* Code-App hinzufügen (Fenster mit QR-Code) */
async function totpDialog(){
  let s; try{ s=await kontoApi('totp_start'); }catch(e){ toast(e.message,true); return; }
  const pr=uiDialog({title:'Code-App hinzufügen',wide:true,
    html:`<ol class="steps" style="margin-bottom:8px"><li>In der Code-App ein neues Konto hinzufügen.</li><li>QR-Code scannen oder den Schlüssel eintippen.</li><li>Den angezeigten Code unten eingeben.</li></ol>
      <div class="qrbox"><div id="qrNeu"></div></div><div class="secretbox mono">${esc(s.secret)}</div>
      <p class="sub" style="font-size:12px;margin:8px 0 0">Deine bisherigen Code-Apps gelten weiter.</p>`,
    fields:[{k:'name',l:'Name (woran du sie erkennst)',value:pkGeraet()==='Passkey'?'Code-App':pkGeraet(),hint:'z. B. „Handy“, „Bitwarden“'},{k:'code',l:'Code aus der App',ph:'123456',mono:true}],ok:'Bestätigen',
    check:v=>/^\d{6}$/.test(v.code.replace(/\s/g,''))?null:{code:'Bitte den 6-stelligen Code eingeben.'}});
  const q=document.getElementById('qrNeu');
  try{ if(q&&window.QRCode) new QRCode(q,{text:s.uri,width:170,height:170,correctLevel:QRCode.CorrectLevel.M}); else if(q) q.parentNode.hidden=true; }catch{ if(q) q.parentNode.hidden=true; }
  const v=await pr;
  if(!v) return;
  try{ await kontoApi('totp_bestaetigen',{code:v.code,name:v.name}); toast('Code-App hinzugefügt'); meinKonto=null; renderPage(); }
  catch(e){ toast(e.message,true); } }

page.addEventListener('click',async e=>{
  const ka=e.target.closest('[data-ka]');
  if(ka){ const a=ka.dataset.ka;
    if(a==='ab') return abmelden();
    if(a==='totp') return totpDialog();
    if(a==='email'){ const v=await uiDialog({title:'E-Mail für Hinweise',fields:[{k:'email',l:'E-Mail-Adresse',value:meinKonto.konto.email||'',ph:'name@beispiel.de',hint:'Hierhin schickt der Netzplan einen Hinweis, wenn sich jemand von einem neuen Gerät mit deinem Konto anmeldet oder dein Konto nach Fehlversuchen gesperrt wird. Leer lassen = keine Mails.'}],ok:'Speichern',
        check:x=>x.email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x.email)?{email:'Das sieht nicht nach einer E-Mail-Adresse aus.'}:null});
      if(!v) return; try{ await kontoApi('email_setzen',{email:v.email}); toast('Gespeichert'); meinKonto=null; renderPage(); }catch(err){ toast(err.message,true); } return; }
    if(a==='pw'){ const v=await uiDialog({title:'Passwort ändern',fields:[{k:'alt',l:'Bisheriges Passwort',type:'password'},{k:'neu',l:'Neues Passwort',type:'password',regeln:{name:KONTO.name}},{k:'neu2',l:'Neues Passwort wiederholen',type:'password'}],ok:'Ändern',
        check:v=>!v.alt?{alt:'Bitte das bisherige Passwort eingeben.'}:pwFehler(v.neu,KONTO.name)?{neu:pwFehler(v.neu,KONTO.name)}:v.neu!==v.neu2?{neu2:'Stimmt nicht überein.'}:null});
      if(!v) return; try{ await kontoApi('passwort',{alt:v.alt,neu:v.neu}); toast('Passwort geändert – andere Geräte wurden abgemeldet'); meinKonto=null; renderPage(); }catch(err){ toast(err.message,true); } }
    return; }
  const kg=e.target.closest('[data-kgab]');
  if(kg){ const alle=kg.dataset.kgab==='*';
    if(alle&&!await uiConfirm('Alle gemerkten Geräte abmelden? Dort muss man sich dann neu anmelden.',{title:'Geräte abmelden?',ok:'Abmelden',danger:true})) return;
    try{ await kontoApi('geraet_abmelden',{sel:kg.dataset.kgab}); meinKonto=null; renderPage(); }catch(err){ toast(err.message,true); } }
});

/* ---------- Einstellungen: Benachrichtigungen per Mail (nur Admin) ---------- */
let mailCfg=null, mailVorl=null;
async function ladeMail(){ try{ mailCfg=(await kontoApi('mail_laden')).mail; mailVorl=await kontoApi('mail_vorlagen'); }catch(e){ mailCfg={fehler:e.message}; } if(view==='settings'&&setSec==='mail') renderPage(); }
/* Versand eingerichtet? (für die Test-Mail egal, ob die Hinweise schon eingeschaltet sind) */
const mailVersandOk=c=>!!(c.methode==='oauth2'?(c.google_verbunden&&c.oauth_client_id&&c.secret_gesetzt):(c.host&&c.benutzer&&c.passwort_gesetzt));
const mailBereit=c=>c.aktiv&&mailVersandOk(c);
const mailWarum=c=>c.methode==='oauth2'?(!c.oauth_client_id||!c.secret_gesetzt?'Erst Client-ID und Secret eintragen':'Erst „Mit Google verbinden“'):'Erst SMTP-Server, Benutzer und Passwort eintragen';
function mailHTML(){
  const H=sKopf('Benachrichtigungen','Eine Mail, wenn sich jemand von einem neuen Gerät anmeldet oder ein Konto nach Fehlversuchen gesperrt wird.');
  if(!mailCfg){ ladeMail(); return H+'<p class="sub">Wird geladen …</p>'; }
  if(mailCfg.fehler) return H+`<div class="errbox">${esc(mailCfg.fehler)}</div>`;
  const c=mailCfg, ja=b=>b?'<span class="tag okt">an</span>':'<span class="tag">aus</span>', g=c.methode==='oauth2';
  const V=mailVorl?mailVorl.vorlagen:{}, S=mailVorl?mailVorl.standard:{};
  const geaendert=k=>V[k]&&S[k]&&['betreff','titel','intro','outro'].some(f=>V[k][f]!==S[k][f]);
  return H+`
    ${c.aktiv&&!mailBereit(c)?`<div class="warnbox">Eingeschaltet, aber ${g?'das Google-Konto ist noch nicht verbunden':'SMTP-Server, Benutzer oder Passwort fehlt'} – so geht keine Mail raus.</div>`:''}
    <div class="setcard zk"><div class="zkopf"><b>Hinweise</b><button class="link" data-mx="hinweise">Ändern</button></div><div class="rows" style="margin:0">
      <div class="row"><span>Mailversand</span><span>${ja(c.aktiv)}</span></div>
      <div class="row"><span>Anmeldung von neuem Gerät</span><span>${ja(c.bei_neues_geraet)}</span></div>
      <div class="row"><span>Sperre nach Fehlversuchen</span><span>${ja(c.bei_sperre)}</span></div>
      <div class="row"><span>Admin-Adresse</span><span>${c.admin_email?esc(c.admin_email):'<span class="sub">keine</span>'}</span></div></div></div>
    ${sKarte([
      `<div class="seg" style="margin:10px 0 4px"><button data-mx="m-oauth2" class="${g?'on':''}">Google-Konto</button><button data-mx="m-passwort" class="${g?'':'on'}">Mailserver mit Passwort</button></div>`,
      ...(g?[sZeile('Google-Konto',c.redirect?'':'Verbinden geht nur über die HTTPS-Adresse mit Namen',c.google_verbunden?`${sTag(true,'verbunden')} ${esc(c.oauth_email)}`:'<span class="warnt">nicht verbunden</span>',
          `${c.google_verbunden?'<button class="link" data-mx="google-trennen">Trennen</button>':''}${c.redirect&&c.oauth_client_id&&c.secret_gesetzt?`<button class="link" data-mx="google">${c.google_verbunden?'Neu verbinden':'Verbinden'}</button>`:''}`),
        sZeile('Client-ID','',`<span class="mono" style="font-size:12.5px">${esc(c.oauth_client_id||'—')}</span>`,'<button class="link" data-mx="google-daten">Ändern</button>'),
        sZeile('Client-Secret','',c.secret_gesetzt?'gespeichert':'<span class="warnt">fehlt</span>',''),
        c.redirect?sZeile('Rücksprung-Adresse','bei Google eintragen',`<span class="mono" style="font-size:12.5px">${esc(c.redirect)}</span>`,`<button class="link" data-copy="${esc(c.redirect)}" data-copywhat="Adresse">Kopieren</button>`):'']
       :[sZeile('Server','',`<span class="mono">${esc(c.host||'—')}:${esc(c.port)}</span> · ${c.sicherheit==='ssl'?'SSL':'STARTTLS'}`,'<button class="link" data-mx="smtp">Ändern</button>'),
        sZeile('Benutzer','',esc(c.benutzer||'—'),''),
        sZeile('Passwort','',c.passwort_gesetzt?'gespeichert':'<span class="warnt">fehlt</span>','')]),
      sZeile('Absender','',`${esc(c.absender_name||'Titel des Netzplans')} · ${esc(c.absender||(g?c.oauth_email:c.benutzer)||'—')}`,'<button class="link" data-mx="absender">Ändern</button>')],'Versand',`<button class="link" data-mx="test"${mailVersandOk(c)?'':` disabled title="${esc(mailWarum(c))}"`}>Test-Mail senden</button>`)}
    ${g?sMehr('So richtest du das bei Google ein',`<ol class="steps">
          <li>console.cloud.google.com öffnen – du kannst das Projekt deiner Webseite nehmen.</li>
          <li>„APIs &amp; Dienste“ → „Anmeldedaten“ → deinen OAuth-Client (Typ Webanwendung) öffnen oder neu anlegen.</li>
          <li>Bei „Autorisierte Weiterleitungs-URIs“ die Rücksprung-Adresse von oben hinzufügen und speichern.</li>
          <li>Client-ID und Client-Secret hier unter Client-ID → „Ändern“ eintragen.</li>
          <li>„Verbinden“ klicken, das Google-Konto wählen und das Häkchen bei „E-Mails … senden“ setzen.</li>
          <li>Wichtig: Steht der Zustimmungsbildschirm bei Google auf „Testen“, verfällt die Verbindung nach 7 Tagen – auf „In Produktion“ stellen.</li></ol>`):''}
    ${sListe('Texte der Mails','',mailVorl?Object.entries(V).map(([k,v])=>sEintrag(`${esc(v.name)}${geaendert(k)?' <span class="tag">angepasst</span>':''}`,`Betreff: ${esc(v.betreff)}`,`<button class="link" data-mv="${esc(k)}">Bearbeiten</button>`)):[],'Wird geladen …')}
    ${mailVersandOk(c)?(c.aktiv?'':'<p class="sub" style="font-size:12.5px">Die Hinweise selbst sind noch aus – unter „Hinweise“ → Ändern einschalten.</p>'):''}`;
}
async function mailSpeichern(d,msg){ try{ mailCfg=(await kontoApi('mail_speichern',d)).mail; if(msg!==false) toast(msg||'Gespeichert'); renderPage(); return true; }catch(err){ toast(err.message,true); return false; } }
const MAILRE=/^[^\s@]+@[^\s@]+\.[^\s@]+$/;
page.addEventListener('click',async e=>{ const b=e.target.closest('[data-mx]'); if(!b||!mailCfg) return; const c=mailCfg, x=b.dataset.mx;
  if(x==='test'){ b.disabled=true; try{ const j=await kontoApi('mail_test'); toast('Test-Mail an '+j.an.join(', ')+' verschickt'); }catch(err){ uiDialog({title:'Test-Mail fehlgeschlagen',text:err.message,ok:'OK',cancel:false}); } b.disabled=false; return; }
  if(x==='m-oauth2'||x==='m-passwort'){ if((x==='m-oauth2')!==(c.methode==='oauth2')) mailSpeichern({methode:x.slice(2)},false); return; }
  if(x==='hinweise'){ const v=await uiDialog({title:'Hinweise per Mail',fields:[{k:'admin_email',l:'Admin-Adresse (bekommt alle Hinweise)',value:c.admin_email,ph:'name@beispiel.de'}],
      checks:[{k:'aktiv',l:'Mailversand einschalten',checked:!!c.aktiv},{k:'bei_neues_geraet',l:'Hinweis bei Anmeldung von einem neuen Gerät',checked:!!c.bei_neues_geraet},{k:'bei_sperre',l:'Hinweis bei Sperre nach Fehlversuchen',checked:!!c.bei_sperre}],
      ok:'Speichern',check:y=>y.admin_email&&!MAILRE.test(y.admin_email)?{admin_email:'Keine gültige Adresse.'}:null});
    if(v) mailSpeichern({admin_email:v.admin_email,aktiv:v.aktiv,bei_neues_geraet:v.bei_neues_geraet,bei_sperre:v.bei_sperre}); return; }
  if(x==='absender'){ const v=await uiDialog({title:'Absender',fields:[{k:'absender_name',l:'Name (freiwillig)',value:c.absender_name,ph:'Titel des Netzplans'},{k:'absender',l:'Adresse (freiwillig)',value:c.absender,ph:c.methode==='oauth2'?'Adresse des Google-Kontos':'wie Benutzer',hint:'Gmail verschickt nur von der eigenen Adresse oder von dort eingerichteten Aliasen.'}],
      ok:'Speichern',check:y=>y.absender&&!MAILRE.test(y.absender)?{absender:'Keine gültige Adresse.'}:null});
    if(v) mailSpeichern({absender_name:v.absender_name,absender:v.absender}); return; }
  if(x==='smtp'){ const v=await uiDialog({title:'SMTP-Versand',fields:[{k:'host',l:'SMTP-Server',value:c.host,ph:'smtp.gmail.com',mono:true},{k:'port',l:'Port',value:String(c.port),mono:true,hint:'587 mit STARTTLS, 465 mit SSL'},
      {k:'benutzer',l:'Benutzer (meist die Mail-Adresse)',value:c.benutzer},{k:'passwort',l:'Passwort bzw. App-Passwort',type:'password',ph:c.passwort_gesetzt?'gespeichert – leer lassen zum Behalten':'',hint:'Wird nur gespeichert, nie wieder angezeigt. Gmail: smtp.gmail.com, Port 587, mit einem App-Passwort.'}],
      checks:[{k:'ssl',l:'SSL statt STARTTLS (Port 465)',checked:c.sicherheit==='ssl'}],ok:'Speichern',check:y=>/^\d+$/.test(y.port)?null:{port:'Bitte eine Zahl.'}});
    if(v) mailSpeichern({host:v.host,port:+v.port,benutzer:v.benutzer,passwort:v.passwort,sicherheit:v.ssl?'ssl':'starttls'}); return; }
  if(x==='google-daten'){ const v=await uiDialog({title:'Google-OAuth-Client',wide:true,fields:[{k:'id',l:'Client-ID',value:c.oauth_client_id,ph:'123456-abc.apps.googleusercontent.com',mono:true},
      {k:'secret',l:'Client-Secret',type:'password',ph:c.secret_gesetzt?'gespeichert – leer lassen zum Behalten':'',hint:'Wird nur gespeichert, nie wieder angezeigt. Ändert sich die Client-ID, musst du danach neu verbinden.'}],ok:'Speichern'});
    if(v) mailSpeichern({oauth_client_id:v.id,oauth_client_secret:v.secret}); return; }
  if(x==='google-trennen'){ if(await uiConfirm('Verbindung zum Google-Konto trennen? Danach gehen keine Mails mehr raus, bis du neu verbindest.',{title:'Trennen?',ok:'Trennen',danger:true})) mailSpeichern({google_trennen:true},'Getrennt'); return; }
  if(x==='google'){ // vorher bestätigen lassen (Passkey/Code), dann weiter zu Google
    if(await mailSpeichern({methode:'oauth2'},false)) location.href='oauth.php?start&t='+encodeURIComponent(KONTO.csrf); return; }
});
/* Text einer Mail bearbeiten – mit Vorschau und Test */
page.addEventListener('click',async e=>{ const b=e.target.closest('[data-mv]'); if(!b||!mailVorl) return; const k=b.dataset.mv, v=mailVorl.vorlagen[k], st=mailVorl.standard[k], P=mailVorl.platzhalter;
  const ph=['netzplan',...st.werte,...(k.startsWith('sperre')?['minuten']:[])].map(p=>`<span class="mono" title="${esc(P[p]||'')}">{{${p}}}</span>`).join(' ');
  let dlg=null; const werte=()=>{ const f=dlg&&dlg.querySelector('form'); const o={art:k}; if(f) for(const n of ['betreff','titel','intro','outro']) o[n]=f.elements[n].value; return o; };
  const r=await uiDialog({title:`Mail „${v.name}“`,wide:true,
    html:`<p class="sub" style="margin:0 0 8px">Platzhalter: ${ph}. Leere Felder = Standardtext. Leerzeile = neuer Absatz.</p>
      <div class="btns" style="margin:0 0 4px"><button type="button" data-kx="vorschau">Vorschau</button><button type="button" data-kx="test"${mailVersandOk(mailCfg)?'':` disabled title="${esc(mailWarum(mailCfg))}"`}>Test-Mail</button><button type="button" data-kx="std">Standardtext</button></div>`,
    fields:[{k:'betreff',l:'Betreff',value:v.betreff},{k:'titel',l:'Überschrift',value:v.titel},{k:'intro',l:'Einleitung (vor der Tabelle)',type:'textarea',rows:4,value:v.intro},
      {k:'outro',l:'Hinweis (orangener Kasten nach der Tabelle, freiwillig)',type:'textarea',rows:3,value:v.outro}],
    ok:'Speichern',
    onclick:async(btn)=>{ dlg=btn.closest('dialog'); const x=btn.dataset.kx;
      try{
        if(x==='vorschau'){ const j=await kontoApi('mail_vorschau',werte());
          uiDialog({title:'Vorschau',wide:true,ok:'Schließen',cancel:false,html:`<div class="sub" style="margin:0 0 8px">Betreff: <b>${esc(j.betreff)}</b></div><iframe sandbox="" srcdoc="${esc(j.html)}" style="width:100%;height:520px;border:1px solid var(--line);border-radius:10px;background:#f3f4f6"></iframe>`}); }
        if(x==='test'){ const j=await kontoApi('mail_test',werte()); toast('Test an '+j.an.join(', ')+' verschickt'); }
        if(x==='std'&&await uiConfirm('Alle Texte dieser Mail auf den Standard zurücksetzen?',{title:'Zurücksetzen?',ok:'Zurücksetzen'})){ const f=dlg.querySelector('form'); for(const n of ['betreff','titel','intro','outro']) f.elements[n].value=st[n]; }
      }catch(err){ toast(err.message,true); } }});
  if(!r) return;
  try{ mailVorl.vorlagen=(await kontoApi('mail_vorlage_speichern',{art:k,...r})).vorlagen; toast('Gespeichert'); renderPage(); }catch(err){ toast(err.message,true); }
});

/* ---------- Einstellungen → Allgemein: aus welchen Netzen der Webserver den Netzplan überhaupt ausliefert (.htaccess) ---------- */
let zugriffCfg=null;
async function ladeZugriff(){ try{ zugriffCfg=await kontoApi('zugriff_laden'); }catch(e){ zugriffCfg={fehler:e.message}; } if(view==='settings'&&setSec==='zugriff') renderPage(); }
function zugriffHTML(){
  const H='<h3 class="sec"><span>Erreichbar aus</span><button class="link" data-zg="1">Ändern</button></h3><div class="setcard">';
  if(!zugriffCfg){ ladeZugriff(); return H+'<p class="sub" style="margin:0">Wird geladen …</p></div>'; }
  if(zugriffCfg.fehler) return H+`<div class="errbox">${esc(zugriffCfg.fehler)}</div></div>`;
  return H+`<p class="sub" style="margin:0 0 8px">Nur Geräte aus diesen Netzen bekommen den Netzplan überhaupt zu sehen – alle anderen „Zugriff verweigert“ (auch die Anmeldeseite).</p>
    <div>${zugriffCfg.netze.map(n=>`<span class="tag mono" style="margin:0 6px 4px 0">${esc(n)}</span>`).join('')}</div>
    <p class="sub" style="margin:8px 0 0;font-size:12px">Deine Adresse: <span class="mono">${esc(zugriffCfg.ip)}</span>${zugriffCfg.apache?'':' · Hinweis: Der Webserver scheint die .htaccess nicht zu beachten (z. B. nginx) – dann wirkt diese Einstellung nicht.'}</p></div>`;
}
page.addEventListener('click',async e=>{ if(!e.target.closest('[data-zg]')||!zugriffCfg||zugriffCfg.fehler) return;
  const v=await uiDialog({title:'Erreichbar aus',fields:[{k:'netze',l:'Netze, eins pro Zeile',type:'textarea',rows:4,value:zugriffCfg.netze.join('\n'),ph:'192.168.1.0/24',hint:'z. B. das Heimnetz und ein VPN wie 10.8.0.0/24. Damit du dich nicht aussperrst, muss deine eigene Adresse in einem der Netze liegen.'}],ok:'Speichern'});
  if(!v) return;
  try{ zugriffCfg=await kontoApi('zugriff_speichern',{netze:v.netze.split(/[\s,;]+/).filter(Boolean)}); toast('Gespeichert'); renderPage(); }catch(err){ toast(err.message,true); } });

/* ---------- Einstellungen: Konten (nur Admin) ---------- */
async function ladeKonten(){ try{ kontenListe=await kontoApi('liste'); }catch(e){ kontenListe={fehler:e.message}; } if(view==='settings'&&setSec==='konten') renderPage(); }
async function ladeProtokoll(){ try{ protokoll=await kontoApi('protokoll'); }catch(e){ protokoll={fehler:e.message}; } if(view==='settings'&&setSec==='login') renderPage(); }
function kontenHTML(){
  if(!kontenListe){ ladeKonten(); return sKopf('Konten & Rechte')+'<p class="sub">Wird geladen …</p>'; }
  if(kontenListe.fehler) return sKopf('Konten & Rechte')+`<div class="errbox">${esc(kontenListe.fehler)}</div>`;
  const L=kontenListe.konten;
  const rechteTxt=k=>k.admin?'<span class="tag okt">Admin</span>':(k.rechte.length?k.rechte.map(r=>`<span class="tag kind">${esc(RECHTE_NAMEN[r]||r)}</span>`).join(' '):'<span class="sub">nur ansehen</span>');
  const anm=k=>[k.passkeys?`${k.passkeys} Passkey${k.passkeys>1?'s':''}`:'kein Passkey',k.totp?`${k.totp} Code-App${k.totp>1?'s':''}`:'<span class="warnt">Code-App fehlt</span>',k.letzte_anmeldung?'zuletzt '+esc(agoTxt(k.letzte_anmeldung)):'noch nie angemeldet'].join(' · ');
  let h=sKopf('Konten & Rechte','Wer den Netzplan öffnen darf und was er ändern darf.')+
    sListe('Konten','<button class="link" data-knew>＋ Konto</button>',L.map(k=>sEintrag(`${esc(k.name)}${k.id===KONTO.id?' <span class="sub">(du)</span>':''} ${rechteTxt(k)}${k.gesperrt?' <span class="tag warn">gesperrt</span>':''}${k.pw_aendern?' <span class="tag">muss Passwort ändern</span>':''}`,anm(k),`<button class="link" data-kedit="${esc(k.id)}">Bearbeiten</button>`,ICO_USER)))+
    sHilfe(`<ul class="steps"><li>Ansehen darf jedes Konto. Was es zusätzlich ändern darf, legst du unter „Bearbeiten“ fest; ein Admin darf alles.</li><li>Zum Anmelden braucht jedes Konto einen zweiten Faktor – Passkey oder Code-App. Die Code-App richtet die Person beim ersten Anmelden selbst ein.</li><li>Wer sich wann angemeldet hat, steht unter <a href="#" data-setsec="login">Protokolle → Anmeldungen</a>.</li></ul>`);
  return h; }

function rechteChecks(k){ const R=kontenListe.rechte;
  return [{k:'admin',l:'Admin',hint:'darf alles, auch Konten verwalten',checked:!!(k&&k.admin)},
    ...Object.entries(R).map(([r,n])=>({k:'r_'+r,l:n,checked:!!(k&&(k.admin||k.rechte.includes(r)))}))]; }
const rechteAus=v=>Object.keys(kontenListe.rechte).filter(r=>v['r_'+r]);

page.addEventListener('click',async e=>{
  if(e.target.closest('[data-knew]')){
    const v=await uiDialog({title:'Konto hinzufügen',wide:true,fields:[{k:'name',l:'Name'},{k:'passwort',l:'Erstes Passwort',type:'password',regeln:{feld:'name'},hint:'Gib es der Person weiter. Beim ersten Anmelden richtet sie ihre Code-App ein.'}],
      checks:[{k:'pw_aendern',l:'Beim ersten Anmelden eigenes Passwort festlegen',hint:'dann kennst du es nicht mehr',checked:true},...rechteChecks(null)],ok:'Anlegen',
      check:v=>!v.name.trim()?{name:'Bitte einen Namen eingeben.'}:pwFehler(v.passwort,v.name)?{passwort:pwFehler(v.passwort,v.name)}:null});
    if(!v) return;
    try{ await kontoApi('anlegen',{name:v.name,passwort:v.passwort,admin:v.admin,rechte:rechteAus(v),pw_aendern:v.pw_aendern}); toast(`Konto „${v.name}“ angelegt`); kontenListe=null; protokoll=null; renderPage(); }
    catch(err){ toast(err.message,true); }
    return; }
  if(e.target.closest('[data-kentsperren]')){ try{ await kontoApi('sperren_aufheben'); protokoll=null; kontenListe=null; renderPage(); toast('Sperren aufgehoben'); }catch(err){ toast(err.message,true); } return; }
  const ed=e.target.closest('[data-kedit]'); if(!ed) return;
  const k=kontenListe.konten.find(x=>x.id===ed.dataset.kedit); if(!k) return;
  const ich=k.id===KONTO.id;
  const v=await uiDialog({title:`Konto „${k.name}“`,wide:true,fields:[{k:'name',l:'Name',value:k.name},{k:'email',l:'E-Mail für Hinweise (freiwillig)',value:k.email||'',ph:'name@beispiel.de'}],checks:rechteChecks(k),ok:'Speichern',
    html:`<div class="btns" style="margin:4px 0 0"><button type="button" data-kx="pw">Neues Passwort setzen …</button>${ich?'':'<button type="button" data-kx="totp">Code-App &amp; Passkeys zurücksetzen</button>'}<button type="button" data-kx="alle">Alle Geräte abmelden</button>${ich?'':'<button type="button" class="danger" data-kx="del">Konto löschen</button>'}</div>`,
    onclick:async(btn,close)=>{ const x=btn.dataset.kx;
      try{
        if(x==='pw'){ const p=await uiDialog({title:`Neues Passwort für „${k.name}“`,fields:[{k:'pw',l:'Neues Passwort',type:'password',regeln:{name:k.name}}],checks:ich?[]:[{k:'aendern',l:'Beim nächsten Anmelden eigenes Passwort festlegen',checked:true}],ok:'Setzen',check:v=>pwFehler(v.pw,k.name)?{pw:pwFehler(v.pw,k.name)}:null});
          if(p){ await kontoApi('passwort_setzen',{id:k.id,passwort:p.pw,pw_aendern:!ich&&!!p.aendern}); toast('Passwort gesetzt – das Konto wurde überall abgemeldet'); } }
        if(x==='totp'&&await uiConfirm(`Code-App und Passkeys von „${k.name}“ zurücksetzen? Beim nächsten Anmelden muss die Code-App neu eingerichtet werden.`,{title:'Zurücksetzen?',ok:'Zurücksetzen',danger:true})){ await kontoApi('totp_zuruecksetzen',{id:k.id}); toast('Code-App zurückgesetzt'); }
        if(x==='alle'&&await uiConfirm(`Alle Geräte von „${k.name}“ abmelden?`,{title:'Abmelden?',ok:'Abmelden',danger:true})){ await kontoApi('abmelden_alle',{id:k.id}); toast('Abgemeldet'); }
        if(x==='del'&&await uiConfirm(`Konto „${k.name}“ löschen?`)){ await kontoApi('loeschen',{id:k.id}); toast('Konto gelöscht'); close(); }
        kontenListe=null; protokoll=null; renderPage();
      }catch(err){ toast(err.message,true); } }});
  if(!v) return;
  try{ await kontoApi('aendern',{id:k.id,name:v.name,email:v.email,admin:v.admin,rechte:rechteAus(v)}); toast('Gespeichert'+(ich?' – neu laden, damit die Rechte hier wirken':'')); kontenListe=null; renderPage(); }
  catch(err){ toast(err.message,true); }
});

/* Passkey ist der Hauptweg: wer noch keinen hat, bekommt ihn nach dem Anmelden angeboten (über HTTPS, höchstens alle 14 Tage) */
setTimeout(async()=>{
  if(!KONTO.id||KONTO.qr||!KONTO.passkey||location.protocol!=='https:'||!window.PublicKeyCredential||KONTO.pkAnzahl) return;
  const key='netzplan-pkfrage:'+KONTO.id; try{ if(Date.now()-(+localStorage.getItem(key)||0)<14*86400000) return; }catch{}
  const v=await uiDialog({title:'Passkey einrichten?',ok:'Jetzt einrichten',cancel:'Später',
    text:'Mit einem Passkey meldest du dich künftig ohne Passwort und Code an – nur mit Fingerabdruck, Gesicht oder PIN. Das ist schneller und sicherer. Passwort und Code-App bleiben als Ersatzweg bestehen.'});
  try{ localStorage.setItem(key,String(Date.now())); }catch{}
  if(v) passkeyNeu();
},2500);
