/* Netzplan – Einstellungen: Sicherung, zusätzliche Kopie, Wiederherstellen */
"use strict";
/* ---------- Backup: Ziel auf dem Server, täglich automatisch, manuell, Versionen, Status ---------- */
const bkCfg=()=>({ziel:'',taeglich:false,stunde:3,behalten:14,geheim:true,...(data.meta.backup||{})});
/* Wo läuft der Netzplan, und welcher Sicherungsordner passt? (ermittelt von tools/backup.py als root; vorher eine Schätzung aus dem Ordner) */
function bkUmgebung(){ const u=bkStatus&&bkStatus.umgebung; if(u&&u.vorschlag) return u;
  return {art:'linux',vorschlag:'/var/backups/netzplan',freigabe:false}; }
const bkBeispiel=()=>bkUmgebung().vorschlag;
function bkPfadFehler(z){ if(!z) return ''; if(/^[A-Za-z]:|\\/.test(z)||z.includes('\\')) return `Das ist ein Pfad auf einem Windows-PC. Gebraucht wird ein Ordner auf dem Server, z. B. ${bkBeispiel()} – sonst klappt die Sicherung nicht, wenn der PC aus ist.`; if(!z.startsWith('/')) return `Bitte den vollständigen Pfad auf dem Server angeben, beginnend mit „/“, z. B. ${bkBeispiel()}.`; return ''; }
function backupWarnung(){ if(!bkGeladen) return ''; const c=bkCfg(), s=bkStatus||{}, l=s.letzte; if(bkPending) return '';   // läuft gerade: erst das Ergebnis abwarten
  if(l&&l.ok===false) return `Die letzte Sicherung ist fehlgeschlagen – ${l.fehler||'unbekannter Fehler'}`;
  const k=bkKopie(), kp=s.kopie; if(k.an&&kp&&kp.ok===false&&l&&l.ok&&kp.datei===l.datei) return `Die Sicherung hat geklappt, die zusätzliche Kopie auf ${k.ziel} aber nicht – ${kp.fehler||'unbekannter Fehler'}`;
  if(c.taeglich&&c.ziel){ const ok=s.letzte_ok||0; if(!ok) return 'Die tägliche Sicherung ist eingeschaltet, hat aber noch nie geklappt.'; if(Date.now()/1000-ok>36*3600) return `Die letzte erfolgreiche Sicherung ist ${agoTxt(ok)} – die tägliche Sicherung läuft offenbar nicht.`; }
  return ''; }
/* Zusätzliche Kopie jeder Sicherung (freiwillig, standardmäßig aus): SMB-Freigabe über smbclient oder zweiter Ordner auf dem Server.
   Das SMB-Passwort liegt wie die der Datenquellen in quellen-geheim.php (Schlüssel „_bkkopie“) und kommt nie zurück in den Browser. */
const bkKopie=()=>({an:false,art:'smb',ziel:'',benutzer:'',...((data.meta.backup||{}).kopie||{})});
const BK_SMB=/^\/\/[A-Za-z0-9._-]{1,253}\/[^/\\"*?<>|:;]{1,80}(\/[^/\\"*?<>|:;]{1,120}){0,8}\/?$/;
function bkKopieFehler(art,z){ if(!z) return 'Bitte ein Ziel angeben.'; if(art==='smb') return BK_SMB.test(z)?'':'Bitte so angeben: //server/freigabe oder //server/freigabe/ordner (Server als Name oder IP).'; return bkPfadFehler(z)||(z.replace(/\/+$/,'')===bkCfg().ziel?'Das ist schon der Zielordner der Sicherung – bitte einen anderen wählen.':''); }
function bkKopieZeile(){ const k=bkKopie(), s=bkStatus||{}, kp=s.kopie&&s.kopie.ziel===k.ziel?s.kopie:null;
  if(!k.an) return sZeile('Zusätzliche Kopie','jede Sicherung auch auf eine Freigabe oder in einen zweiten Ordner – freiwillig','aus',sKnopf('data-bkx="kopie"'));
  const pw=k.art==='smb'&&secretIds&&!secretIds.has('_bkkopie')&&k.benutzer?' · <span class="warnt">Passwort fehlt</span>':'';
  const st=!kp?'noch keine Kopie':kp.ok?`zuletzt ${esc(agoTxt(kp.zeit))}`:`<span class="warnt">fehlgeschlagen ${esc(agoTxt(kp.zeit))}: ${esc(kp.fehler||'unbekannter Fehler')}</span>`;
  return sZeile('Zusätzliche Kopie',`${k.art==='smb'?'SMB-Freigabe':'zweiter Ordner'}${k.benutzer&&k.art==='smb'?' · '+esc(k.benutzer):''} · ${st}${pw}`,`<span class="mono">${esc(k.ziel)}</span>`,sKnopf('data-bkx="kopie"')); }
