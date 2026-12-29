/* Netzplan – Netze und VLANs */
"use strict";
/* ---------- Netze / VLANs ---------- */
const NETCOLORS=['#3b82f6','#22c55e','#f59e0b','#ec4899','#a855f7','#14b8a6','#ef4444','#84cc16','#eab308','#06b6d4'];
const numIp=v=>[Math.floor(v/16777216)%256,Math.floor(v/65536)%256,Math.floor(v/256)%256,v%256].join('.');
function cidr(s){const m=/^\s*(\d+\.\d+\.\d+\.\d+)\s*(?:\/\s*(\d+))?\s*$/.exec(s||''); if(!m) return null;
  const b=m[2]===undefined?24:+m[2], v=ipNum(m[1]); if(b<8||b>30||!isFinite(v)) return null;
  const size=2**(32-b), base=Math.floor(v/size)*size; return {base,bits:b,size,first:base+1,last:base+size-2};}
const inNet=(ip,n)=>{const c=n&&cidr(n.subnet), v=ipNum(ip); return !!c&&isFinite(v)&&v>=c.base&&v<c.base+c.size;};
function netOfIp(ip){let best=null,bb=-1; for(const n of data.nets||[]){const c=cidr(n.subnet); if(c&&c.bits>bb&&inNet(ip,n)){best=n;bb=c.bits;}} return best;}
const netById=id=>(data.nets||[]).find(n=>n.id===id)||null;
/* Zu welchem Netz gehört ein Anschluss? Von Hand gesetzt (d.ifnet bzw. i.net) oder automatisch über die IP */
function ifNet(d,i){const f=i.id==='main'?d.ifnet:i.net; return netById(f)||(i.ip?netOfIp(i.ip):null);}
const netsOfDev=d=>[...new Set(ifacesOf(d).map(i=>ifNet(d,i)).filter(Boolean))];
const netLabel=n=>n.name+(n.vlan!==''&&n.vlan!=null?` · VLAN ${n.vlan}`:'');
function netDhcp(n){const c=cidr(n&&n.subnet), s=String(n&&n.dhcp||'').trim(); if(!c||!s) return null;
  let m=/^(\d+)\s*-\s*(\d+)$/.exec(s); if(m){const p=c.base-c.base%256; let a=p+Math.min(255,+m[1]), b=p+Math.min(255,+m[2]); return a<=b?[a,b]:[b,a];}
  m=/^(\d+\.\d+\.\d+\.\d+)\s*-\s*(\d+\.\d+\.\d+\.\d+)$/.exec(s); if(m){const a=ipNum(m[1]), b=ipNum(m[2]); return a<=b?[a,b]:[b,a];}
  return null;}
