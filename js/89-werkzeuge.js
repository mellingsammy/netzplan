/* Netzplan – Werkzeuge: Geräte prüfen (Ping, Weg, DNS, Ports, Webseite, Aufwecken), öffentliche IP, alle Geräte, Tempo, Rechner.
   Die Prüfungen laufen auf dem Server (werkzeuge.php). Die Seite bleibt als ein Element bestehen, damit Eingaben und
   Ergebnisse nicht verschwinden, wenn sich der Plan im Hintergrund aktualisiert. */
"use strict";
const wzPORTS='21, 22, 23, 25, 53, 80, 110, 139, 143, 443, 445, 554, 587, 631, 993, 1883, 3000, 3306, 3389, 5000, 5001, 5432, 5900, 8000, 8006, 8080, 8081, 8123, 8443, 9000, 9100, 32400';
const wzDIENST={21:'FTP',22:'SSH',23:'Telnet',25:'SMTP',53:'DNS',80:'HTTP',110:'POP3',139:'NetBIOS',143:'IMAP',443:'HTTPS',445:'SMB (Freigaben)',554:'RTSP (Kamera)',587:'SMTP',631:'IPP (Drucker)',993:'IMAPS',1883:'MQTT',3306:'MySQL',3389:'Remotedesktop',5000:'Synology / UPnP',5001:'Synology HTTPS',5432:'PostgreSQL',5900:'VNC',8006:'Proxmox',8080:'HTTP',8123:'Home Assistant',8443:'HTTPS',9100:'Drucker',32400:'Plex'};
const wzTEILE=[['geraet','Gerät prüfen'],['ip','Öffentliche IP'],['alle','Alle Geräte'],['tempo','Tempo'],['rechner','Rechner']];
let wzTeil='geraet', wzRoot=null, wzDauer=null, wzLaeuft=false;
const wzMs=v=>v==null?'–':(v<10?v.toFixed(1):Math.round(v)).toString().replace('.',',')+' ms';
const wzZahl=(v,n=0)=>v.toLocaleString('de-DE',{maximumFractionDigits:n});
async function wz(was,d={},zusatz=''){
  let r; try{ r=await fetch('werkzeuge.php?was='+was+zusatz,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(d)}); }catch{ throw new Error('Server nicht erreichbar.'); }
  const j=await r.json().catch(()=>({})); if(!r.ok||!j.ok) throw new Error(j.error||`Unerwartete Antwort vom Server (${r.status})`); return j; }
