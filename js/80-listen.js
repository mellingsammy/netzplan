/* Netzplan – Listen-Seiten: IP-Liste, Netze, Switch-Ports, Farbwähler */
"use strict";
/* ---------- Seiten: IP-Liste, Switch, Verlauf ---------- */
function renderPage(){
  if(view==='ips'){const sx=$('#ipwrap')?.scrollLeft||0; page.innerHTML=ipsHTML(); const w=$('#ipwrap'); if(w) w.scrollLeft=sx; setupHbar();}
  else if(view==='switch') page.innerHTML=switchHTML();
  else if(view==='nets') page.innerHTML=netsHTML();
  else if(view==='log'){view='settings'; setSec='log'; renderAll();}
  else if(view==='settings') page.innerHTML=settingsHTML();
  page.querySelectorAll('table[data-sortkey]').forEach(applySort);
}
/* ---------- Tabellen sortieren: Klick auf die Spaltenüberschrift (aufsteigend → absteigend → wie vorher) ---------- */
const SORT={};
function cellVal(td){ const t=((td&&(td.dataset&&td.dataset.sv!=null?td.dataset.sv:td.textContent))||'').trim();
  const ip=ipNum(t.split(/\s/)[0]); if(isFinite(ip)) return [0,ip];
  const n=parseFloat(t.replace(/\./g,'').replace(',','.')); if(/^\d/.test(t)&&!isNaN(n)) return [1,n];
  return [t?2:3,t.toLowerCase()]; }
function applySort(tbl){ const st=SORT[tbl.dataset.sortkey], ths=tbl.tHead?[...tbl.tHead.rows[0].cells]:[];
  ths.forEach((th,i)=>{ th.classList.toggle('sortable',!!th.textContent.trim()); th.dataset.dir=st&&st.i===i?st.dir:''; th.setAttribute('aria-sort',st&&st.i===i?(st.dir==='asc'?'ascending':'descending'):'none'); });
  if(!st) return; const tb=tbl.tBodies[0]; if(!tb) return;
  const rows=[...tb.rows]; rows.sort((a,b)=>{ const x=cellVal(a.cells[st.i]), y=cellVal(b.cells[st.i]); const c=(x[0]-y[0])||(x[1]<y[1]?-1:x[1]>y[1]?1:0); return st.dir==='desc'?-c:c; });
  rows.forEach(r=>tb.appendChild(r)); }
page.addEventListener('click',e=>{ const th=e.target.closest('table[data-sortkey] thead th'); if(!th||!th.textContent.trim()||e.target.closest('input,select,button')) return;
  const tbl=th.closest('table'), i=[...th.parentNode.cells].indexOf(th), k=tbl.dataset.sortkey, st=SORT[k];
  SORT[k]=st&&st.i===i?(st.dir==='asc'?{i,dir:'desc'}:null):{i,dir:'asc'};
  if(!SORT[k]) renderPage(); else applySort(tbl); });