/* Das erste Netz bleibt in meta.subnet/meta.dhcp gespiegelt (Scan-Skript, Druckansicht, ältere Versionen) */
function syncMeta(){const n=data.nets&&data.nets[0]; if(n){data.meta.subnet=n.subnet; data.meta.dhcp=n.dhcp||'';}}
let ipNet=null; /* in der IP-Liste gewähltes Netz (id) oder 'none' */
const vlanOf=n=>n&&n.vlan!==''&&n.vlan!=null?String(n.vlan):null;
const vlanNets=()=>(data.nets||[]).filter(n=>vlanOf(n)).sort((a,b)=>+a.vlan-+b.vlan);
const netOfVlan=v=>(data.nets||[]).find(n=>vlanOf(n)===String(v))||null;
const vlanColor=v=>(netOfVlan(v)||{}).color||'#6b7280';
const portCfg=(sw,port)=>sw&&sw.vlanok&&sw.portvlan&&sw.portvlan[String(port)]||null;
const effU=pc=>String(pc&&pc.u||'1');
/* Widersprüche zwischen Netzen, VLANs an Switch-Ports, VM-Tags und Bridges */
function vlanIssues(){ return memo('vlan',_vlanIssues); }
function _vlanIssues(){
  const out=[], add=(id,msg)=>out.push({id,msg});
  for(const n of data.nets||[]) if(n.gw&&cidr(n.subnet)&&!inNet(n.gw,n)) add(null,`Netz ${n.name}: Gateway ${n.gw} liegt nicht in ${n.subnet}`);
  for(const d of data.devices) for(const i of ifacesOf(d)){ const n=netById(i.id==='main'?d.ifnet:i.net);
    if(n&&i.ip&&cidr(n.subnet)&&!inNet(i.ip,n)) add(d.id,`${d.name}${i.name?' ('+i.name+')':''}: IP ${i.ip} passt nicht zum Netz ${n.name} (${n.subnet})`); }
  for(const g of data.devices){ if(!g.host||!dev(g.host)) continue; const H=dev(g.host), n=ifNet(g,ifacesOf(g)[0]), v=vlanOf(n);
    if(g.vtag&&v&&String(g.vtag)!==v) add(g.id,`${g.name}: VLAN-Tag ${g.vtag}, die IP gehört aber zu ${n.name} (VLAN ${v})`);
    if(g.vtag){ const ps=(g.hports||[]).map(id=>hostPorts(H).find(p=>p.id===id)).filter(Boolean);
      if(ps.length&&!ps.some(p=>p.vaware)) add(g.id,`${g.name}: hat VLAN-Tag ${g.vtag}, aber ${ps.map(p=>p.bridge||p.name).join(' / ')} auf ${H.name} ist nicht VLAN-aware`); } }
  for(const l of data.links){ if(l.kind!=='lan'&&l.kind!=='fiber') continue;
    for(const [sw,o,pk,opk] of [[dev(l.from),dev(l.to),'portA','portB'],[dev(l.to),dev(l.from),'portB','portA']]){
      if(!sw||!o||!sw.vlanok) continue; const port=String(l[pk]||'').trim(); if(!port) continue;
      const pc=portCfg(sw,port)||{}, u=effU(pc), t=new Set((pc.t||[]).map(String)), where=`${sw.name} Port ${port}`;
      if(o.vlanok&&(PORT_TYPES.includes(o.type)||o.type==='ap')){ const op=String(l[opk]||'').trim(), oc=op?portCfg(o,op)||{}:null; if(!oc||sw.id>o.id) continue;
        if(effU(oc)!==u) add(sw.id,`${where} ↔ ${o.name} Port ${op}: untagged VLAN ${u} ≠ ${effU(oc)}`);
        const ot=new Set((oc.t||[]).map(String)), diff=[...new Set([...t].filter(x=>!ot.has(x)).concat([...ot].filter(x=>!t.has(x))))];
        if(diff.length) add(sw.id,`${where} ↔ ${o.name} Port ${op}: getaggte VLANs unterschiedlich (${diff.join(', ')})`); continue; }
      if(PORT_TYPES.includes(o.type)||o.type==='ap') continue; /* nicht VLAN-fähiger Switch/AP dahinter: nicht prüfbar */
      const need=[], i=ifacesOf(o).find(x=>x.id===linkIf(l,o))||ifacesOf(o)[0], v0=vlanOf(ifNet(o,i)); if(v0) need.push({v:v0,tag:false,who:o.name});
      const gs=guestsOf(o.id); if(gs.length){ const hp=hpOf(l,o);
        for(const g of gs){ if(hp&&(g.hports||[]).length&&!g.hports.includes(hp.p.id)) continue;
          if(g.vtag) need.push({v:String(g.vtag),tag:true,who:g.name}); else {const gv=vlanOf(ifNet(g,ifacesOf(g)[0])); if(gv) need.push({v:gv,tag:false,who:g.name});} } }
      for(const x of need) if(x.tag?!(t.has(x.v)||u===x.v):u!==x.v)
        add(sw.id,`${where} → ${x.who}: braucht VLAN ${x.v} ${x.tag?'getaggt':'untagged'}, der Port gibt untagged VLAN ${u}${t.size?' und getaggt '+[...t].join(', '):''} aus`);
    } }
  return out;
}
/* Netzfilter in Topologie/Grundriss */
let netFilter=null, NFC=null;
function devInNet(d,N){ const v=vlanOf(N);
  if(netsOfDev(d).includes(N)) return true;
  if(v&&String(d.vtag||'')===v) return true;
  if(v&&d.vlanok&&Object.values(d.portvlan||{}).some(pc=>effU(pc)===v||(pc.t||[]).map(String).includes(v))) return true;
  return guestsOf(d.id).some(g=>devInNet(g,N));}
