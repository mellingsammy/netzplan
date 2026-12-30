/* Netzplan – „Jetzt scannen“: Scan sofort anstoßen statt auf den nächsten regulären Lauf zu warten.
   Das Skript auf dem Server wartet nach jedem Lauf auf solche Aufträge und startet binnen Sekunden. */
"use strict";
let scanJetztLauf=null;   // {alt: Zeit des letzten Scans beim Anstoßen, start: ms}
const scanAbstand=()=>scan&&+scan.abstand||10;
function scanKnopf(cls){
  if(!(can('bearbeiten')||can('einstellungen'))) return '';
  return scanJetztLauf?`<button class="${cls||''} scanlaeuft" disabled><span class="dreh"></span>Scan läuft …</button>`
    :`<button class="${cls||''}" data-scanjetzt title="Netzwerk sofort scannen, nicht erst beim nächsten regulären Lauf">↻ Jetzt scannen</button>`;
}
function scanAnsichtNeu(){ try{ renderCanvas(); }catch{} try{ renderSide(); }catch{} try{ renderPage(); }catch{} }
async function scanJetztStarten(){
  if(scanJetztLauf) return;
  try{ const r=await fetch('save.php?action=scanjetzt',{method:'POST'}); if(!r.ok){ const j=await r.json().catch(()=>({})); toast(j.error||'Scan ließ sich nicht anstoßen.',true); return; } }
  catch{ toast('Server nicht erreichbar.',true); return; }
  scanJetztLauf={alt:scan?scan.zeit:0,start:Date.now()}; scanAnsichtNeu(); toast('Scan gestartet – dauert meist unter einer Minute.');
  let hinweis=false;
  const pruefen=async()=>{ if(!scanJetztLauf) return;
    await fetchScan();
    if(scan&&scan.zeit>scanJetztLauf.alt){ scanJetztLauf=null; toast(`Scan fertig: ${scan.online.length} Geräte online`); scanAnsichtNeu(); return; }
    const sek=(Date.now()-scanJetztLauf.start)/1000;
    if(sek>60&&!hinweis){ hinweis=true; toast(`Der Server hat den Auftrag noch nicht aufgenommen – er startet spätestens mit dem nächsten regulären Lauf (alle ${scanAbstand()} Minuten).`); }
    if(sek>scanAbstand()*60+120){ scanJetztLauf=null; toast('Kein neuer Scan angekommen. Läuft das Skript auf dem Server? (⚙ Netzwerk-Scan)',true); scanAnsichtNeu(); return; }
    setTimeout(pruefen,3000); };
  setTimeout(pruefen,3000);
}
document.addEventListener('click',e=>{ if(e.target.closest('[data-scanjetzt]')){ e.preventDefault(); scanJetztStarten(); } });
/* Wie oft scannen – nur auf einem eigenen Server (Proxmox-Container/VM, Linux) einstellbar */
document.addEventListener('click',async e=>{ if(!e.target.closest('[data-scanabst]')) return; e.preventDefault();
  const v=await uiDialog({title:'Wie oft scannen?',html:`<p class="sub" style="margin:0 0 10px">Öfter heißt: Online-Status, neue Geräte und Datenquellen sind schneller aktuell. Der Server hat damit etwas mehr zu tun – im eigenen Container kein Problem.</p><label style="display:block;margin:0 0 4px;font-size:13px;color:var(--muted)">Abstand</label><select name="min" style="width:auto">${[1,2,5,10].map(m=>`<option value="${m}"${scanAbstand()===m?' selected':''}>${m===1?'jede Minute':`alle ${m} Minuten`}</option>`).join('')}</select>`,ok:'Speichern'});
  if(!v) return; const m=+v.min; if(![1,2,5,10].includes(m)||m===scanAbstand()) return;
  data.meta.scanMinuten=m; logEntry(`Netzwerk-Scan: alle ${m} Minuten`); await commitSettings(`Scan alle ${m} Minuten`); scanJetztStarten(); });