const wzZeile=(a,b,mono)=>`<div class="row"><span>${a}</span><span${mono?' class="mono"':''}>${b}</span></div>`;
/* Lange Namen ohne Leerzeichen: nur nach Punkt, Bindestrich, Schrägstrich … umbrechen, nie mitten im Wort */
const wzUm=t=>esc(String(t??'').replace(/([.\-_\/:@=?&,])(?=[^\s.\-_\/:@=?&,])/g,'$1\u0001')).replace(/\u0001/g,'<wbr>');
const wzPunkt=(z,t)=>`<span class="wzp ${z}"></span>${t}`;
const wzNameZu=ip=>{ const d=data.devices.find(d=>ifacesOf(d).some(i=>i.ip===ip)); return d?d.name:''; };
const wzZiel=()=>wzRoot.querySelector('#wzZiel').value.trim();
/* „https://nas:5001/x“ → „nas“; Umlaut-Domains in die Schreibweise für den DNS-Server */
function wzHost(z){ z=z.trim(); if(/^[0-9a-f:]+$/i.test(z)&&z.includes(':')) return z; const m=/^(?:[a-z]+:\/\/)?(\[[^\]]+\]|[^\/:?#\s]+)/i.exec(z); if(!m) return z;
  if(/[^\x00-\x7f]/.test(m[1])) try{ return new URL('http://'+m[1]).hostname; }catch{} return m[1].replace(/^\[|\]$/g,''); }

function wzSeite(){
  const el=document.createElement('div'); el.className='wz setmain';
  el.innerHTML=`<h2>Werkzeuge</h2><div class="settabs" role="tablist">${wzTEILE.map(([k,n])=>`<button role="tab" data-wzt="${k}">${n}</button>`).join('')}</div>
  <section data-wzs="geraet">
    <div class="setcard wzform"><label class="wzl" for="wzZiel">Gerät, IP-Adresse oder Name</label>
      <div class="wzein"><input id="wzZiel" type="text" inputmode="url" placeholder="z. B. 192.168.1.10 oder example.org" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="300"><select id="wzWahl" aria-label="Gerät aus dem Plan wählen"></select></div>
      <div class="wzknopf"><button class="primary" data-wz="ping">Ping</button><button data-wz="dauer">Dauer-Ping</button><button data-wz="weg" title="Traceroute: über welche Router der Weg zum Ziel führt">Weg (Traceroute)</button><button data-wz="dns">DNS</button><button data-wz="ports">Ports</button><button data-wz="web">Webseite</button><button data-wz="wecken">Aufwecken</button></div>
      <details class="wzopt"><summary>Optionen</summary><div class="grid2">
        <div class="field"><label for="wzPorts">Ports</label><input id="wzPorts" class="mono" value="${wzPORTS}" spellcheck="false"></div>
        <div class="field"><label for="wzArt">DNS-Einträge</label><select id="wzArt"><option value="alle">Alle gängigen</option>${['A','AAAA','CNAME','MX','NS','TXT','PTR','SRV','SOA','CAA'].map(a=>`<option>${a}</option>`).join('')}</select></div>
        <div class="field"><label for="wzDns">DNS-Server</label><select id="wzDns"><option value="">Eigener (wie der Netzplan)</option><option value="1.1.1.1">Cloudflare (1.1.1.1)</option><option value="8.8.8.8">Google (8.8.8.8)</option><option value="9.9.9.9">Quad9 (9.9.9.9)</option><option value="x">Anderer …</option></select></div>
        <div class="field" id="wzDnsF" hidden><label for="wzDnsX">IP des DNS-Servers</label><input id="wzDnsX" class="mono" spellcheck="false"></div></div></details></div>
    <div id="wzErg" aria-live="polite"></div>
  </section>
  <section data-wzs="ip"><div class="btns wzoben"><button class="primary" data-wz="ip">Öffentliche IP anzeigen</button></div><div id="wzIp" aria-live="polite"></div></section>
  <section data-wzs="alle"><div class="btns wzoben"><button class="primary" data-wz="alle">Alle Geräte anpingen</button></div><div id="wzAlle" aria-live="polite"></div></section>
  <section data-wzs="tempo"><div class="btns wzoben"><button class="primary" data-wz="tempo">Tempo messen</button></div><p class="sub">Misst die Strecke zwischen diesem Gerät und dem Netzplan, also WLAN oder VPN. Nicht den Internetanschluss.</p><div id="wzTempo" aria-live="polite"></div></section>
  <section data-wzs="rechner"><div class="setcard wzform"><label class="wzl" for="wzCidr">Netz berechnen</label><input id="wzCidr" class="mono" placeholder="192.168.1.0/24" autocomplete="off" spellcheck="false"><div id="wzNetz"></div></div>
    <div class="setcard wzform"><label class="wzl" for="wzMac">Hersteller zu einer MAC-Adresse</label><div class="wzein"><input id="wzMac" class="mono" placeholder="00:11:22:33:44:55" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="40"><button data-wz="mac">Suchen</button></div><div id="wzHerst" aria-live="polite"></div></div></section>`;
  el.addEventListener('click',e=>{ const t=e.target.closest('[data-wzt]'), b=e.target.closest('[data-wz]'), z=e.target.closest('[data-wzziel]');
    if(t){ wzTeil=t.dataset.wzt; wzReiter(); } else if(z){ e.preventDefault(); wzOeffnen(z.dataset.wzziel); } else if(b) wzStart(b.dataset.wz); });
  el.addEventListener('keydown',e=>{ if(e.key!=='Enter') return; if(e.target.id==='wzZiel'){ e.preventDefault(); wzStart('ping'); } if(e.target.id==='wzMac'){ e.preventDefault(); wzStart('mac'); } });
  el.addEventListener('change',e=>{ if(e.target.id==='wzWahl'&&e.target.value){ const d=dev(e.target.value); el.querySelector('#wzZiel').value=(d&&(d.ip||ifacesOf(d).map(i=>i.ip).find(Boolean)))||d?.mac||''; e.target.value=''; }
    if(e.target.id==='wzDns') el.querySelector('#wzDnsF').hidden=e.target.value!=='x'; });
  el.querySelector('#wzCidr').addEventListener('input',e=>{ el.querySelector('#wzNetz').innerHTML=wzNetz(e.target.value); });
  return el; }
function wzReiter(){ wzRoot.querySelectorAll('[data-wzt]').forEach(b=>{ const an=b.dataset.wzt===wzTeil; b.classList.toggle('on',an); b.setAttribute('aria-selected',an); });
  wzRoot.querySelectorAll('[data-wzs]').forEach(s=>{ s.hidden=s.dataset.wzs!==wzTeil; }); if(wzTeil!=='geraet') wzDauerStopp(); }
/* Auswahl aus dem Plan aktuell halten, ohne die Seite neu aufzubauen */
function wzAuswahl(){ const s=wzRoot.querySelector('#wzWahl'), h='<option value="">Aus dem Plan …</option>'+data.devices.filter(d=>ifacesOf(d).some(i=>i.ip||i.mac)).sort((a,b)=>a.name.localeCompare(b.name,'de')).map(d=>`<option value="${esc(d.id)}">${esc(d.name)}${d.ip?' · '+esc(d.ip):''}</option>`).join('');
  if(s._h!==h){ s._h=h; s.innerHTML=h; } }
function renderWerkzeuge(){ if(!wzRoot) wzRoot=wzSeite(); if(page.firstElementChild!==wzRoot||page.children.length!==1){ page.replaceChildren(wzRoot); $('#tabs [data-view=werkzeuge]').scrollIntoView({block:'nearest',inline:'nearest'}); } wzAuswahl(); wzReiter(); }
function wzOeffnen(ziel){ if(!can('werkzeuge')) return; view='werkzeuge'; fail=null; msel.clear(); wzTeil='geraet'; renderAll(); wzRoot.querySelector('#wzZiel').value=ziel; page.scrollTop=0; wzStart('ping'); }

/* ---------- Ergebnisse ---------- */
function wzKarte(titel,inhalt,kopf=''){ const k=document.createElement('div'); k.className='setcard zk wzk'; k.innerHTML=`<div class="zkopf"><b>${titel}</b><span class="sub">${kopf}</span></div><div class="wzi">${inhalt}</div>`; return k; }
const wzFehler=t=>`<p class="wzf">${esc(t)}</p>`;
const wzWart='<p class="sub wzw"><span class="dreh"></span>läuft …</p>';
const wzUhr=()=>new Date().toLocaleTimeString('de-DE',{hour:'2-digit',minute:'2-digit'});
const wzTITEL={ping:'Ping',dauer:'Dauer-Ping',weg:'Weg (Traceroute)',dns:'DNS',ports:'Ports',web:'Webseite',wecken:'Aufwecken'};
function wzSperre(an){ wzLaeuft=an; wzRoot.querySelectorAll('[data-wz]').forEach(b=>{ if(b.dataset.wz!=='dauer') b.disabled=an; }); }
async function wzStart(was){
  if(was==='dauer'&&wzDauer) return wzDauerStopp();
  if(wzLaeuft) return; wzDauerStopp();
  if(was==='ip') return wzFuellen('#wzIp',wzIpLauf); if(was==='alle') return wzFuellen('#wzAlle',wzAlleLauf); if(was==='tempo') return wzFuellen('#wzTempo',wzTempoLauf); if(was==='mac') return wzFuellen('#wzHerst',wzMacLauf);
  const roh=wzZiel(); if(!roh){ toast('Bitte ein Gerät wählen oder eine Adresse eingeben.',true); wzRoot.querySelector('#wzZiel').focus(); return; }
  document.activeElement?.blur?.();   // Handy: Tastatur einklappen, damit das Ergebnis zu sehen ist
  const name=wzNameZu(wzHost(roh)), liste=wzRoot.querySelector('#wzErg'), k=wzKarte(`${wzTITEL[was]} · ${name?esc(name):wzUm(roh)}`,wzWart,wzUhr()), inh=k.querySelector('.wzi');
  liste.prepend(k); while(liste.children.length>12) liste.lastElementChild.remove();
  if(was==='dauer') return wzDauerLauf(wzHost(roh),k);
  wzSperre(true);
  try{ if(was==='weg') await wzWegStrom(roh,inh); else inh.innerHTML=await wzLAUF[was](roh); }catch(e){ inh.innerHTML=wzFehler(e.message); }
  wzSperre(false); }
/* Weg (Traceroute): Stationen erscheinen nacheinander, sobald sie antworten – wie tracert unter Windows.
   Der Server schickt je Station eine Zeile (JSON); ohne das Programm traceroute kommt alles auf einmal. */
function wzWegHTML(L,ende){
  return `<ol class="wzweg">${L.map(s=>`<li><span class="wznr">${+s.nr}</span><span class="wzh">${s.ip?`<b>${wzUm(wzNameZu(s.ip)||s.name||s.ip)}</b><small class="mono">${esc(s.ip)}</small>`:'<span class="sub">antwortet nicht</span>'}</span><span class="sub"${s.ip&&s.ms==null?' title="Der Router meldet sich auf dem Weg, beantwortet aber keinen direkten Ping – bei Anbieter-Routern üblich."':''}>${s.ip?(s.ms==null?'kein Ping':wzMs(s.ms)):''}</span></li>`).join('')}</ol>`
    +(!ende?`<p class="sub wzw"><span class="dreh"></span>Station ${L.length+1} …</p>`
      :(ende.erreicht?'':`<p class="wzf">Ziel nicht erreicht (${esc(ende.ip)}).</p>`)+(ende.verfahren==='udp'?`<p class="sub">Mit UDP-Paketen gemessen – manche Ziele antworten darauf nicht. Ping-Pakete (wie unter Windows) erlaubt der nächste Scan.</p>`:''));
}
async function wzWegStrom(z,inh){
  let r; try{ r=await fetch('werkzeuge.php?was=weg&strom=1',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({ziel:wzHost(z)})}); }catch{ throw new Error('Server nicht erreichbar.'); }
  if(!(r.headers.get('Content-Type')||'').includes('ndjson')||!r.body){
    const j=await r.json().catch(()=>({})); if(!r.ok||!j.ok) throw new Error(j.error||`Unerwartete Antwort vom Server (${r.status})`); inh.innerHTML=wzWegHTML(j.schritte,j); return; }
  const L=[]; let ende=null, rest=''; inh.innerHTML=wzWegHTML(L,null);
  const rd=r.body.getReader(), dec=new TextDecoder();
  for(;;){ const {value,done}=await rd.read(); if(done) break; rest+=dec.decode(value,{stream:true});
    let i; while((i=rest.indexOf('\n'))>=0){ const zl=rest.slice(0,i); rest=rest.slice(i+1); if(!zl.trim()) continue;
      let o; try{ o=JSON.parse(zl); }catch{ continue; }
      if(o.error) throw new Error(o.error);
      if(o.schritt){ L.push(o.schritt); inh.innerHTML=wzWegHTML(L,null); }
      if(o.ende) ende=o.ende; } }
  if(!ende) throw new Error('Die Verbindung zum Server ist abgebrochen.');
  while(!ende.erreicht&&L.length&&!L[L.length-1].ip) L.pop();
  inh.innerHTML=wzWegHTML(L,ende);
}
async function wzFuellen(sel,fn){ const el=wzRoot.querySelector(sel); el.innerHTML=wzWart; wzSperre(true); try{ await fn(el); }catch(e){ el.innerHTML=wzFehler(e.message); } wzSperre(false); }
const wzMittel=z=>z.reduce((a,b)=>a+b,0)/z.length;
const wzLAUF={
  async ping(z){ const j=await wz('ping',{ziel:wzHost(z)}), n=j.zeiten.length;
    return `<div class="rows">${wzZeile('Ergebnis',n?wzPunkt(n<j.gesendet?'gelb':'gruen',n<j.gesendet?'antwortet, aber mit Verlust':'erreichbar'):wzPunkt('rot',esc(j.grund)))}${wzZeile('IP',esc(j.ip)+copyBtn(j.ip,'IP'),1)}${n?wzZeile('Antwortzeit',`${wzMs(wzMittel(j.zeiten))} <span class="sub">(${wzMs(Math.min(...j.zeiten))} bis ${wzMs(Math.max(...j.zeiten))})</span>`):''}${wzZeile('Pakete',`${n} von ${j.gesendet} beantwortet`)}</div>${n?'':'<p class="sub">Manche Geräte beantworten keinen Ping, obwohl sie laufen. „Ports“ zeigt es dann oft trotzdem.</p>'}`; },
  async weg(z){ const j=await wz('weg',{ziel:wzHost(z)}); return wzWegHTML(j.schritte,j); },
  async dns(z){ let s=wzRoot.querySelector('#wzDns').value; if(s==='x') s=wzRoot.querySelector('#wzDnsX').value.trim();
    const j=await wz('dns',{name:wzHost(z),art:wzRoot.querySelector('#wzArt').value,server:s});
    return `<div class="rows">${j.antworten.map(a=>wzZeile(esc(a.art),`${wzUm(a.wert)}${copyBtn(a.wert,'Eintrag')} <span class="sub">TTL ${wzZahl(a.ttl)} s</span>`,1)).join('')||wzZeile('Ergebnis',j.rueckwaerts?wzPunkt('','kein Name eingetragen'):wzPunkt('rot',esc(j.hinweis)))}</div>${j.rueckwaerts&&!j.antworten.length?'<p class="sub">Der DNS-Server kennt zu dieser IP keinen Namen. Das ist kein Fehler: Im Heimnetz sind oft nur wenige Geräte eingetragen.</p>':''}<p class="sub">Antwort von ${esc(j.server)} in ${+j.dauer} ms</p>`; },
  async ports(z){ const j=await wz('ports',{ziel:wzHost(z),ports:wzRoot.querySelector('#wzPorts').value}), o=j.ports.filter(p=>p[1]==='offen'), zu=j.ports.filter(p=>p[1]==='zu').length, st=j.ports.length-o.length-zu;
    return `<div class="rows">${o.map(p=>wzZeile(wzPunkt('gruen','Port '+(+p[0])),esc(wzDIENST[p[0]]||'offen'))).join('')||wzZeile('Ergebnis','kein geprüfter Port offen')}</div><p class="sub">${j.ports.length} geprüft${zu?`, ${zu} geschlossen`:''}${st?`, ${st} ohne Antwort`:''}</p>`; },
  async web(z){ const m=/^(https?:\/\/)?(\[[^\]]+\]|[^\/:?#]+)(.*)$/i.exec(z), j=await wz('web',{url:m?(m[1]||'')+(/[^\x00-\x7f]/.test(m[2])?wzHost(m[2]):m[2])+m[3]:z});
    return `<div class="rows">${j.ergebnisse.map(x=>{ const c=x.zertifikat, t=c?Math.floor((c.bis*1000-Date.now())/864e5):0;
      return wzZeile(`${x.schema==='https'?'HTTPS':'HTTP'} · Port ${+x.port}`,x.code?wzPunkt(x.code<400||x.code===401||x.code===403?'gruen':'gelb',`antwortet (${+x.code}) <span class="sub">in ${+x.ms} ms</span>`):wzPunkt('rot',esc(x.fehler)))
        +(x.weiter?wzZeile('leitet weiter zu',wzUm(x.weiter)):'')+(x.server?wzZeile('Server',wzUm(x.server)):'')
        +(c?wzZeile('Zertifikat',wzPunkt(t<0?'rot':c.gueltig&&t>14?'gruen':'gelb',t<0?'abgelaufen':c.gueltig?`gültig, noch ${t} Tage`:`nicht vertrauenswürdig, läuft noch ${t} Tage`))+wzZeile('ausgestellt von',esc(c.von||'unbekannt'))+wzZeile('gilt für',wzUm(c.namen.join(', '))):''); }).join('')}</div>`; },
  async wecken(z){ const h=z.replace(/[^0-9a-f]/gi,''), istMac=/^[0-9a-f:.\-\s]+$/i.test(z)&&h.length===12, ziel=wzHost(z);
    const i=istMac?null:data.devices.flatMap(d=>ifacesOf(d).map(i=>({...i,d}))).find(i=>i.ip===ziel||i.d.name.toLowerCase()===z.toLowerCase()), mac=istMac?z:i&&i.mac;
    if(!mac) throw new Error('Zu diesem Gerät ist keine MAC-Adresse im Plan. Bitte die MAC-Adresse eingeben.');
    const j=await wz('wecken',{mac});
    return `<div class="rows">${wzZeile('Ergebnis',wzPunkt('gruen','Wecksignal gesendet'))}${wzZeile('MAC',esc(j.mac),1)}</div><p class="sub">Eine Rückmeldung gibt es nicht. Wake-on-LAN muss am Gerät eingeschaltet sein und klappt nur im selben Netz.</p>`; }
};
/* Dauer-Ping: jede Sekunde ein Paket, höchstens 10 Minuten; stoppt beim Verlassen der Seite */
function wzDauerStopp(){ if(!wzDauer) return; wzDauer.aus=true; wzDauer=null; wzRoot.querySelector('[data-wz=dauer]').textContent='Dauer-Ping'; }
async function wzDauerLauf(ziel,k){
  const L=wzDauer={aus:false}, z=[], inh=k.querySelector('.wzi'), start=Date.now(); wzRoot.querySelector('[data-wz=dauer]').textContent='Stopp'; let ip='', fehl=0;
  while(!L.aus&&Date.now()-start<600000){ const t=Date.now();
    try{ const j=await wz('ping',{ziel:ip||ziel,anzahl:1},'&dauer=1'); ip=j.ip; z.push(j.zeiten[0]??null); fehl=0; }
    catch(e){ if(!ip||++fehl>=5){ inh.insertAdjacentHTML('beforeend',wzFehler(e.message)); if(!z.length) inh.innerHTML=wzFehler(e.message); break; } }
    if(z.length){ const g=z.filter(v=>v!=null), l=z.slice(-60), max=Math.max(1,...l.filter(v=>v!=null));
      inh.innerHTML=`<svg class="wzg" viewBox="0 0 300 60" preserveAspectRatio="none" role="img" aria-label="Verlauf der letzten ${l.length} Antwortzeiten">${l.map((v,i)=>v==null?`<rect x="${i*5}" y="0" width="4" height="60" class="weg"/>`:`<rect x="${i*5}" y="${(60-Math.max(3,v/max*56)).toFixed(1)}" width="4" height="${Math.max(3,v/max*56).toFixed(1)}"/>`).join('')}</svg>
        <div class="rows">${wzZeile('Zuletzt',z.at(-1)==null?wzPunkt('rot','keine Antwort'):wzPunkt('gruen',wzMs(z.at(-1))))}${g.length?wzZeile('Mittel',`${wzMs(wzMittel(g))} <span class="sub">(höchstens ${wzMs(Math.max(...g))})</span>`):''}${wzZeile('Verlust',`${z.length-g.length} von ${z.length} (${wzZahl((z.length-g.length)/z.length*100,1)} %)`)}</div>`; }
    if(view!=='werkzeuge') break;
    await new Promise(r=>setTimeout(r,Math.max(100,1000-(Date.now()-t)))); }
  if(wzDauer===L) wzDauerStopp(); }

/* ---------- Öffentliche IP: Anschluss (vom Server aus) und dieses Gerät (vom Browser aus) ---------- */
async function wzIpLauf(el){
  const eigene=fetch('https://api.ipify.org?format=json',{cache:'no-store',referrerPolicy:'no-referrer'}).then(r=>r.json()).then(j=>String(j.ip||'')).catch(()=>'');
  const [j,ip]=await Promise.all([wz('ip').catch(e=>({fehler:e.message})),Promise.race([eigene,new Promise(r=>setTimeout(()=>r(''),6000))])]);
  const block=x=>`<div class="wzgross mono">${esc(x.ip)}${copyBtn(x.ip,'IP')}</div><div class="rows">${x.anbieter?wzZeile('Anbieter',`${esc(x.anbieter)} <span class="sub">AS${+x.as}${x.land?' · '+esc(x.land):''}</span>`):''}${x.name?wzZeile('Name',wzUm(x.name),1):''}</div>`;
  let h=''; const karte=(t,i)=>{ h+=wzKarte(t,i).outerHTML; };
  karte('Dein Anschluss',j.fehler?wzFehler(j.fehler):[j.v4,j.v6].filter(Boolean).map(block).join('')+(j.v6?'':'<p class="sub">Kein IPv6 am Netzplan-Server.</p>'));
  let eig; if(!ip) eig='<p class="sub">Ließ sich nicht abfragen (Werbeblocker oder kein Internet).</p>';
  else if(j.v4&&j.v4.ip===ip) eig=`<div class="wzgross mono">${esc(ip)}${copyBtn(ip,'IP')}</div><p class="sub">Geht über denselben Anschluss ins Internet.</p>`;
  else{ const x=await wz('ipinfo',{ip}).catch(()=>({ip})); eig=block(x)+(j.v4?'<p class="sub">Dieses Gerät geht über einen anderen Anschluss ins Internet, z. B. über Mobilfunk.</p>':''); }
  karte('Dieses Gerät',eig+(j.geraet?`<div class="rows">${wzZeile('Adresse beim Netzplan',j.proxy?`über einen Reverse Proxy <span class="sub mono">(${esc(j.geraet)})</span>`:esc(j.geraet),!j.proxy)}</div>`:''));
  el.innerHTML=h; }
async function wzAlleLauf(el){
  const j=await wz('alle'), t=j.zeiten||{}, l=data.devices.flatMap(d=>ifacesOf(d).filter(i=>i.ip&&i.ip in t).map(i=>({d,ip:i.ip,ms:t[i.ip]}))), aus=l.filter(x=>x.ms==null), an=l.filter(x=>x.ms!=null).sort((a,b)=>ipNum(a.ip)-ipNum(b.ip));
  if(!l.length){ el.innerHTML='<p class="sub">Im Plan sind keine Geräte mit IP-Adresse.</p>'; return; }
  const zeile=x=>`<button class="wzdev" data-wzziel="${esc(x.ip)}"><span class="wzp ${x.ms==null?'rot':'gruen'}"></span><span class="wzh"><b>${esc(x.d.name)}</b><small class="mono">${esc(x.ip)}</small></span><span class="sub">${wzMs(x.ms)}</span></button>`;
  el.innerHTML=(aus.length?wzKarte(`Keine Antwort · ${aus.length}`,aus.map(zeile).join('')).outerHTML:'')+wzKarte(`Erreichbar · ${an.length} von ${l.length}`,an.map(zeile).join('')||'<p class="sub">Kein Gerät hat geantwortet.</p>',wzUhr()).outerHTML; }
async function wzTempoLauf(el){
  const zeig=(t,txt)=>{ el.innerHTML=wzKarte('Dieses Gerät ↔ Netzplan',`<div class="rows">${t.map(([a,b])=>wzZeile(a,b)).join('')}</div>${txt?`<p class="sub wzw"><span class="dreh"></span>${txt}</p>`:''}`,wzUhr()).outerHTML; }, t=[];
  zeig(t,'Antwortzeit …'); const p=[];
  for(let i=0;i<11;i++){ const a=performance.now(), r=await fetch('werkzeuge.php?was=echo',{cache:'no-store'}); await r.text(); if(!r.ok) throw new Error('Server nicht erreichbar.'); if(i) p.push(performance.now()-a); }
  p.sort((a,b)=>a-b); t.push(['Antwortzeit',wzMs(p[5])]); zeig(t,'Herunterladen …');
  const ab=new AbortController(); let n=0, a=0, e=0;
  const r=await fetch('werkzeuge.php?was=tempo',{cache:'no-store',signal:ab.signal}); if(!r.ok) throw new Error((await r.json().catch(()=>({}))).error||'Messung nicht möglich.');
  try{ const l=r.body.getReader(); a=performance.now(); for(;;){ const {done,value}=await l.read(); if(done) break; n+=value.length; e=performance.now(); if(e-a>5000) break; } }finally{ ab.abort(); }
  t.push(['Herunterladen',`<b>${wzZahl(n*8/1000/Math.max(1,e-a))} Mbit/s</b>`]); zeig(t,'Hochladen …');
  const block=new Uint8Array(4e6); for(let i=0;i<block.length;i+=65536) crypto.getRandomValues(block.subarray(i,Math.min(i+65536,block.length)));
  let m=0; const s=performance.now(); while(performance.now()-s<4000){ const u=await fetch('werkzeuge.php?was=tempo',{method:'POST',headers:{'Content-Type':'application/octet-stream'},body:block}); const j=await u.json().catch(()=>({})); if(!u.ok) throw new Error(j.error||'Hochladen nicht möglich.'); m+=j.bytes; }
  t.push(['Hochladen',`<b>${wzZahl(m*8/1000/(performance.now()-s))} Mbit/s</b>`]); zeig(t); }
async function wzMacLauf(el){ const j=await wz('mac',{mac:wzRoot.querySelector('#wzMac').value}); el.innerHTML=`<p>${j.hersteller?`<b>${esc(j.hersteller)}</b>`:j.zufaellig?'Zufällige Adresse (z. B. Handy mit privater WLAN-Adresse), kein Hersteller.':'Hersteller nicht bekannt.'}</p>`; }
function wzNetz(s){ if(!s.trim()) return ''; const m=/^\s*(\d+\.\d+\.\d+\.\d+)\s*\/\s*(\d{1,2})\s*$/.exec(s), v=m?ipNum(m[1]):NaN, b=m?+m[2]:99;
  if(!m||!isFinite(v)||b>32||m[1].split('.').some(x=>+x>255)) return '<p class="sub">Bitte so eingeben: 192.168.1.0/24</p>';
  const n=2**(32-b), a=Math.floor(v/n)*n, z=a+n-1, klein=b>=31;
  return `<div class="rows">${wzZeile('Netz',`${numIp(a)}/${b}`,1)}${wzZeile('Maske',numIp(2**32-n),1)}${wzZeile(klein?'Adressen':'Geräte',b===32?numIp(a):`${numIp(klein?a:a+1)} bis ${numIp(klein?z:z-1)}`,1)}${wzZeile('Broadcast',klein?'keiner':numIp(z),!klein)}${wzZeile('Anzahl',b===32?'1 einzelne Adresse':b===31?'2 Adressen (Sonderfall)':`${wzZahl(n-2)} nutzbare Adressen`)}</div>${b===31?'<p class="sub">/31 gibt es nur für die direkte Verbindung zweier Router (RFC 3021). In einem normalen Heimnetz ist es nicht nutzbar: Netz- und Broadcast-Adresse abgezogen bleiben 0 Adressen für Geräte. Das kleinste übliche Netz ist /30 mit 2 Adressen.</p>':b===32?'<p class="sub">/32 bezeichnet genau ein Gerät, kein Netz.</p>':''}`; }

/* ---------- Einbinden: Reiter oben, Knopf im Gerätefenster, Start über die App-Verknüpfung (?ansicht=werkzeuge) ---------- */
if(!can('werkzeuge')) $('#tabs [data-view=werkzeuge]').hidden=true;
side.addEventListener('click',e=>{ const b=e.target.closest('[data-wzpruef]'); if(b) wzOeffnen(b.dataset.wzpruef); });
(function wzVerknuepfung(){ const keks=/(?:^|; )np_ansicht=werkzeuge/.test(document.cookie);
  if(!keks&&new URLSearchParams(location.search).get('ansicht')!=='werkzeuge') return;
  if(typeof data==='undefined'||!data||!data.meta) return setTimeout(wzVerknuepfung,200);
  if(keks) document.cookie='np_ansicht=; Max-Age=0; path='+location.pathname.replace(/[^\/]*$/,'')+'; SameSite=Lax';
  history.replaceState(null,'',location.pathname); if(can('werkzeuge')){ view='werkzeuge'; renderAll(); } })();
