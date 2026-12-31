/* Netzplan – Suche in den Einstellungen: findet Seiten, Zeilen, Überschriften und Erklärungen aller Einstellungsseiten,
   die das Konto sehen darf. Ein Treffer öffnet die Seite und hebt die Stelle kurz hervor. */
"use strict";
let setSucheText='', setIndex=null;
/* Wörter, unter denen man etwas sucht, das anders heißt */
const SET_SYNONYME={ha:'home assistant homeassistant mqtt mosquitto smart home sensor erreichbar',https:'https ssl tls zertifikat lets encrypt verschlüsselung domain dns reverse proxy schloss do.de token',kontoprot:'konten passwort geändert zugang protokoll admin sicherheit',geraete:'angemeldet bleiben abmelden geräte qr fremd letzte anmeldungen',versand:'smtp gmail google oauth mailserver absender test-mail',mailtexte:'vorlage betreff text mail',wiederherstellen:'restore zurückholen alter stand wiederherstellen',neustart:'neu starten herunterfahren reboot aus server container vm',konto:'passwort passkey zwei faktor totp code app profil name',anmeldung:'passwort passkey angemeldet bleiben geräte totp',
  konten:'benutzer nutzer rechte familie admin',zugriff:'erreichbar netze vpn https domain zugang außen sperre',mail:'e-mail smtp gmail google benachrichtigung störung sicherung fehlgeschlagen',
  scan:'skript cron aufgabenplaner ping zeitplan',backup:'backup sicherung wiederherstellen restore uhrzeit täglich ordner smb freigabe nas kopie zweites ziel samba netzlaufwerk',version:'update aktualisieren github neustart herunterfahren server uhrzeit automatisch installationshilfe',
  install:'installieren proxmox linux umzug anleitung container vm',look:'farbe logo dunkel hell theme design',general:'titel name standort',unbekannt:'vergessen aufräumen offline unbekannt löschen',
  sources:'fritzbox unifi snmp router controller quelle',updates:'firmware modell geräte update',export:'drucken pdf csv bild export',log:'verlauf protokoll änderungen',login:'anmeldeprotokoll fehlversuche'};
const sNorm=t=>String(t||'').toLowerCase().replace(/ä/g,'ae').replace(/ö/g,'oe').replace(/ü/g,'ue').replace(/ß/g,'ss').replace(/\s+/g,' ').trim();
function setIndexBauen(){
  const L=[], div=document.createElement('div');
  for(const [,seiten] of setGruppen()) for(const [k,titel,,teile] of seiten){
    const info=(SET_SEITEN.find(x=>x[0]===k)||[])[4]||'';
    L.push({k,seite:titel,titel,sub:info,text:sNorm(titel+' '+info+' '+(teile||[k]).map(t=>SET_SYNONYME[t]||'').join(' ')),gewicht:3});
    for(const t of teile||[k]){
      let html=''; try{ html=teilHTML(t); }catch{ continue; }
      div.innerHTML=html; div.querySelectorAll('.setzurueck,script,style').forEach(x=>x.remove());
      const tn=(teile||[]).length>1?(TEIL_NAMEN[t]||t):'';
      if(tn) L.push({k,t,seite:titel,titel:tn,sub:'',text:sNorm(tn+' '+titel+' '+(SET_SYNONYME[t]||'')),gewicht:4});
      L.find(x=>x.k===k&&!x.t).text+=' '+sNorm(div.textContent);   // ganze Seite: jedes Wort darauf findet wenigstens die Seite
      const gesehen=new Set();
      div.querySelectorAll('.zrow .zl, .zkopf b, h3, h4, summary, .setcard>b, label.chk, .anl li>b, li>b').forEach(el=>{
        let c=el.cloneNode(true), sm=c.querySelector('small'); const sub=sm?sm.textContent.trim():''; if(sm) sm.remove();
        const ti=c.textContent.replace(/\s+/g,' ').trim(); if(!ti||ti.length>90||gesehen.has(ti)) return; gesehen.add(ti);
        L.push({k,t,seite:titel+(tn?' › '+tn:''),titel:ti,sub,text:sNorm(ti+' '+sub),gewicht:el.matches('.zrow .zl')?2:1,anl:!!el.closest('details')}); });
    }
  }
  return L;
}
function setSucheErgebnisse(){
  if(!setIndex) setIndex=setIndexBauen();
  const w=sNorm(setSucheText).split(' ').filter(Boolean);
  const T=setIndex.filter(x=>w.every(v=>x.text.includes(v)))
    .map(x=>{ const t=sNorm(x.titel); return {...x,p:(x.anl?-40:0)+x.gewicht*5+(w.every(v=>t.includes(v))?30:0)+(t.startsWith(w[0])?8:0)+(x.titel!==x.seite&&w.every(v=>sNorm(x.titel+' '+x.sub).includes(v))?12:0)}; })
    .sort((a,b)=>b.p-a.p).slice(0,30);
  if(!T.length) return `<div class="setkeine">Nichts gefunden für „${esc(setSucheText.trim())}“.</div>`;
  return `<div class="sgruppe">${T.length===30?'Die ersten 30 Treffer':T.length+' Treffer'}</div>`+T.map((x,i)=>`<button class="settreffer${i===0?' erst':''}" data-setsec="${esc(x.k)}"${x.t?` data-setteil="${esc(x.t)}"`:''} data-setfind="${esc(x.titel===x.seite?'':x.titel)}">
    <span><b>${esc(x.titel)}</b><small>${esc(x.titel===x.seite?x.sub:x.seite)}${x.sub&&x.titel!==x.seite?' · '+esc(x.sub.length>60?x.sub.slice(0,60)+' …':x.sub):''}</small></span></button>`).join('');
}
function setSucheAktualisieren(){ const l=page.querySelector('.setnavliste'); if(!l) return;
  if(setSucheText.trim()) l.innerHTML=setSucheErgebnisse(); else { setIndex=null; renderPage(); setTimeout(()=>{const f=document.getElementById('setSucheFeld'); if(f) f.focus();},0); } }
