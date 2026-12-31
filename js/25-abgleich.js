/* Netzplan – gleichzeitiges Arbeiten: Speichern nur auf dem aktuellen Stand, sonst zusammenführen; wer arbeitet gerade mit? */
"use strict";
/* Stand vom Server, auf dem die Änderungen hier aufbauen (beim Laden bzw. nach dem letzten Speichern) */
let basis=null;
function basisSetzen(){ basis=JSON.parse(JSON.stringify(data)); }
const basisRev=()=>(basis&&basis.meta&&basis.meta.rev)||'';

/* Vergleich unabhängig von der Reihenfolge der Schlüssel */
function kanon(v){ if(Array.isArray(v)) return '['+v.map(kanon).join(',')+']';
  if(v&&typeof v==='object') return '{'+Object.keys(v).filter(k=>v[k]!==undefined).sort().map(k=>JSON.stringify(k)+':'+kanon(v[k])).join(',')+'}';
  return JSON.stringify(v===undefined?null:v); }
const gleich=(a,b)=>kanon(a)===kanon(b);
const istObj=v=>v&&typeof v==='object'&&!Array.isArray(v);
const istIdListe=v=>Array.isArray(v)&&v.every(x=>istObj(x)&&x.id!=null);

/* Drei-Wege-Zusammenführen: Grundlage b, meine Fassung m, gespeicherte Fassung t.
   Was nur einer geändert hat, wird übernommen. Haben beide dasselbe Feld unterschiedlich geändert → Konflikt (wahl[pfad] entscheidet). */
function zusammen(b,m,t,wahl){
  const konflikte=[];
  function wert(b,m,t,pfad){
    if(gleich(m,b)) return t; if(gleich(t,b)||gleich(m,t)) return m;
    if(istObj(m)&&istObj(t)&&(istObj(b)||b==null)){ const bb=b||{}, r={};
      for(const k of new Set([...Object.keys(m),...Object.keys(t)])){ const v=wert(bb[k],m[k],t[k],pfad+'.'+k); if(v!==undefined) r[k]=v; }
      return r; }
    if(istIdListe(m)&&istIdListe(t)&&(b==null||istIdListe(b))) return liste(b||[],m,t,pfad);
    konflikte.push({pfad,mein:m,ihr:t}); return wahl[pfad]==='ihr'?t:m;
  }
  function liste(b,m,t,pfad){
    const B=new Map(b.map(x=>[String(x.id),x])), M=new Map(m.map(x=>[String(x.id),x])), T=new Map(t.map(x=>[String(x.id),x])), R=new Map();
    for(const id of new Set([...M.keys(),...T.keys(),...B.keys()])){
      const bv=B.get(id), mv=M.get(id), tv=T.get(id), p=pfad+'#'+id;
      if(mv===undefined&&tv===undefined) continue;
      let v;
      if(gleich(mv,bv)) v=tv; else if(gleich(tv,bv)) v=mv;
      else if(mv===undefined||tv===undefined){ konflikte.push({pfad:p,mein:mv,ihr:tv,geloescht:true}); v=(wahl[p]||(mv===undefined?'ihr':'mein'))==='ihr'?tv:mv; }
      else v=wert(bv,mv,tv,p);
      if(v!==undefined) R.set(id,v);
    }
    /* Reihenfolge: meine, wenn nur ich umsortiert habe, sonst die gespeicherte; Neues hinten dran */
    const ids=l=>l.map(x=>String(x.id)).filter(id=>R.has(id));
    const ord=(!gleich(ids(m),ids(b))&&gleich(ids(t),ids(b)))?ids(m):ids(t);
    const out=ord.map(id=>R.get(id)); for(const id of ids(m)) if(!ord.includes(id)) out.push(R.get(id));
    for(const [id,v] of R) if(!out.includes(v)) out.push(v);
    return out;
  }
  const r={};
  for(const k of new Set([...Object.keys(m),...Object.keys(t)])){
    if(k==='log'){ const seen=new Set(), L=[];   /* Verlauf: beide Seiten behalten */
      for(const e of [...(t.log||[]),...(m.log||[])]){ const key=e.t+'|'+e.msg; if(!seen.has(key)){seen.add(key); L.push(e);} }
      L.sort((a,b)=>String(a.t).localeCompare(String(b.t))); r.log=L.slice(-500); continue; }
    if(k==='meta'){ const ohne=o=>{const x={...(o||{})}; delete x.rev; delete x.updated; return x;};   /* Kennung und Zeitstempel zählen nicht als Änderung */
      const v=wert(ohne((b||{}).meta),ohne(m.meta),ohne(t.meta),'meta'); v.rev=(t.meta||{}).rev; v.updated=(m.meta||{}).updated; r.meta=v; continue; }
    const v=wert((b||{})[k],m[k],t[k],k); if(v!==undefined) r[k]=v;
  }
  return {ergebnis:r,konflikte};
}

