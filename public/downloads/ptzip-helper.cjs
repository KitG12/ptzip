// ptzIP local companion. Requires Node.js 20+. ATEM control uses atem-connection (bundled in the desktop app).
// Discovery is read-only. Camera changes are limited to confirmed Panasonic addressing and explicit RigRunner control.
// Run: node ptzip-helper.cjs
const http = require('node:http');
const net = require('node:net');
const dgram = require('node:dgram');
const crypto = require('node:crypto');
const { execFile } = require('node:child_process');
const os = require('node:os');
const TRUSTED_ORIGINS = [
 'https://ptzip.lovable.app',
 'https://rig-runner.lovable.app',
 'https://id-preview--14c448e6-0132-468b-bc95-5fc98080201d.lovable.app',
 'https://14c448e6-0132-468b-bc95-5fc98080201d.lovableproject.com',
];
const allowedOrigins = new Set(TRUSTED_ORIGINS);
const suppliedOrigin = process.argv[2];
// The desktop app serves its own offline copy from 127.0.0.1 and passes that origin here; nothing else enables this exception.
if (process.env.PTZIP_DEV_ORIGIN === '1' && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(suppliedOrigin || '')) allowedOrigins.add(suppliedOrigin);
// Refused requests are logged and kept (newest first, repeats merged) so the app can show why a site was turned away.
const refusals = [];
const clip = v => typeof v === 'string' ? v.replace(/[^\x20-\x7e]/g, '?').slice(0, 160) : '';
function refusalReason(host, origin, allowed = allowedOrigins) {
 if (host !== '127.0.0.1:3344') return 'host';
 if (!origin) return 'no-origin';
 if (!allowed.has(origin)) return 'origin';
 return '';
}
function noteRefusal(req, reason, list = refusals) {
 const entry = { time: new Date().toISOString(), reason, method: clip(req.method), path: clip(String(req.url || '').split('?')[0]), origin: clip(req.headers.origin), host: clip(req.headers.host), count: 1 };
 const last = list[0];
 if (last && ['reason', 'method', 'path', 'origin', 'host'].every(k => last[k] === entry[k])) { last.time = entry.time; last.count++; return last; }
 list.unshift(entry); if (list.length > 5) list.length = 5;
 console.warn(`ptzIP companion refused ${entry.method} ${entry.path} (${reason}). Origin received: ${entry.origin || 'none'}. Host received: ${entry.host || 'none'}.`);
 return entry;
}
const token = process.env.PTZIP_TOKEN || crypto.randomBytes(24).toString('hex');
const ipOK = x => typeof x === 'string' && /^(\d{1,3}\.){3}\d{1,3}$/.test(x) && x.split('.').every(v => +v < 256) && (/^192\.168\./.test(x) || /^10\./.test(x) || /^172\.(1[6-9]|2\d|3[01])\./.test(x));
function ping(ip, port) { return new Promise(resolve => { const started = performance.now(); const s = net.createConnection({host:ip,port}); s.setTimeout(650); let done = false; const end = open => { if(done)return; done=true; s.destroy(); resolve({open,latency: +(performance.now()-started).toFixed(1)}); }; s.on('connect',()=>end(true)); s.on('timeout',()=>end(false)); s.on('error',()=>end(false)); }); }
async function get(url){try{const r=await fetch(url,{signal:AbortSignal.timeout(1500)});return (r.headers.get('server')||'')+' '+(await r.text()).slice(0,500000);}catch{return '';}}
async function inspect(ip, port, hint='', direct=false) {
 const result = await ping(ip,port); if(!result.open&&!hint)return null;
 let text = hint; if(result.open){ text += ' '+await get(`http://${ip}:${port}/`); const q=await get(`http://${ip}:${port}/cgi-bin/aw_cam?cmd=QID&res=1`); const m=q.match(/OID:\s*(AW-[\w-]+)/i); if(m)text+=' Panasonic '+m[1]; if(!m){const cx=await get(`http://${ip}:${port}/-wvhttp-01-/info.cgi`);const cm=cx.match(/(?:c\.1\.type|s\.model|model)\s*[:=]\s*(CR-\w+|XF-?\d+\w*)/i)||cx.match(/\b(CR-[NX]\d+\w*)/);if(cm)text+=' Canon '+cm[1];} }
 const brand = ['Panasonic','Sony','ARRI','RED','Blackmagic','BirdDog','Canon','PTZOptics','Lumens','Marshall','AVer','JVC','Datavideo'].find(b=>new RegExp('\\b'+b+'\\b','i').test(text)) || (hint?'ONVIF device':direct&&result.open?'Unidentified':null);
 if(!brand)return null; // Never label arbitrary open hosts as cameras.
 const model = text.match(/(?:AW-[A-Z]{2}\d+\w*|BRC-\w+|SRG-\w+|Alexa\s*35|V-RAPTOR|CR-N\d+|URSA[^<\n]{0,25}|P[124]00|FX[369])/i)?.[0] || decodeURIComponent(text.match(/onvif:\/\/www\.onvif\.org\/hardware\/(\S+)/)?.[1]||'') || 'Detected camera';
 return {id:`local-${ip}`,type:/ARRI|RED|Blackmagic/.test(brand)||/^FX/.test(model)?'Cinema':'PTZ',brand,model,name:model,ip,port,securePort:443,mac:'Not reported',serial:'Not reported',firmware:'Not reported',protocol:hint?'ONVIF + HTTP':'HTTP discovery',latency:result.latency,status:result.open?'Online':'Subnet Mismatch',source:'local',cidr:24,gateway:ip.split('.').slice(0,3).join('.')+'.1',dns1:'0.0.0.0',dns2:'0.0.0.0'};
}
async function onvif() { return new Promise(resolve => { const s = dgram.createSocket('udp4'); const addresses = new Map(); s.on('error',()=>{try{s.close();}catch{}resolve(new Map());}); s.on('message',b=> { for(const m of b.toString().matchAll(/https?:\/\/(\d+\.\d+\.\d+\.\d+)(?::\d+)?/g)) if(ipOK(m[1]))addresses.set(m[1],(addresses.get(m[1])||'')+' '+b.toString().slice(0,4000)); }); s.bind(()=>{ const xml=`<?xml version="1.0"?><e:Envelope xmlns:e="http://www.w3.org/2003/05/soap-envelope" xmlns:a="http://schemas.xmlsoap.org/ws/2004/08/addressing" xmlns:d="http://schemas.xmlsoap.org/ws/2005/04/discovery" xmlns:n="http://www.onvif.org/ver10/network/wsdl"><e:Header><a:MessageID>uuid:${crypto.randomUUID()}</a:MessageID><a:To>urn:schemas-xmlsoap-org:ws:2005:04:discovery</a:To><a:Action>http://schemas.xmlsoap.org/ws/2005/04/discovery/Probe</a:Action></e:Header><e:Body><d:Probe><d:Types>n:NetworkVideoTransmitter</d:Types></d:Probe></e:Body></e:Envelope>`; for(const iface of connectedNetworks()){try{s.setMulticastInterface(iface.address);s.send(Buffer.from(xml),3702,'239.255.255.250');}catch{}} }); setTimeout(()=>{try{s.close();}catch{}resolve(addresses);},2500); }); }
// Panasonic EasyIP-compatible discovery (read-only): broadcast a configuration request to UDP 10670, cameras answer on 10669 even from other subnets.
function panasonicRequest(mac, ip) {
 const b=[0,1,0,0x2a,0,0x0d,0,0,0,0,0,0,...mac,...ip,0,0,0x20,0x11,0x1e,0x11,0x23,0x1f,0x1e,0x19,0x13,0,0,0,1,0,0,0,0,0,0,0,0,0,0,0,0xff,0xf0,0,0x26,0,0x20,0,0x21,0,0x22,0,0x23,0,0x25,0,0x28,0,0x40,0,0x41,0,0x42,0,0x44,0,0xa5,0,0xa6,0,0xa7,0,0xa8,0,0xad,0,0xb3,0,0xb4,0,0xb7,0,0xb8,0xff,0xff];
 const sum=(b.reduce((a,x)=>a+x,0)+1)&0xffff; return Buffer.from([...b,sum>>8,sum&255]);
}
function parsePanasonic(buf) {
 if(!Buffer.isBuffer(buf)||buf.length<62||buf[0]!==0||buf[1]!==1)return null;
 const f={};for(let c=58;c+4<=buf.length;){const id=buf.readUInt16BE(c),len=buf.readUInt16BE(c+2);if(id===0xffff||c+4+len>buf.length)break;f[id]=buf.subarray(c+4,c+4+len);c+=4+len;}
 const ip4=v=>v&&v.length>=4?[...v.subarray(0,4)].join('.'):null, str=v=>v?v.toString('latin1').split('\0')[0].trim():'';
 const ip=ip4(f[0x20]||f[0xa0]); if(!ip||!ipOK(ip))return null;
 const maskIp=ip4(f[0x21]||f[0xa1])||'255.255.255.0'; const cidr=maskIp.split('.').reduce((n,x)=>n+((+x).toString(2).match(/1/g)||[]).length,0);
 const dns=f[0x23]; const port=f[0x25]?.length>=2?f[0x25].readUInt16BE(0):80;
 return {brand:'Panasonic',protocol:'Panasonic EasyIP',mac:[...buf.subarray(6,12)].map(x=>x.toString(16).padStart(2,'0').toUpperCase()).join(':'),ip,cidr:Math.min(30,Math.max(1,cidr)),gateway:ip4(f[0x22]||f[0xa2])||'0.0.0.0',dns1:dns?ip4(dns):'0.0.0.0',dns2:dns&&dns.length>=8?ip4(dns.subarray(4)):'0.0.0.0',port:port>0?port:80,name:str(f[0xa7]).slice(0,60),model:str(f[0xa8]).replace(/^CAM:/,'AW-').slice(0,100)};
}
function ifaceRows(){const out=[];for(const [name,rows] of Object.entries(os.networkInterfaces()))for(const r of rows||[]){if(r.internal||(r.family!=='IPv4'&&r.family!==4))continue;out.push({...r,name});}return out;}
// Desktop app on macOS: a tiny bundled sender pins the all-hosts broadcast to each adapter (IP_BOUND_IF),
// because macOS ignores the bound source address and sends 255.255.255.255 only via the default route.
function pinnedSend(bin,iface,sport,dport,packet){return new Promise(res=>{execFile(bin,[iface,String(sport),String(dport),packet.toString('hex')],{timeout:2000},(e,_o,err)=>res(e?(String(err||e.message).trim().slice(0,120)||'failed'):null));});}
function newDiag(){return {adapters:0,sent:0,pinned:0,replies:0,parsed:0,errors:[],sample:''};}
// Read-only broadcast search. Sends from a socket bound to each adapter's own address so the
// all-hosts broadcast (255.255.255.255) leaves through every adapter, not just the default route
// (macOS otherwise sends it only out the primary adapter, e.g. a Wi-Fi hotspot).
function udpSearch({listenPort,destPort,packet,parse,key,d,note}){return new Promise(resolve=>{
 const found=new Map(),socks=[];let closed=false;const rows=ifaceRows();d.adapters=rows.length;
 const err=(where,e)=>{const code=e&&(e.code||e.message)||String(e);d.errors.length<12&&d.errors.push(`${where}: ${code}${code==='EADDRINUSE'&&note?' ('+note+')':''}`);};
 const finish=()=>{closed=true;for(const x of socks)try{x.close();}catch{}resolve([...found.values()]);};
 const onMsg=(b,r)=>{d.replies++;const c=parse(b,r&&r.address);if(c){d.parsed++;found.set(key(c),c);}else if(!d.sample)d.sample=`${r&&r.address}: `+b.subarray(0,400).toString('hex');};
 const open=(port,addr,fallback,ready)=>{const x=dgram.createSocket({type:'udp4',reuseAddr:true});socks.push(x);let bound=false;
  x.on('error',e=>{if(!bound&&fallback){open(0,addr,false,ready);}else err(`${addr} port ${port}`,e);});
  x.on('message',onMsg);
  try{x.bind(port,addr,()=>{bound=true;try{x.setBroadcast(true);}catch{}if(ready&&!closed)ready(x);});}catch(e){err(addr,e);}};
 const bin=process.env.PTZIP_BCAST;
 open(listenPort,'0.0.0.0',false,bin?()=>{for(const r of rows)pinnedSend(bin,r.name,listenPort,destPort,packet(r)).then(e=>{if(e)err(`${r.name} pinned broadcast`,e);else{d.sent++;d.pinned++;}});}:null);
 if(!rows.length)d.errors.push('No IPv4 network adapters found.');
 for(const r of rows){const ip=r.address.split('.').map(Number),m=(r.netmask||'255.255.255.0').split('.').map(Number);const bcast=ip.map((x,i)=>(x|(~m[i]&255))).join('.');
  open(listenPort,r.address,true,x=>{for(const dest of new Set(['255.255.255.255',bcast]))try{x.send(packet(r),destPort,dest,e=>{if(e)err(`${r.address} → ${dest}`,e);else d.sent++;});}catch(e){err(`${r.address} → ${dest}`,e);}});}
 setTimeout(finish,2500);
});}
function panasonic(d=newDiag()){return udpSearch({listenPort:10669,destPort:10670,d,note:'quit Panasonic EasyIP while scanning',key:c=>c.mac,parse:b=>parsePanasonic(b),
 packet:r=>panasonicRequest((r.mac||'00:00:00:00:00:00').split(':').map(x=>parseInt(x,16)||0),r.address.split('.').map(Number))});}
