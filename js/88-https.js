/* ---------- HTTPS direkt auf diesem Server (⚙ System → HTTPS) ----------
   Nur Admins, nur auf einem eigenen Netzplan-Server (Proxmox-Container/VM). Das Zertifikat holt tools/https.py (root)
   über die DNS-Prüfung von Let's Encrypt – der Netzplan muss dafür nicht aus dem Internet erreichbar sein.
   Der Zugangsschlüssel des DNS-Anbieters geht nur zum Server, nie zurück: hier steht nur „gespeichert“. */
let httpsInfo=null, httpsLaedt=false, httpsT=null;
/* DNS-Anbieter mit einem einzelnen Zugangsschlüssel – gleiche Liste in tools/https.py und aktion.php */
const HTTPS_ANBIETER={dode:['do.de (Domain-Offensive)','Domains → Einstellungen → Let\'s Encrypt API-Token (kann nur Prüfeinträge anlegen)'],
  cloudflare:['Cloudflare','Mein Profil → API-Token → Token mit dem Recht „Zone · DNS · Bearbeiten“ für die Domain'],
  hetzner:['Hetzner DNS','DNS Console → API Tokens'],
  ionos:['IONOS','developer.hosting.ionos.de → API-Schlüssel; eintragen als „Präfix.Geheimnis“'],
  desec:['deSEC','Token-Verwaltung → neuer Token'],
  duckdns:['DuckDNS','der Token oben auf duckdns.org (Name endet auf .duckdns.org)'],
  strato:['Strato (über deSEC)','Strato hat keine Schnittstelle – Umweg über deSEC: siehe Hilfe unter „HTTPS“. Hier den Token von deSEC eintragen.']};
const httpsAnbieter=k=>HTTPS_ANBIETER[k]||HTTPS_ANBIETER.dode;
/* Fehler beim Laden: Meldung zeigen statt sofort neu zu laden – sonst lädt und zeichnet die Seite endlos (friert ein) */
let httpsFehler='';
async function ladeHttps(){ if(httpsLaedt) return; httpsLaedt=true;
  try{ const r=await fetch('aktion.php?zertifikat'); const t=await r.text(); let j=null; try{ j=JSON.parse(t); }catch{}
    if(j&&j.ok){ httpsInfo=j; httpsFehler=''; } else httpsFehler=(j&&j.error)||`Antwort ${r.status}${t?': '+t.replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').trim().slice(0,160):''}`; }
  catch(e){ httpsFehler='Keine Verbindung zum Server ('+(e.message||e)+')'; }
  httpsLaedt=false; if(setZeigt('https')) renderPage(); httpsVerfolgen(); }
/* während das Zertifikat geholt wird: alle 3 s nachsehen, am Ende Bescheid geben */
function httpsVerfolgen(){ clearTimeout(httpsT); const i=httpsInfo; if(!i) return; const laeuft=i.angefordert||(i.status&&i.status.laeuft);
  if(laeuft){ i._lief=true; httpsT=setTimeout(ladeHttps,3000); return; }
  if(i._lief){ i._lief=false; const s=i.status||{}; if(i.cfg.an) toast(s.ok?'HTTPS ist eingerichtet':(s.fehler||'HTTPS hat nicht geklappt'),!s.ok); } }