const bkMB=b=>b>=1048576?(b/1048576).toFixed(1).replace('.',',')+' MB':Math.max(1,Math.round(b/1024))+' KB';
function backupHTML(){ if(!bkGeladen) return sKopf('Sicherung','')+'<p class="sub">Wird geladen …</p>'; const c=bkCfg(), s=bkStatus||{}, l=s.letzte, t=s.test, pf=bkPfadFehler(c.ziel), w=backupWarnung();
  const mb=bkMB;
  const status=!c.ziel?sTag(null,'nicht eingerichtet'):l&&l.ok===false?sTag(false,'✗ fehlgeschlagen'):w?sTag(false,'Achtung'):l?sTag(true,'✓ in Ordnung'):sTag(null,'noch keine Sicherung');
  const letzte=l?(l.ok?`${esc(agoTxt(l.zeit))} · ${mb(l.groesse||0)} · ${l.anzahl||1} ${l.anzahl===1?'Version':'Versionen'} im Ziel`:`${esc(agoTxt(l.zeit))} – ${esc(l.fehler||'unbekannter Fehler')}`):'noch keine';
  const tst=t&&(!l||t.zeit>=l.zeit)&&(t.ziel===undefined||t.ziel===c.ziel)?(t.ok?`<div class="okbox">✓ Ziel getestet ${esc(agoTxt(t.zeit))}: erreichbar und beschreibbar.${t.hinweis?`<br><span class="warnt">${esc(t.hinweis)}</span>`:''}</div>`:`<div class="errbox">✗ Ziel-Test ${esc(agoTxt(t.zeit))}: ${esc(t.fehler)}</div>`):'';
  const kt=s.kopie_test, k0=bkKopie(), ktst=k0.an&&kt&&t&&kt.zeit>=t.zeit-5&&kt.ziel===k0.ziel&&tst?(kt.ok?`<div class="okbox">✓ Ziel der Kopie erreichbar und beschreibbar.</div>`:`<div class="errbox">✗ Ziel der Kopie: ${esc(kt.fehler)}</div>`):'';
  const pend=bkPending&&bkPending.art!=='wiederherstellen'?`<div class="infobox">⏳ ${bkPending.art==='test'?'Test':'Sicherung'} angefordert ${esc(agoTxt(bkPending.zeit/1000))} – läuft gerade, das Ergebnis erscheint hier gleich.</div>`:'';
  return sKopf('Sicherung','')+
    (w&&!(l&&l.ok===false)?`<div class="warnbox">${esc(w)}</div>`:'')+(l&&l.ok===false?`<div class="errbox">Die letzte Sicherung ist fehlgeschlagen: ${esc(l.fehler||'unbekannter Fehler')}</div>`:'')+
    sKarte([sZeile('Status',l&&l.ok&&l.datei?`<span class="mono">${esc(l.datei)}</span>`:'',status,''),
      sZeile('Letzte Sicherung','',letzte,''),
      (()=>{ const u=bkUmgebung(), imGast=u.lokal===true&&(u.art==='container'||u.art==='vm');
        if(!c.ziel) return sZeile('Zielordner',`Vorschlag: <span class="mono">${esc(u.vorschlag)}</span>`,'<span class="sub">keiner</span>',
          `${sKnopf('data-bkvor','Übernehmen','primary')} ${sKnopf('data-bkx="ziel"','Anderer …')}`);
        return sZeile('Zielordner',pf?`<span class="warnt">${esc(pf)}</span>`:imGast?`liegt im ${u.art==='vm'?'System der VM':'Container'} – geht er verloren, hilft das Proxmox-Backup`:'ein Ordner auf dem Server, nicht im Web-Ordner',`<span class="mono">${esc(c.ziel)}</span>`,sKnopf('data-bkx="ziel"')); })(),
      sZeile('Automatisch','',c.taeglich?`täglich ${String(c.stunde).padStart(2,'0')}:00 Uhr · ${c.behalten} behalten`:'aus',sKnopf('data-bkx="auto"')),
      sZeile('Passwörter mitsichern','die der Datenquellen – nötig für eine vollständige Wiederherstellung',c.geheim?'ja':'nein',sKnopf('data-bkx="geheim"')),
      bkKopieZeile()])+
    `<div class="btns"><button class="primary" data-bk="jetzt"${!c.ziel||pf?' disabled':''}>Jetzt sichern</button><button data-bk="test"${!c.ziel||pf?' disabled':''}>Ziel testen</button>${KONTO.admin&&!KONTO.qr?'<button data-act3="dlsicherung">Herunterladen …</button>':''}</div>
    ${pend}${tst}${ktst}`; }
