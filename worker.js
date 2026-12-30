// The unlisted link grants a single open tab access. Never persist the key,
// plaintext responses or a list of assets in Cache Storage.
const scope=self.registration.scope, catalog='01c39441c4a68a463979d80316d2b2c0.bin';
const sessions=new Map(),pending=new Map();
const text=new TextEncoder();
self.addEventListener('install',e=>e.waitUntil(self.skipWaiting()));
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
const allowed=url=>url.split(/[?#]/)[0]===scope||url.split(/[?#]/)[0]===scope+'index.html';
async function unpack(key,name,file,gzip){
 const addr=scope+'pack/'+file;
 const req=await fetch(addr,{credentials:'omit',referrerPolicy:'no-referrer',redirect:'error'});
 if(!req.ok)throw new Error('Asset unavailable ('+req.status+').');
 const bytes=await req.arrayBuffer();
 const body=await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.slice(0,12),additionalData:text.encode(name)},key,bytes.slice(12));
 return gzip?new Response(body).body.pipeThrough(new DecompressionStream('gzip')):body;
}
async function accept(event){
 const {id,password}=event.data;
 if(!allowed(event.source.url)||!/^[a-f0-9]{32}$/.test(id)||!/^[\w-]{43}$/.test(password))return;
 const reply=event.ports[0];
 try{
  const bytes=Uint8Array.from(atob(password.replaceAll('-','+').replaceAll('_','/')+'='),x=>x.charCodeAt(0));
  const key=await crypto.subtle.importKey('raw',bytes,'AES-GCM',false,['decrypt']);
  const items=await new Response(await unpack(key,'catalog',catalog,false)).json();
  const data={key,items,client:event.source.id};
  sessions.set(id,data);
  pending.get(id)?.resolve(data);
  reply?.postMessage({ok:true});
 }catch(error){
  reply?.postMessage({error:error.name==='OperationError'?'This link could not open the collection. Use the full personal link.':error.message});
 }
}
self.addEventListener('message',event=>{
 if(event.data?.type==='open')event.waitUntil(accept(event));
 if(event.data?.type==='close'&&sessions.get(event.data.id)?.client===event.source.id)sessions.delete(event.data.id);
});
async function getTab(id){
 const session=sessions.get(id);
 if(session)return session;
 if(pending.has(id))return pending.get(id).promise;
 let resolve,reject;
 const promise=new Promise((yes,no)=>{resolve=yes;reject=no});
 const timer=setTimeout(()=>reject(Error('Reopen the original link.')),13000);
 pending.set(id,{promise,resolve});
 try{
  const pages=await self.clients.matchAll({type:'window',includeUncontrolled:true});
  for(const page of pages)if(allowed(page.url))page.postMessage({type:'wake',id});
  return await promise;
 }finally{clearTimeout(timer);pending.delete(id)}
}
const mime={html:'text/html; charset=utf-8',css:'text/css',js:'text/javascript',mjs:'text/javascript',json:'application/json',png:'image/png',webp:'image/webp',jpg:'image/jpeg',jpeg:'image/jpeg',gif:'image/gif',svg:'image/svg+xml',woff2:'font/woff2',mp4:'video/mp4',webm:'video/webm',glb:'model/gltf-binary',txt:'text/plain',glsl:'text/plain',wav:'audio/wav',ogg:'audio/ogg'};
async function asset(request,id,name){
 try{
  if(!['GET','HEAD'].includes(request.method))return new Response('Personal preview is read only.',{status:405});
  const {key,items}=await getTab(id);
  if(name.endsWith('/'))name+='index.html';
  if(!Object.hasOwn(items,name))return new Response('Asset not included in this build.',{status:404});
  const [file,gzip]=items[name];
  const type=name.endsWith('/sheet')?'image/webp':name.startsWith('api/')?'application/json':mime[name.split('.').at(-1)]||'application/octet-stream';
  const headers={'Content-Type':type,'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin'};
  if(type.startsWith('text/html')){
   headers['Content-Security-Policy']="default-src 'self' data: blob:; script-src 'self' 'unsafe-inline' blob: 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; connect-src 'self' data: blob:; object-src 'none'; frame-ancestors 'self'; base-uri 'none'; form-action 'none'";
  }
  if(request.method==='HEAD')return new Response(null,{headers});
  const data=await unpack(key,name,file,gzip);
  const range=request.headers.get('Range');
  if(range){
   const raw=await new Response(data).arrayBuffer(),size=raw.byteLength;
   const match=/^bytes=(\d*)-(\d*)$/.exec(range);
   if(!match||!match[1]&&!match[2])return new Response(null,{status:416});
   const start=match[1]?+match[1]:Math.max(0,size-Number(match[2]));
   const end=match[1]&&match[2]?Math.min(size-1,+match[2]):size-1;
   if(start>end)return new Response(null,{status:416});
   return new Response(raw.slice(start,end+1),{status:206,headers:{...headers,'Accept-Ranges':'bytes','Content-Length':String(end-start+1),'Content-Range':'bytes '+start+'-'+end+'/'+size}});
  }
  return new Response(data,{headers});
 }catch(err){return new Response('Reopen the full Studio link. '+err.message,{status:503})}
}
self.addEventListener('fetch',event=>{
 const url=new URL(event.request.url);
 if(!url.href.startsWith(scope+'view/'))return;
 const match=/^view\/([0-9a-f]{32})\/(.+)$/.exec(url.pathname.slice(new URL(scope).pathname.length));
 if(match)event.respondWith(asset(event.request,match[1],decodeURIComponent(match[2])));
});
