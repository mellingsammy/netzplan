/* Netzplan – eigener Farbwähler (auch im Einrichtungsassistenten): Vorschläge, Farbfläche, Farbton, HEX / RGB / HSL */
"use strict";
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
  el.innerHTML=`<div class="cp-sw">${(window.CP_FARBEN||NETCOLORS).map(c=>`<button class="cp-s" data-cps="${c}" style="--c:${c}" title="${c}" aria-label="${c}"></button>`).join('')}</div>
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
