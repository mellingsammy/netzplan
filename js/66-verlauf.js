/* Netzplan – Online-Verlauf je Gerät (daten/verlauf.php, geschrieben vom Netzwerk-Scan tools/scan.py):
   Wechsel online/offline der letzten 14 Tage. Im Gerätefenster: Erreichbarkeit der letzten 7 Tage als Raster
   (eine Zeile je Tag, ein Kästchen je Stunde), Anteil online, Zahl der Ausfälle; dazu „Mail, wenn offline“. */
"use strict";
let verlauf=null;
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
function verlaufHTML(d,edit){
  let h='';
  const V=verlaufDaten(d);
  if(V){ const tage=['So','Mo','Di','Mi','Do','Fr','Sa'], W=12, H=10, L=22;
    const farbe={on:'var(--ok)',off:'var(--danger)',teil:'#e0a030',leer:'var(--chip)',zukunft:'transparent'};
    let svg=`<svg class="vlraster" viewBox="0 0 ${L+24*W} ${7*H+14}" role="img" aria-label="Erreichbarkeit der letzten 7 Tage">`;
    V.zellen.forEach((z,i)=>{ const dt=new Date((V.start+i*86400)*1000);
      svg+=`<text x="0" y="${i*H+8}" class="vlt">${tage[dt.getDay()]}</text>`;
      z.forEach((c,j)=>{ if(c.z==='zukunft') return;
        const tip=c.z==='leer'?'keine Daten':c.z==='on'?'online':c.z==='off'?'offline':`${Math.round(c.a*100)} % online`;
        svg+=`<rect x="${L+j*W}" y="${i*H}" width="${W-2}" height="${H-2}" rx="2" fill="${farbe[c.z]}"><title>${dt.toLocaleDateString('de-DE',{weekday:'short',day:'2-digit',month:'2-digit'})} ${String(j).padStart(2,'0')}–${String(j+1).padStart(2,'0')} Uhr: ${tip}</title></rect>`; }); });
    [0,6,12,18].forEach(j=>svg+=`<text x="${L+j*W}" y="${7*H+11}" class="vlt">${j}</text>`);
    svg+='</svg>';
    const anteil=V.anteil===null?'':`${(Math.floor(V.anteil*1000)/10).toLocaleString('de-DE')} % online`;
    h+=`<div class="vlbox"><div class="vlkopf"><b>Letzte 7 Tage</b><span class="sub">${anteil}${anteil?' · ':''}${V.aus?`${V.aus} ${V.aus===1?'Ausfall':'Ausfälle'}`:'keine Ausfälle'}</span></div>${svg}</div>`;
  }
  if(edit&&can('bearbeiten')) h+=`<label class="check vlmeld"><input type="checkbox" data-offmeld${d.offlineMelden?' checked':''}> Mail, wenn das Gerät länger offline ist</label>`;
  else if(d.offlineMelden) h+=`<div class="sub vlmeld">🔔 Meldet sich per Mail, wenn es länger offline ist</div>`;
  return h;
}
document.addEventListener('change',e=>{ const c=e.target.closest&&e.target.closest('[data-offmeld]'); if(!c) return;
  const d=sel&&sel.t==='dev'?dev(sel.id):null; if(!d) return;
  if(c.checked) d.offlineMelden=true; else delete d.offlineMelden;
  logEntry(`${d.name}: Mail, wenn offline ${c.checked?'an':'aus'}`); setDirty(true); });
