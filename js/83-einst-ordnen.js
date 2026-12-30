/* Netzplan – Einstellungen: Reihenfolge der Switches und Netze per Ziehen, Eingaben auf den Seiten */
"use strict";
function swOrder(){const ids=[...page.querySelectorAll('[data-swid]')].map(e=>e.dataset.swid); return ids;}
function setSwOrder(ids){data.meta.switchOrder=ids; setDirty(true); renderPage();}
page.addEventListener('click',e=>{const b=e.target.closest('[data-swmove]'); if(!b) return;
  const ids=swOrder(), i=ids.indexOf(b.dataset.swmove), j=i+(+b.dataset.dir); if(j<0||j>=ids.length) return;
  [ids[i],ids[j]]=[ids[j],ids[i]]; setSwOrder(ids);});
let swDrag=null;
page.addEventListener('dragstart',e=>{const b=e.target.closest('[data-swid]'); if(!b||e.target.closest('select')) return; swDrag=b.dataset.swid; b.classList.add('dragging'); e.dataTransfer.effectAllowed='move'; try{e.dataTransfer.setData('text/plain',swDrag);}catch{}});
page.addEventListener('dragover',e=>{const b=e.target.closest('[data-swid]'); if(!swDrag||!b) return; e.preventDefault();
  page.querySelectorAll('.dropabove,.dropbelow').forEach(x=>x.classList.remove('dropabove','dropbelow'));
  if(b.dataset.swid===swDrag) return; const r=b.getBoundingClientRect(); b.classList.add(e.clientY<r.top+r.height/2?'dropabove':'dropbelow');});
page.addEventListener('drop',e=>{const b=e.target.closest('[data-swid]'); if(!swDrag||!b) return; e.preventDefault();
  const ids=swOrder().filter(x=>x!==swDrag), r=b.getBoundingClientRect(); let i=ids.indexOf(b.dataset.swid); if(i<0){swDrag=null;renderPage();return;}
  if(e.clientY>=r.top+r.height/2) i++; ids.splice(i,0,swDrag); swDrag=null; setSwOrder(ids);});
/* Netze in der Liste per Ziehen sortieren */
let netDrag=null;
page.addEventListener('dragstart',e=>{const g=e.target.closest('[data-netgrip]'); if(!g) return; netDrag=g.dataset.netgrip; g.closest('tr').classList.add('dragging'); e.dataTransfer.effectAllowed='move'; try{e.dataTransfer.setData('text/plain',netDrag); e.dataTransfer.setDragImage(g.closest('tr'),20,16);}catch{}});
page.addEventListener('dragover',e=>{const r=e.target.closest('tr[data-netid]'); if(!netDrag||!r) return; e.preventDefault();
  page.querySelectorAll('.dropabove,.dropbelow').forEach(x=>x.classList.remove('dropabove','dropbelow'));
  if(r.dataset.netid===netDrag) return; const b=r.getBoundingClientRect(); r.classList.add(e.clientY<b.top+b.height/2?'dropabove':'dropbelow');});
page.addEventListener('drop',e=>{const r=e.target.closest('tr[data-netid]'); if(!netDrag||!r) return; e.preventDefault();
  const n=netById(netDrag), rest=data.nets.filter(x=>x!==n), b=r.getBoundingClientRect(); let i=rest.findIndex(x=>x.id===r.dataset.netid); netDrag=null;
  if(!n||i<0){renderPage(); return;} if(e.clientY>=b.top+b.height/2) i++; rest.splice(i,0,n);
  if(rest.some((x,k)=>x!==data.nets[k])){ data.nets=rest; syncMeta(); logEntry(`Netze umsortiert (${n.name})`); setDirty(true); renderSide(); }
  renderPage();});
