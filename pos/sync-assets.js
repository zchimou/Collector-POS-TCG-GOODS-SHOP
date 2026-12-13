/* Content-addressed cover cache and the last small, image-free sync baseline. */
window.POSAssets=(()=>{
 const memory=new Map(),hashes=new Map(),persisted=new Set();let database,ready=false;
 function db(){if(!database)database=new Promise((resolve,reject)=>{const r=indexedDB.open('TCGshop-Standalone-sync-assets',1);r.onupgradeneeded=()=>{r.result.createObjectStore('images');r.result.createObjectStore('baselines');};r.onerror=()=>{database=null;reject(r.error);};r.onblocked=()=>{database=null;reject(Error('图片缓存被其他窗口占用'));};r.onsuccess=()=>resolve(r.result);});return database;}
 async function access(store,key,value){const d=await db();return new Promise((resolve,reject)=>{const t=d.transaction(store,value===undefined?'readonly':'readwrite'),s=t.objectStore(store),r=value===undefined?s.get(key):s.put(value,key);t.oncomplete=()=>resolve(r.result);t.onabort=()=>reject(t.error||Error('缓存保存失败'));t.onerror=()=>{};});}
 async function hash(data){if(hashes.has(data))return hashes.get(data);const bytes=Uint8Array.from(atob(data.split(',')[1]),c=>c.charCodeAt(0)),id=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');hashes.set(data,id);return id;}
 async function remember(id,data){if(await hash(data)!==id)throw Error('商品图片校验失败');await access('images',id,data);memory.set(id,data);persisted.add(id);return data;}
 async function prepare(payload){const result=JSON.parse(JSON.stringify(payload));for(const p of result.ledger.products){if(!p.cover)continue;if(p.cover.startsWith('asset:'))continue;const data=p.cover,id=await hash(data);if(!memory.has(id)){const cached=await access('images',id);if(cached!==data)await remember(id,data);else{memory.set(id,data);persisted.add(id);}}p.cover='asset:'+id;}return result;}
 async function hydrate(payload,load){if(!payload)return null;const result=JSON.parse(JSON.stringify(payload));for(const p of result.ledger.products){if(!p.cover?.startsWith('asset:'))continue;const id=p.cover.slice(6);let data=memory.get(id)||await access('images',id);if(data&&await hash(data)!==id)data=null;if(!data)data=await remember(id,await load(id));else{memory.set(id,data);persisted.add(id);}p.cover=data;}return result;}
 const ids=p=>new Set((p?.ledger.products||[]).filter(p=>p.cover?.startsWith('asset:')).map(p=>p.cover.slice(6)));
 async function upload(payload,remote,put){const existing=ids(remote);for(const id of ids(payload))if(!existing.has(id)){const data=memory.get(id)||await access('images',id);if(!data)throw Error('缺少商品图片，请重新选择封面');await put(id,data);}}
 // The active shop already owns these rows. Keep just one copy on disk,
 // without changing exports, sync payloads or the in-memory working view.
 const rows=['orders','movements','expenses','stocktakes'];
 function serialize(ledger){
  const shop=ledger.shops?.find(b=>b.id===ledger.activeShopId);
  let stored=ledger;
  if(shop&&rows.every(k=>Array.isArray(ledger[k])&&(ledger[k]===shop[k]||JSON.stringify(ledger[k])===JSON.stringify(shop[k])))){
   stored={...ledger,localRowsFromShop:shop.id};
   for(const k of rows)delete stored[k];
  }
  return JSON.stringify(stored,(key,value)=>{if(key==='cover'&&typeof value==='string'&&value.startsWith('data:image/jpeg;base64,')){const id=hashes.get(value);if(id&&persisted.has(id))return 'asset:'+id;}return value;});
 }
 function expand(ledger){
  if(ledger?.localRowsFromShop===undefined)return ledger;
  const shop=ledger.shops?.find(b=>b.id===ledger.activeShopId);
  if(!shop||shop.id!==ledger.localRowsFromShop||rows.some(k=>!Array.isArray(shop[k])||ledger[k]!==undefined))throw Error('本机账本的店铺记录不完整');
  for(const k of rows)ledger[k]=shop[k];
  delete ledger.localRowsFromShop;
  return ledger;
 }
 return {prepare,hydrate,upload,serialize,expand,cacheCover:async data=>remember(await hash(data),data),cacheLedger:ledger=>prepare({ledger}),baseline:(key,value)=>access('baselines',key,value),isReady:()=>ready,finishBoot:()=>{ready=true;}};
})();
