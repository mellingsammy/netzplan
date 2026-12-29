/* Netzplan – schöne Auswahllisten: statt der grauen Liste des Browsers öffnet jede Auswahl (<select>) eine eigene,
   zum Netzplan passende Liste. Das <select> bleibt erhalten – Wert und „change“-Ereignis funktionieren wie bisher.
   Gilt für Maus, Touchpad und Finger gleichermaßen (auch Geräte mit Touchscreen wie das Surface). */
"use strict";
(function(){
  let pop=null, sel=null, akt=-1, suche='', sucheZeit=0;
  const geht=s=>s&&s.tagName==='SELECT'&&!s.multiple&&!(s.size>1)&&!s.disabled;
  const optEls=()=>pop?[...pop.querySelectorAll('.selopt:not(.dis)')]:[];

  function zu(fokus){
    if(pop){ try{ pop.hidePopover&&pop.hidePopover(); }catch{} pop.remove(); pop=null; }
    if(sel){ sel.classList.remove('selauf'); if(fokus) sel.focus({preventScroll:true}); sel=null; }
  }
  function markieren(i,scroll){
    const L=optEls(); if(!L.length) return;
    akt=Math.max(0,Math.min(L.length-1,i));
    L.forEach((o,j)=>o.classList.toggle('akt',j===akt));
    if(scroll) L[akt].scrollIntoView({block:'nearest'});
  }
  function waehlen(i){
    const s=sel; if(!s) return;
    if(s.selectedIndex!==i){ s.selectedIndex=i; s.dispatchEvent(new Event('input',{bubbles:true})); s.dispatchEvent(new Event('change',{bubbles:true})); }
    zu(true);
  }
  function oeffnen(s){
    zu(false); sel=s; s.classList.add('selauf');
    const opt=o=>o.hidden?'':`<div class="selopt${o.selected?' on':''}${o.disabled?' dis':''}${o.value===''?' leer':''}" data-i="${o.index}" role="option" aria-selected="${o.selected}" title="${esc(o.text)}">${esc(o.text)}</div>`;
    let h='';
    for(const c of s.children){
      if(c.tagName==='OPTGROUP'){ h+=`<div class="selgrp">${esc(c.label)}</div>`; for(const o of c.children) h+=opt(o); }
      else if(c.tagName==='OPTION') h+=opt(c);
    }
    pop=document.createElement('div'); pop.className='selpop'; pop.setAttribute('role','listbox'); pop.innerHTML=h||'<div class="selopt dis leer">(leer)</div>';
    // Über allem anzeigen – auch über geöffneten Fenstern (Top-Layer per Popover)
    const inDlg=s.closest('dialog[open]');
    // im offenen Fenster einhängen: alles außerhalb eines modalen Fensters ist für den Browser gesperrt (inert) –
    // die Liste wäre zu sehen, ließe sich aber nicht antippen
    (inDlg||document.body).appendChild(pop);
    if(pop.showPopover){ pop.popover='manual'; pop.showPopover(); }
    const r=s.getBoundingClientRect(), vw=innerWidth, vh=innerHeight;
    pop.style.minWidth=Math.max(r.width,140)+'px';
    const ph=Math.min(pop.scrollHeight+2,340), unten=vh-r.bottom-8, oben=r.top-8;
    const nachOben=unten<Math.min(ph,200)&&oben>unten;
    pop.style.maxHeight=Math.max(120,Math.min(340,nachOben?oben:unten))+'px';
    const pw=pop.offsetWidth;
    pop.style.left=Math.max(6,Math.min(r.left,vw-pw-6))+'px';
    if(nachOben){ pop.style.top='auto'; pop.style.bottom=(vh-r.top+4)+'px'; } else pop.style.top=(r.bottom+4)+'px';
    const L=optEls(); markieren(Math.max(0,L.findIndex(o=>o.classList.contains('on'))),true);
  }

  document.addEventListener('mousedown',e=>{
    if(pop&&pop.contains(e.target)){ e.preventDefault(); return; }
    const s=e.target.closest&&e.target.closest('select');
    if(e.button===0&&geht(s)){ e.preventDefault(); const war=sel===s; zu(false); s.focus({preventScroll:true}); if(!war) oeffnen(s); return; }
    if(pop) zu(false);
  },true);
  // Finger auf einem Gerät mit Touchscreen (z. B. Surface): Systemliste verhindern, eigene beim Loslassen öffnen
  let tippSel=null;
  document.addEventListener('touchstart',e=>{ const s=e.target.closest&&e.target.closest('select'); if(geht(s)){ e.preventDefault(); tippSel=s; } else if(pop&&!pop.contains(e.target)) zu(false); },{capture:true,passive:false});
  document.addEventListener('touchend',e=>{ if(!tippSel) return; const s=tippSel; tippSel=null; e.preventDefault(); const war=sel===s; zu(false); s.focus({preventScroll:true}); if(!war) oeffnen(s); },{capture:true,passive:false});
  document.addEventListener('click',e=>{
    if(!pop||!pop.contains(e.target)) return;
    const o=e.target.closest('.selopt'); if(o&&!o.classList.contains('dis')) waehlen(+o.dataset.i);
  },true);
  document.addEventListener('mousemove',e=>{
    if(!pop||!pop.contains(e.target)) return;
    const o=e.target.closest('.selopt:not(.dis)'); if(o) markieren(optEls().indexOf(o),false);
  });
  document.addEventListener('keydown',e=>{
    if(pop){
      const L=optEls();
      if(e.key==='Escape'||e.key==='Tab'){ if(e.key==='Escape'){ e.preventDefault(); e.stopPropagation(); } zu(e.key==='Escape'); return; }
      if(e.key==='ArrowDown'){ e.preventDefault(); markieren(akt+1,true); return; }
      if(e.key==='ArrowUp'){ e.preventDefault(); markieren(akt-1,true); return; }
      if(e.key==='Home'||e.key==='PageUp'){ e.preventDefault(); markieren(0,true); return; }
      if(e.key==='End'||e.key==='PageDown'){ e.preventDefault(); markieren(L.length-1,true); return; }
      if(e.key==='Enter'||e.key===' '){ e.preventDefault(); if(L[akt]) waehlen(+L[akt].dataset.i); return; }
      if(e.key.length===1&&!e.ctrlKey&&!e.metaKey){   // Tippen springt zum passenden Eintrag
        const t=Date.now(); suche=(t-sucheZeit>800?'':suche)+e.key.toLowerCase(); sucheZeit=t;
        const i=L.findIndex(o=>o.textContent.trim().toLowerCase().startsWith(suche)); if(i>=0) markieren(i,true);
        e.preventDefault(); return; }
      return;
    }
    const s=e.target;
    if(geht(s)&&(e.key===' '||e.key==='Enter'||e.key==='F4'||(e.altKey&&(e.key==='ArrowDown'||e.key==='ArrowUp')))){ e.preventDefault(); oeffnen(s); }
  },true);
  addEventListener('resize',()=>zu(false));
  document.addEventListener('scroll',e=>{ if(pop&&!pop.contains(e.target)) zu(false); },true);
  // Wird das <select> neu gezeichnet oder entfernt, die Liste schließen
  setInterval(()=>{ if(sel&&!sel.isConnected) zu(false); },400);
})();