page.addEventListener('dragend',()=>{netDrag=null; page.querySelectorAll('tr.dragging,tr.dropabove,tr.dropbelow').forEach(x=>x.classList.remove('dragging','dropabove','dropbelow'));});
page.addEventListener('dragend',()=>{swDrag=null; page.querySelectorAll('.dragging,.dropabove,.dropbelow').forEach(x=>x.classList.remove('dragging','dropabove','dropbelow'));});
page.addEventListener('change',e=>{
  if(e.target.id==='freeCb'){showFree=e.target.checked;renderPage();return;}
  if(e.target.dataset.srcon){const q=(data.meta.sources||[]).find(x=>x.id===e.target.dataset.srcon); if(!q) return; if(e.target.checked) delete q.enabled; else q.enabled=false;
    logEntry(`Datenquelle ${q.name}: ${e.target.checked?'aktiv':'abgeschaltet'}`); commitSettings(`„${q.name}“ ${e.target.checked?'aktiviert':'abgeschaltet'}`); renderPage(); return;}
  const nf=e.target.dataset.netf; if(nf){const [id,f]=nf.split(':'), n=netById(id); if(!n) return;
    let v=e.target.type==='checkbox'?e.target.checked:e.target.value.trim();
    if(f==='vlan'&&v!==''&&!(/^\d+$/.test(v)&&+v>=1&&+v<=4094)){toast('VLAN-ID muss zwischen 1 und 4094 liegen',true); e.target.value=n.vlan||''; return;}
    if(f==='subnet'&&v&&!cidr(v)){toast('Subnetz bitte so eintragen: 192.168.20.0/24',true);}
    if(f==='subnet'&&cidr(v)){const c=cidr(v); v=numIp(c.base)+'/'+c.bits;}
    if(f==='dhcp'&&v&&!netDhcp({subnet:n.subnet,dhcp:v})){toast('DHCP bitte als „100-199“ oder „192.168.20.100-192.168.20.199“',true); e.target.value=n.dhcp||''; return;}
    if(n[f]===v) return; const old=n[f]; n[f]=v; if(f==='name'&&!v) n.name='Netz';
    syncMeta(); logEntry(`Netz ${n.name}: ${({name:'Name',vlan:'VLAN',subnet:'Subnetz',gw:'Gateway',dhcp:'DHCP',color:'Farbe',site:'Standort',scan:'Scannen',notes:'Notiz'})[f]||f} ${f==='scan'?(v?'an':'aus'):`${old||'—'} → ${v||'—'}`}`);
    setDirty(true); renderPage(); renderSide(); return;}
  if(e.target.matches('[data-attach]')&&e.target.value){attachHost(e.target.dataset.attach,e.target.value);return;}
  if(e.target.dataset.swvlan){const sw=dev(e.target.dataset.swvlan); if(e.target.checked) sw.vlanok=true; else delete sw.vlanok;
    logEntry(`${sw.name}: VLAN-fähig ${e.target.checked?'an':'aus'}`); setDirty(true); renderPage(); return;}
  if(e.target.dataset.pvu){const [id,port]=e.target.dataset.pvu.split(':'), sw=dev(id); sw.portvlan??={}; const pc=sw.portvlan[port]??={u:'1',t:[]};
    pc.u=e.target.value; pc.t=(pc.t||[]).filter(v=>v!==pc.u); if(pc.u==='1'&&!pc.t.length) delete sw.portvlan[port];
    logEntry(`${sw.name} Port ${port}: untagged VLAN ${pc.u}`); setDirty(true); renderPage(); return;}
  if(e.target.dataset.pvt){const [id,port,v]=e.target.dataset.pvt.split(':'), sw=dev(id); sw.portvlan??={}; const pc=sw.portvlan[port]??={u:'1',t:[]};
    pc.t=(pc.t||[]).filter(x=>x!==v); if(e.target.checked) pc.t.push(v); pc.t.sort((a,b)=>+a-+b); if(effU(pc)==='1'&&!pc.t.length) delete sw.portvlan[port];
    logEntry(`${sw.name} Port ${port}: VLAN ${v} getaggt ${e.target.checked?'an':'aus'}`); setDirty(true); renderPage(); return;}
  const ps=e.target.closest('.portsel'); if(!ps) return;
  const sw=dev(ps.dataset.sw), port=ps.dataset.port, v=ps.value;
  const side=l=>l.from===sw.id?'portA':'portB';
  /* Port erst überall freigeben, dann neu belegen */
  for(const l of data.links) if((l.from===sw.id||l.to===sw.id)&&(l.kind==='lan'||l.kind==='fiber')&&String(l[side(l)]||'').trim()===port) l[side(l)]='';
  if(v.startsWith('l:')){const l=link(v.slice(2)); l[side(l)]=port; logEntry(`${sw.name} Port ${port}: ${dev(l.from===sw.id?l.to:l.from).name}`);}
  else if(v.startsWith('d:')){const d=dev(v.slice(2)); data.links.push({id:uid('l'),from:sw.id,to:d.id,kind:'lan',portA:port,portB:'',cable:'',notes:'',checked:true}); logEntry(`${sw.name} Port ${port}: ${d.name} neu angeschlossen`);}
  else logEntry(`${sw.name} Port ${port}: frei`);
  setDirty(true); renderPage(); renderCanvas();
});

/* Links „Einstellungen“ aus der Seitenleiste (z. B. Backup-Warnung) */
side.addEventListener('click',e=>{ const s=e.target.closest('[data-setsec]'); if(!s) return; e.preventDefault(); setSec=s.dataset.setsec; setListe=false; view='settings'; renderAll(); });

