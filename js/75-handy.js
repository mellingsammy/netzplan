/* ---------- Handy: Seitenleiste als Blatt von unten (wie bei Karten-Apps) ----------
 * zu   = nur die Kopfzeile schaut unten heraus (Übersicht)
 * halb = nach Antippen eines Geräts/einer Verbindung: untere Hälfte, der Plan bleibt oben sichtbar
 * voll = hochgezogen: ganzer Bildschirm unter der Kopfzeile
 * Ziehen am Griff oder an der Kopfzeile des Blatts, Antippen des Griffs wechselt zwischen den Stufen. */
const handyMQ=matchMedia('(max-width:860px)');
const istHandy=()=>handyMQ.matches;
let blatt='zu', blattSel=null;
const blattGriff=document.createElement('div'); blattGriff.id='sgriff'; blattGriff.setAttribute('role','button'); blattGriff.tabIndex=0;
blattGriff.setAttribute('aria-label','Bereich unten vergrößern oder verkleinern');
side.before(blattGriff);
const BLATT_ZU=64;
function blattHoehe(z){ const H=innerHeight, kopf=($('header')?.getBoundingClientRect().bottom)||56;
  return z==='voll'?H-kopf-6:z==='halb'?Math.round(H*0.5):BLATT_ZU; }
function blattSetzen(z,still){
  blatt=z; document.body.dataset.blatt=z;
  document.documentElement.style.setProperty('--blatt',blattHoehe(z)+'px');
  if(z!=='voll') side.scrollTop=0;
  if(!still&&z==='halb') requestAnimationFrame(blattAuswahlZeigen);
}
/* Ausgewähltes Gerät so verschieben, dass es über dem Blatt zu sehen ist */
function blattAuswahlZeigen(){
  if(!istHandy()||!sel||sel.t!=='dev'||(view!=='topo'&&view!=='plan')) return;
  const d=dev(sel.id), b=d&&box(d); if(!b) return;
  const r=svg.getBoundingClientRect(), c=cam[view], frei=r.height-blattHoehe('halb')+(innerHeight-r.bottom);
  const sx=c.x+b.x*c.k, sy=c.y+b.y*c.k;
  if(sx>30&&sx<r.width-30&&sy>30&&sy<frei-30) return;
  c.x+=r.width/2-sx; c.y+=frei/2-sy; renderCanvas();
}
/* nach jedem Neuaufbau der Seitenleiste die Stufe zur Auswahl passend setzen */
const renderSideBasis=renderSide;
renderSide=function(){
  renderSideBasis();
  const jetzt=sel?sel.t+':'+sel.id:null;
  if(jetzt!==blattSel){ const vorher=blattSel; blattSel=jetzt;
    if(istHandy()){ if(jetzt&&blatt==='zu') blattSetzen('halb'); else if(jetzt&&vorher) blattAuswahlZeigen(); else if(!jetzt&&blatt==='halb') blattSetzen('zu'); }
  }
};
/* Ziehen */
let blattZug=null;
function zugStart(e){
  if(!istHandy()||view==='settings'||view==='werkzeuge') return;
  const t=e.target;
  if(t!==blattGriff&&t.closest('input,select,textarea,[contenteditable]')) return;
  blattZug={y0:e.touches[0].clientY, h0:blattHoehe(blatt), t0:Date.now(), bewegt:false, griff:t===blattGriff};
}
function zugBewegen(e){
  if(!blattZug) return; const dy=e.touches[0].clientY-blattZug.y0;
  if(!blattZug.bewegt){ if(Math.abs(dy)<6) return;
    // ganz offen: im Inhalt wird normal gescrollt – nur ganz oben nach unten ziehen verkleinert das Blatt
    if(!blattZug.griff&&blatt==='voll'&&(dy<0||side.scrollTop>0)){ blattZug=null; return; } }
  blattZug.bewegt=true; e.preventDefault(); document.body.classList.add('blattzug');
  const h=Math.max(BLATT_ZU-20,Math.min(blattHoehe('voll'),blattZug.h0-dy));
  document.documentElement.style.setProperty('--blatt',h+'px');
}
function zugEnde(e){
  if(!blattZug) return; const z=blattZug; blattZug=null; document.body.classList.remove('blattzug');
  if(!z.bewegt){ if(e.target===blattGriff){ e.preventDefault(); blattTippen(); } return; }
  const dy=(e.changedTouches[0]?.clientY??z.y0)-z.y0, schnell=Math.abs(dy)/Math.max(1,Date.now()-z.t0)>0.5, h=z.h0-dy;
  const stufen=sel?['zu','halb','voll']:['zu','voll'];
  let ziel;
  if(schnell){ const i=stufen.indexOf(blatt); ziel=stufen[Math.max(0,Math.min(stufen.length-1,(i<0?0:i)+(dy<0?1:-1)))]; }
  else ziel=stufen.reduce((a,s)=>Math.abs(blattHoehe(s)-h)<Math.abs(blattHoehe(a)-h)?s:a,stufen[0]);
  if(ziel==='zu'&&sel){ select(null); blattSetzen('zu'); }   // ganz heruntergezogen = Auswahl schließen
  else blattSetzen(ziel);
}
function blattTippen(){ blattSetzen(blatt==='voll'?(sel?'halb':'zu'):'voll'); }
for(const el of [blattGriff,side]){
  el.addEventListener('touchstart',zugStart,{passive:true});
  el.addEventListener('touchmove',zugBewegen,{passive:false});
  el.addEventListener('touchend',zugEnde);
  el.addEventListener('touchcancel',()=>{ if(blattZug){ blattZug=null; document.body.classList.remove('blattzug'); blattSetzen(blatt,true); } });
}
blattGriff.addEventListener('click',e=>{ if(e.detail===0||!('ontouchstart' in window)) blattTippen(); });
blattGriff.addEventListener('keydown',e=>{ if(e.key==='Enter'||e.key===' '){ e.preventDefault(); blattTippen(); } });
/* zugeklappt: Antippen der Kopfzeile öffnet die Übersicht */
side.addEventListener('click',e=>{ if(istHandy()&&blatt==='zu'&&!e.target.closest('button,a,input,select')) blattSetzen('voll'); });
/* Legende am Handy hinter einem Knopf */
$('#zoom').addEventListener('click',e=>{ if(e.target.closest('button')?.dataset.z==='leg'){ const an=document.body.classList.toggle('legauf');
  e.target.closest('button').classList.toggle('on',an); } });