function nfOut(d){ const N=netById(netFilter); if(!N||!d) return false; NFC??=new Map(); if(!NFC.has(d.id)) NFC.set(d.id,!devInNet(d,N)); return NFC.get(d.id);}
function linkOutNet(l,a,b){ const N=netById(netFilter); if(!N) return false; if(nfOut(a)||nfOut(b)) return true; const v=vlanOf(N); if(!v) return false;
  for(const [sw,pk] of [[a,'portA'],[b,'portB']]){ const port=String(l[pk]||'').trim(); if(!sw.vlanok||!port) continue; const pc=portCfg(sw,port)||{};
    if(effU(pc)!==v&&!(pc.t||[]).map(String).includes(v)) return true; }
  return false;}
/* VLAN-Beschriftung an Kabeln, deren Switch-Port VLANs eingestellt hat */
function linkVlans(l,a,b){ for(const [sw,pk] of [[a,'portA'],[b,'portB']]){ const port=String(l[pk]||'').trim(); const pc=port&&portCfg(sw,port);
    if(pc&&(effU(pc)!=='1'||(pc.t||[]).length)) return {u:effU(pc),t:(pc.t||[]).map(String),sw}; } return null;}
function issuesHTML(list,showDev){ if(!list.length) return '';
  return `<div class="warnbox"><b>${list.length} ${list.length>1?'Unstimmigkeiten':'Unstimmigkeit'} bei Netzen/VLANs</b><ul class="issl">${list.map(x=>`<li>${showDev&&x.id?`<a href="#" data-sel-dev2="${esc(x.id)}">${esc(x.msg)}</a>`:esc(x.msg)}</li>`).join('')}</ul></div>`;}
const vchip=(v,tag)=>`<span class="vchip${tag?' t':''}" style="--vc:${esc(vlanColor(v))}" title="${esc((netOfVlan(v)||{}).name||'VLAN '+v)}${tag?' (getaggt)':' (untagged)'}">${tag?'T':'U'} ${esc(v)}</span>`;
const ipNum=ip=>{const m=/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec((ip||'').trim());return m?((+m[1])*16777216+(+m[2])*65536+(+m[3])*256+(+m[4])):Infinity;};
const fmtTime=t=>{try{return new Date(t).toLocaleString('de-DE',{dateStyle:'short',timeStyle:'short'})}catch{return t}};
/* Bilder liegen geschützt in bilder/ und kommen über bild.php (nur nach Anmeldung) */
const safeUrl=u=>/^(https?:|data:image\/)/i.test(u||'')?u:/^bilder\/[A-Za-z0-9][A-Za-z0-9._-]*$/.test(u||'')?'bild.php?f='+encodeURIComponent(u.slice(7)):'';
const P=d=>view==='plan'?d.fpos:d.pos;
let curFloor='f1';
const FP=()=>data.floors.find(f=>f.id===curFloor)||data.floors[0];
const floorName=id=>(data.floors.find(f=>f.id===id)||{}).name||'?';
const onPlan=d=>siteOf(d)==='home'&&!d.host;              /* andere Standorte & VMs gehören nicht in den Grundriss */
const onFloor=d=>onPlan(d)&&d.fpos&&d.floor===curFloor;