const httpsDatum=t=>t?new Date(t*1000).toLocaleDateString('de-DE',{day:'numeric',month:'long',year:'numeric'}):'—';
function httpsHTML(){
  const kopf=sKopf('HTTPS','Verschlüsselte Verbindung mit Schloss im Browser – direkt auf diesem Server, ohne Reverse Proxy davor.');
  if(!httpsInfo&&httpsFehler) return kopf+`<div class="errbox">HTTPS-Einstellungen konnten nicht geladen werden: ${esc(httpsFehler)}</div><div class="btns"><button data-httpsneu>Erneut laden</button></div>`;
  if(!httpsInfo){ ladeHttps(); return kopf+'<p class="sub">Wird geladen …</p>'; }
  const i=httpsInfo, c=i.cfg||{}, s=i.status||{}, laeuft=i.angefordert||s.laeuft;
  if(!i.moeglich) return kopf+'<p class="sub">Geht nur auf einem eigenen Netzplan-Server (Proxmox-Container oder VM).</p>';
  const tag=!c.an?sTag(null,'aus'):laeuft?sTag(null,'⏳ wird eingerichtet'):s.ok?sTag(true,'✓ aktiv'):sTag(false,'✗ nicht aktiv');
  const rest=s.ablauf?Math.round((s.ablauf-Date.now()/1000)/86400):0;
  const meld=!c.an?'':laeuft?`<div class="infobox">⏳ Das Zertifikat wird geholt – das dauert meist ein bis zwei Minuten. Diese Seite meldet sich, wenn es fertig ist.</div>`
    :s.fehler?`<div class="${s.ok?'warnbox':'errbox'}">${esc(s.fehler)}</div>`:'';
  const hilfe=sHilfe(`<ol style="margin:0;padding-left:20px;line-height:1.6">
    <li>Beim Anbieter, bei dem die Domain liegt, einen Zugangsschlüssel (API-Token) holen – wo, steht beim Einrichten unter dem Feld. Unterstützt: ${Object.values(HTTPS_ANBIETER).map(a=>a[0]).join(', ')}.</li>
    <li>Hier „Einrichten …“: Anbieter wählen, Name (z. B. netzplan.example.org), E-Mail und Schlüssel eintragen. Der Netzplan holt das Zertifikat und erneuert es danach von selbst.</li>
    <li>Wenn „aktiv“ steht: im eigenen Router bzw. in der Firewall den Namen auf die IP-Adresse dieses Servers zeigen lassen (DNS-Eintrag). Ein Reverse Proxy davor wird dann nicht mehr gebraucht.</li>
    <li>Danach „http → https umleiten“ einschalten. Über die IP-Adresse bleibt der Netzplan weiter per http erreichbar – falls einmal etwas klemmt.</li></ol>
    <p class="sub" style="margin:8px 0 0"><b>Strato, 1&amp;1 und andere ohne Schnittstelle:</b> Umweg über deSEC (kostenlos).
      1) Auf <i>desec.io</i> ein Konto anlegen, dort eine Domain wie <span class="mono">meinname.dedyn.io</span> anlegen und einen Token erstellen.
      2) Bei Strato in der DNS-Verwaltung der Domain einmal einen CNAME-Eintrag setzen: <span class="mono">_acme-challenge.netzplan</span> → <span class="mono">_acme-challenge.meinname.dedyn.io</span>
      (bei einem anderen Namen entsprechend). 3) Hier „Strato (über deSEC)“ wählen und den deSEC-Token eintragen. Der Netzplan legt den Prüfeintrag dann bei deSEC an, Strato bleibt unverändert.</p>
    <p class="sub" style="margin:8px 0 0">Der Netzplan muss dafür nicht aus dem Internet erreichbar sein: Let's Encrypt prüft über einen kurzen DNS-Eintrag, nicht über eine Verbindung zum Server.</p>`);
  if(!c.an) return kopf+sKarte([sZeile('Status','',tag,sKnopf('data-httpsx="einrichten"','Einrichten …','primary'))])+hilfe;
  return kopf+meld+sKarte([
    sZeile('Status',s.ok&&s.ablauf?`Zertifikat gültig bis ${esc(httpsDatum(s.ablauf))} (noch ${rest} Tage) – wird von selbst erneuert`:'',tag,''),
    sZeile('Name','so wird der Netzplan aufgerufen',`<span class="mono">${esc(c.domain)}</span>`,sKnopf('data-httpsx="einrichten"')),
    sZeile('E-Mail','für Let\'s Encrypt',esc(c.email),''),
    sZeile('DNS-Anbieter','',esc(httpsAnbieter(c.anbieter)[0])+(i.token?' · Schlüssel gespeichert':' · <span class="warnt">Schlüssel fehlt</span>'),''),
    sZeile('http → https umleiten',c.umleiten?'Aufrufe mit diesem Namen gehen immer verschlüsselt':'erst einschalten, wenn der Name direkt auf diesen Server zeigt',c.umleiten?'an':'aus',sKnopf('data-httpsx="umleiten"',c.umleiten?'Ausschalten':'Einschalten'))])+
    `<div class="btns"><button data-httpsx="holen"${laeuft?' disabled':''}>Zertifikat jetzt holen</button><button class="danger" data-httpsx="aus">HTTPS ausschalten</button></div>`+hilfe;
}
async function httpsSenden(body,txt){
  try{ const r=await fetch('aktion.php?zertifikat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
    const j=await r.json().catch(()=>({ok:false,error:'Antwort vom Server unverständlich'})); if(!j.ok) throw new Error(j.error||'Fehler');
    httpsInfo=j; if(txt) toast(txt); }
  catch(err){ if(err.message) toast(err.message,true); return false; }
  renderPage(); httpsVerfolgen(); return true; }
page.addEventListener('click',e=>{ if(e.target.closest('[data-httpsneu]')){ httpsFehler=''; renderPage(); } });
page.addEventListener('click',async e=>{ const b=e.target.closest('[data-httpsx]'); if(!b||!httpsInfo) return; const x=b.dataset.httpsx, c=httpsInfo.cfg||{};
  if(x==='holen') return httpsSenden({holen:true},'Zertifikat wird geholt …');
  if(x==='umleiten'){ if(!c.umleiten&&!await uiConfirm(`Zeigt ${c.domain} schon direkt auf diesen Server (DNS-Eintrag im Router bzw. in der Firewall)? Sonst kann ein Reverse Proxy davor in eine Schleife geraten.`)) return;
    return httpsSenden({...c,umleiten:!c.umleiten},c.umleiten?'Umleitung aus':'Ab jetzt immer https'); }
  if(x==='aus'){ if(!await uiConfirm('HTTPS ausschalten? Der Netzplan ist danach nur noch per http erreichbar; der gespeicherte Schlüssel wird gelöscht.')) return;
    return httpsSenden({...c,an:false},'HTTPS ausgeschaltet'); }
  const an0=HTTPS_ANBIETER[c.anbieter]?c.anbieter:'dode';
  const v=await uiDialog({title:'HTTPS einrichten',
    html:`<label style="display:block;margin:0 0 4px;font-size:13px;color:var(--muted)">DNS-Anbieter (dort liegt die Domain)</label><select name="anbieter" data-httpsanb style="width:auto">${Object.entries(HTTPS_ANBIETER).map(([k,a])=>`<option value="${k}"${k===an0?' selected':''}>${esc(a[0])}</option>`).join('')}</select>`,
    fields:[
      {k:'domain',l:'Name',value:c.domain||'',ph:'netzplan.example.org',mono:true,hint:'Der Name, unter dem du den Netzplan aufrufst.'},
      {k:'email',l:'E-Mail',value:c.email||'',ph:'name@example.org',hint:'Verlangt Let\'s Encrypt für das Konto.'},
      {k:'token',l:'Zugangsschlüssel (API-Token)',type:'password',value:'',ph:httpsInfo.token?'leer lassen = unverändert':'Token',hint:httpsAnbieter(an0)[1]}],
    ok:'Speichern und Zertifikat holen',
    check:y=>{ const d=y.domain.trim().toLowerCase();
      if(!/^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(d)) return {domain:'Bitte einen gültigen Namen, z. B. netzplan.example.org.'};
      if(!/^[^@\s"'<>\\]{1,64}@[A-Za-z0-9.-]{1,253}\.[A-Za-z]{2,63}$/.test(y.email.trim())) return {email:'Bitte eine gültige E-Mail-Adresse.'};
      if(!y.token&&(!httpsInfo.token||y.anbieter!==an0)) return {token:'Bitte den Zugangsschlüssel dieses Anbieters eintragen.'};
      if(/[\x00-\x1F]/.test(y.token)) return {token:'Bitte ohne Zeilenumbruch.'}; return null; }});
  if(!v) return;
  const body={an:true,domain:v.domain.trim().toLowerCase(),email:v.email.trim(),anbieter:HTTPS_ANBIETER[v.anbieter]?v.anbieter:'dode',umleiten:!!c.umleiten&&c.domain===v.domain.trim().toLowerCase()};
  if(v.token) body.token=v.token;
  httpsSenden(body,'Gespeichert – das Zertifikat wird geholt …'); });
/* Hinweis unter dem Token-Feld folgt dem gewählten Anbieter */
document.addEventListener('change',e=>{ const s=e.target.closest&&e.target.closest('[data-httpsanb]'); if(!s) return;
  const h=s.closest('dialog')?.querySelector('input[name="token"]')?.closest('.field')?.querySelector('.fhint'); if(h) h.textContent=httpsAnbieter(s.value)[1]; });