page.addEventListener('click',async e=>{ if(!e.target.closest('[data-bkvor]')) return; const c=bkCfg(), u=bkUmgebung();
  data.meta.backup={...c,ziel:u.vorschlag,...(c.ziel?{}:{taeglich:true})}; logEntry('Backup: Zielordner '+u.vorschlag+' (Vorschlag übernommen)');
  await commitSettings('Sicherung eingerichtet'); toast(`Gesichert wird ab jetzt täglich nach ${u.vorschlag} – die erste Sicherung läuft gleich`); renderPage();
  page.querySelector('[data-bk="jetzt"]')?.click(); });   // gleich einmal sichern – dann ist sofort klar, ob der Ordner passt
page.addEventListener('click',async e=>{ const b=e.target.closest('[data-bkx]'); if(!b) return; const x=b.dataset.bkx, c=bkCfg(); let neu=null, txt='';
  if(x==='ziel'){ const u=bkUmgebung(); const v=await uiDialog({title:'Zielordner',fields:[{k:'ziel',l:'Ordner auf dem Server',value:c.ziel||u.vorschlag,ph:u.vorschlag,mono:true,
      hint:'Ein Ordner auf dem Server, z. B. der vorgeschlagene; fehlende Ordner werden angelegt.'+' Nicht im Web-Ordner – sonst wären die Sicherungen über den Browser abrufbar.'}],ok:'Speichern',check:y=>bkPfadFehler(y.ziel.trim())?{ziel:bkPfadFehler(y.ziel.trim())}:null});
    if(!v) return; neu={ziel:v.ziel.trim().replace(/\/+$/,'')}; txt=`Zielordner ${neu.ziel||'—'}`; }
  if(x==='auto'){ const v=await uiDialog({title:'Automatisch sichern',html:`<label style="display:block;margin:0 0 4px;font-size:13px;color:var(--muted)">Uhrzeit</label><select name="stunde" style="width:auto">${Array.from({length:24},(_,h)=>`<option value="${h}"${+c.stunde===h?' selected':''}>${String(h).padStart(2,'0')}:00 Uhr</option>`).join('')}</select>`,
      fields:[{k:'behalten',l:'Versionen behalten',value:String(c.behalten),mono:true,hint:'Ältere Sicherungen werden gelöscht.'}],checks:[{k:'taeglich',l:'Täglich automatisch sichern',checked:c.taeglich}],ok:'Speichern',
      check:y=>/^\d{1,3}$/.test(y.behalten.trim())&&+y.behalten>=1&&+y.behalten<=365?null:{behalten:'Bitte eine Zahl zwischen 1 und 365.'}});
    if(!v) return; neu={taeglich:!!v.taeglich,behalten:+v.behalten,stunde:Math.max(0,Math.min(23,+(v.stunde??c.stunde)||0))};
    txt=neu.taeglich?`täglich ${neu.stunde}:00, ${neu.behalten} behalten`:'automatisch aus'; }
  if(x==='geheim'){ const v=await uiDialog({title:'Passwörter mitsichern',text:'Sollen die Passwörter der Datenquellen (FRITZ!Box, UniFi, SNMP) mit in die Sicherung? Ohne sie musst du sie nach einem Umzug oder einer Wiederherstellung neu eintragen.',checks:[{k:'geheim',l:'Passwörter mitsichern',checked:c.geheim}],ok:'Speichern'});
    if(!v) return; neu={geheim:!!v.geheim}; txt=`Passwörter mitsichern ${neu.geheim?'an':'aus'}`; }
  if(x==='kopie'){ const k=bkKopie(), hatPw=!!(secretIds&&secretIds.has('_bkkopie'));
    const v=await uiDialog({title:'Zusätzliche Kopie',text:'Jede Sicherung wird zusätzlich hierhin kopiert – z. B. auf eine Freigabe der NAS. Dort bleiben genauso viele Versionen wie im Zielordner.',
      html:`<label style="display:block;margin:0 0 4px;font-size:13px;color:var(--muted)">Art</label><select name="art" style="width:auto"><option value="smb"${k.art==='smb'?' selected':''}>SMB-Freigabe (Windows-Freigabe, NAS)</option><option value="ordner"${k.art==='ordner'?' selected':''}>Ordner auf dem Server (z. B. vom Proxmox-Host eingebunden)</option></select>`,
      fields:[{k:'ziel',l:'Ziel',value:k.ziel,ph:'//nas/Backup/Netzplan',mono:true,hint:'SMB: //server/freigabe/ordner – Ordner: vollständiger Pfad, z. B. /mnt/nas/netzplan'},
        {k:'benutzer',l:'Benutzer (nur SMB)',value:k.benutzer,ph:'leer = Gast',mono:true,hint:'Bei einer Domäne: DOMÄNE\\name'},
        {k:'pw',l:'Passwort (nur SMB)',type:'password',value:'',ph:hatPw?'leer lassen = unverändert':'Passwort'}],
      checks:[{k:'an',l:'Kopie einschalten',checked:k.an||!k.ziel}],ok:'Speichern',
      check:y=>{ if(!y.an&&!y.ziel.trim()) return null; const f=bkKopieFehler(y.art,y.ziel.trim()); if(f) return {ziel:f}; if(/[\r\n]/.test(y.pw)) return {pw:'Bitte ohne Zeilenumbruch.'}; return null; }});
    if(!v) return; const kn={an:!!v.an,art:v.art==='ordner'?'ordner':'smb',ziel:v.ziel.trim().replace(/\/+$/,''),benutzer:v.art==='ordner'?'':v.benutzer.trim()};
    if(v.pw&&kn.art==='smb'){ try{ await setSecret('_bkkopie',v.pw); }catch(err){ toast('Passwort nicht gespeichert: '+err.message,'err'); return; } }
    if(kn.art==='ordner'&&hatPw){ try{ await setSecret('_bkkopie',''); }catch{} }   // kein SMB mehr: Passwort nicht liegen lassen
    data.meta.backup={...c,kopie:kn}; logEntry(`Backup: zusätzliche Kopie ${kn.an?'nach '+kn.ziel:'aus'}`); await commitSettings('Sicherung geändert'); renderPage();
    if(kn.an&&c.ziel) page.querySelector('[data-bk="test"]')?.click();   // gleich ausprobieren
    return; }
  if(!neu) return; data.meta.backup={...c,...neu}; logEntry('Backup: '+txt); await commitSettings('Sicherung geändert'); renderPage(); });
