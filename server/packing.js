'use strict';
const fs=require('fs'),path=require('path'),{createAdminSession,fail}=require('./admin-session');
const {readBody}=require('./sync-http'),pickups=require('./pickups'),pickupCore=require('./pickup-core');
const base='/api/packing';
function createPacking(store){
 const {admin,csrf,login,logout}=createAdminSession(store,{base,cookieName:'tcgshop_standalone_packing_session',csrfHeader:'x-packing-csrf',denied:'此打包页面仅允许管理员账号使用'});
 const assets={'/':'index.html','/app.js':'app.js','/style.css':'style.css','/voucher.js':'voucher.js','/store-logo.svg':'store-logo.svg','/vendor/zxing-browser-0.2.1.min.js':'vendor/zxing-browser-0.2.1.min.js'};
 const common={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"};
 function send(res,status,data,extra={}){res.writeHead(status,{...common,'Content-Type':'application/json; charset=utf-8',...extra});res.end(JSON.stringify(data));}
 return async function handle(req,res){
  const pathname=String(req.url||'').split('?')[0];if(pathname!==base&&!pathname.startsWith(base+'/'))return false;
  try{
   const suffix=pathname.slice(base.length)||'/';
   if(req.method==='GET'&&assets[suffix]){const name=assets[suffix],mime=name.endsWith('.svg')?'image/svg+xml':name.endsWith('.css')?'text/css':name.endsWith('.js')?'application/javascript':'text/html';res.writeHead(200,{...common,'Content-Type':mime+(mime.startsWith('image/')?'':'; charset=utf-8')});res.end(fs.readFileSync(path.join(__dirname,'packing-web',name)));return true;}
   if(suffix==='/login'&&req.method==='POST'){
    const result=await login(req);send(res,200,result.data,{'Set-Cookie':result.cookie});return true;
   }
   const {session,user}=admin(req);
   const image=/^\/images\/([a-f0-9]{64})$/.exec(suffix);
   if(image&&req.method==='GET'){
    if(!store.read().data.ledger.products.some(p=>!p.deleted&&p.cover==='asset:'+image[1]))fail('商品封面不存在',404);
    const bytes=Buffer.from(store.imageGet(image[1]).split(',')[1],'base64');
    res.writeHead(200,{...common,'Content-Type':'image/jpeg','Content-Length':bytes.length,'Cache-Control':'private, max-age=86400, immutable'});res.end(bytes);return true;
   }
   if(suffix==='/data'&&req.method==='GET'){
    const s=store.read().data.ledger;
    const products=s.products.filter(p=>!p.deleted).map(p=>({sku:p.sku,name:p.name,price:p.price,cover:p.cover?.startsWith('asset:')?base+'/images/'+p.cover.slice(6):'',inventory:Object.fromEntries(s.shops.map(b=>{const stock=b.inventory[p.id].stock,reserved=pickupCore.reserved(s.pickups,b.id,p.sku);return [b.id,{stock,reserved,available:Math.max(0,stock-reserved)}];}))}));
    send(res,200,{user:{id:user.id,name:user.name},csrf:session.csrf,shops:s.shops.map(({id,name})=>({id,name})),products,orders:(s.pickups||[]).slice().sort((a,b)=>Date.parse(b.time)-Date.parse(a.time)).slice(0,200)});return true;
   }
   if(suffix==='/orders'&&req.method==='POST'){
    csrf(req,session);const b=await readBody(req,512000);
    // The authenticated administrator is the actor; client-supplied roles and account IDs are ignored.
    admin(req);const result=pickups.handle(store,{action:'create',actorId:user.id,id:b.id,shopId:b.shopId,note:b.note,lines:b.lines,raffleCode:b.raffleCode});send(res,200,result);return true;
   }
   if((suffix==='/cancel'||suffix==='/raffle')&&req.method==='POST'){
    csrf(req,session);const b=await readBody(req,8192);admin(req);const row=store.read().data.ledger.pickups.find(r=>r.id===b.id);if(!row)fail('预订单不存在',404);
    const result=pickups.handle(store,{action:suffix==='/cancel'?'cancel':'setRaffle',actorId:user.id,shopId:row.shopId,code:pickupCore.qr(row),raffleCode:b.raffleCode});send(res,200,result);return true;
   }
   if(suffix==='/logout'&&req.method==='POST'){csrf(req,session);send(res,200,{ok:true},{'Set-Cookie':logout(req)});return true;}
   send(res,404,{error:'页面或接口不存在'});return true;
  }catch(e){send(res,e.status||400,{error:e.message||'操作失败，请稍后重试'});return true;}
 };
}
module.exports={createPacking};
