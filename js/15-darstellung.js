/* Netzplan – Darstellung: Hell/Dunkel (pro Gerät), Hauptfarbe und Logo (im Plan gespeichert) */
"use strict";
const ACCENT_DEF='#2f6fd6';
function themeGet(){ try{const t=localStorage.getItem('netzplan-theme'); return t==='light'||t==='dark'?t:'auto';}catch{return 'auto';} }
function themeSet(t){ try{ if(t==='auto') localStorage.removeItem('netzplan-theme'); else localStorage.setItem('netzplan-theme',t);}catch{}
  if(t==='auto') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme=t; }
function logoCfg(){ const L=data.meta.logo; return L&&L.src?{kopf:L.kopf!==false,tab:L.tab!==false,druck:L.druck!==false,src:L.src}:null; }
/* Schriftfarbe auf der Hauptfarbe: weiß oder fast schwarz, je nachdem was besser lesbar ist */
function onColor(hex){ const c=hex2rgb(hex); if(!c) return '#fff';
  const L=c.map(v=>{v/=255; return v<=.03928?v/12.92:((v+.055)/1.055)**2.4;}); const lum=.2126*L[0]+.7152*L[1]+.0722*L[2];
  return lum>.42?'#141414':'#fff'; }
let lookKey='';
function applyLook(){
  const a=hex2rgb(data.meta.accent||'')?data.meta.accent:ACCENT_DEF, L=logoCfg(), key=a+'|'+JSON.stringify(L);
  if(key===lookKey) return; lookKey=key;
  const R=document.documentElement.style;
  if(a===ACCENT_DEF){R.removeProperty('--accent'); R.removeProperty('--onaccent');} else {R.setProperty('--accent',a); R.setProperty('--onaccent',onColor(a));}
  document.documentElement.classList.toggle('ownaccent',a!==ACCENT_DEF);
  const img=$('#logo'), h1=img&&img.parentElement;
  if(img){ const on=!!(L&&L.kopf); img.hidden=!on; if(on&&img.getAttribute('src')!==safeUrl(L.src)) img.src=safeUrl(L.src); h1.classList.toggle('haslogo',on); }
  document.querySelectorAll('link[rel=icon]').forEach(l=>{ if(!l.dataset.orig) l.dataset.orig=l.getAttribute('href')+'|'+(l.getAttribute('type')||'');
    const [h,t]=l.dataset.orig.split('|');
    if(L&&L.tab){ l.href=safeUrl(L.src); l.removeAttribute('type'); } else { l.href=h; if(t) l.type=t; } });
}
/* Logo hochladen: auf höchstens 256 px verkleinern, als PNG (Transparenz bleibt) */
async function logoUpload(file){
  if(!file) return;
  if(!/^image\/(png|jpeg|webp|gif)$/.test(file.type)){toast('Bitte ein Bild als PNG, JPG, WebP oder GIF wählen',true); return;}
  const url=URL.createObjectURL(file);
  try{
    const img=await new Promise((res,rej)=>{const i=new Image(); i.onload=()=>res(i); i.onerror=rej; i.src=url;});
    const k=Math.min(1,256/Math.max(img.naturalWidth,img.naturalHeight)), W=Math.max(1,Math.round(img.naturalWidth*k)), H=Math.max(1,Math.round(img.naturalHeight*k));
    const c=document.createElement('canvas'); c.width=W; c.height=H; c.getContext('2d').drawImage(img,0,0,W,H);
    const blob=await new Promise(r=>c.toBlob(r,'image/png'));
    const fd=new FormData(); fd.append('file',blob,'logo.png');
    let src; try{const r=await fetch('save.php?action=upload',{method:'POST',body:fd}); const j=await r.json(); if(!r.ok||!j.ok) throw 0; src=j.path;}
    catch{src=await blobToDataURL(blob);}
    const old=data.meta.logo||{}; data.meta.logo={src,kopf:old.kopf!==false,tab:old.tab!==false,druck:old.druck!==false};
    logEntry(old.src?'Logo ersetzt':'Logo hinzugefügt'); applyLook(); await commitSettings('Logo gespeichert'); renderPage();
  }catch{toast('Das Bild ließ sich nicht lesen',true);}
  finally{URL.revokeObjectURL(url);}
}
function lookHTML(){
  const t=themeGet(), a=hex2rgb(data.meta.accent||'')?data.meta.accent:ACCENT_DEF, L=logoCfg(), darf=can('einstellungen');
  const seg=(v,n)=>`<button data-theme-set="${v}" class="${t===v?'on':''}" aria-pressed="${t===v}">${n}</button>`;
  return (darf?sKarte([
      sZeile('Hauptfarbe','Knöpfe, Markierungen, Bearbeiten-Modus',`<span class="lookrow"><button class="cswatch" data-accent style="--c:${esc(a)}" title="Farbe ändern" aria-label="Hauptfarbe ändern"></button><span class="mono sub">${esc(a)}</span></span>`,
        `${a!==ACCENT_DEF?'<button class="link" data-accent-reset>Standard</button> ':''}<button class="link" data-accent>Ändern</button>`),
      sZeile('Logo',L?'':'PNG mit durchsichtigem Hintergrund sieht am besten aus',L?`<img class="logoprev" src="${esc(safeUrl(L.src))}" alt="Logo">`:'<span class="sub">kein Logo</span>',
        `${L?'<button class="link danger" data-logo-del>Entfernen</button> ':''}<button class="link" data-logo-pick>${L?'Anderes Bild …':'Hochladen …'}</button><input type="file" accept="image/png,image/jpeg,image/webp,image/gif" data-logo-file hidden>`),
      L?sZeile('Logo zeigen','',`<span class="lookchk">${[['kopf','Kopfzeile'],['tab','Browser-Tab'],['druck','Drucken']].map(([k,n])=>`<label class="check"><input type="checkbox" data-logo-at="${k}"${L[k]?' checked':''}> ${n}</label>`).join('')}</span>`,''):''],'Für alle'):'')+
    sKarte([sZeile('Hell oder dunkel','„Automatisch“ folgt Windows bzw. dem Handy',`<div class="seg">${seg('auto','Automatisch')}${seg('light','Hell')}${seg('dark','Dunkel')}</div>`,'')],'Nur auf diesem Gerät');
}
page.addEventListener('click',async e=>{
  const ts=e.target.closest('[data-theme-set]'); if(ts){ themeSet(ts.dataset.themeSet); renderPage(); return; }
  const ac=e.target.closest('[data-accent]'); if(ac){ e.preventDefault(); if(CP&&CP.anchor===ac){closeColorPop(true); return;}
    const cur=hex2rgb(data.meta.accent||'')?data.meta.accent:ACCENT_DEF;
    openColorPop(ac,cur,c=>{logEntry(`Hauptfarbe: ${cur} → ${c}`); data.meta.accent=c; applyLook(); commitSettings('Hauptfarbe geändert'); renderPage();},
      c=>{ac.style.setProperty('--c',c); document.documentElement.style.setProperty('--accent',c); document.documentElement.style.setProperty('--onaccent',onColor(c)); document.documentElement.classList.toggle('ownaccent',c!==ACCENT_DEF); if(c===cur){lookKey=''; applyLook();}});
    CP.anchor=ac; return; }
  if(e.target.closest('[data-accent-reset]')){ logEntry('Hauptfarbe: zurück auf Standard'); delete data.meta.accent; applyLook(); await commitSettings('Hauptfarbe zurückgesetzt'); renderPage(); return; }
  if(e.target.closest('[data-logo-pick]')){ page.querySelector('[data-logo-file]').click(); return; }
  if(e.target.closest('[data-logo-del]')){ if(!await uiConfirm('Logo entfernen?')) return; delete data.meta.logo; logEntry('Logo entfernt'); applyLook(); await commitSettings('Logo entfernt'); renderPage(); return; }
});
page.addEventListener('change',e=>{
  if('logoFile' in e.target.dataset){ logoUpload(e.target.files[0]); e.target.value=''; return; }
  const k=e.target.dataset.logoAt; if(k&&data.meta.logo){ data.meta.logo[k]=e.target.checked;
    logEntry(`Logo ${({kopf:'in der Kopfzeile',tab:'im Browser-Tab',druck:'beim Drucken'})[k]}: ${e.target.checked?'an':'aus'}`); applyLook(); commitSettings('Logo-Einstellung geändert'); }
});