const BK_TEILE={plan:'Plan-Daten',bilder:'Bilder',geheim:'Konten und Passwörter',programm:'Programm'};
function restoreHTML(mb){ const s=bkStatus||{}, L=Array.isArray(s.liste)?s.liste:[], w0=s.wiederherstellung, w=w0&&Date.now()/1000-w0.zeit<3*86400?w0:null;   // Meldung nach 3 Tagen nicht mehr zeigen
  const res=w?(w.ok?`<div class="okbox">✓ ${esc(agoTxt(w.zeit))} wiederhergestellt aus <span class="mono">${esc(w.datei)}</span>: ${w.teile.map(t=>esc(BK_TEILE[t]||t)).join(', ')}. Der Stand davor liegt als <span class="mono">${esc(w.sicherung_vorher||'')}</span> im Zielordner.</div>`
    :`<div class="errbox">✗ Wiederherstellen ${esc(agoTxt(w.zeit))} fehlgeschlagen: ${esc(w.fehler||'unbekannter Fehler')}</div>`):'';
  const pend=bkPending&&bkPending.art==='wiederherstellen'?`<div class="infobox">⏳ Wiederherstellen von <span class="mono">${esc(bkPending.datei)}</span> angefordert – läuft gerade, das Ergebnis erscheint hier gleich.</div>`:'';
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
    html:'<p class="sub" style="margin:4px 0 0">Läuft sofort auf dem Server. Ungespeicherte Änderungen hier im Browser gehen dabei verloren.</p>',
    check:v=>Object.keys(BK_TEILE).some(k=>v[k])?null:{_checks:'Bitte mindestens einen Teil auswählen.'}});
  if(!v) return; const teile=Object.keys(BK_TEILE).filter(k=>v[k]);
  try{ const r=await fetch('save.php?action=backup',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({art:'wiederherstellen',datei,teile})}); const j=await r.json().catch(()=>({})); if(!r.ok||!j.ok) throw new Error(j.error||'HTTP '+r.status);
    bkPending={art:'wiederherstellen',datei,zeit:Date.now()}; logEntry(`Wiederherstellen angefordert: ${datei} (${teile.map(t=>BK_TEILE[t]).join(', ')})`); toast('Wiederherstellen läuft …'); renderPage(); bkVerfolgen(); }
  catch(err){ toast('Anfordern ging nicht: '+err.message,true); } });