let ipFilter='all';
function ipsHTML(){
  const q=search.trim().toLowerCase();
  if(ipNet!=='none'&&ipNet!=='noip'&&!netById(ipNet)) ipNet=data.nets[0].id;
  const N=(ipNet==='none'||ipNet==='noip')?null:netById(ipNet);
  const count={}; for(const d of data.devices) for(const i of ifacesOf(d)) if(i.ip) count[i.ip]=(count[i.ip]||0)+1;
  const U=N?ipUsage(N):null, unkAll0=unknownHosts(), unkAll=ipNet==='noip'?[]:unkAll0.filter(e=>netOfIp(e.ip)===N);
  /* eine gemeinsame Liste: bekannte Geräte (je Anschluss) + unbekannte Geräte aus dem Scan – nur das gewählte Netz */
  const allKnown=data.devices.flatMap(d=>ifacesOf(d).filter((i,k)=>k===0||i.ip||i.mac).map(i=>({d,i,ip:i.ip,n:ifNet(d,i)})));
  const inSel=r=>ipNet==='noip'?(!r.ip&&!r.n):ipNet==='none'?(!r.n&&!!r.ip):r.n===N;
  const known=allKnown.filter(r=>inSel(r)&&(!q||matches(r.d,q)));
  const unk=unkAll.filter(e=>!q||[e.ip,e.mac,e.name,e.hersteller].join(' ').toLowerCase().includes(q)).map(e=>({u:e,ip:e.ip}));
  let list=(ipFilter==='unknown'?[]:known).concat(ipFilter==='known'?[]:unk)
    .sort((a,b)=>ipNum(a.ip)-ipNum(b.ip)||(a.d?a.d.name:'').localeCompare(b.d?b.d.name:''));
  const devOpts=data.devices.slice().sort((a,b)=>a.name.localeCompare(b.name,'de')).map(d=>`<option value="${esc(d.id)}">${esc(d.name)}</option>`).join('');
  const dot=st=>st?`<span class="sdotc${st.on?' on':''}" title="${st.on?'online':'zuletzt '+esc(agoTxt(st.last))}"></span>`:'';
  const rowOf=r=>{
    if(r.u){const e=r.u, k=esc(e.mac||e.ip), rnd=/zufällig/.test(e.hersteller||'');
      return `<tr class="unkrow"><td>${dot({on:e.on,last:e.zuletzt})}</td><td class="mono cpc">${esc(e.ip)}${copyBtn(e.ip,'IP')}</td><td><span class="tag warn">unbekannt</span> ${esc(e.name||'')}</td><td>${rnd?'<span class="sub">zufällige MAC (Handy/Tablet)</span>':esc(e.hersteller||'—')}</td><td class="mono cpc">${esc(e.mac||'')}${copyBtn(e.mac,'MAC')}</td>
        <td class="sub">${e.on?'jetzt online':'zuletzt '+esc(agoTxt(e.zuletzt))}</td><td></td>
        <td class="acts">${edit?`<button class="primary" data-adopt="${k}" title="Als neues Gerät im Plan anlegen">Anlegen</button> <select class="attachsel" data-attach="${k}" title="Als weiteren Anschluss zu einem vorhandenen Gerät hinzufügen"><option value="">Zu Gerät …</option>${devOpts}</select> <button class="link" data-ignore="${k}" title="Dauerhaft ausblenden">ignorieren</button>`:'<span class="sub" title="Zum Anlegen oben „Bearbeiten“ einschalten">nur im Bearbeiten-Modus</span>'}</td></tr>`;}
    const {d,i}=r, cl=connsOf(d.id), c=cl.find(x=>linkIf(x.l,d)===i.id), H=hostOf(d), lab=ifName(d,i);
    return `<tr data-dev="${esc(d.id)}" class="${count[i.ip]>1?'dup':''}${sel&&sel.id===d.id?' selrow':''}"><td>${dot(ifStatus(i))}</td><td class="mono cpc">${esc(i.ip||'—')}${copyBtn(i.ip,'IP')}</td><td><b>${esc(d.name)}</b>${lab?` <span class="sub">(${esc(lab)})</span>`:''}</td><td>${esc(typeOf(d).n)}</td><td class="mono cpc" title="${esc(vendorOfI(i))}">${esc(i.mac||'')}${copyBtn(i.mac,'MAC')}</td><td class="conncell">${H?`<span class="sw virtual"></span> läuft auf ${esc(H.name)}`:c?`<span class="sw ${esc(c.l.kind)}"></span> ${esc(c.other.name)}${c.myPort?' · Port '+esc(c.myPort):''}`:''}</td><td>${esc(d.room||'')}</td><td class="acts">${safeUrl(d.url)&&/^https?:/i.test(d.url)?`<a href="${esc(d.url)}" target="_blank" rel="noopener">öffnen</a>`:''}</td></tr>`;};
  let rows='';
  if(showFree&&U&&U.c&&U.c.size<=4096&&!q){
    const byIp={}; for(const r of list) (byIp[r.ip]??=[]).push(r);
    for(let v=U.c.first;v<=U.c.last;v++){const ip=numIp(v); if(byIp[ip]){rows+=byIp[ip].map(rowOf).join(''); continue;}
      if(U.scanOnly.has(ip)&&ipFilter!=='all') continue;
      const txt=U.inDhcp(v)?'DHCP-Bereich – nicht für feste IPs':'<b>frei</b>';
      rows+=`<tr class="free${U.inDhcp(v)?' dhcprow':''}"><td></td><td class="mono">${ip}</td><td colspan="6">${txt}</td></tr>`;}
    rows+=list.filter(r=>!inNet(r.ip,N)).map(rowOf).join('');
  }else rows=list.map(rowOf).join('')||'<tr><td colspan="8" class="sub" style="padding:14px">Keine Einträge.</td></tr>';
  const dups=Object.entries(count).filter(([,n])=>n>1).map(([ip])=>ip);
  const fbtn=(k,n)=>`<button class="${ipFilter===k?'on':''}" data-ipf="${k}">${n}</button>`;
  const noNet=allKnown.filter(r=>!r.n&&r.ip).length+unkAll0.filter(e=>!netOfIp(e.ip)).length, noIp=allKnown.filter(r=>!r.ip&&!r.n).length;
  const nbtn=(id,lab,col,cnt)=>`<button class="${(N?N.id:ipNet)===id?'on':''}" data-ipnet="${esc(id)}">${col?`<span class="ndot" style="background:${esc(col)}"></span>`:''}${esc(lab)} <span class="sub">${cnt}</span></button>`;
  const netbar=(data.nets.length>1||noNet||noIp)?`<div class="toolbar netbar"><span class="segm">${data.nets.map(n=>nbtn(n.id,n.name,n.color,allKnown.filter(r=>r.n===n).length)).join('')}${noNet?nbtn('none','Außerhalb der Netze',null,noNet):''}${noIp?nbtn('noip','Ohne IP',null,noIp):''}</span><button class="link" data-goview="nets">Netze verwalten</button></div>`:'';
  const head=N?`<div class="toolbar"><span class="netname"><span class="ndot" style="background:${esc(N.color)}"></span><b>${esc(netLabel(N))}</b> <span class="mono sub">${esc(N.subnet||'kein Subnetz')}</span>${N.gw?` <span class="sub">· Gateway <span class="mono">${esc(N.gw)}</span></span>`:''}</span>
    <span><b>${U.free}</b> frei für feste IPs · <b>${U.used}</b> belegt</span>
    <span class="sub">DHCP-Bereich: ${U.range?`<span class="mono">${esc(numIp(U.range[0]))} – ${esc(numIp(U.range[1]))}</span>`:'nicht eingetragen'}${edit?' <button class="link" data-act2="dhcp">ändern</button>':''}</span>${scan?`<span class="sub">· Scan ${esc(agoTxt(scan.zeit))}: ${scan.online.length} online</span>`:''}</div>`
    :ipNet==='noip'?`<div class="toolbar"><span class="sub">Geräte ohne IP-Adresse, z. B. Internet-Anschluss, nicht verwaltete Switches oder Dockingstationen.</span></div>`
    :`<div class="toolbar"><span class="sub">Geräte mit einer IP, die zu keinem eingetragenen Netz passt. Lege unter „Netze“ ein passendes Netz an, dann sortieren sie sich automatisch ein.</span></div>`;
  return `${netbar}${head}
    <div class="toolbar"><span class="segm">${fbtn('all','Alle')}${fbtn('known',`Bekannt · ${known.length}`)}${fbtn('unknown',`Unbekannt · ${unkAll.length}`)}</span>
    <label><input type="checkbox" id="freeCb"${showFree?' checked':''}> freie IPs anzeigen</label>${edit?'<button data-act2="addDev">＋ Gerät</button>':''}
    ${(data.meta.ignoredMacs||[]).length?`<button class="link" data-unignore>${data.meta.ignoredMacs.length} ignorierte wieder zeigen</button>`:''}</div>
    ${dups.length?`<div class="warnbox">Doppelt vergeben: <span class="mono">${dups.map(esc).join(', ')}</span></div>`:''}
    <div class="tblwrap" id="ipwrap"><table class="iptbl" data-sortkey="ips"><thead><tr><th style="width:24px"></th><th style="width:120px">IP</th><th>Gerät</th><th>Typ / Hersteller</th><th>MAC</th><th>Verbunden mit</th><th>Raum</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>
    <div class="hbar" id="iphbar" aria-hidden="true"><div></div></div>`;
}
/* Seitlicher Scrollbalken, der immer am unteren Bildschirmrand klebt (Seite scrollt normal nach unten) */
function setupHbar(){
  const w=$('#ipwrap'), b=$('#iphbar'); if(!w||!b) return;
  const sync=()=>{b.firstElementChild.style.width=w.scrollWidth+'px'; b.style.display=w.scrollWidth>w.clientWidth+1?'block':'none'; b.scrollLeft=w.scrollLeft;};
  let lock=false;
  w.onscroll=()=>{if(lock){lock=false;return;} lock=true; b.scrollLeft=w.scrollLeft;};
  b.onscroll=()=>{if(lock){lock=false;return;} lock=true; w.scrollLeft=b.scrollLeft;};
  sync(); requestAnimationFrame(sync);
  if(window.ResizeObserver){ (setupHbar.ro??=new ResizeObserver(()=>{const w2=$('#ipwrap'),b2=$('#iphbar'); if(w2&&b2){b2.firstElementChild.style.width=w2.scrollWidth+'px'; b2.style.display=w2.scrollWidth>w2.clientWidth+1?'block':'none';}})); setupHbar.ro.disconnect(); setupHbar.ro.observe(w); }
}
function switchHTML(){
  const all=data.devices.filter(d=>PORT_TYPES.includes(d.type));
  if(!all.length) return '<p class="sub">Kein Switch, Router oder Firewall angelegt.</p>';
  const cable=s=>connsOf(s.id).filter(c=>c.l.kind==='lan'||c.l.kind==='fiber');   /* nur Kabel haben Ports – WLAN/VPN zählen nicht */
  const hasPorts=s=>(+s.ports>0)||cable(s).some(c=>String(c.myPort||'').trim());
  const ord=data.meta.switchOrder||[], oi=id=>{const i=ord.indexOf(id);return i<0?1e6:i;};
  const shown=all.filter(hasPorts).sort((a,b)=>oi(a.id)-oi(b.id)), rest=all.filter(s=>!hasPorts(s));
  let h=edit?'<p class="sub" style="margin:0 0 12px">Bearbeiten: Bei jedem Port auswählen, welches Gerät dort steckt. Bei managed Switches „VLAN-fähig“ anhaken, dann je Port das untagged VLAN und die getaggten VLANs wählen (VLANs legst du unter „Netze“ an). Reihenfolge ändern: Kasten am ⠿ ziehen oder ↑ ↓ benutzen.</p>':'';
  h+=shown.map(s=>{
    const n=Math.max(0,Math.min(96,+s.ports||0)), cs=cable(s), used={}, noPort=[];
    for(const c of cs){const p=String(c.myPort||'').trim(); if(p) (used[p]??=[]).push(c); else noPort.push(c);}
    const linked=new Set(cs.map(c=>c.other.id));
    const others=data.devices.filter(d=>d.id!==s.id&&!linked.has(d.id)&&!d.host).sort((a,b)=>a.name.localeCompare(b.name));
    const picker=(port,cur)=>`<select class="portsel" data-sw="${esc(s.id)}" data-port="${esc(port)}"><option value="">— frei —</option>`+
      (cs.length?`<optgroup label="Am ${esc(s.name)} angeschlossen">${cs.map(c=>`<option value="l:${esc(c.l.id)}"${cur&&cur.l.id===c.l.id?' selected':''}>${esc(c.other.name)}${c.myPort&&c.myPort!==port?` (jetzt Port ${esc(c.myPort)})`:''}</option>`).join('')}</optgroup>`:'')+
      (others.length?`<optgroup label="Neu anschließen">${others.map(d=>`<option value="d:${esc(d.id)}">${esc(d.name)}</option>`).join('')}</optgroup>`:'')+`</select>`;
    let ports=''; const VN=vlanNets(), iss=vlanIssues().filter(x=>x.id===s.id);
    const vl=port=>{ if(!s.vlanok) return ''; const pc=portCfg(s,port)||{}, u=effU(pc), t=(pc.t||[]).map(String), bad=iss.filter(x=>x.msg.startsWith(`${s.name} Port ${port} `));
      if(!edit) return `<div class="vlans">${vchip(u,false)}${t.map(v=>vchip(v,true)).join('')}${bad.length?`<span class="vbad" title="${esc(bad.map(x=>x.msg).join('\n'))}">⚠</span>`:''}</div>`;
      const opts=[...new Set(['1',...VN.map(vlanOf)])];
      return `<div class="vlanedit"><label>untagged <select data-pvu="${esc(s.id)}:${esc(port)}">${opts.map(v=>`<option value="${esc(v)}"${u===v?' selected':''}>${esc(v)}${netOfVlan(v)?' · '+esc(netOfVlan(v).name):''}</option>`).join('')}</select></label>
        ${VN.length?`<div class="vtags">getaggt: ${VN.map(nn=>{const v=vlanOf(nn); return `<label title="${esc(nn.name)}"><input type="checkbox" data-pvt="${esc(s.id)}:${esc(port)}:${esc(v)}"${t.includes(v)?' checked':''}${u===v?' disabled':''}><span class="vchip t" style="--vc:${esc(nn.color)}">${esc(v)}</span></label>`;}).join('')}</div>`:''}
        ${bad.length?`<div class="vbadtxt">⚠ ${bad.map(x=>esc(x.msg.replace(`${s.name} Port ${port} `,''))).join('<br>⚠ ')}</div>`:''}</div>`; };
    for(let i=1;i<=n;i++){const u=used[String(i)];
      ports+= edit ? `<div class="port-c${u?' used':''}"><b>Port ${i}</b>${picker(String(i),u&&u[0])}${vl(String(i))}</div>`
                   : `<div class="port-c${u?' used':''}"${u?` data-sel-dev2="${esc(u[0].other.id)}"`:''}><b>Port ${i}</b>${u?u.map(c=>esc(c.other.name)).join('<br>'):'<span class="sub">frei</span>'}${vl(String(i))}</div>`;}
    for(const p of Object.keys(used).filter(p=>!(+p>=1&&+p<=n))) ports+=`<div class="port-c used" data-sel-dev2="${esc(used[p][0].other.id)}"><b>${esc(p)}</b>${used[p].map(c=>esc(c.other.name)).join('<br>')}</div>`;
    return `<div class="swbox"${edit?` draggable="true" data-swid="${esc(s.id)}"`:''}><div class="swhead">${edit?`<span class="grip" title="Ziehen zum Sortieren">⠿</span>`:''}<b>${esc(s.name)}</b><span class="sub mono">${esc(s.ip||'')}</span>${edit?`<label class="check vok" title="Nur bei managed Switches: VLANs je Port einstellen"><input type="checkbox" data-swvlan="${esc(s.id)}"${s.vlanok?' checked':''}> VLAN-fähig</label>`:s.vlanok?'<span class="tag kind">VLAN-fähig</span>':''}<span class="sub" style="margin-left:auto">${Object.keys(used).length} von ${n||'?'} belegt</span>${edit?`<span class="mv"><button class="link" data-swmove="${esc(s.id)}" data-dir="-1" aria-label="Nach oben">↑</button><button class="link" data-swmove="${esc(s.id)}" data-dir="1" aria-label="Nach unten">↓</button></span>`:''}</div>
      <div class="ports">${ports}</div>
      ${issuesHTML(iss.filter(x=>{const m=/^ Port (\S+) /.exec(x.msg.slice(s.name.length)); return !m||!(+m[1]>=1&&+m[1]<=n);}),false)}
      ${noPort.length?`<p class="sub" style="margin:10px 0 0">Kabel ohne Port-Angabe: ${noPort.map(c=>`<a href="#" data-sel-dev2="${esc(c.other.id)}">${esc(c.other.name)}</a>`).join(', ')}</p>`:''}</div>`;
  }).join('');
  if(!shown.length) h+=`<div class="swbox"><b>Noch keine Ports erfasst</b><p class="sub" style="margin:6px 0 0">Trag bei einem Switch die Anzahl der Ports ein (Bearbeiten → Gerät → Netzwerk). Dann kannst du hier jedem Port ein Gerät zuordnen.</p></div>`;
  if(rest.length) h+=`<p class="sub">Ohne Portanzahl: ${rest.map(s=>`<a href="#" data-sel-dev2="${esc(s.id)}">${esc(s.name)}</a>`).join(', ')} – Portanzahl beim Gerät eintragen.</p>`;
  return h;
}
/* ---------- Eigener Farbwähler: Vorschläge, Farbfläche, Farbton, Eingabe als HEX / RGB / HSL ---------- */
const hex2rgb=h=>{const m=/^#?([0-9a-f]{6}|[0-9a-f]{3})$/i.exec(String(h).trim()); if(!m) return null; let x=m[1]; if(x.length===3) x=[...x].map(c=>c+c).join(''); return [0,2,4].map(i=>parseInt(x.substr(i,2),16));};
const rgb2hex=r=>'#'+r.map(v=>Math.round(Math.max(0,Math.min(255,v))).toString(16).padStart(2,'0')).join('');
function rgb2hsv([r,g,b]){r/=255;g/=255;b/=255; const mx=Math.max(r,g,b), mn=Math.min(r,g,b), d=mx-mn; let h=0;
  if(d) h=mx===r?((g-b)/d)%6:mx===g?(b-r)/d+2:(r-g)/d+4; return [(h*60+360)%360, mx?d/mx:0, mx];}
function hsv2rgb([h,s,v]){const c=v*s, x=c*(1-Math.abs((h/60)%2-1)), m=v-c; const [r,g,b]=h<60?[c,x,0]:h<120?[x,c,0]:h<180?[0,c,x]:h<240?[0,x,c]:h<300?[x,0,c]:[c,0,x]; return [r,g,b].map(t=>(t+m)*255);}
function rgb2hsl([r,g,b]){r/=255;g/=255;b/=255; const mx=Math.max(r,g,b), mn=Math.min(r,g,b), l=(mx+mn)/2, d=mx-mn; let h=0,s=0;
  if(d){s=d/(1-Math.abs(2*l-1)); h=mx===r?((g-b)/d)%6:mx===g?(b-r)/d+2:(r-g)/d+4;} return [(h*60+360)%360,s*100,l*100];}
function hsl2rgb([h,s,l]){s/=100;l/=100; const c=(1-Math.abs(2*l-1))*s, x=c*(1-Math.abs((h/60)%2-1)), m=l-c/2; const [r,g,b]=h<60?[c,x,0]:h<120?[x,c,0]:h<180?[0,c,x]:h<240?[0,x,c]:h<300?[x,0,c]:[c,0,x]; return [r,g,b].map(t=>(t+m)*255);}
let cpMode=(()=>{try{return localStorage.getItem('netzplan-cpmode')||'hex'}catch{return 'hex'}})(), CP=null;
function closeColorPop(apply){ if(!CP) return; const c=CP; CP=null; document.removeEventListener('pointerdown',c.outside,true); document.removeEventListener('keydown',c.key,true); c.el.remove();
  if(apply&&c.hex!==c.start) c.done(c.hex); else c.preview(c.start); }
function openColorPop(anchor,start,done,preview){
  closeColorPop(false);
  const el=document.createElement('div'); el.className='cpop'; el.setAttribute('role','dialog'); el.setAttribute('aria-label','Farbe wählen');
  const st={hsv:rgb2hsv(hex2rgb(start)||[59,130,246]),hex:start};
  el.innerHTML=`<div class="cp-sw">${NETCOLORS.map(c=>`<button class="cp-s" data-cps="${c}" style="--c:${c}" title="${c}" aria-label="${c}"></button>`).join('')}</div>
    <div class="cp-sv"><div class="cp-svk"></div></div>
    <div class="cp-row">${window.EyeDropper?'<button class="cp-eye" data-cpeye title="Farbe vom Bildschirm aufnehmen" aria-label="Pipette"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M10.5 2.5l3 3-1.5 1.5-3-3z"/><path d="M9 4l3 3-6.5 6.5H2.5v-3z"/></svg></button>':''}<div class="cp-prev"></div><div class="cp-hue"><div class="cp-huek"></div></div></div>
    <div class="cp-modes" role="tablist">${['hex','rgb','hsl'].map(m=>`<button role="tab" data-cpm="${m}">${m.toUpperCase()}</button>`).join('')}</div>
    <div class="cp-in"></div>
    <div class="cp-btns"><button data-cpx>Abbrechen</button><button class="primary" data-cpok>Übernehmen</button></div>`;
  document.body.appendChild(el);
  const $e=q=>el.querySelector(q), sv=$e('.cp-sv'), hue=$e('.cp-hue');
  const fields=()=>{ const r=hsv2rgb(st.hsv).map(Math.round), hl=rgb2hsl(r).map(Math.round);
    if(cpMode==='hex') return `<label class="cp-f wide"><input class="mono" data-cpv="hex" value="${st.hex.toUpperCase()}" maxlength="7" spellcheck="false"><span>HEX</span></label>`;
    const [vals,labs,max]=cpMode==='rgb'?[r,['R','G','B'],[255,255,255]]:[hl,['H','S %','L %'],[360,100,100]];
    return vals.map((v,i)=>`<label class="cp-f"><input class="mono" type="number" min="0" max="${max[i]}" data-cpv="${cpMode}${i}" value="${v}"><span>${labs[i]}</span></label>`).join(''); };
  const paint=(skipFields)=>{ const [h,s,v]=st.hsv; st.hex=rgb2hex(hsv2rgb(st.hsv));
    sv.style.background=`linear-gradient(to top,#000,transparent),linear-gradient(to right,#fff,hsl(${h} 100% 50%))`;
    $e('.cp-svk').style.left=s*100+'%'; $e('.cp-svk').style.top=(1-v)*100+'%'; $e('.cp-svk').style.background=st.hex;
    $e('.cp-huek').style.left=h/360*100+'%'; $e('.cp-huek').style.background=`hsl(${h} 100% 50%)`; $e('.cp-prev').style.background=st.hex;
    el.querySelectorAll('[data-cpm]').forEach(b=>{b.classList.toggle('on',b.dataset.cpm===cpMode); b.setAttribute('aria-selected',b.dataset.cpm===cpMode);});
    el.querySelectorAll('[data-cps]').forEach(b=>b.classList.toggle('on',b.dataset.cps.toLowerCase()===st.hex.toLowerCase()));
    if(!skipFields) $e('.cp-in').innerHTML=fields(); preview(st.hex); };
  const drag=(box,fn)=>box.addEventListener('pointerdown',e=>{ e.preventDefault(); box.setPointerCapture(e.pointerId);
    const mv=ev=>{const r=box.getBoundingClientRect(); fn(Math.max(0,Math.min(1,(ev.clientX-r.left)/r.width)),Math.max(0,Math.min(1,(ev.clientY-r.top)/r.height))); paint();};
    mv(e); box.onpointermove=mv; box.onpointerup=()=>{box.onpointermove=null;}; });
  drag(sv,(x,y)=>{st.hsv=[st.hsv[0],x,1-y];}); drag(hue,x=>{st.hsv=[Math.min(359.9,x*360),st.hsv[1],st.hsv[2]];});
  el.addEventListener('click',async e=>{ const t=e.target.closest('button'); if(!t) return;
    if(t.dataset.cps){st.hsv=rgb2hsv(hex2rgb(t.dataset.cps)); paint();}
    else if(t.dataset.cpm){cpMode=t.dataset.cpm; try{localStorage.setItem('netzplan-cpmode',cpMode)}catch{} paint(); const f=el.querySelector('[data-cpv]'); f&&f.focus();}
    else if('cpeye' in t.dataset){try{const r=await new EyeDropper().open(); st.hsv=rgb2hsv(hex2rgb(r.sRGBHex)); paint();}catch{}}
    else if('cpok' in t.dataset) closeColorPop(true); else if('cpx' in t.dataset) closeColorPop(false); });
  el.addEventListener('input',e=>{ const k=e.target.dataset.cpv; if(!k) return;
    if(k==='hex'){const r=hex2rgb(e.target.value); e.target.classList.toggle('bad',!r); if(r){st.hsv=rgb2hsv(r); paint(true);} return;}
    const vals=[...el.querySelectorAll('[data-cpv]')].map(i=>+i.value||0);
    st.hsv=rgb2hsv(k.startsWith('rgb')?vals.map(v=>Math.max(0,Math.min(255,v))):hsl2rgb([Math.max(0,Math.min(360,vals[0]))%360,Math.max(0,Math.min(100,vals[1])),Math.max(0,Math.min(100,vals[2]))])); paint(true); });
  el.addEventListener('focusout',e=>{ if(e.target.dataset.cpv) paint(); });
  /* Position: unter dem Farbfeld, im Fenster halten */
  const r=anchor.getBoundingClientRect(), w=el.offsetWidth, h=el.offsetHeight;
  el.style.left=Math.max(8,Math.min(innerWidth-w-8,r.left))+'px'; el.style.top=(r.bottom+h+8>innerHeight?Math.max(8,r.top-h-6):r.bottom+6)+'px';
  CP={el,start,hex:start,done,preview,outside:e=>{if(!el.contains(e.target)&&e.target!==anchor) closeColorPop(true);},key:e=>{if(e.key==='Escape'){e.stopPropagation();closeColorPop(false);} else if(e.key==='Enter'&&el.contains(e.target)){e.preventDefault();paint();closeColorPop(true);}}};
  Object.defineProperty(CP,'hex',{get:()=>st.hex});
  document.addEventListener('pointerdown',CP.outside,true); document.addEventListener('keydown',CP.key,true);
  paint();
}
page.addEventListener('click',e=>{ const b=e.target.closest('[data-netcolor]'); if(!b) return; e.preventDefault(); const n=netById(b.dataset.netcolor); if(!n) return;
  if(CP&&CP.anchor===b){closeColorPop(true); return;}
  openColorPop(b,n.color,c=>{const old=n.color; n.color=c; logEntry(`Netz ${n.name}: Farbe ${old} → ${c}`); setDirty(true); renderPage(); renderSide();},c=>{b.style.setProperty('--c',c);});
  CP.anchor=b; });
function scanCell(n){ if(!n.scan) return '<span class="sub">nein</span>'; if(!scan) return 'ja';
  const c=cidr(n.subnet), inScan=c&&(Array.isArray(scan.netze)?scan.netze.some(x=>{const k=cidr(x); return k&&k.base===c.base&&k.bits===c.bits;}):inNet(scan.subnetz+'.1',n));
  if(!inScan) return '<span class="sub" title="Wird beim nächsten Lauf des Scans (alle 10 Minuten) mit durchsucht">ja · ab nächstem Scan</span>';
  const on=scan.online.filter(e=>netOfIp(e.ip)===n), mac=on.filter(e=>e.mac).length;
  return `ja · <b>${on.length}</b> online${on.length&&!mac?' <span class="sub" title="Die NAS hat in diesem Netz keine eigene Adresse – sie sieht nur IPs, keine MAC-Adressen">(ohne MAC)</span>':''}`;}
function netsHTML(){
  const ov=[]; for(let i=0;i<data.nets.length;i++) for(let j=i+1;j<data.nets.length;j++){const a=cidr(data.nets[i].subnet), b=cidr(data.nets[j].subnet);
    if(a&&b&&a.base<b.base+b.size&&b.base<a.base+a.size) ov.push(`${data.nets[i].name} / ${data.nets[j].name}`);}
  const vl={}; for(const n of data.nets) if(n.vlan!==''&&n.vlan!=null) (vl[(n.site||'home')+':'+n.vlan]??=[]).push(n.name);
  const vdup=Object.values(vl).filter(x=>x.length>1).map(x=>x.join(' / '));
  const sites=['home',...data.sites.map(s=>s.id)], siteSel=n=>`<select data-netf="${esc(n.id)}:site">${sites.map(k=>`<option value="${esc(k)}"${(n.site||'home')===k?' selected':''}>${esc(siteName(k))}</option>`).join('')}</select>`;
  const inp=(n,f,ph,cls,w)=>`<input data-netf="${esc(n.id)}:${f}" value="${esc(n[f]??'')}" placeholder="${esc(ph)}" class="${cls||''}" style="width:${w||120}px">`;
  const rows=data.nets.map((n,k)=>{const U=ipUsage(n), c=cidr(n.subnet), cnt=data.devices.filter(d=>netsOfDev(d).includes(n)).length, r=netDhcp(n);
    if(edit) return `<tr data-netid="${esc(n.id)}"><td class="ngrip"><span class="grip" draggable="true" data-netgrip="${esc(n.id)}" title="Ziehen zum Sortieren">⠿</span></td><td><button class="cswatch" data-netcolor="${esc(n.id)}" style="--c:${esc(n.color)}" title="Farbe ändern" aria-label="Farbe von ${esc(n.name)} ändern"></button></td><td>${inp(n,'name','Name','',130)}</td><td>${inp(n,'vlan','–','mono',56)}</td>
      <td>${inp(n,'subnet','192.168.20.0/24','mono'+(n.subnet&&!c?' bad':''),150)}</td><td>${inp(n,'gw','192.168.20.1','mono',120)}</td><td>${inp(n,'dhcp','100-199','mono',110)}</td>
      <td>${siteSel(n)}</td><td style="text-align:center"><input type="checkbox" data-netf="${esc(n.id)}:scan"${n.scan?' checked':''} aria-label="Scannen"></td><td>${inp(n,'notes','Notiz','',160)}</td>
      <td class="acts"><button class="link" data-netmove="${esc(n.id)}" data-dir="-1" aria-label="Nach oben"${k?'':' disabled'}>↑</button><button class="link" data-netmove="${esc(n.id)}" data-dir="1" aria-label="Nach unten"${k<data.nets.length-1?'':' disabled'}>↓</button>${data.nets.length>1?` <button class="link danger" data-netdel="${esc(n.id)}">löschen</button>`:''}</td></tr>`;
    return `<tr data-netrow="${esc(n.id)}" style="cursor:pointer" title="In der IP-Liste öffnen"><td><span class="ndot big" style="background:${esc(n.color)}"></span></td><td><b>${esc(n.name)}</b>${k===0?' <span class="sub">(Hauptnetz)</span>':''}${n.notes?`<div class="sub">${esc(n.notes)}</div>`:''}</td><td class="mono">${esc(n.vlan||'–')}</td>
      <td class="mono">${esc(n.subnet||'—')}${n.subnet&&!c?' <span class="tag warn">ungültig</span>':''}</td><td class="mono">${esc(n.gw||'—')}</td><td class="mono">${r?esc(numIp(r[0]))+' – '+esc(numIp(r[1]).split('.').pop()):'—'}</td>
      <td>${esc(siteName(n.site||'home'))}</td><td>${scanCell(n)}</td><td>${cnt}</td><td>${c?`<b>${U.used}</b> belegt · ${U.free} frei`:'—'}</td><td class="acts">${data.nets.length>1?`<button class="link" data-netshow="${esc(n.id)}" title="In der Topologie hervorheben">im Plan zeigen</button>`:''}</td></tr>`;}).join('');
  const hd=edit?'<th style="width:22px"></th><th></th><th>Name</th><th>VLAN</th><th>Subnetz</th><th>Gateway</th><th>DHCP</th><th>Standort</th><th title="Soll der Netzwerk-Scan dieses Netz durchsuchen?">Scan</th><th>Notiz</th><th></th>'
    :'<th style="width:28px"></th><th>Name</th><th>VLAN</th><th>Subnetz</th><th>Gateway</th><th>DHCP</th><th>Standort</th><th>Scan</th><th>Geräte</th><th>IPs</th><th></th>';
  return `<p class="sub" style="margin:0 0 12px">${edit?'Jedes Netz bekommt ein Subnetz (z. B. 192.168.20.0/24) und, wenn es ein VLAN ist, die VLAN-ID. Geräte werden automatisch über ihre IP dem passenden Netz zugeordnet. Reihenfolge ändern: am ⠿ ziehen. Das oberste Netz ist das Hauptnetz.':'Alle Netze und VLANs. Ein Klick auf ein Netz öffnet seine IP-Liste.'}</p>
    ${issuesHTML(vlanIssues(),true)}${ov.length?`<div class="warnbox">Überschneidende Subnetze: ${ov.map(esc).join(', ')}</div>`:''}${vdup.length?`<div class="warnbox">VLAN-ID am selben Standort doppelt: ${vdup.map(esc).join(', ')}</div>`:''}
    <div class="tblwrap"><table class="iptbl nettbl"${edit?'':' data-sortkey="nets"'}><thead><tr>${hd}</tr></thead><tbody>${rows}</tbody></table></div>
    ${edit?'<div class="btns" style="margin-top:12px"><button class="primary" data-netadd>＋ Netz hinzufügen</button></div>':''}`;
}