handyMQ.addEventListener('change',()=>blattSetzen(istHandy()&&sel?'halb':'zu',true));
addEventListener('resize',()=>blattSetzen(blatt,true));
blattSetzen('zu',true);

/* ---------- Mit zwei Fingern zoomen (Plan und Grundriss) ----------
 * Läuft vor der normalen Bedienung (capture): sobald ein zweiter Finger dazukommt, wird ein angefangenes
 * Verschieben abgebrochen und nur noch gezoomt – so verrutscht dabei kein Gerät. */
const finger=new Map(); let zwick=null, zwickEnde=0;
const fAbst=()=>{ const [a,b]=[...finger.values()]; return Math.hypot(a.x-b.x,a.y-b.y)||1; };
const fMitte=()=>{ const [a,b]=[...finger.values()], r=svg.getBoundingClientRect(); return {x:(a.x+b.x)/2-r.left,y:(a.y+b.y)/2-r.top}; };
svg.addEventListener('pointerdown',e=>{
  if(e.pointerType!=='touch') return;
  finger.set(e.pointerId,{x:e.clientX,y:e.clientY});
  if(finger.size===2){
    if(drag&&drag.t!=='pan'&&drag.moved){ setDirty(true); renderCanvas(); }   // schon Verschobenes bleibt verschoben
    drag=null; const c=cam[view], m=fMitte();
    zwick={d0:fAbst(), k0:c.k, wx:(m.x-c.x)/c.k, wy:(m.y-c.y)/c.k};
    e.stopImmediatePropagation(); e.preventDefault();
  } else if(finger.size>2) e.stopImmediatePropagation();
},true);
svg.addEventListener('pointermove',e=>{
  if(!finger.has(e.pointerId)) return;
  finger.set(e.pointerId,{x:e.clientX,y:e.clientY});
  if(!zwick||finger.size<2) return;
  e.stopImmediatePropagation(); e.preventDefault();
  const c=cam[view], m=fMitte(), k=Math.min(4,Math.max(0.1,zwick.k0*fAbst()/zwick.d0));
  c.k=k; c.x=m.x-zwick.wx*k; c.y=m.y-zwick.wy*k; renderCanvas();
},true);
function fingerWeg(e){
  if(!finger.delete(e.pointerId)) return;
  if(zwick){ e.stopImmediatePropagation(); if(finger.size<2){ zwick=null; zwickEnde=Date.now(); drag=null; } }
}
svg.addEventListener('pointerup',fingerWeg,true);
svg.addEventListener('pointercancel',fingerWeg,true);
/* Nach dem Zoomen kein versehentliches Antippen des Geräts unter dem zuletzt gehobenen Finger */
svg.addEventListener('click',e=>{ if(Date.now()-zwickEnde<350){ e.stopImmediatePropagation(); e.preventDefault(); } },true);