// Panasonic EasyIP-compatible address change: the companion's only write path. It follows the recorded exchange
// request (type 2 → UDP 10670), camera acknowledgement (type 3 on UDP 10669), confirmation (type 4), then the camera announces its new settings.
const PANA_SIG=[0x20,0x11,0x1e,0x11,0x23,0x1f,0x1e,0x19,0x13];
const panaSum=b=>{const s=(b.reduce((a,x)=>a+x,0)+1)&0xffff;return Buffer.from([...b,s>>8,s&255]);};
const macBytes=m=>String(m||'').split(/[:-]/).map(x=>parseInt(x,16));
const ipBytes=ip=>String(ip).split('.').map(Number);
const maskBytes=cidr=>[0,1,2,3].map(i=>256-2**(8-Math.max(0,Math.min(8,cidr-i*8))));
const ip4OK=x=>typeof x==='string'&&/^(\d{1,3}\.){3}\d{1,3}$/.test(x)&&x.split('.').every(v=>+v<256);
// Checks a requested address change before anything is sent. Only private unicast IPv4 addresses are accepted.
function panasonicValidate(data){
 const mac=String(data&&data.mac||'').toUpperCase().replace(/-/g,':');
 if(!/^([0-9A-F]{2}:){5}[0-9A-F]{2}$/.test(mac)||/^(00:){5}00$|^(FF:){5}FF$/.test(mac))throw Error('This camera has no hardware ID (MAC) to address the change to.');
 const {ip,cidr,gateway,dns1,dns2,port}=data;
 if(!ipOK(ip))throw Error('Enter a private IPv4 address for the camera.');
 if(!Number.isInteger(cidr)||cidr<1||cidr>30)throw Error('Choose a subnet mask between /1 and /30.');
 if(!Number.isInteger(port)||port<1||port>65535)throw Error('Choose a port between 1 and 65535.');
 if(![gateway,dns1,dns2].every(ip4OK))throw Error('Gateway and DNS must be IPv4 addresses.');
 const n=v=>v.split('.').reduce((a,x)=>a*256+Number(x),0),size=2**(32-cidr),host=n(ip)%size;
 if(host===0||host===size-1)throw Error('Network and broadcast addresses cannot be assigned to a camera.');
 if(gateway!=='0.0.0.0'&&Math.floor(n(gateway)/size)!==Math.floor(n(ip)/size))throw Error('Gateway must be on the camera’s subnet.');
 return {mac,ip,cidr,gateway,dns1,dns2,port};
}
// Reads who a camera announcement answers (our adapter) and the fields ptzIP sends back unchanged.
function panasonicLink(buf){
 if(!Buffer.isBuffer(buf)||buf.length<62||buf[0]!==0||buf[1]!==1)return null;
 const echo={};for(let c=58;c+4<=buf.length;){const id=buf.readUInt16BE(c),len=buf.readUInt16BE(c+2);if(id===0xffff||c+4+len>buf.length)break;if([0x40,0x41,0x42,0xa6].includes(id))echo[id]=[...buf.subarray(c+4,c+4+len)];c+=4+len;}
 return {type:buf.readUInt16BE(4),mac:[...buf.subarray(6,12)],srcMac:[...buf.subarray(12,18)],srcIp:[...buf.subarray(18,22)].join('.'),echo};
}
function panasonicSetRequest(want,srcMac,srcIp,echo={}){
 const mac=macBytes(want.mac),ip=ipBytes(want.ip),mask=maskBytes(want.cidr),gw=ipBytes(want.gateway),dns=[...ipBytes(want.dns1),...ipBytes(want.dns2)],port=[want.port>>8,want.port&255];
 const tlv=(id,v)=>[0,id,v.length>>8,v.length&255,...v];
 const local6=[0xfe,0x80,0,0,0,0,0,0,mac[0]^2,mac[1],mac[2],0xff,0xfe,mac[3],mac[4],mac[5]];
 const body=[...tlv(0x20,ip),...tlv(0x21,mask),...tlv(0x22,gw),...tlv(0x23,dns),...tlv(0x25,port),...tlv(0x40,echo[0x40]||local6),...tlv(0x41,echo[0x41]||Array(16).fill(0)),...tlv(0x42,echo[0x42]||Array(32).fill(0)),...tlv(0x44,port),...tlv(0xa0,ip),...tlv(0xa1,mask),...tlv(0xa2,gw),...tlv(0xa3,dns),...tlv(0xa6,echo[0xa6]||[0x92]),0xff,0xff];
 const len=body.length+8;
 return panaSum([0,1,len>>8,len&255,0,2,...mac,...srcMac,...srcIp,0,1,...PANA_SIG,0,0,2,2,...Array(14).fill(0),1,3,0,1,0,1,0,...body]);
}
function panasonicConfirm(mac,srcMac,srcIp){return panaSum([0,1,0,0,0,4,...macBytes(mac),...srcMac,...srcIp,0,2,...PANA_SIG,0,0,2,2,...Array(11).fill(0),0xff,0xff]);}
function parsePanasonicAck(buf,mac){
 if(!Buffer.isBuffer(buf)||buf.length<24||buf.length>128||buf[0]!==0||buf[1]!==1||buf.readUInt16BE(4)!==3)return null;
 if([...buf.subarray(6,12)].join()!==macBytes(mac).join())return null;
 return {srcMac:[...buf.subarray(12,18)],srcIp:[...buf.subarray(18,22)].join('.')};
}
const PANA_WINDOW='Panasonic cameras accept address changes for about 20 minutes after power-on unless the camera is set to allow them at any time. Restart the camera, quit Panasonic EasyIP, and try again.';
async function panasonicApply(want){
 const rows=ifaceRows(),target=macBytes(want.mac).join();
 const discovery=r=>panasonicRequest((r.mac||'00:00:00:00:00:00').split(':').map(x=>parseInt(x,16)||0),ipBytes(r.address));
 const seen=await udpSearch({listenPort:10669,destPort:10670,d:newDiag(),key:c=>c.link.srcIp,packet:discovery,
  parse:b=>{const c=parsePanasonic(b),l=panasonicLink(b);return c&&l&&l.type===0x0e&&l.mac.join()===target?{...c,link:l}:null;}});
 const hit=seen.map(c=>({now:c,row:rows.find(r=>r.address===c.link.srcIp)})).find(x=>x.row);
 if(!hit)throw Error('This camera did not answer Panasonic’s setup search, so nothing was sent. '+PANA_WINDOW);
 const {now,row}=hit,same=c=>c.ip===want.ip&&c.cidr===want.cidr&&c.gateway===want.gateway&&c.port===want.port;
 if(same(now)&&now.dns1===want.dns1&&now.dns2===want.dns2)throw Error('The camera already has these settings.');
 const srcMac=macBytes(row.mac),srcIp=ipBytes(row.address);
 const request=panasonicSetRequest(want,srcMac,srcIp,now.link.echo),confirm=panasonicConfirm(want.mac,srcMac,srcIp);
 const m=(row.netmask||'255.255.255.0').split('.').map(Number),bcast=srcIp.map((x,i)=>(x|(~m[i]&255))).join('.');
 const result=await new Promise(resolve=>{
  const socks=[],timers=[],heard=[];let acked=false,done=false,started=false,sender=null,checking=false,last=null;
  const finish=verified=>{if(done)return;done=true;timers.forEach(clearTimeout);for(const x of socks)try{x.close();}catch{}resolve({acknowledged:acked,verified:!!verified,last,heard});};
  const bin=process.env.PTZIP_BCAST;
  const send=p=>{if(bin)pinnedSend(bin,row.name,10669,10670,p);if(sender)for(const dest of new Set(['255.255.255.255',bcast]))try{sender.send(p,10670,dest,()=>{});}catch{}};
  const later=(ms,fn)=>timers.push(setTimeout(fn,ms));
  const start=()=>{if(started)return;started=true;for(const t of [0,700,1400])later(t,()=>{if(!acked)send(request);});// No acknowledgement: ask the camera what it has now, so the result is known either way.
   for(const t of [3500,5000])later(t,()=>{if(!acked){checking=true;send(discovery(row));}});later(7500,()=>{if(!acked)finish(false);});};
  const onMsg=b=>{
   if(!acked&&parsePanasonicAck(b,want.mac)){acked=true;for(const t of [0,250,500])later(t,()=>send(confirm));for(const t of [1500,3500,5500])later(t,()=>send(discovery(row)));later(8000,()=>finish(false));return;}
   if(!Buffer.isBuffer(b)||b.length<12||b[0]!==0||b[1]!==1||[...b.subarray(6,12)].join()!==target)return;
   const type=b.readUInt16BE(4),c=parsePanasonic(b);
   if(![1,2,3,4,0x0e].includes(type)){if(heard.length<3)heard.push(`type ${type}: ${b.subarray(0,64).toString('hex')}`);return;}
   if(!c||(!acked&&!checking))return;
   if(same(c))finish(true);else last=c;
  };
  const open=(port,addr,fallback,ready)=>{const x=dgram.createSocket({type:'udp4',reuseAddr:true});socks.push(x);let bound=false;
   x.on('error',()=>{if(!bound&&fallback)open(0,addr,false,ready);else if(!bound&&ready)start();});x.on('message',onMsg);
   try{x.bind(port,addr,()=>{bound=true;try{x.setBroadcast(true);}catch{}if(ready)ready(x);});}catch{if(ready)start();}};
  open(10669,'0.0.0.0',false,null);open(10669,row.address,true,x=>{sender=x;start();});
 });
 if(!result.acknowledged&&!result.verified){
  const e=Error((result.last?`The camera did not accept the change and still reports ${result.last.ip}. `:'The camera did not confirm the change and has stopped answering, so ptzIP cannot tell whether it was applied. Run Scan Network to check. ')+PANA_WINDOW);
  e.details=`${now.model||'Panasonic'} ${want.mac} at ${now.ip}, asked for ${want.ip}/${want.cidr} through ${row.name} ${row.address}; ${result.last?'camera kept its settings':'no answer after the request'}; other replies: ${result.heard.join(' | ')||'none'}`;
  throw e;}
 return {acknowledged:result.acknowledged,verified:result.verified,previous:now.ip,ip:want.ip};
}
async function announcedCamera(p) {
 const r=await ping(p.ip,p.port);
 return {id:`local-${p.ip}`,type:p.brand==='Blackmagic'&&!/studio/i.test(p.model)?'Cinema':'PTZ',brand:p.brand,model:p.model,name:p.name||p.model,ip:p.ip,port:p.port,securePort:443,mac:p.mac,serial:'Not reported',firmware:p.firmware||'Not reported',protocol:p.protocol,latency:r.latency,status:r.open?'Online':'Subnet Mismatch',source:'local',cidr:p.cidr,gateway:p.gateway,dns1:p.dns1,dns2:p.dns2,...(p.ndi?{ndi:p.ndi}:{})};
}
// Sony VISCA-over-IP network search (read-only): broadcast ENQ:network to UDP 52380; cameras answer even from other subnets.
const SONY_ENQ=Buffer.from([0x02,...Buffer.from('ENQ:network'),0xff,0x03]);
function parseSony(buf){
 if(!Buffer.isBuffer(buf)||buf[0]!==0x02||!buf.includes('MAC:'))return null;
 const f={};for(const part of buf.subarray(1).toString('latin1').split('\xff')){const i=part.indexOf(':');if(i>0)f[part.slice(0,i).replace(/[\x00-\x1f]/g,'')]=part.slice(i+1).trim();}
 if(!ipOK(f.IPADR))return null;
 const cidr=(f.MASK||'255.255.255.0').split('.').reduce((n,x)=>n+((+x).toString(2).match(/1/g)||[]).length,0);
 const pana=/(^|\s)(AW-|AK-|CAM:)|panasonic/i.test((f.MODEL||'')+' '+(f.NAME||''))||/^(4C[:-]36[:-]4E|20[:-]C6[:-]EB|80[:-]C7[:-]55|00[:-]80[:-]45|08[:-]00[:-]23|BC[:-]C3[:-]42|00[:-]0B[:-]97)/i.test(f.MAC||'');
 return {brand:pana?'Panasonic':'Sony',protocol:'VISCA over IP',mac:(f.MAC||'Not reported').toUpperCase().slice(0,60),ip:f.IPADR,cidr:Math.min(30,Math.max(1,cidr)),gateway:ipOK(f.GATEWAY)?f.GATEWAY:'0.0.0.0',dns1:'0.0.0.0',dns2:'0.0.0.0',port:80,name:(f.NAME||f.MODEL||'Sony camera').slice(0,60),model:(pana&&/^IPCARD$/i.test(f.MODEL||'')&&f.NAME?f.NAME:(f.MODEL||'Sony camera')).slice(0,100),firmware:(f.SOFTVERSION||'Not reported').slice(0,60)};
}
function sony(d=newDiag()){return udpSearch({listenPort:52380,destPort:52380,d,note:'quit other camera tools while scanning',key:c=>c.mac+c.ip,parse:b=>parseSony(b),packet:()=>SONY_ENQ});}
// Bonjour/mDNS search (read-only) for Blackmagic and Canon services; same network range only.
const MDNS_SERVICES=['_blackmagic._tcp.local','_bmd_streaming._tcp.local','_canon-ptz._tcp.local','_ndi._tcp.local'];
// NDI names come from computers as well as cameras, so only names of known camera makers may create a camera row.
const ndiBrand=n=>/birddog/i.test(n)?'BirdDog':/ptzoptics/i.test(n)?'PTZOptics':/panasonic|\bAW-/i.test(n)?'Panasonic':/\b(BRC|SRG)-|sony/i.test(n)?'Sony':/lumens/i.test(n)?'Lumens':/\bCR-N\d|canon/i.test(n)?'Canon':'';
function mdnsQuery(){const parts=[Buffer.from([0,0,0,0,0,MDNS_SERVICES.length,0,0,0,0,0,0])];for(const n of MDNS_SERVICES){for(const l of n.split('.'))parts.push(Buffer.from([l.length]),Buffer.from(l));parts.push(Buffer.from([0,0,12,0x80,1]));}return Buffer.concat(parts);}
function readName(b,o,depth=0){const labels=[];while(o<b.length&&depth<20){const len=b[o];if(len===0){o++;break;}if((len&0xc0)===0xc0){const [n]=readName(b,((len&0x3f)<<8)|b[o+1],depth+1);labels.push(n);o+=2;return [labels.join('.'),o];}labels.push(b.subarray(o+1,o+1+len).toString('utf8'));o+=1+len;}return [labels.join('.'),o];}
function parseMdns(b,from){
 try{if(b.length<12)return null;const count=b.readUInt16BE(4)+b.readUInt16BE(6)+b.readUInt16BE(8)+b.readUInt16BE(10);let o=12;const names=[];let ip=null;
  for(let i=0;i<b.readUInt16BE(4);i++){o=readName(b,o)[1]+4;}
  for(let i=b.readUInt16BE(4);i<count&&o<b.length;i++){const [name,n]=readName(b,o);o=n;const type=b.readUInt16BE(o),len=b.readUInt16BE(o+8);const data=o+10;names.push(name);if(type===12)names.push(readName(b,data)[0]);if(type===1&&len===4)ip=[...b.subarray(data,data+4)].join('.');o=data+len;}
  const text=names.join(' ');const ndi=(names.find(n=>/\._ndi\._tcp/.test(n)&&!n.startsWith('_'))||'').split('._ndi._tcp')[0].slice(0,120);
  const brand=/blackmagic|bmd/i.test(text)?'Blackmagic':/canon-ptz/i.test(text)?'Canon':null;if(!brand&&!ndi)return null;
  ip=ipOK(ip)?ip:from;if(!ipOK(ip))return null;
  if(!brand){const maker=ndiBrand(ndi);return {brand:maker,ndi,protocol:'NDI (mDNS)',mac:'Not reported',ip,cidr:24,gateway:ip.split('.').slice(0,3).join('.')+'.1',dns1:'0.0.0.0',dns2:'0.0.0.0',port:80,name:ndi.slice(0,60),model:(maker?maker+' NDI camera':'NDI source')};}
  const inst=(names.find(n=>/\._(blackmagic|bmd_streaming|canon-ptz)\._tcp/.test(n)&&!n.startsWith('_'))||'').split('._')[0];
  return {brand,protocol:'Bonjour (mDNS)',mac:'Not reported',ip,cidr:24,gateway:ip.split('.').slice(0,3).join('.')+'.1',dns1:'0.0.0.0',dns2:'0.0.0.0',port:80,name:(inst||brand+' camera').slice(0,60),model:(inst||brand+' camera').slice(0,100)};
 }catch{return null;}
}
function mdns(){return new Promise(resolve=>{const found=new Map();const s=dgram.createSocket({type:'udp4',reuseAddr:true});const finish=()=>{try{s.close();}catch{}resolve([...found.values()]);};
 s.on('error',finish);s.on('message',(b,r)=>{const c=parseMdns(b,r.address);if(c)found.set(c.ip+(c.ndi?'/ndi':''),c);});
 s.bind(()=>{const q=mdnsQuery();for(const n of connectedNetworks()){try{s.setMulticastInterface(n.address);s.send(q,5353,'224.0.0.251');}catch{}}});setTimeout(finish,2500);});}