/* Nach dem Anfordern alle 2 Sekunden nachsehen, bis das Ergebnis da ist – der Server erledigt es meist binnen Sekunden */
let bkVerfolgt=false;
async function bkVerfolgen(){ if(bkVerfolgt) return; bkVerfolgt=true; const start=Date.now(), art=bkPending&&bkPending.art;
  while(bkPending&&Date.now()-start<(scanAbstand()*60+120)*1000){ await new Promise(r=>setTimeout(r,2000)); await fetchBackupStatus(); }
  bkVerfolgt=false;
  if(!bkPending){ const s=bkStatus||{}, x=art==='test'?s.test:art==='wiederherstellen'?s.wiederherstellung:s.letzte;
    if(x) toast(x.ok===false?`${art==='test'?'Test':art==='wiederherstellen'?'Wiederherstellen':'Sicherung'} fehlgeschlagen: ${x.fehler||'siehe Sicherung'}`:art==='test'?'✓ Ziel funktioniert':art==='wiederherstellen'?'✓ Wiederhergestellt':'✓ Sicherung erstellt',x.ok===false); }
  else toast('Der Server hat den Auftrag noch nicht erledigt – läuft das Skript? (⚙ Scan & Geräte)',true);
  if(setZeigt('backup')||setZeigt('wiederherstellen')) renderPage(); }
page.addEventListener('click',async e=>{ const b=e.target.closest('[data-bk]'); if(!b) return; const art=b.dataset.bk;
  if(dirty&&!await uiConfirm('Es gibt ungespeicherte Änderungen. Die Sicherung nimmt den zuletzt gespeicherten Stand. Trotzdem fortfahren?',{title:'Ungespeicherte Änderungen',ok:'Fortfahren'})) return;
  try{ const r=await fetch('save.php?action=backup',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({art})}); const j=await r.json().catch(()=>({})); if(!r.ok||!j.ok) throw new Error(j.error||'HTTP '+r.status);
    bkPending={art,zeit:Date.now()}; toast(art==='test'?'Ziel wird getestet …':'Sicherung läuft …'); renderPage(); bkVerfolgen(); }
  catch(err){ toast('Anfordern ging nicht: '+err.message,true); } });
