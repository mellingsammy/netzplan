/* Netzplan – eigene Fenster für Rückfragen und Eingaben (statt der grauen Browser-Abfragen) */
"use strict";
/* uiDialog({title, text, html, fields:[{k,l,value,ph,mono,hint}], checks:[{k,l,checked,disabled,hint}], ok, cancel, danger, wide})
   → Promise: Werte-Objekt bzw. true, oder null bei Abbruch. html = fertiges (bereits maskiertes) HTML; cancel:false = nur ein Knopf */
function uiDialog(o){
  return new Promise(resolve=>{
    const dlg=document.createElement('dialog'); dlg.className='dlg uidlg'+(o.wide?' wide':'');
    const fields=o.fields||[];
    dlg.innerHTML=`<form class="dlgf" novalidate>
      <div class="dlghead"><h3>${esc(o.title||'Bitte bestätigen')}</h3><button type="button" class="xbtn" data-x aria-label="Schließen">×</button></div>
      ${o.text?`<p class="dlgtext">${esc(o.text).replace(/\n/g,'<br>')}</p>`:''}
      ${o.html?`<div class="dlgtext dlghtml">${o.html}</div>`:''}
      ${(o.checks||[]).map(c=>`<label class="check dlgchk"><input type="checkbox" name="${esc(c.k)}"${c.checked?' checked':''}${c.disabled?' disabled':''}> <span>${esc(c.l)}${c.hint?`<span class="sub"> – ${esc(c.hint)}</span>`:''}</span></label>`).join('')}
      <div class="ferr" data-err="_checks"></div>
      ${fields.map((f,i)=>`<div class="field"><label for="ud-${i}">${esc(f.l||'')}</label>${f.type==='textarea'?`<textarea id="ud-${i}" name="${esc(f.k)}" rows="${f.rows||4}" placeholder="${esc(f.ph||'')}" spellcheck="true">${esc(f.value??'')}</textarea>`:`${f.type==='password'?'<div class="pwbox">':''}<input id="ud-${i}" type="${f.type==='password'?'password':'text'}"${f.type==='password'?' autocomplete="new-password"':''} name="${esc(f.k)}" value="${esc(f.value??'')}" placeholder="${esc(f.ph||'')}" class="${f.mono?'mono':''}" autocomplete="off" spellcheck="false">${f.type==='password'?`<button type="button" class="pweye" data-udeye="${esc(f.k)}" aria-label="Passwort anzeigen" title="Passwort anzeigen">👁</button></div>`:''}`}${f.regeln?'<ul class="pwregeln" data-regeln="'+esc(f.k)+'"></ul>':''}${f.hint?`<div class="fhint">${esc(f.hint)}</div>`:''}<div class="ferr" data-err="${esc(f.k)}"></div></div>`).join('')}
      ${o.htmlNach?`<div class="dlgtext dlghtml">${o.htmlNach}</div>`:''}
      <div class="dlgfoot"><span class="spacer"></span>${o.cancel===false?'':`<button type="button" data-x>${esc(o.cancel||'Abbrechen')}</button>`}<button type="submit" class="${o.danger?'danger-btn':'primary'}">${esc(o.ok||'OK')}</button></div></form>`;
    document.body.appendChild(dlg);
    const f=dlg.querySelector('form'); let done=false;
    const fin=v=>{ if(done) return; done=true; dlg.close(); dlg.remove(); resolve(v); };
    /* Passwort-Regeln beim Tippen (Feld mit regeln:{name:'…'} oder regeln:{feld:'name'}) */
    for(const fd of fields) if(fd.regeln){ const ul=f.querySelector(`[data-regeln="${fd.k}"]`), inp=f.elements[fd.k], nf=fd.regeln.feld&&f.elements[fd.regeln.feld];
      const zeig=()=>{ ul.innerHTML=pwRegeln(inp.value,nf?nf.value:(fd.regeln.name||'')).map(r=>`<li class="${r.ok?'ok':''}${r.breit?' breit':''}">${esc(r.t)}</li>`).join(''); };
      inp.addEventListener('input',zeig); if(nf) nf.addEventListener('input',zeig); zeig(); }
    f.addEventListener('click',e=>{ if(e.target.closest('[data-x]')) return fin(null);
      const eye=e.target.closest('[data-udeye]'); if(eye){ const i=f.elements[eye.dataset.udeye], zeig=i.type==='password'; i.type=zeig?'text':'password'; eye.classList.toggle('an',zeig); eye.title=eye.ariaLabel=zeig?'Passwort verbergen':'Passwort anzeigen'; i.focus(); return; } const b=o.onclick&&e.target.closest('[data-kx]'); if(b){ e.preventDefault(); o.onclick(b,()=>fin(null)); } });
    dlg.addEventListener('cancel',e=>{ e.preventDefault(); fin(null); });
    f.addEventListener('submit',e=>{ e.preventDefault();
      if(!fields.length&&!(o.checks||[]).length&&!f.querySelector('select[name],textarea[name],input[name]:not([type=hidden])')) return fin(true);
      const v={}; for(const fd of fields) v[fd.k]=fd.type==='password'?f.elements[fd.k].value:f.elements[fd.k].value.trim(); for(const c of o.checks||[]) v[c.k]=f.elements[c.k].checked;
      for(const el of f.querySelectorAll('[name]')) if(!(el.name in v)&&el.matches('select,input:not([type=checkbox]):not([type=radio]),textarea')) v[el.name]=el.value;   // Felder aus html (z. B. Auswahl)
      if(o.check){ const err=o.check(v); if(err){ const [k,m]=Object.entries(err)[0]; const el=f.querySelector(`[data-err="${k}"]`); if(el) el.textContent=m; f.elements[k]?.focus(); return; } }
      fin(v); });
    dlg.showModal();
    setTimeout(()=>{ const i=f.querySelector('input'); if(i){i.focus(); i.select();} else f.querySelector('button[type=submit]').focus(); },20);
  });
}
function confirmArt(t){ for(const [re,ok,ti,dg] of [[/lösch/i,'Löschen','Löschen?',1],[/entfern/i,'Entfernen','Entfernen?',1],[/verwerf/i,'Verwerfen','Änderungen verwerfen?',1],[/ersetz/i,'Ersetzen','Daten ersetzen?',1],[/anordn/i,'Neu anordnen','Neu anordnen?',0]]) if(re.test(t)) return {ok,title:ti,danger:!!dg}; return {ok:'OK',title:'Bitte bestätigen',danger:false}; }
const uiConfirm=(text,o={})=>{ const a=confirmArt(text); return uiDialog({title:o.title||a.title,text,ok:o.ok||a.ok,danger:o.danger??a.danger}).then(v=>!!v); };
const uiPrompt=(text,value='',o={})=>uiDialog({title:o.title||text,text:o.title?text:'',fields:[{k:'v',l:o.label||'',value,ph:o.ph||'',mono:o.mono,hint:o.hint}],ok:o.ok||'OK',check:o.check}).then(v=>v?v.v:null);