/* Konflikte für Menschen beschreiben */
function konfliktText(k,ihr){
  const teile=k.pfad.split(/[.#]/), coll=k.pfad.split('#')[0], id=(k.pfad.match(/#([^.#]+)/)||[])[1];
  const finde=(L,id)=>(L||[]).find(x=>String(x.id)===id);
  const obj=id?(finde(data[coll],id)||finde(ihr[coll],id)):null;
  const was={devices:'Gerät',links:'Verbindung',nets:'Netz',floors:'Etage',sites:'Standort',customTypes:'Typ'}[coll]||'Einstellung';
  const name=obj?(obj.name||obj.n||(coll==='links'?`${(dev(obj.from)||{}).name||'?'} ↔ ${(dev(obj.to)||{}).name||'?'}`:'')):'';
  const feld=k.geloescht?'':teile[teile.length-1];
  const fl=(DEV_FIELDS.find(f=>f[0]===feld)||[])[1]||({name:'Name',type:'Typ',notes:'Notizen',pos:'Position',fpos:'Position im Grundriss',kind:'Art',color:'Farbe',subnet:'Subnetz',title:'Titel'})[feld]||feld;
  const kurz=v=>v===undefined?'gelöscht':(typeof v==='object'?'geändert':String(v)).slice(0,60);
  return {titel:`${was}${name?` „${name}“`:''}${fl&&!k.geloescht?' – '+fl:''}`, mein:kurz(k.mein), ihr:kurz(k.ihr)};
}
async function konfliktDialog(K,ihr){
  const T=K.map(k=>konfliktText(k,ihr));
  return uiDialog({title:'Gleichzeitig geändert',wide:true,ok:'Zusammenführen',
    text:'Während du gearbeitet hast, wurde ein neuerer Stand gespeichert. Alles andere wird automatisch zusammengeführt – nur hier haben beide Seiten dasselbe geändert. Angehakt = deine Fassung gilt.',
    checks:K.map((k,i)=>({k:'k'+i,l:T[i].titel,hint:`deine: ${T[i].mein} · gespeichert: ${T[i].ihr}`,checked:true}))})
    .then(v=>{ if(!v) return null; const w={}; K.forEach((k,i)=>{ w[k.pfad]=v['k'+i]?'mein':'ihr'; }); return w; });
}
/* Gespeicherten Stand holen und mit den eigenen Änderungen zusammenführen. still=true: im Hintergrund, bei Konflikt nicht fragen */
async function zusammenfuehren(still){
  if(!basis) return false;   /* ohne gemeinsame Grundlage nie zusammenführen – alles Fehlende sähe aus wie gelöscht */
  let ihr; try{ const r=await fetch('daten.php?was=plan&ts='+Date.now(),{cache:'no-store'}); if(!r.ok) return false; ihr=await r.json(); }catch{ return false; }
  { const eigen=data; data=ihr; normalize(); ihr=data; data=eigen; }
  let res=zusammen(basis,data,ihr,{});
  if(res.konflikte.length){ if(still) return false; const w=await konfliktDialog(res.konflikte,ihr); if(!w) return false; res=zusammen(basis,data,ihr,w); }
  data=res.ergebnis; normalize(); basis=JSON.parse(JSON.stringify(ihr)); histReset(); renderAll();
  return true;
}
/* Speichern auf dem Server; bei „inzwischen neuerer Stand“ zusammenführen und erneut versuchen */
async function serverSpeichern(still){
  if(planFehlt) return {ok:false,error:PLAN_FEHLT};
  for(let i=0;i<3;i++){
    data.meta.updated=new Date().toISOString();
    let r,j; try{ r=await fetch('save.php?action=save',{method:'POST',headers:{'Content-Type':'application/json','X-NP-Basis':basisRev()},body:JSON.stringify(data,null,2)}); j=await r.json().catch(()=>({})); }
    catch(e){ return {ok:false,netz:true,error:e.message||'Server nicht erreichbar'}; }
    if(r.ok&&j.ok){ data.meta.rev=j.rev; basisSetzen(); return {ok:true,zusammen:i>0}; }
    if(r.status===409&&j.konflikt){ if(!basis) return {ok:false,error:'Auf dem Server liegt inzwischen ein anderer Plan. Bitte die Seite neu laden.'};
      if(!await zusammenfuehren(still)) return {ok:false,abbruch:true,error:still?'Gleichzeitige Änderung – bitte selbst speichern':'Zusammenführen abgebrochen'}; continue; }
    return {ok:false,error:j.error||('HTTP '+r.status)};
  }
  return {ok:false,error:'Zu viele gleichzeitige Änderungen – bitte noch einmal speichern'};
}

/* ---------- Wer arbeitet gerade mit? Neuere Stände übernehmen, solange hier nichts ungespeichert ist ---------- */
const TAB=Math.random().toString(36).slice(2,12);
let andere=[];
async function anwesenheit(){
  if(!window.NP_KONTO||document.hidden&&!edit) return;
  let j; try{ const r=await fetch('konten.php?aktion=anwesend',{method:'POST',headers:{'Content-Type':'application/json','X-NP-Hintergrund':'1'},body:JSON.stringify({tab:TAB,edit})}); j=await r.json(); }catch{ return; }
  if(!j||!j.ok) return;
  andere=j.andere||[]; anwesendZeigen();
  /* Jemand hat gespeichert: hier nichts offen → still den neuen Stand holen */
  const fokus=document.activeElement&&/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName);
  if(j.rev&&basis&&j.rev!==basisRev()&&!dirty&&!fokus&&typeof drag!=='undefined'&&!drag){
    try{ const r=await fetch('daten.php?was=plan&ts='+Date.now(),{...BG}); if(!r.ok) return; data=await r.json(); normalize(); basisSetzen(); histReset(); renderAll(); }catch{}
  }
}
function anwesendZeigen(){
  const e=andere.filter(a=>a.edit), el=$('#sbAndere'); if(!el) return;
  const n=[...new Set(e.map(a=>a.ich?'du in einem anderen Fenster':a.name))];
  el.textContent=n.length?`✎ ${n.join(', ')} ${n.length===1&&!n[0].startsWith('du')?'bearbeitet':'bearbeiten'} gerade auch`:'';
  el.hidden=!n.length; document.body.classList.toggle('andere',!!n.length);
}
setInterval(anwesenheit,20000);
/* Abgemeldet worden (z. B. QR-Anmeldung am Handy beendet, Passwort geändert, „Alle Geräte abmelden“)?
   Alle 4 Sekunden kurz nachfragen – bei 401 leitet fetch() in 06-konto.js sofort zur Anmeldung. */
async function nochAngemeldet(){ if(document.hidden||!KONTO.id) return; try{ await fetch('konten.php?aktion=pruefen',{method:'POST',headers:{'Content-Type':'application/json','X-NP-Hintergrund':'1'},body:'{}'}); }catch{} }
setInterval(nochAngemeldet,4000);
document.addEventListener('visibilitychange',()=>{ if(!document.hidden) nochAngemeldet(); });
addEventListener('focus',nochAngemeldet);
document.addEventListener('visibilitychange',()=>{ if(!document.hidden) anwesenheit(); });