page.addEventListener('input',e=>{ if(e.target.id!=='setSucheFeld') return; setSucheText=e.target.value; setSucheAktualisieren(); });
page.addEventListener('keydown',e=>{ if(e.target.id!=='setSucheFeld') return;
  if(e.key==='Escape'){ e.preventDefault(); e.target.value=''; setSucheText=''; setSucheAktualisieren(); }
  else if(e.key==='Enter'){ e.preventDefault(); const b=page.querySelector('.settreffer'); if(b) b.click(); }
  else if(e.key==='ArrowDown'){ e.preventDefault(); const b=page.querySelector('.settreffer'); if(b) b.focus(); } });
page.addEventListener('keydown',e=>{ const b=e.target.closest&&e.target.closest('.settreffer'); if(!b) return;
  if(e.key==='ArrowDown'){ e.preventDefault(); const n=b.nextElementSibling; if(n) n.focus(); }
  if(e.key==='ArrowUp'){ e.preventDefault(); const v=b.previousElementSibling; if(v&&v.classList.contains('settreffer')) v.focus(); else document.getElementById('setSucheFeld').focus(); } });
/* Treffer anklicken: Seite öffnen (macht der Klick auf data-setsec), danach die Stelle suchen und hervorheben */
page.addEventListener('click',e=>{ const b=e.target.closest('.settreffer'); if(!b) return; const ziel=b.dataset.setfind; if(b.dataset.setteil) setTeilWahl[b.dataset.setsec]=b.dataset.setteil;
  setSucheText=''; setIndex=null;
  setTimeout(()=>{ if(!ziel) return; const n=sNorm(ziel);
    const el=[...page.querySelectorAll('.setmain .zrow .zl, .setmain .zkopf b, .setmain h3, .setmain h4, .setmain summary, .setmain label.chk, .setmain li>b')].find(x=>{
      const t=x.cloneNode(true); const sm=t.querySelector('small'); if(sm) sm.remove(); return sNorm(t.textContent)===n; });
    if(!el) return; const det=el.closest('details'); if(det) det.open=true;
    const z=el.closest('.zrow,.setcard,details,li')||el; z.scrollIntoView({block:'center',behavior:'smooth'});
    z.classList.remove('setfund'); void z.offsetWidth; z.classList.add('setfund'); setTimeout(()=>z.classList.remove('setfund'),2600); },60); },true);
/* Strg+K oder „/“ in den Einstellungen springt ins Suchfeld */
document.addEventListener('keydown',e=>{ if(view!=='settings') return; const f=document.getElementById('setSucheFeld'); if(!f) return;
  const tippt=/^(INPUT|TEXTAREA|SELECT)$/.test((document.activeElement||{}).tagName||'')||document.querySelector('dialog[open]');
  if((e.key==='k'&&(e.ctrlKey||e.metaKey))||(e.key==='/'&&!tippt)){ e.preventDefault(); if(setListe===false&&innerWidth<=760){ setListe=true; renderPage(); } (document.getElementById('setSucheFeld')||f).focus(); } });
/* Wird die Seite neu gezeichnet (z. B. nach einem Scan), während man tippt: Suchfeld wieder fokussieren */
let setSucheFokus=false;
document.addEventListener('focusin',e=>{ if(e.target.id==='setSucheFeld') setSucheFokus=true; });
document.addEventListener('focusout',e=>{ if(e.target.id==='setSucheFeld') setTimeout(()=>{ setSucheFokus=document.activeElement&&document.activeElement.id==='setSucheFeld'; },0); });
{ const rp=renderPage; renderPage=function(){ const war=setSucheFokus; rp.apply(this,arguments);
    if(war&&view==='settings'){ const f=document.getElementById('setSucheFeld'); if(f&&document.activeElement!==f){ f.focus(); const n=f.value.length; try{ f.setSelectionRange(n,n); }catch{} } } }; }
