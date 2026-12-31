/* ---------- Home Assistant über MQTT (⚙ Benachrichtigungen → Home Assistant) ----------
   Nur Admins. Angehakte Geräte („In Home Assistant zeigen“ im Gerätefenster) erscheinen in Home Assistant als Gerät mit
   dem Sensor „Erreichbar“. Gesendet wird nach jedem Scan von tools/ha_mqtt.py (als Webserver-Benutzer) und auf Knopfdruck.
   Das MQTT-Passwort geht nur zum Server, nie zurück. */
"use strict";
let haInfo=null, haLaedt=false, haFehler='';
async function ladeHa(){ if(haLaedt) return; haLaedt=true;
  try{ const r=await fetch('aktion.php?ha'); const t=await r.text(); let j=null; try{ j=JSON.parse(t); }catch{}
    if(j&&j.ok){ haInfo=j; haFehler=''; } else haFehler=(j&&j.error)||`Antwort ${r.status}`; }
  catch(e){ haFehler='Keine Verbindung zum Server ('+(e.message||e)+')'; }
  haLaedt=false; if(setZeigt('ha')) renderPage(); }
function haHTML(){
  const kopf=sKopf('Home Assistant','Ausgewählte Geräte erscheinen in Home Assistant mit „Erreichbar“ (online/offline) – über MQTT.');
  if(!haInfo&&haFehler) return kopf+`<div class="errbox">Konnte nicht geladen werden: ${esc(haFehler)}</div><div class="btns"><button data-hax="neu">Erneut laden</button></div>`;
  if(!haInfo){ ladeHa(); return kopf+'<p class="sub">Wird geladen …</p>'; }
  const c=haInfo.cfg||{}, s=haInfo.status||{};
  const hilfe=sHilfe(`<ol style="margin:0;padding-left:20px;line-height:1.6">
    <li>In Home Assistant die App „Mosquitto broker“ installieren und starten; die MQTT-Integration erscheint dann unter Geräte &amp; Dienste.</li>
    <li>In Home Assistant einen eigenen Benutzer für den Netzplan anlegen (Einstellungen → Personen → Benutzer, ohne Administrator-Rechte) – mit ihm meldet sich der Netzplan bei Mosquitto an.</li>
    <li>Hier „Einrichten …“: Adresse von Home Assistant, Port 1883, Benutzer und Passwort.</li>
    <li>Im Netzplan beim Gerät (Bearbeiten) „In Home Assistant zeigen“ anhaken. Es erscheint nach dem nächsten Scan in Home Assistant, sofort mit „Jetzt senden“.</li></ol>
    <p class="sub" style="margin:8px 0 0">Unbekannte Geräte werden nie übertragen. Nimmst du ein Häkchen heraus oder schaltest das hier aus, verschwinden die Geräte auch aus Home Assistant.</p>`);
  if(!c.an) return kopf+sKarte([sZeile('Status','',sTag(null,'aus'),sKnopf('data-hax="einrichten"','Einrichten …','primary'))])+hilfe;
  const tag=s.ok===false?sTag(false,'✗ Fehler'):s.zeit?sTag(true,'✓ verbunden'):sTag(null,'noch nicht gesendet');
  return kopf+(s.ok===false&&s.fehler?`<div class="errbox">${esc(s.fehler)}</div>`:'')+sKarte([
    sZeile('Status',s.zeit?`zuletzt gesendet ${esc(agoTxt(s.zeit))}`:'',tag,''),
    sZeile('MQTT-Server','',`<span class="mono">${esc(c.host)}:${esc(c.port)}</span>`,sKnopf('data-hax="einrichten"')),
    sZeile('Anmeldung','',c.benutzer?esc(c.benutzer)+(haInfo.passwort?' · Passwort gespeichert':' · <span class="warnt">Passwort fehlt</span>'):'ohne Anmeldung',''),
    sZeile('Geräte','angehakt mit „In Home Assistant zeigen“ im Gerätefenster',`${haInfo.angehakt||0}`,'')])+
    `<div class="btns"><button data-hax="senden">Jetzt senden</button><button data-hax="test">Verbindung testen</button><button class="danger" data-hax="aus">Ausschalten</button></div>`+hilfe;
}
async function haSenden(body,txt){
  try{ const r=await fetch('aktion.php?ha',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
    const j=await r.json().catch(()=>({ok:false,error:'Antwort vom Server unverständlich'})); if(!j.ok) throw new Error(j.error||'Fehler');
    haInfo=j; if(j.test) toast(j.test.ok?'Verbindung und Anmeldung klappen':'Verbindung: '+(j.test.fehler||'Fehler'),!j.test.ok); else if(txt) toast(txt,j.status&&j.status.ok===false); }
  catch(err){ if(err.message) toast(err.message,true); }
  renderPage(); }
page.addEventListener('click',async e=>{ const b=e.target.closest('[data-hax]'); if(!b) return; const x=b.dataset.hax;
  if(x==='neu'){ haFehler=''; renderPage(); return; }
  if(!haInfo) return; const c=haInfo.cfg||{};
  if(x==='senden'){ b.disabled=true; return haSenden({senden:true},'Gesendet'); }
  if(x==='test'){ b.disabled=true; return haSenden({test:true}); }
  if(x==='aus'){ if(!await uiConfirm('Home Assistant ausschalten? Die Netzplan-Geräte verschwinden dann auch aus Home Assistant, das gespeicherte Passwort wird gelöscht.')) return;
    return haSenden({...c,an:false},'Ausgeschaltet'); }
  const v=await uiDialog({title:'Home Assistant (MQTT)',text:'Der Netzplan meldet sich beim MQTT-Server von Home Assistant (App „Mosquitto broker“) an.',fields:[
      {k:'host',l:'MQTT-Server',value:c.host||'',ph:'192.168.1.11',mono:true,hint:'Adresse von Home Assistant'},
      {k:'port',l:'Port',value:String(c.port||1883),mono:true},
      {k:'benutzer',l:'Benutzer',value:c.benutzer||'',ph:'netzplan',hint:'ein eigener Home-Assistant-Benutzer für den Netzplan'},
      {k:'passwort',l:'Passwort',type:'password',value:'',ph:haInfo.passwort?'leer lassen = unverändert':'Passwort'}],
    ok:'Speichern und senden',
    check:y=>{ if(!/^[A-Za-z0-9.:-]{1,253}$/.test(y.host.trim())) return {host:'Bitte eine Adresse eintragen.'};
      const p=+y.port; if(!(p>=1&&p<=65535)) return {port:'Port 1 bis 65535'};
      if(/[\x00-\x1F]/.test(y.passwort)) return {passwort:'Bitte ohne Zeilenumbruch.'}; return null; }});
  if(!v) return;
  const body={an:true,host:v.host.trim(),port:+v.port,benutzer:v.benutzer.trim(),praefix:c.praefix||'netzplan'}; if(v.passwort) body.passwort=v.passwort;
  haSenden(body,'Gespeichert'); });
