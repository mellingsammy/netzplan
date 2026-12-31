/* Netzplan – Online-Verlauf je Gerät (Datenbank, geschrieben vom Netzwerk-Scan tools/scan.py):
   Wechsel online/offline der letzten 90 Tage. Im Gerätefenster: Erreichbarkeit als Raster – 7 Tage mit einem Kästchen
   je Stunde, 30 oder 90 Tage mit einem Kästchen je Tag –, Anteil online, Zahl der Ausfälle; dazu „Mail, wenn offline“. */
"use strict";
let verlauf=null, verlaufTage=7;
async function fetchVerlauf(){
  try{ const r=await fetch('daten.php?was=verlauf&ts='+Date.now(),BG); if(r.status===404) verlauf=null; else if(r.ok) verlauf=await r.json(); }catch{}
}
const verlaufKeys=d=>ifacesOf(d).map(i=>nmac(i.mac)||(i.ip?'ip:'+i.ip:'')).filter(Boolean);
/* Stand eines Eintrags zur Zeit t: 1 online, 0 offline, null unbekannt (vor Beginn der Aufzeichnung) */
function verlaufStand(e,t){ let s=null; for(const [z,v] of e.w||[]){ if(z>t) break; s=v; } return s; }
function verlaufDaten(d){
  if(!verlauf||!verlauf.geraete) return null;
  const E=verlaufKeys(d).map(k=>verlauf.geraete[k]).filter(e=>e&&(e.w||[]).length);
  if(!E.length) return null;
  const jetzt=Math.max(verlauf.letzter||0,Date.now()/1000-60), tag0=new Date(); tag0.setHours(0,0,0,0);
  const start=tag0.getTime()/1000-6*86400;   // heute und die 6 Tage davor, jeweils ab 0 Uhr
  const stand=t=>{ let u=true, on=false; for(const e of E){ const s=verlaufStand(e,t); if(s!==null) u=false; if(s===1) on=true; } return u?null:on?1:0; };
  const zellen=[]; let onS=0, alleS=0;
  for(let tag=0;tag<7;tag++){ const zeile=[];
    for(let h=0;h<24;h++){ const t0=start+tag*86400+h*3600; let on=0, n=0;
      if(t0>jetzt){ zeile.push({z:'zukunft'}); continue; }
      for(let m=0;m<60;m+=5){ const t=t0+m*60; if(t>jetzt) break; const s=stand(t); if(s===null) continue; n++; on+=s; }
      onS+=on; alleS+=n; zeile.push(n?{z:on===n?'on':on===0?'off':'teil',a:on/n,t:t0}:{z:'leer',t:t0}); }
    zellen.push(zeile); }
  let aus=0; for(const e of E) for(const [z,v] of e.w) if(v===0&&z>=start&&z<=jetzt&&(e.w.findIndex(x=>x[0]===z)>0)) aus++;
  return {zellen,start,anteil:alleS?onS/alleS:null,aus};
}
/* 30 bzw. 90 Tage: ein Kästchen je Tag (Anteil online), eine Zeile je Woche (Mo–So) */
function verlaufTageDaten(d,tage){
  if(!verlauf||!verlauf.geraete) return null;
  const E=verlaufKeys(d).map(k=>verlauf.geraete[k]).filter(e=>e&&(e.w||[]).length);
  if(!E.length) return null;
  const jetzt=Math.max(verlauf.letzter||0,Date.now()/1000-60), heute=new Date(); heute.setHours(0,0,0,0);
  const erster=new Date(heute); erster.setDate(erster.getDate()-(tage-1));
  const mo=new Date(erster); mo.setDate(mo.getDate()-((mo.getDay()+6)%7));   // Wochenanfang Montag
  const start=erster.getTime()/1000;
  const stand=t=>{ let u=true, on=false; for(const e of E){ const s=verlaufStand(e,t); if(s!==null) u=false; if(s===1) on=true; } return u?null:on?1:0; };
  const wochen=[]; let onS=0, alleS=0;
  for(const t=new Date(mo); t<=heute; ){ const zeile=[];
    for(let i=0;i<7;i++,t.setDate(t.getDate()+1)){ const t0=t.getTime()/1000;
      if(t0<start||t0>jetzt){ zeile.push({z:'zukunft'}); continue; }
      let on=0, n=0; for(let m=0;m<1440;m+=15){ const x=t0+m*60; if(x>jetzt) break; const s=stand(x); if(s===null) continue; n++; on+=s; }
      onS+=on; alleS+=n; zeile.push(n?{z:on===n?'on':on===0?'off':'teil',a:on/n,t:t0}:{z:'leer',t:t0}); }
    wochen.push(zeile); }
  let aus=0; for(const e of E) e.w.forEach(([z,v],i)=>{ if(v===0&&i>0&&z>=start&&z<=jetzt) aus++; });
  return {wochen,anteil:alleS?onS/alleS:null,aus};
}
function verlaufHTML(d,edit){
  let h='';
  const V=verlaufTage===7?verlaufDaten(d):verlaufTageDaten(d,verlaufTage);
  const wahl=`<span class="vlwahl">${[7,30,90].map(n=>`<button class="link${n===verlaufTage?' on':''}" data-vltage="${n}">${n} T</button>`).join('')}</span>`;
  const farbe={on:'var(--ok)',off:'var(--danger)',teil:'#e0a030',leer:'var(--chip)',zukunft:'transparent'};
  const kopf=V=>{ const anteil=V.anteil===null?'':`${(Math.floor(V.anteil*1000)/10).toLocaleString('de-DE')} % online`;
    return `<div class="vlkopf"><b>Letzte ${verlaufTage} Tage</b>${wahl}</div><div class="sub vlzahl">${anteil}${anteil?' · ':''}${V.aus?`${V.aus} ${V.aus===1?'Ausfall':'Ausfälle'}`:'keine Ausfälle'}</div>`; };
  if(V&&verlaufTage!==7){ const W=16, H=12, L=34;
    let svg=`<svg class="vlraster" viewBox="0 0 ${L+7*W} ${V.wochen.length*H+14}" role="img" aria-label="Erreichbarkeit der letzten ${verlaufTage} Tage">`;
    V.wochen.forEach((z,i)=>{ const ersterTag=z.find(c=>c.t); if(ersterTag){ const dt=new Date(ersterTag.t*1000); svg+=`<text x="0" y="${i*H+9}" class="vlt">${dt.getDate()}.${dt.getMonth()+1}.</text>`; }
      z.forEach((c,j)=>{ if(c.z==='zukunft') return; const dt=new Date(c.t*1000);
        const tip=c.z==='leer'?'keine Daten':c.z==='on'?'online':c.z==='off'?'offline':`${Math.round(c.a*100)} % online`;
        svg+=`<rect x="${L+j*W}" y="${i*H}" width="${W-2}" height="${H-2}" rx="2" fill="${farbe[c.z]}"><title>${dt.toLocaleDateString('de-DE',{weekday:'short',day:'2-digit',month:'2-digit'})}: ${tip}</title></rect>`; }); });
    ['Mo','Di','Mi','Do','Fr','Sa','So'].forEach((t,j)=>svg+=`<text x="${L+j*W}" y="${V.wochen.length*H+11}" class="vlt">${t}</text>`);
    svg+='</svg>';
    h+=`<div class="vlbox">${kopf(V)}${svg}</div>`;
  }
  else if(!V&&verlaufTage!==7&&verlaufDaten(d)) h+=`<div class="vlbox"><div class="vlkopf"><b>Letzte ${verlaufTage} Tage</b>${wahl}</div><div class="sub">keine Daten</div></div>`;
  if(V&&verlaufTage===7){ const tage=['So','Mo','Di','Mi','Do','Fr','Sa'], W=12, H=10, L=22;
    let svg=`<svg class="vlraster" viewBox="0 0 ${L+24*W} ${7*H+14}" role="img" aria-label="Erreichbarkeit der letzten 7 Tage">`;
    V.zellen.forEach((z,i)=>{ const dt=new Date((V.start+i*86400)*1000);
      svg+=`<text x="0" y="${i*H+8}" class="vlt">${tage[dt.getDay()]}</text>`;
      z.forEach((c,j)=>{ if(c.z==='zukunft') return;
        const tip=c.z==='leer'?'keine Daten':c.z==='on'?'online':c.z==='off'?'offline':`${Math.round(c.a*100)} % online`;
        svg+=`<rect x="${L+j*W}" y="${i*H}" width="${W-2}" height="${H-2}" rx="2" fill="${farbe[c.z]}"><title>${dt.toLocaleDateString('de-DE',{weekday:'short',day:'2-digit',month:'2-digit'})} ${String(j).padStart(2,'0')}–${String(j+1).padStart(2,'0')} Uhr: ${tip}</title></rect>`; }); });
    [0,6,12,18].forEach(j=>svg+=`<text x="${L+j*W}" y="${7*H+11}" class="vlt">${j}</text>`);
    svg+='</svg>';
    h+=`<div class="vlbox">${kopf(V)}${svg}</div>`;
  }
  if(edit&&can('bearbeiten')) h+=`<label class="check vlmeld"><input type="checkbox" data-offmeld${d.offlineMelden?' checked':''}> Mail, wenn das Gerät länger offline ist</label>`;
  else if(d.offlineMelden) h+=`<div class="sub vlmeld">🔔 Meldet sich per Mail, wenn es länger offline ist</div>`;
  if(edit&&can('bearbeiten')) h+=`<label class="check vlmeld"><input type="checkbox" data-hazeig${d.haZeigen?' checked':''}> In Home Assistant zeigen <span class="sub">(online/offline, wenn unter Benachrichtigungen eingerichtet)</span></label>`;
  else if(d.haZeigen) h+=`<div class="sub vlmeld">🏠 Wird in Home Assistant gezeigt</div>`;
  return h;
}
document.addEventListener('change',e=>{ const c=e.target.closest&&e.target.closest('[data-hazeig]'); if(!c) return;
  const d=sel&&sel.t==='dev'?dev(sel.id):null; if(!d) return;
  if(c.checked) d.haZeigen=true; else delete d.haZeigen;
  logEntry(`${d.name}: in Home Assistant zeigen ${c.checked?'an':'aus'}`); setDirty(true); });
document.addEventListener('change',e=>{ const c=e.target.closest&&e.target.closest('[data-offmeld]'); if(!c) return;
  const d=sel&&sel.t==='dev'?dev(sel.id):null; if(!d) return;
  if(c.checked) d.offlineMelden=true; else delete d.offlineMelden;
  logEntry(`${d.name}: Mail, wenn offline ${c.checked?'an':'aus'}`); setDirty(true); });
document.addEventListener('click',e=>{ const b=e.target.closest&&e.target.closest('[data-vltage]'); if(!b) return; verlaufTage=+b.dataset.vltage; renderSide(); });