function parseTarget(input) {
 const n=ip=>ip.split('.').reduce((v,x)=>v*256+Number(x),0);
 const format=value=>[24,16,8,0].map(s=>(value>>>s)&255).join('.');
 const target=String(input||'').trim();let first,last;
 if(target.includes('/')){const [ip,prefix]=target.split('/');const bits=Number(prefix);if(!ipOK(ip)||!/^\d+$/.test(prefix)||bits<24||bits>32||target.split('/').length!==2)throw Error('Enter a private IPv4 subnet from /24 to /32.');const size=2**(32-bits),base=Math.floor(n(ip)/size)*size;first=base+(bits<=30?1:0);last=base+size-1-(bits<=30?1:0);}
 else if(target.includes('-')){const [a,b]=target.split('-').map(v=>v.trim());if(!ipOK(a)||!ipOK(b)||target.split('-').length!==2)throw Error('Enter two private IPv4 addresses separated by a dash.');first=n(a);last=n(b);}
 else {if(!ipOK(target))throw Error('Enter a private IP, CIDR subnet, or full start IP - end IP range.');first=n(target);last=first;}
 if(last<first||last-first+1>256)throw Error('Choose an ascending range of at most 256 addresses.');
 const ips=Array.from({length:last-first+1},(_,i)=>format(first+i));if(ips.some(ip=>!ipOK(ip)))throw Error('Only private IPv4 addresses may be scanned.');return ips;
}
function connectedNetworks(interfaces = os.networkInterfaces()) {
 const networks=[];
 for(const [name, rows] of Object.entries(interfaces)) for(const row of rows||[]) {
  if(row.internal || (row.family!=='IPv4' && row.family!==4) || !ipOK(row.address))continue;
  const supplied=Number(String(row.cidr||'').split('/')[1]);
  const bits=Number.isInteger(supplied)&&supplied>=1&&supplied<=32?supplied:24;
  const prefix=Math.max(24,bits),size=2**(32-prefix);
  const value=row.address.split('.').reduce((n,x)=>n*256+Number(x),0);
  const base=Math.floor(value/size)*size;
  const ip=[24,16,8,0].map(s=>(base>>>s)&255).join('.');
  const target=`${ip}/${prefix}`;
  if(!networks.some(n=>n.name===name&&n.address===row.address))networks.push({name,target,limited:bits<24,address:row.address,cidr:bits});
 }
 if(networks.length>32)throw Error('Too many connected interfaces. Enter a specific subnet or range.');
 return networks;
}
// RigRunner hardware control. These routes never participate in discovery or camera address editing.
// HELPER_VERSION must equal the package version (pinned by a test) so RigRunner can tell installers apart.
const HELPER_VERSION = '1.5.0';
const PTZ_TIMEOUT_MS = 3000;
const PTZ_OPS = ['recall','move','zoom','store'];
const ATEM_OPS = ['program','preview','cut','auto','usk','style','next','dsk','dskTie','ftb','aux','supersource','mediaPlayer','audio','stream','record'];
const whole = (v,min,max) => Number.isInteger(v) && v>=min && v<=max;
const two = n => String(n).padStart(2,'0');
// Panasonic AW HTTP control: #R recall, #M store, #PTS pan/tilt speed and #Z zoom speed (01-99, 50 is stop).
function validatePtzRequest(data) {
 if(!data||!ipOK(data.ip))throw Error('Camera IP must be a private IPv4 address.');
 const visca=typeof data.protocol==='string'&&/^(visca|sony)/i.test(data.protocol);
 if(data.protocol!==undefined&&!visca&&!(typeof data.protocol==='string'&&/^(panasonic|aw)/i.test(data.protocol)))throw Error('Unsupported camera protocol. ptzIP controls Panasonic AW and VISCA over IP cameras.');
 const op=data.op===undefined?'recall':data.op;
 if(!PTZ_OPS.includes(op))throw Error('Camera op must be recall, move, zoom or store.');
 const out=(aw,bytes)=>visca?{ip:data.ip,op,protocol:'visca',bytes,sent:bytes.map(b=>b.toString(16).padStart(2,'0')).join(' ')}:{ip:data.ip,op,sent:aw};
 if(op==='move'){
  if(!whole(data.pan,-49,49)||!whole(data.tilt,-49,49))throw Error('Pan and tilt must be whole numbers from -49 to 49.');
  const speed=(v,max)=>Math.max(1,Math.round(Math.abs(v)/49*max));
  return out('#PTS'+two(50+data.pan)+two(50+data.tilt),[0x81,1,6,1,speed(data.pan,0x18),speed(data.tilt,0x17),data.pan<0?1:data.pan>0?2:3,data.tilt>0?1:data.tilt<0?2:3,0xff]);
 }
 if(op==='zoom'){
  if(!whole(data.pos,-49,49))throw Error('Zoom must be a whole number from -49 to 49.');
  return out('#Z'+two(50+data.pos),[0x81,1,4,7,data.pos===0?0:(data.pos>0?0x20:0x30)|Math.round(Math.abs(data.pos)/49*7),0xff]);
 }
 if(!whole(data.preset,1,100))throw Error('Preset must be a whole number from 1 to 100.');
 return out((op==='store'?'#M':'#R')+two(data.preset-1),[0x81,1,4,0x3f,op==='store'?1:2,data.preset-1,0xff]);
}
// VISCA over IP (UDP 52381): 8-byte header (type, length, sequence) then the VISCA bytes. A reset comes first so the camera accepts sequence 1.
const VISCA_PORT=52381;
function viscaPacket(type,seq,payload){const h=Buffer.alloc(8);h.writeUInt16BE(type,0);h.writeUInt16BE(payload.length,2);h.writeUInt32BE(seq,4);return Buffer.concat([h,Buffer.from(payload)]);}
const VISCA_ERRORS={1:'message too long',2:'command not recognised',3:'camera busy',4:'command cancelled',5:'no such command slot',0x41:'not possible right now'};
function viscaExchange(ip,payload,{inquiry=false,port=VISCA_PORT,timeout=PTZ_TIMEOUT_MS}={}){return new Promise((resolve,reject)=>{
 const s=dgram.createSocket('udp4');let done=false;
 const end=(e,v)=>{if(done)return;done=true;clearTimeout(timer);try{s.close();}catch{}if(e)reject(e);else resolve(v);};
 const timer=setTimeout(()=>end(Error(`Camera ${ip} did not answer VISCA within 3 seconds. Check its address and that VISCA over IP is switched on in the camera.`)),timeout);
 s.on('error',e=>end(Error(`Could not reach camera ${ip}: ${e.message}`)));
 s.on('message',b=>{if(b.length<10||b.readUInt16BE(0)!==0x0111)return;const body=b.subarray(8),kind=body[1]&0xf0;
  if(kind===0x60)return end(Error(`Camera ${ip} refused the command (${VISCA_ERRORS[body[2]]||'error '+body[2]}).`));
  if(kind===0x50||(!inquiry&&kind===0x40))end(null,[...body]);});
 s.send(viscaPacket(0x0200,0,[1]),port,ip,()=>s.send(viscaPacket(inquiry?0x0110:0x0100,1,payload),port,ip,e=>{if(e)end(Error(`Could not reach camera ${ip}: ${e.message}`));}));
});}
async function recallPtzPreset(data,fetcher=fetch,visca=viscaExchange) {
 const {ip,op,sent,bytes}=validatePtzRequest(data);
 if(bytes){await visca(ip,bytes);return {ok:true,sent};}
 const url=`http://${ip}/cgi-bin/aw_ptz?cmd=${encodeURIComponent(sent)}&res=1`;
 let response;
 try{response=await fetcher(url,{signal:AbortSignal.timeout(PTZ_TIMEOUT_MS),redirect:'error'});}catch{throw Error(`Camera ${ip} did not answer within 3 seconds. Check its address and network.`);}
 if(!response.ok)throw Error(`Camera ${ip} refused the ${op} command (HTTP ${response.status}).`);
 return {ok:true,sent};
}
const ATEM_STYLES = {mix:0,dip:1,wipe:2,dve:3,sting:4};
// Positions in the switcher's own units: x and y in hundredths of a screen unit, size in thousandths.
const SUPERSOURCE_LAYOUTS = {
 'side-by-side':[{x:-800,y:0,size:500},{x:800,y:0,size:500}],
 quad:[{x:-800,y:450,size:500},{x:800,y:450,size:500},{x:-800,y:-450,size:500},{x:800,y:-450,size:500}],
 pip:[{x:0,y:0,size:1000},{x:1000,y:-560,size:300}],
};
function validateAtemRequest(data) {
 if(!data||!ipOK(data.ip))throw Error('ATEM IP must be a private IPv4 address.');
 const op=data.op,c={ip:data.ip,op};
 if(!ATEM_OPS.includes(op))throw Error(`ATEM op must be program, preview, cut or auto, or one of ${ATEM_OPS.slice(4).join(', ')}.`);
 const bool=(v,name)=>{if(typeof v!=='boolean')throw Error(`ATEM ${name} must be true or false.`);return v;};
 const num=(v,min,max,name)=>{if(!whole(v,min,max))throw Error(`ATEM ${name} must be a whole number from ${min} to ${max}.`);return v;};
 if(['program','preview','cut','auto','usk','style','next'].includes(op))c.me=num(data.me,0,3,'M/E');
 if(op==='ftb')c.me=data.me===undefined?0:num(data.me,0,3,'M/E');
 if(op==='program'||op==='preview'||op==='aux')c.input=num(data.input,0,10000,'input');
 if(op==='usk'||op==='dsk'||op==='dskTie')c.key=num(data.key,0,3,'key');
 if(op==='usk'||op==='dsk')c.onAir=bool(data.onAir,'onAir');
 if(op==='dskTie')c.tie=bool(data.tie,'tie');
 if(op==='style'){
  if(!Object.hasOwn(ATEM_STYLES,data.style))throw Error('ATEM style must be mix, dip, wipe, dve or sting.');
  c.style=data.style;if(data.rate!==undefined)c.rate=num(data.rate,1,250,'rate');
 }
 if(op==='next'){
  c.bkgd=bool(data.bkgd,'bkgd');
  if(!Array.isArray(data.keys)||data.keys.length>4)throw Error('ATEM keys must be a list of up to four true or false values.');
  c.keys=data.keys.map(k=>bool(k,'keys'));
  if(!c.bkgd&&!c.keys.includes(true))throw Error('ATEM next transition must include the background or at least one key.');
 }
 if(op==='aux')c.bus=num(data.bus,0,23,'bus');
 if(op==='supersource'){
  if(!Array.isArray(data.boxes)||data.boxes.length<1||data.boxes.length>4)throw Error('ATEM boxes must list one to four inputs.');
  c.boxes=data.boxes.map(b=>num(b,0,10000,'box input'));
  if(data.layout!==undefined&&data.layout!==null){
   if(!Object.hasOwn(SUPERSOURCE_LAYOUTS,data.layout))throw Error(`ATEM layout must be ${Object.keys(SUPERSOURCE_LAYOUTS).join(', ')}, or left out to keep the box positions on the desk.`);
   if(c.boxes.length>SUPERSOURCE_LAYOUTS[data.layout].length)throw Error(`ATEM layout ${data.layout} has ${SUPERSOURCE_LAYOUTS[data.layout].length} boxes.`);
   c.layout=data.layout;
  }
 }
 if(op==='mediaPlayer'){c.player=num(data.player,0,3,'player');c.still=num(data.still,0,99,'still');}
 if(op==='audio'){
  c.input=num(data.input,1,10000,'input');
  if(data.gain!==undefined){if(typeof data.gain!=='number'||!(data.gain>=-100&&data.gain<=10))throw Error('ATEM gain must be a number of decibels from -100 to 10.');c.gain=data.gain;}
  if(data.mix!==undefined){if(!['on','off','afv'].includes(data.mix))throw Error('ATEM mix must be on, off or afv.');c.mix=data.mix;}
  if(c.gain===undefined&&c.mix===undefined)throw Error('ATEM audio needs a gain, a mix, or both.');
 }
 if(op==='stream'||op==='record')c.on=bool(data.on,'on');
 return c;
}
// atem-connection retries dropped sockets itself. Keep one instance per IP and reuse it after every disconnect.
function createAtemManager(Atem) {
 const connections=new Map();
 async function atemFor(ip) {
  let entry=connections.get(ip);
  if(!entry){
   const atem=new Atem({disableMultithreaded:true});
   entry={atem,ip:'',connected:false,connecting:null,lastError:''};
   connections.set(ip,entry);
   atem.on('error',e=>{entry.lastError=String(e&&e.message||e);});
   atem.on('connected',()=>{entry.connected=true;});
   atem.on('disconnected',()=>{entry.connected=false;if(entry.ip)Promise.resolve(entry.atem.connect(entry.ip)).catch(e=>{entry.lastError=String(e&&e.message||e);});});
  }
  if(entry.connected)return entry.atem;
  if(entry.connecting)return entry.connecting;
  entry.ip=ip;
  entry.connecting=new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>finish(Error(`not connected: ATEM ${ip} did not answer within 5 seconds. Check its address and network.`)),5000);
   const onConnected=()=>finish();
   const finish=error=>{clearTimeout(timer);entry.atem.off('connected',onConnected);if(error)reject(error);else resolve(entry.atem);};
   entry.atem.once('connected',onConnected);
   Promise.resolve(entry.atem.connect(ip)).catch(e=>finish(Error(`not connected: ATEM ${ip} could not connect: ${e&&e.message||e}`)));
  }).finally(()=>{entry.connecting=null;});
  return entry.connecting;
 }
 return {atemFor,connections};
}
let atemManager;
async function atemFor(ip) {
 if(!atemManager){let Atem;try{({Atem}=require('atem-connection'));}catch{throw Error('ATEM control is unavailable in this standalone helper. Use the ptzIP desktop app with bundled ATEM support.');}atemManager=createAtemManager(Atem);}
 return atemManager.atemFor(ip);
}
// The switcher's own state says what this model has; without state (not yet received) the command is sent as asked.
async function runAtem(atem,c) {
 const s=atem.state;
 const need=(list,index,what)=>{if(s&&(!list||list[index]===undefined||list[index]===null)){const e=Error(`unsupported on this model: ${what}`);e.unsupported=true;throw e;}};
 const me=s&&c.me!==undefined?s.video.mixEffects[c.me]:undefined;
 if(c.me!==undefined)need(s&&s.video.mixEffects,c.me,`M/E ${c.me+1}`);
 if(c.op==='program')return atem.changeProgramInput(c.input,c.me);
 if(c.op==='preview')return atem.changePreviewInput(c.input,c.me);
 if(c.op==='cut')return atem.cut(c.me);
 if(c.op==='auto')return atem.autoTransition(c.me);
 if(c.op==='ftb')return atem.fadeToBlack(c.me);
 if(c.op==='usk'){need(me&&me.upstreamKeyers,c.key,`upstream key ${c.key+1}`);return atem.setUpstreamKeyerOnAir(c.onAir,c.me,c.key);}
 if(c.op==='style'){
  await atem.setTransitionStyle({nextStyle:ATEM_STYLES[c.style]},c.me);
  if(c.rate===undefined)return;
  if(c.style==='mix')return atem.setMixTransitionSettings({rate:c.rate},c.me);
  if(c.style==='dip')return atem.setDipTransitionSettings({rate:c.rate},c.me);
  if(c.style==='wipe')return atem.setWipeTransitionSettings({rate:c.rate},c.me);
  if(c.style==='dve')return atem.setDVETransitionSettings({rate:c.rate},c.me);
  return atem.setStingerTransitionSettings({mixRate:c.rate},c.me);
 }
 if(c.op==='next'){
  c.keys.forEach((on,i)=>{if(on)need(me&&me.upstreamKeyers,i,`upstream key ${i+1}`);});
  return atem.setTransitionStyle({nextSelection:[...(c.bkgd?[1]:[]),...c.keys.flatMap((on,i)=>on?[2<<i]:[])]},c.me);
 }
 if(c.op==='dsk'||c.op==='dskTie'){
  need(s&&s.video.downstreamKeyers,c.key,`downstream key ${c.key+1}`);
  return c.op==='dsk'?atem.setDownstreamKeyOnAir(c.onAir,c.key):atem.setDownstreamKeyTie(c.tie,c.key);
 }
 if(c.op==='aux'){need(s&&s.video.auxilliaries,c.bus,`aux ${c.bus+1}`);return atem.setAuxSource(c.input,c.bus);}
 if(c.op==='supersource'){
  need(s&&s.video.superSources,0,'SuperSource');
  const layout=c.layout?SUPERSOURCE_LAYOUTS[c.layout]:null;
  for(let i=0;i<c.boxes.length;i++)await atem.setSuperSourceBoxSettings({enabled:true,source:c.boxes[i],...(layout?layout[i]:{})},i,0);
  if(layout)for(let i=c.boxes.length;i<4;i++)await atem.setSuperSourceBoxSettings({enabled:false},i,0);
  return;
 }
 if(c.op==='mediaPlayer'){need(s&&s.media.players,c.player,`media player ${c.player+1}`);return atem.setMediaPlayerSource({sourceType:1,stillIndex:c.still},c.player);}
 if(c.op==='audio'){
  if(s&&s.fairlight){
   need(s.fairlight.inputs,c.input,`audio input ${c.input}`);
   const props={...(c.gain===undefined?{}:{faderGain:Math.round(c.gain*100)}),...(c.mix===undefined?{}:{mixOption:{off:1,on:2,afv:4}[c.mix]})};
   for(const source of Object.keys(s.fairlight.inputs[c.input].sources||{}))await atem.setFairlightAudioMixerSourceProps(c.input,source,props);
   return;
  }
  if(s&&!s.audio)need(null,0,'audio mixer');
  if(s)need(s.audio.channels,c.input,`audio input ${c.input}`);
  return atem.setClassicAudioMixerInputProps(c.input,{...(c.gain===undefined?{}:{gain:Math.max(-60,Math.min(6,c.gain))}),...(c.mix===undefined?{}:{mixOption:{off:0,on:1,afv:2}[c.mix]})});
 }
 if(c.op==='stream'){if(s&&!s.streaming)need(null,0,'streaming');return c.on?atem.startStreaming():atem.stopStreaming();}
 if(s&&!s.recording)need(null,0,'recording');
 return c.on?atem.startRecording():atem.stopRecording();
}
async function performAtem(data,getAtem=atemFor) {
 const command=validateAtemRequest(data),atem=await getAtem(command.ip);
 try{await runAtem(atem,command);}catch(e){if(e&&e.unsupported)throw e;throw Error(`ATEM ${command.ip} did not confirm ${command.op}: ${e&&e.message||e}`);}
 return {ok:true};
}
// Camera tools for the ptzIP inspector. Each acts on one private address the user picked; none of them is part of discovery.
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const camIp=data=>{if(!data||!ipOK(data.ip))throw Error('Camera IP must be a private IPv4 address.');return data.ip;};
const LOGIN_NEEDED=ip=>`Camera ${ip} asked for its login. Open it in the browser and sign in there, or allow control without a login in the camera's own settings.`;
async function awCommand(ip,script,cmd,fetcher=fetch){
 let r;try{r=await fetcher(`http://${ip}/cgi-bin/${script}?cmd=${encodeURIComponent(cmd)}&res=1`,{signal:AbortSignal.timeout(PTZ_TIMEOUT_MS),redirect:'error'});}catch{throw Error(`Camera ${ip} did not answer within 3 seconds. Check its address and network.`);}
 if(r.status===401||r.status===403)throw Error(LOGIN_NEEDED(ip));
 if(!r.ok)throw Error(`Camera ${ip} refused the command (HTTP ${r.status}).`);
 const text=String(await r.text()).trim().slice(0,120);
 if(/^ER[123]/i.test(text))throw Error(`This camera model does not accept that setting (it answered ${text}).`);
 return text;
}
// Identify: light the tally lamp for three seconds, then put it out. A lamp that is already lit may mean the camera is live, so it is never touched.
const TALLY_BUSY='This camera\'s tally light is already on, so it may be live. ptzIP left it alone.';
const TALLY_UNKNOWN='The camera did not report its tally light, so ptzIP did not flash it. Check that tally is enabled in the camera\'s settings.';
async function identifyCamera(data,fetcher=fetch,wait=sleep,visca=viscaExchange){
 const ip=camIp(data);
 if(typeof data.protocol==='string'&&/^(visca|sony)/i.test(data.protocol)){
  const now=await visca(ip,[0x81,9,0x7e,1,0x0a,0xff],{inquiry:true});
  if(now[2]===2)throw Error(TALLY_BUSY);if(now[2]!==3)throw Error(TALLY_UNKNOWN);
  await visca(ip,[0x81,1,0x7e,1,0x0a,0,2,0xff]);
  try{await wait(3000);}finally{await visca(ip,[0x81,1,0x7e,1,0x0a,0,3,0xff]);}
  return {ok:true,seconds:3};
 }
 const now=await awCommand(ip,'aw_ptz','#DA',fetcher);
 if(/^dA1/i.test(now))throw Error(TALLY_BUSY);if(!/^dA0/i.test(now))throw Error(TALLY_UNKNOWN);
 const lit=await awCommand(ip,'aw_ptz','#DA1',fetcher);
 try{await wait(3000);}finally{await awCommand(ip,'aw_ptz','#DA0',fetcher);}
 if(!/^dA1/i.test(lit))throw Error(TALLY_UNKNOWN);
 return {ok:true,seconds:3};
}
// One still picture, read from the camera's own web service. Nothing is changed on the camera.
const SNAPSHOT_PATHS={Panasonic:['/cgi-bin/camera?resolution=640'],Sony:['/oneshotimage.jpg'],Canon:['/-wvhttp-01-/image.cgi'],PTZOptics:['/snapshot.jpg'],BirdDog:['/snapshot.jpg']};
async function cameraSnapshot(data,fetcher=fetch){
 const ip=camIp(data),port=data.port===undefined?80:data.port;
 if(!whole(port,1,65535))throw Error('Camera port must be from 1 to 65535.');
 const paths=SNAPSHOT_PATHS[data.brand]||[...new Set(Object.values(SNAPSHOT_PATHS).flat())];let login=false,answered=false;
 for(const path of paths){
  let r;try{r=await fetcher(`http://${ip}:${port}${path}`,{signal:AbortSignal.timeout(PTZ_TIMEOUT_MS),redirect:'error'});}catch{continue;}
  answered=true;if(r.status===401||r.status===403){login=true;continue;}if(!r.ok)continue;
  const bytes=Buffer.from(await r.arrayBuffer());
  if(bytes.length>3&&bytes.length<=4*1024*1024&&bytes[0]===0xff&&bytes[1]===0xd8)return {ok:true,image:'data:image/jpeg;base64,'+bytes.toString('base64')};
 }
 throw Error(login?LOGIN_NEEDED(ip):answered?`Camera ${ip} did not offer a still picture ptzIP can read. Use Open in Browser to see its picture.`:`Camera ${ip} did not answer within 3 seconds. Check its address and network.`);
}
// Picture settings on Panasonic AW cameras (aw_cam): white balance, iris mode and gain mode.
const CCU_COMMANDS={whiteBalance:{auto:'OAW:0','3200K':'OAW:4','5600K':'OAW:5'},iris:{auto:'ORS:1',manual:'ORS:0'},gain:{auto:'OGU:80','0dB':'OGU:08'}};
function validateCcuRequest(data){
 const ip=camIp(data),group=Object.prototype.hasOwnProperty.call(CCU_COMMANDS,data.setting)?CCU_COMMANDS[data.setting]:null;
 if(!group)throw Error('Setting must be whiteBalance, iris or gain.');
 if(!Object.prototype.hasOwnProperty.call(group,data.value))throw Error(`${data.setting} must be one of: ${Object.keys(group).join(', ')}.`);
 return {ip,sent:group[data.value]};
}
async function cameraCcu(data,fetcher=fetch){const {ip,sent}=validateCcuRequest(data);return {ok:true,sent,reply:await awCommand(ip,'aw_cam',sent,fetcher)};}
// Stream address: only reported when the camera's RTSP port answers; the path is the maker's usual one, not read from the camera.
const RTSP_PATHS={Panasonic:'/mediainput/h264/stream_1',Sony:'/video1',PTZOptics:'/1'};
async function cameraStreams(data,check=ping){
 const ip=camIp(data),open=(await check(ip,554)).open,path=RTSP_PATHS[data.brand];
 return {ok:true,rtsp:open,url:open?`rtsp://${ip}:554${path||'/'}`:'',usual:!!path};
}
// What the real desk is doing, read from the open connection. Nothing is sent to the switcher.
function atemSnapshot(ip,state) {
 if(!state)throw Error(`not connected: ATEM ${ip} has not reported its state yet.`);
 const name=(names,status)=>status?names[status.state]||'unknown':null;
 return {ok:true,ip,connected:true,model:String(state.info&&state.info.productIdentifier||''),
  mixEffects:(state.video.mixEffects||[]).filter(Boolean).map(m=>({me:m.index,program:m.programInput,preview:m.previewInput,inTransition:!!(m.transitionPosition&&m.transitionPosition.inTransition),
   keysOnAir:(m.upstreamKeyers||[]).map(k=>!!(k&&k.onAir)),fadeToBlack:{on:!!(m.fadeToBlack&&m.fadeToBlack.isFullyBlack),inTransition:!!(m.fadeToBlack&&m.fadeToBlack.inTransition)},
   style:Object.keys(ATEM_STYLES).find(k=>ATEM_STYLES[k]===(m.transitionProperties&&m.transitionProperties.nextStyle))||null,
   next:{bkgd:!!(m.transitionProperties&&m.transitionProperties.nextSelection.includes(1)),keys:(m.upstreamKeyers||[]).map((_,i)=>!!(m.transitionProperties&&m.transitionProperties.nextSelection.includes(2<<i)))}})),
  dsk:(state.video.downstreamKeyers||[]).map((k,key)=>({key,onAir:!!(k&&k.onAir),tie:!!(k&&k.properties&&k.properties.tie)})),
  aux:(state.video.auxilliaries||[]).map(v=>v===undefined?null:v),
  stream:{supported:!!state.streaming,state:name({1:'idle',2:'connecting',4:'streaming',32:'stopping'},state.streaming&&state.streaming.status),on:!!(state.streaming&&state.streaming.status&&state.streaming.status.state===4)},
  record:{supported:!!state.recording,state:name({0:'idle',1:'recording',128:'stopping'},state.recording&&state.recording.status),on:!!(state.recording&&state.recording.status&&state.recording.status.state===1)}};
}
async function atemState(ip,getAtem=atemFor) {
 if(!ipOK(ip))throw Error('ATEM IP must be a private IPv4 address.');
 return atemSnapshot(ip,(await getAtem(ip)).state);
}
function atemConnections(manager=atemManager){return {ok:true,switchers:manager?[...manager.connections].map(([ip,e])=>({ip,connected:!!e.connected,error:e.lastError||''})):[]};}
// Live push for RigRunner (WebSocket on /ws). A client sends {"watch":{"atem":["<ip>"]}} and receives the desk state whenever it changes.
const WS_MAX_CLIENTS=8,WS_MAX_WATCH=8;
const wsAccept=key=>crypto.createHash('sha1').update(key+'258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
function wsFrame(text,op=1){const p=Buffer.from(text);let h;if(p.length<126)h=Buffer.from([0x80|op,p.length]);else if(p.length<65536){h=Buffer.alloc(4);h[0]=0x80|op;h[1]=126;h.writeUInt16BE(p.length,2);}else{h=Buffer.alloc(10);h[0]=0x80|op;h[1]=127;h.writeBigUInt64BE(BigInt(p.length),2);}return Buffer.concat([h,p]);}
// Reads one complete frame sent by a browser (always masked, at most 64 kB here). Returns null until the whole frame has arrived.
function wsParse(buf){
 if(buf.length<2)return null;let len=buf[1]&0x7f,o=2;
 if(!(buf[1]&0x80)||len===127)return {op:8,text:'',size:buf.length};
 if(len===126){if(buf.length<4)return null;len=buf.readUInt16BE(2);o=4;}
 if(buf.length<o+4+len)return null;
 const data=Buffer.alloc(len);for(let i=0;i<len;i++)data[i]=buf[o+4+i]^buf[o+(i&3)];
 return {op:buf[0]&0x0f,text:data.toString('utf8'),size:o+4+len};
}
function createPushHub(getAtem=atemFor){
 const watchers=new Map(),wired=new WeakSet();
 const push=(ip,message)=>{for(const client of watchers.get(ip)||[])client.send({type:'atem',ip,...message});};
 const snapshot=(ip,atem)=>{try{const {ok,...state}=atemSnapshot(ip,atem.state);return {connected:true,state};}catch{return {connected:true,state:null};}};
 async function watch(client,ips){
  if(!Array.isArray(ips)||ips.length>WS_MAX_WATCH||ips.some(ip=>!ipOK(ip)))throw Error(`Watch up to ${WS_MAX_WATCH} private IPv4 ATEM addresses.`);
  for(const set of watchers.values())set.delete(client);
  for(const ip of ips){
   if(!watchers.has(ip))watchers.set(ip,new Set());watchers.get(ip).add(client);
   Promise.resolve().then(()=>getAtem(ip)).then(atem=>{
    if(!wired.has(atem)){wired.add(atem);let timer=null;
     atem.on('stateChanged',()=>{if(timer)return;timer=setTimeout(()=>{timer=null;push(ip,snapshot(ip,atem));},50);});
     atem.on('disconnected',()=>push(ip,{connected:false}));atem.on('connected',()=>push(ip,snapshot(ip,atem)));}
    if(watchers.get(ip)?.has(client))client.send({type:'atem',ip,...snapshot(ip,atem)});
   }).catch(e=>{if(watchers.get(ip)?.has(client))client.send({type:'atem',ip,connected:false,error:String(e&&e.message||e)});});
  }
 }
 const leave=client=>{for(const set of watchers.values())set.delete(client);};
 return {watch,leave,watchers};
}
const pushHub=createPushHub(),wsClients=new Set();
function wsUpgrade(req,socket){
 const deny=(code,reason)=>{noteRefusal(req,reason);socket.end(`HTTP/1.1 ${code} Refused\r\nConnection: close\r\n\r\n`);};
 const refused=refusalReason(req.headers.host,req.headers.origin);if(refused)return deny(403,refused);
 const url=new URL(req.url,'http://127.0.0.1:3344'),key=req.headers['sec-websocket-key'];
 if(url.pathname!=='/ws'||!key)return deny(404,'method');
 const given=url.searchParams.get('token');if(given!==token)return deny(401,given?'token':'no-token');
 if(wsClients.size>=WS_MAX_CLIENTS)return deny(503,'method');
 socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${wsAccept(key)}\r\n\r\n`);
 const client={send:o=>{try{socket.write(wsFrame(JSON.stringify(o)));}catch{}}};let pending=Buffer.alloc(0);
 const close=()=>{wsClients.delete(client);pushHub.leave(client);socket.destroy();};
 wsClients.add(client);socket.on('close',close);socket.on('error',close);
 client.send({type:'hello',version:HELPER_VERSION,watch:'send {"watch":{"atem":["<ip>"]}}'});
 socket.on('data',chunk=>{
  pending=Buffer.concat([pending,chunk]);if(pending.length>65536)return close();
  for(let f=wsParse(pending);f;f=wsParse(pending)){
   pending=pending.subarray(f.size);
   if(f.op===8)return close();
   if(f.op===9){socket.write(wsFrame(f.text,10));continue;}
   if(f.op!==1)continue;
   let message;try{message=JSON.parse(f.text);}catch{client.send({type:'error',error:'Send JSON.'});continue;}
   if(message&&message.watch)pushHub.watch(client,message.watch.atem||[]).catch(e=>client.send({type:'error',error:e.message}));
  }
 });
}
function capabilities() {
 return {ok:true,version:HELPER_VERSION,protocols:{'panasonic-aw':PTZ_OPS,visca:PTZ_OPS,atem:ATEM_OPS},push:{path:'/ws?token=<pairing token>',watch:'{"watch":{"atem":["<ip>"]}}'},switchers:'one live connection per ATEM address; several desks at once',
  notes:{presets:'count from 1',indexes:'me, key, bus, player and still count from 0',gain:'decibels',rate:'frames',layouts:Object.keys(SUPERSOURCE_LAYOUTS)}};
}
let busy = false;
if(require.main!==module){module.exports={udpSearch,pinnedSend,newDiag,panasonicRequest,parsePanasonic,panasonicValidate,panasonicLink,panasonicSetRequest,panasonicConfirm,parsePanasonicAck,panasonicApply,parseSony,SONY_ENQ,parseMdns,mdnsQuery,TRUSTED_ORIGINS,PTZ_TIMEOUT_MS,validatePtzRequest,recallPtzPreset,validateAtemRequest,createAtemManager,performAtem,atemSnapshot,atemState,capabilities,HELPER_VERSION,refusalReason,noteRefusal,viscaPacket,viscaExchange,identifyCamera,cameraSnapshot,validateCcuRequest,cameraCcu,cameraStreams,atemConnections,wsFrame,wsParse,wsAccept,createPushHub};}else http.createServer(async(req,res)=>{
 const origin=req.headers.origin;
 const refused=refusalReason(req.headers.host,origin);
 if(refused){noteRefusal(req,refused);res.writeHead(403,{'Content-Type':'text/plain','Cache-Control':'no-store'});res.end(`ptzIP refused this request (${refused}).`);return;}
 const headers={'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'Content-Type, X-Camera-Token','Access-Control-Allow-Methods':'GET, POST, OPTIONS','Access-Control-Allow-Private-Network':'true','Content-Type':'application/json','Cache-Control':'no-store'};
 if(req.method==='OPTIONS'){res.writeHead(204,headers);res.end();return;}
 res.writeHead(200,headers); const reply=x=>res.end(JSON.stringify(x));
 if(req.headers['x-camera-token']!==token){noteRefusal(req,req.headers['x-camera-token']?'token':'no-token');reply({error:'Invalid companion token.'});return;}
 const control=async run=>{try{reply(await run());}catch(e){reply({ok:false,error:e.message});}};
 if(req.method==='GET'){
  const url=new URL(req.url,'http://127.0.0.1:3344');
  if(url.pathname==='/capabilities'){reply(capabilities());return;}
  if(url.pathname==='/atem/state'){await control(()=>atemState(url.searchParams.get('ip')));return;}
  if(url.pathname==='/atem/connections'){reply(atemConnections());return;}
 }
 if(req.method!=='POST'){noteRefusal(req,'method');reply({error:'POST required.'});return;}
 let raw=''; for await(const chunk of req){raw+=chunk;if(raw.length>4096){reply({error:'Request too large.'});return;}}
 let data;try{data=JSON.parse(raw);}catch{reply({error:'Invalid JSON.'});return;}
 try {
 if(req.url==='/health'){reply({connected:true,networks:connectedNetworks(),version:HELPER_VERSION,capabilities:['panasonic-network','ptz-recall','ptz-control','ptz-visca','atem','atem-state','atem-multi','push','camera-identify','camera-snapshot','camera-ccu','camera-streams','ndi'],refusals});return;}
 if(req.url==='/ping'){if(!ipOK(data.ip)||!Number.isInteger(data.port)||data.port<1||data.port>65535)throw Error('Invalid private IPv4 address or port.');reply(await ping(data.ip,data.port));return;}
 if(req.url==='/scan'){
 if(busy)throw Error('A scan is already running.');
 const target=String(data.target||data.subnet||'').trim();
 const networks=target?[]:connectedNetworks();
 if(!target&&!networks.length)throw Error('No connected private IPv4 networks found. Connect Ethernet or Wi-Fi to your camera switch, or enter a private IP range.');
 const targets=target?parseTarget(target):[...new Set(networks.flatMap(n=>[n.address,...parseTarget(n.target)]))];
 const ports=data.ports||[80,443];if(!Array.isArray(ports)||ports.length<1||ports.length>16||ports.some(p=>!Number.isInteger(p)||p<1||p>65535))throw Error('Choose up to 16 valid ports.');
 busy=true;try{const diagnostics={panasonic:newDiag(),sony:newDiag()};const [announced,...lists]=await Promise.all([onvif(),panasonic(diagnostics.panasonic),sony(diagnostics.sony),mdns()]);const rank=x=>x.protocol==='Panasonic EasyIP'?2:x.brand==='Panasonic'?1:0;const all=lists.flat();const ndi=all.filter(x=>x.ndi);const pana=all.filter(x=>!x.ndi).sort((x,y)=>rank(x)-rank(y));const ips=target?targets:[...new Set([...targets,...announced.keys()])];const devices=[];let index=0;await Promise.all(Array.from({length:24},async()=>{while(index<ips.length){const ip=ips[index++];for(const p of ports){const c=await inspect(ip,p,announced.get(ip)||'');if(c){devices.push(c);break;}}}}));const panaRows=await Promise.all(pana.filter(p=>!target||targets.includes(p.ip)).map(announcedCamera));for(const c of panaRows){const i=devices.findIndex(d=>d.ip===c.ip);if(i>=0)devices[i]={...devices[i],...c,brand:devices[i].brand==='Panasonic'&&c.brand==='Sony'?'Panasonic':c.brand,latency:devices[i].latency,status:devices[i].status};else devices.push(c);}for(const n of ndi){const d=devices.find(x=>x.ip===n.ip);if(d)d.ndi=n.ndi;else if(n.brand&&(!target||targets.includes(n.ip)))devices.push(await announcedCamera(n));}reply({devices,networks,diagnostics});}finally{busy=false;}return;}
 if(req.url==='/add'){if(!ipOK(data.ip)||!Number.isInteger(data.port)||data.port<1||data.port>65535)throw Error('Enter a private IPv4 address and valid port.');let c=await inspect(data.ip,data.port,'',true);const diagnostics={panasonic:newDiag(),sony:newDiag()};if(!c){const p=(await Promise.all([panasonic(diagnostics.panasonic),sony(diagnostics.sony),mdns()])).flat().filter(x=>x.ip===data.ip&&(!x.ndi||x.brand)).sort((x,y)=>(y.protocol==='Panasonic EasyIP')-(x.protocol==='Panasonic EasyIP'))[0];if(p)c=await announcedCamera(p);}reply({devices:c?[c]:[],diagnostics});return;}
 if(req.url==='/panasonic/network'){if(busy)throw Error('Wait for the current scan to finish, then try again.');const want=panasonicValidate(data);busy=true;try{reply(await panasonicApply(want));}finally{busy=false;}return;}
 if(req.url==='/ptz'){await control(()=>recallPtzPreset(data));return;}
 if(req.url==='/atem'){await control(()=>performAtem(data));return;}
 if(req.url==='/camera/identify'){await control(()=>identifyCamera(data));return;}
 if(req.url==='/camera/snapshot'){await control(()=>cameraSnapshot(data));return;}
 if(req.url==='/camera/ccu'){await control(()=>cameraCcu(data));return;}
 if(req.url==='/camera/streams'){await control(()=>cameraStreams(data));return;}
 throw Error('Unsupported action.');
 }catch(e){reply({error:e.message,...(e.details?{details:e.details}:{})});}
}).on('upgrade',wsUpgrade).on('error',e=>{console.error(e.code==='EADDRINUSE'?'ptzIP companion could not start: another program is already using 127.0.0.1:3344. Quit any other ptzIP or RigRunner helper, then reopen ptzIP.':`ptzIP companion could not start: ${e.message}`);process.exit(e.code==='EADDRINUSE'?48:1);}).listen(3344,'127.0.0.1',()=>console.log(`ptzIP companion listening on 127.0.0.1:3344\nTrusted origins: ${[...allowedOrigins].join(', ')}\nPairing token (paste into ptzIP or RigRunner): ${token}\nDiscovery and TCP checks are read-only. Camera settings change only when you confirm a Panasonic address change in ptzIP. RigRunner can recall PTZ presets and control ATEM switchers.`));
