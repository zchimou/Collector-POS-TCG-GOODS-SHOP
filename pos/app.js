'use strict';
const $=id=>document.getElementById(id),KEY='TCGshop-Standalone-ledger-v1';
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const yuan=n=>'¥'+(n/100).toFixed(2),uid=()=>crypto.randomUUID(),clone=o=>JSON.parse(JSON.stringify(o));
const DEFAULT_CATEGORIES=[],DEFAULT_COST_RATES=[],UNSELECTED='未选择';
const rateLabel=rate=>(rate/100).toFixed(2).replace(/\.?0+$/,'')+'%';
function newSku(products,start){if(!products){products=state.products;start=state.nextSku||1;}const max=products.reduce((n,p)=>/^\d+$/.test(p.sku)?Math.max(n,Number(p.sku)):n,0),next=Math.max(start||1,max+1);if(!integer(next,1))fail('SKU 数字序号已达上限');return String(next).padStart(6,'0');}
function legacySku(id){let h=14695981039346656037n;for(const c of id){h^=BigInt(c.codePointAt(0));h=BigInt.asUintN(64,h*1099511628211n)}return 'TCG-'+h.toString(16).padStart(16,'0').slice(-12).toUpperCase();}
const dayFormatter=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai'});
const timeFormatter=new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',year:'numeric',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false});
const day=(d=new Date())=>dayFormatter.format(d),time=t=>timeFormatter.format(new Date(t));
function initial(){return {version:1,demo:false,store:'我的店铺',products:[],orders:[],expenses:[],movements:[],stocktakes:[],cart:[],discount:0,payment:'微信'};}
const ledgerStore=window.createLedgerStore(KEY);
let state,readOnly=false,mobileCartOpen=false,navigationOpen=false;
try{
 const saved=ledgerStore.load(),raw=ledgerStore.raw;
 if(raw===null&&localStorage.getItem('TCGshop-Standalone-store-id')&&Object.keys(localStorage).some(k=>k.startsWith('TCGshop-Standalone-nas-base:')))throw Error('已有同步记录，但本机账本缺失');
 state=validate(saved??initial());
}catch(e){
 readOnly=true;
 state=validate({version:1,demo:false,store:'账本待恢复',products:[],orders:[],expenses:[],movements:[],stocktakes:[],cart:[],discount:0,payment:'微信'});
}
let page='pos',category='全部',query='',receiptQuery='',movementType='全部',reportFrom=day(),reportTo=day(),toastTimer;
if(readOnly){state.categories=[...DEFAULT_CATEGORIES];state.costRates=[...DEFAULT_COST_RATES];}
function toast(s){$('toast').classList.toggle('paid',s==='收款已完成');$('toast').textContent=s;$('toast').classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').classList.remove('show'),s==='收款已完成'?1500:3000);}
function fail(s){throw Error(s)}
function integer(n,min=0){return Number.isSafeInteger(n)&&n>=min&&n<=1000000000;}
function validate(s){
 POSAssets.expand(s);
 if(!s||s.version!==1||typeof s.demo!=='boolean'||typeof s.store!=='string'||!s.store.trim()||s.store.length>60)fail('账本格式不正确');
 if(s.stocktakes===undefined)s.stocktakes=[];
 for(const k of ['products','orders','expenses','movements','stocktakes','cart'])if(!Array.isArray(s[k])||s[k].length>100000)fail('账本缺少 '+k);
 const ids=new Set();for(const p of s.products){if(typeof p.id!=='string'||!/^[-a-zA-Z0-9]+$/.test(p.id)||ids.has(p.id)||typeof p.name!=='string'||!p.name.trim()||typeof p.category!=='string'||typeof p.sku!=='string'||!p.sku.trim()||!integer(p.price)||!integer(p.cost)||!integer(p.stock,-1000000000)||!integer(p.min))fail('商品数据不正确');ids.add(p.id);}
 if(new Set(s.products.map(p=>p.sku)).size!==s.products.length)fail('SKU 重复');
 const orderIds=new Set();for(const o of s.orders){if(!o||typeof o.id!=='string'||!/^[-a-zA-Z0-9]+$/.test(o.id)||orderIds.has(o.id)||!validDate(o.time)||!['已收款','微信','支付宝','现金'].includes(o.payment)||typeof o.refunded!=='boolean'||!Array.isArray(o.lines)||!o.lines.length||!integer(o.discount)||!integer(o.total)||!integer(o.cost)||!integer(o.cashReceived)||!integer(o.change)||o.cashReceived-o.total!==o.change)fail('小票数据不正确');orderIds.add(o.id);for(const l of o.lines)if(!ids.has(l.productId)||typeof l.name!=='string'||!integer(l.qty,1)||!integer(l.price,1)||!integer(l.cost))fail('小票商品不正确');const subtotal=o.lines.reduce((a,l)=>a+l.qty*l.price,0);if(o.discount>subtotal||o.total!==subtotal-o.discount||o.cost!==o.lines.reduce((a,l)=>a+l.qty*l.cost,0)||!integer(subtotal))fail('小票金额不一致');if(o.refunded&&!validDate(o.refundTime))fail('退货日期不正确');}
 for(const e of s.expenses)if(!e||typeof e.id!=='string'||!integer(e.amount,1)||typeof e.note!=='string'||!validDate(e.time))fail('支出数据不正确');
 for(const m of s.movements)if(!m||typeof m.id!=='string'||!ids.has(m.productId)||typeof m.name!=='string'||typeof m.type!=='string'||typeof m.note!=='string'||!Number.isSafeInteger(m.delta)||Math.abs(m.delta)>1000000000||!integer(m.after,-1000000000)||!validDate(m.time)||(m.device!==undefined&&!validDevice(m.device)))fail('库存流水不正确');
 const stocktakeIds=new Set();for(const t of s.stocktakes){if(!t||typeof t.id!=='string'||!/^[-a-zA-Z0-9]+$/.test(t.id)||stocktakeIds.has(t.id)||!validDate(t.time)||typeof t.note!=='string'||!t.note.trim()||t.note.length>200||!Array.isArray(t.lines)||!t.lines.length||t.lines.length>100000||!Number.isSafeInteger(t.qtyDiff)||!Number.isSafeInteger(t.amountDiff))fail('盘库单不正确');stocktakeIds.add(t.id);const lineIds=new Set();let qtyDiff=0,amountDiff=0;for(const l of t.lines){if(!l||!ids.has(l.productId)||lineIds.has(l.productId)||typeof l.name!=='string'||!l.name.trim()||typeof l.sku!=='string'||!l.sku.trim()||!integer(l.before,-1000000000)||!integer(l.after,-1000000000)||!Number.isSafeInteger(l.delta)||l.delta!==l.after-l.before||!integer(l.unitCost)||!Number.isSafeInteger(l.amountDiff)||l.amountDiff!==l.delta*l.unitCost)fail('盘库明细不正确');lineIds.add(l.productId);qtyDiff+=l.delta;amountDiff+=l.amountDiff;if(!Number.isSafeInteger(qtyDiff)||!Number.isSafeInteger(amountDiff))fail('盘库差异超出范围');}if(qtyDiff!==t.qtyDiff||amountDiff!==t.amountDiff)fail('盘库汇总不一致');}
 const cartIds=new Set();for(const l of s.cart){if(!ids.has(l.productId)||s.products.find(p=>p.id===l.productId).deleted||cartIds.has(l.productId)||!integer(l.qty,1)||(l.unitPrice!==undefined&&!integer(l.unitPrice,1)))fail('购物车不正确');cartIds.add(l.productId);}
 if(!integer(s.discount)||!['微信','支付宝','现金'].includes(s.payment))fail('收银设置不正确');
 if(s.categories===undefined)s.categories=[];
 if(s.costRates===undefined)s.costRates=[...DEFAULT_COST_RATES];
 if(!Array.isArray(s.categories)||s.categories.length>200||s.categories.some(c=>typeof c!=='string'||!c.trim()||c.length>40||c==='全部'||c===UNSELECTED)||new Set(s.categories).size!==s.categories.length)fail('分类选项不正确');
 if(!Array.isArray(s.costRates)||s.costRates.length>200||s.costRates.some(r=>!integer(r)||r>10000)||new Set(s.costRates).size!==s.costRates.length)fail('成本比例选项不正确');
 if(s.optionSchema!==2){s.categories=s.categories.filter(c=>!['卡包','单卡','礼盒','配件'].includes(c));s.costRates=s.costRates.filter(r=>![7500,7000,8000,8500,9000].includes(r));s.optionSchema=2;}
 if(s.productSchema!==2){const used=new Set();for(const p of s.products){p.code=p.sku;let sku=legacySku(p.id);while(used.has(sku))sku=newSku(s.products);p.sku=sku;used.add(sku)}s.productSchema=2;}
 for(const p of s.products){if(p.deleted!==undefined&&typeof p.deleted!=='boolean')fail('商品删除状态不正确');if(p.cover!==undefined&&p.cover!==''&&(typeof p.cover!=='string'||p.cover.length>600000||!/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(p.cover)&&!/^asset:[a-f0-9]{64}$/.test(p.cover)))fail('商品封面格式不正确');if(typeof p.code!=='string'||!p.code.trim()||p.code.length>80||/[\u0000-\u001f\u007f]/.test(p.code))fail('商品编码不正确');if(!s.categories.includes(p.category))p.category=UNSELECTED;if(p.costRate!==undefined&&(!integer(p.costRate)||p.costRate>10000))fail('商品成本比例不正确');if(p.costRate!==undefined&&!s.costRates.includes(p.costRate))delete p.costRate;}
 if(new Set(s.products.filter(p=>!p.deleted).map(p=>p.code)).size!==s.products.filter(p=>!p.deleted).length)fail('商品编码重复');
 for(const o of s.orders){o.actor=validateActor(o.actor);validateRefunds(o);}
 for(const m of s.movements)m.actor=validateActor(m.actor);
 for(const t of s.stocktakes)t.actor=validateActor(t.actor);
 for(const e of s.expenses)e.actor=validateActor(e.actor);
 const maxSku=s.products.reduce((n,p)=>/^\d+$/.test(p.sku)?Math.max(n,Number(p.sku)):n,0);
 if(s.nextSku===undefined)s.nextSku=Math.max(1,maxSku+1);if(!integer(s.nextSku,1))fail('SKU 序号不正确');s.nextSku=Math.max(s.nextSku,maxSku+1);
 POSSyncCore.upgrade(s);POSSyncCore.validateShops(s);reconcilePockets(s);return s;
}
function validateActor(a){if(a===undefined)return {id:'legacy',username:'历史记录',name:'历史记录（未记录账号）'};if(!a||typeof a.id!=='string'||!/^[-a-zA-Z0-9]+$/.test(a.id)||a.id.length>100||typeof a.username!=='string'||!a.username.trim()||a.username.length>32||typeof a.name!=='string'||!a.name.trim()||a.name.length>60)fail('操作账号资料不正确');return a;}
function actorLabel(a){return a?.name&&a.name!=='历史记录（未记录账号）'?a.name:'历史记录';}
function validDevice(d){return !!d&&typeof d.id==='string'&&/^[-a-zA-Z0-9]+$/.test(d.id)&&d.id.length<=100&&typeof d.name==='string'&&!!d.name.trim()&&d.name.length<=60;}
function validDate(s){return typeof s==='string'&&Number.isFinite(Date.parse(s));}
function reconcilePockets(s){
 s.cartLabel=s.cart.length&&typeof s.cartLabel==='string'?s.cartLabel.slice(0,32):'';
 s.cartPockets??=[];
 if(!Array.isArray(s.cartPockets))fail('订单口袋格式不正确');
 if(!s.cartPockets.length)return;
 const products=new Map(s.products.filter(p=>!p.deleted).map(p=>[p.id,p]));
 const shops=new Set(s.shops.map(shop=>shop.id)),ids=new Set();
 s.cartPockets=s.cartPockets.filter(pocket=>{
  if(!pocket||typeof pocket.id!=='string'||!/^[-a-zA-Z0-9]+$/.test(pocket.id)||ids.has(pocket.id)||typeof pocket.name!=='string'||!pocket.name.trim()||pocket.name.length>32||!Array.isArray(pocket.cart)||!integer(pocket.discount))fail('订单口袋资料不正确');
  ids.add(pocket.id);
  const seen=new Set();
  pocket.cart=pocket.cart.filter(line=>{
   if(!line||typeof line.productId!=='string'||seen.has(line.productId)||!integer(line.qty,1)||(line.unitPrice!==undefined&&!integer(line.unitPrice,1)))fail('口袋商品资料不正确');
   seen.add(line.productId);
   return products.has(line.productId);
  });
  const subtotal=pocket.cart.reduce((sum,line)=>sum+line.qty*cartUnitPrice(line,products.get(line.productId)),0);
  pocket.discount=Math.min(pocket.discount,subtotal);
  return shops.has(pocket.shopId)&&pocket.cart.length>0;
 });
}
function shopPockets(s){return (s.cartPockets||[]).filter(pocket=>pocket.shopId===s.activeShopId);}
function nextPocketName(s){
 if(s.cartLabel)return s.cartLabel;
 const names=new Set(shopPockets(s).map(pocket=>pocket.name));
 let index=1;
 while(names.has('顾客 '+index))index++;
 return '顾客 '+index;
}
function parkCart(s,name=nextPocketName(s)){
 if(!s.cart.length)return;
 const products=new Map(s.products.map(p=>[p.id,p]));
 const cart=s.cart.map(line=>{
  const price=cartUnitPrice(line,products.get(line.productId));
  return price?{...line,unitPrice:price}:{...line};
 });
 s.cartPockets=[...(s.cartPockets||[]),{id:uid(),shopId:s.activeShopId,name,cart,discount:s.discount}];
 s.cart=[];s.discount=0;s.cartLabel='';
}
function openPockets(){
 const pockets=shopPockets(state),products=new Map(state.products.map(p=>[p.id,p]));
 const rows=pockets.map(pocket=>{
  const count=pocket.cart.reduce((n,l)=>n+l.qty,0);
  const subtotal=pocket.cart.reduce((n,l)=>n+l.qty*cartUnitPrice(l,products.get(l.productId)),0);
  const pending=pocket.cart.some(l=>!cartUnitPrice(l,products.get(l.productId)));
  return `<button type="button" class="pocket-row" data-recall="${esc(pocket.id)}"><span><b>${esc(pocket.name)}</b><small>${count} 件 · ${pending?'待填写单价':yuan(subtotal-pocket.discount)}</small></span><span>取回</span></button>`;
 }).join('');
 modal('订单口袋',`<p class="hint">口袋保存在本机当前店铺。取回时，手上的商品会自动存入口袋。</p>${state.cart.length?`<form class="pocket-save"><label>当前顾客<input id="pocketName" maxlength="32" value="${esc(nextPocketName(state))}"></label><button class="primary" type="submit">暂存，接待下一位</button></form>`:''}<div class="pocket-list">${rows||'<p class="hint">暂无暂存订单</p>'}</div>`);
 const label=()=>$('pocketName')?.value.trim()||nextPocketName(state);
 function switchTo(id){
  const name=label();
  if(transact(s=>{
   const picked=id&&shopPockets(s).find(p=>p.id===id);
   if(id&&!picked)fail('该口袋已变更，请重新打开');
   parkCart(s,name);
   if(picked){
    s.cartPockets=s.cartPockets.filter(p=>p.id!==id);
    s.cart=picked.cart;s.discount=picked.discount;s.cartLabel=picked.name;
   }
  },'cart')){
   $('dialog').close();
   if(!id&&mobileCartOpen)toggleCart(false);
   toast(id?'已取回 '+state.cartLabel:'已暂存 '+name);
  }
 }
 wireForm(()=>switchTo(null));
 document.querySelectorAll('[data-recall]').forEach(button=>button.onclick=()=>switchTo(button.dataset.recall));
}
function transact(fn,rerender=true){if(rerender==='cart')return transactCart(fn);if(!POSAuth.user()){toast('请先登录账号');return false;}if(readOnly){toast('本地账本读取异常，请先导出原始备份，再恢复有效备份');return false;}try{if(POSAuth.user().role==='staff'&&state.activeShopId!==POSAuth.user().shopId)fail('店员只能操作归属店铺');ledgerStore.assertCurrent();const next=clone(state);fn(next);POSSyncCore.capture(next);validate(next);ledgerStore.save(next);state=next;window.POSSync?.changed();if(rerender==='cart'&&page==='pos')refreshCart();else if(rerender)render();return true;}catch(e){toast('未保存：'+e.message);return false;}}
function moneyInput(id,allowZero=false){const raw=$(id).value.trim();if(!/^\d+(\.\d{1,2})?$/.test(raw))fail('金额最多保留两位小数');const n=Math.round(Number(raw)*100);if(!integer(n,allowZero?0:1))fail('请输入有效金额');return n;}
// Cart edits keep the immutable business snapshot and avoid recapturing every inventory.
function transactCart(fn){
 try{
  const user=POSAuth.requireUser();if(readOnly)fail('本地账本读取异常，请先恢复有效备份');
  if(user.role==='staff'&&state.activeShopId!==user.shopId)fail('店员只能操作归属店铺');
  ledgerStore.assertCurrent();
  const previousPockets=state.cartPockets;
  const products=new Map(state.products.map(p=>[p.id,p]));
  const next={...state,cart:state.cart.map(line=>({...line}))};fn(next,products);if(!next.cart.length)next.cartLabel='';
  const seen=new Set();let subtotal=0;
  if(next.cart.length>100000)fail('订单商品过多');
  for(const line of next.cart){const p=products.get(line.productId);if(!p||p.deleted||seen.has(line.productId)||!integer(line.qty,1)||(line.unitPrice!==undefined&&!integer(line.unitPrice,1)))fail('购物车不正确');seen.add(line.productId);subtotal+=cartUnitPrice(line,p)*line.qty;}
  if(!Number.isSafeInteger(subtotal)||!integer(next.discount)||next.discount>subtotal)fail('订单金额不正确');
  ledgerStore.saveDraft(next);state=next;
  if(page==='pos')refreshCart(next.cartPockets!==previousPockets);else render();return true;
 }catch(e){toast('未保存：'+e.message);return false;}
}
function qtyInput(id,allowZero=false){const v=$(id).value;if(!/^\d+$/.test(v)||!integer(Number(v),allowZero?0:1))fail('数量必须为'+(allowZero?'非负':'正')+'整数');return Number(v);}
function guarded(fn){try{fn()}catch(e){toast(e.message)}}
function modal(title,html){$('dialogTitle').textContent=title;$('dialogBody').innerHTML=html;$('dialog').showModal();}
function field(label,id,value,type='text',extra=''){return `<div class="field"><label for="${id}">${label}</label><input id="${id}" type="${type}" value="${esc(value)}" ${extra}></div>`;}
function secretField(label,id,value='',extra='',adminOnly=false){
 return `<div class="field"><label for="${id}">${label}</label><div class="secret-control">
  <input id="${id}" type="password" value="${esc(value)}" spellcheck="false" autocapitalize="none" autocorrect="off" ${extra}>
  <button type="button" class="secondary" data-secret-label="${label}" ${adminOnly?'data-admin-secret':''}
   aria-controls="${id}" aria-label="显示${label}">显示</button>
 </div></div>`;
}
function setSecretVisibility(button,visible){
 const input=$(button.getAttribute('aria-controls'));
 if(!input)return;
 input.type=visible?'text':'password';
 button.textContent=visible?'隐藏':'显示';
 button.setAttribute('aria-label',button.textContent+button.dataset.secretLabel);
}
function hideSecrets(container){
 container.querySelectorAll('[data-secret-label]').forEach(button=>setSecretVisibility(button,false));
}
function barcodeField(value){return `<div class="field"><label for="pCode">商品编码 / 条码</label><div class="barcode-field"><input id="pCode" type="text" value="${esc(value)}" required maxlength="80" placeholder="手动输入或扫码"><button type="button" id="scanSku" aria-label="扫描商品条码">▥ 扫描</button></div></div>`;}
function wireProductScanner(id,onDuplicate){$('scanSku').onclick=()=>ProductCodeScanner.open($('pCode'),value=>{const exists=activeProducts().some(p=>p.id!==id&&p.code===value);if(exists)onDuplicate();else toast('条码已填入，请确认商品信息后保存')});$('pCode').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();if(!onDuplicate())$('pPrice').focus()}});}
function selectField(label,id,options){return `<div class="field"><label for="${id}">${label}</label><select id="${id}">${options.map(v=>`<option>${esc(v)}</option>`).join('')}</select></div>`;}
function actions(label){return `<div class="form-actions"><button type="button" data-cancel>取消</button><button class="primary" type="submit">${label}</button></div>`;}
function wireForm(fn){$('dialogBody').querySelector('[data-cancel]')?.addEventListener('click',()=>$('dialog').close());$('dialogBody').querySelector('form')?.addEventListener('submit',e=>{e.preventDefault();guarded(fn)});}
// Wait for IME composition to finish before replacing the search input.
function wireSearch(id,save){
 const input=$(id);if(!input)return;let composing=false;
 function update(e){if(composing||e.isComposing||!input.isConnected)return;const start=input.selectionStart,end=input.selectionEnd;save(input.value);render();const next=$(id);next?.focus();next?.setSelectionRange(start,end);}
 input.addEventListener('compositionstart',()=>{composing=true;});
 input.addEventListener('compositionend',e=>{composing=false;update(e);});
 input.addEventListener('input',update);
}
function activeProducts(){return state.products.filter(p=>!p.deleted)}
function product(id){return state.products.find(p=>p.id===id)}
function totals(productsById=new Map(state.products.map(p=>[p.id,p]))){let subtotal=0,count=0;for(const l of state.cart){subtotal+=cartUnitPrice(l,productsById.get(l.productId))*l.qty;count+=l.qty;}return {subtotal,total:Math.max(0,subtotal-state.discount),count};}
function uiIcon(name){
 const paths={
  scan:'M4 8V5a1 1 0 0 1 1-1h3m8 0h3a1 1 0 0 1 1 1v3m0 8v3a1 1 0 0 1-1 1h-3m-8 0H5a1 1 0 0 1-1-1v-3M3 12h18M8 8v1m4-1v1m4-1v1M8 15v1m4-1v1m4-1v1',
  star:'m12 3 2.9 5.9 6.5.9-4.7 4.6 1.1 6.5-5.8-3.1-5.8 3.1 1.1-6.5-4.7-4.6 6.5-.9z',
  reportNet:'M3 17 9 11l4 4 8-9m-6 0h6v6',
  regularNet:'M4 10v10h16V10M2 10l3-6h14l3 6q-2 4-5 0-2 4-5 0-2 4-5 0-3 4-5 0M9 20v-6h6v6',
  pickupNet:'M3 7l9-4 9 4v10l-9 4-9-4zM3 7l9 4 9-4M12 11v10M8 5l9 4',
  reportCost:'M3 4h10l8 8-9 9-9-9zM8 8h.1',
  reportSpend:'M20 10V6H4v14h16v-5M4 6l13-3v3M21 10h-6a2.5 2.5 0 0 0 0 5h6z',
  reportProfit:'M4 20V10m6 10V5m6 15v-7m5 7H2',
  chevron:'m6 9 6 6 6-6',search:'M17 10.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0ZM15 15l5 5',
  more:'M5 12h.1m6.9 0h.1m6.9 0h.1',
  bag:'M5 8h14l1 13H4zM9 10V6a3 3 0 0 1 6 0v4'
 };
 return `<svg class="ui-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8"><path d="${paths[name]}"/></svg>`;
}
function render(){
 const main=$('main'),changed=main.dataset.screen!==page;
 main.dataset.screen=page;
 document.querySelectorAll('#main .settings-fold').forEach(d=>{const title=d.querySelector('summary>span')?.textContent;if(title)settingsExpanded.set(title,d.open);});
 if(!POSAuth.user()){POSAuth.renderGate();return;}
 document.body.classList.remove('auth-locked');$('authScreen').hidden=true;try{POSShops.ensure();}catch(e){POSAuth.logout();toast(e.message);return;}$('accountQuick').textContent=state.store+(POSAuth.isAdmin()?' ▾':'');$('accountQuick').disabled=!POSAuth.isAdmin();$('accountQuick').title=POSAuth.isAdmin()?'选择店铺':'当前归属店铺';
 const names={pos:'收银台',products:'商品与库存',movements:'出入库记录',receipts:'销售小票',reports:'经营概览',settings:'数据与设置',pickups:'自提订单'};
 $('pageTitle').textContent=$('crumb').textContent=names[page];document.querySelector('.store b').textContent=state.store;
 document.querySelectorAll('[data-page]').forEach(b=>{const active=b.dataset.page===page||(page==='pickups'&&b.dataset.page==='products');b.classList.toggle('active',active);b.setAttribute('aria-current',active?'page':'false');});
 document.body.classList.toggle('has-pos',page==='pos');document.body.classList.toggle('cart-open',page==='pos'&&mobileCartOpen);
 $('main').innerHTML=(readOnly?'<div class="notice">本地账本读取异常，已停止写入。请前往「数据与设置」导出原始数据后恢复备份。</div>':'')+({pos:renderPOS,products:renderProducts,movements:renderMovements,receipts:renderReceipts,reports:renderReports,settings:renderSettings,pickups:POSPickup.render}[page])();wirePage();syncCartAccessibility();if(changed&&!matchMedia("(prefers-reduced-motion:reduce)").matches)main.animate?.([{opacity:.65},{opacity:1}],{duration:170});
}
function renderPOS(){const products=activeProducts(),productsById=new Map(state.products.map(p=>[p.id,p])),t=totals(productsById),search=query.trim().toLowerCase(),held=reservationCounts();const list=products.filter(p=>(!search||(p.name+' '+p.code+' '+p.sku).toLowerCase().includes(search))).sort((a,b)=>Number(b.stock>0)-Number(a.stock>0)||productNameCompare(a,b));return `${state.demo?'<div class="banner"><div><strong>示例账本</strong> 正式使用前，请在设置中清空示例数据。</div><span class="badge">体验模式</span></div>':''}<div class="pos-layout"><section><div class="toolbar pos-controls"><div class="search-wrap">${uiIcon('search')}<input id="search" placeholder="名称、编码或 SKU" aria-label="搜索商品" value="${esc(query)}"></div><button class="secondary" id="scanSearch">${uiIcon('scan')}扫码</button></div>${renderFavorites(held,list.length)}<div class="product-grid">${list.map(p=>`<button class="product-card ${p.stock<=0?'out-of-stock':''}" data-add="${p.id}" aria-label="添加 ${esc(p.name)}"><div class="product-art" style="--tint:${safeColor(p.tint,'#e8eee4')};--art:${safeColor(p.art,'#6f9c66')}">${p.cover?`<img loading="lazy" decoding="async" class="product-cover" src="${esc(p.cover)}" alt="${esc(p.name)}封面">`:``}${p.stock<=0?`<span class="badge red">无库存</span>`:''}<div style="${p.cover?'display:none':''}" class="${p.category==='礼盒'?'art-box':p.category==='配件'?'art-sleeve':'art-card'}"><i>${esc(p.symbol||'◇')}</i>${p.category==='卡包'||p.category==='单卡'?'<small>TCGshop</small>':''}</div></div><span class="add-dot">＋</span><div class="product-info"><b title="${esc(p.name)}">${esc(p.name)}</b><small>${esc(p.category)} · ${esc(p.code)}</small><div><strong class="${p.price?'':'price-later'}">${p.price?yuan(p.price):'收款时定价'}</strong><span class="product-stock-info"><span class="reserved-qty ${held.get(p.sku)?'':'zero'}">预定 <b>${held.get(p.sku)||0}</b></span><span>库存 ${p.stock}</span></span></div></div></button>`).join('')||'<div class="empty">没有找到商品</div>'}</div></section>${renderCart(t,productsById)}</div>`;}
function reservationCounts(s=state){
 const reserved=new Map();
 for(const row of s.pickups||[])if(row.status==='pending'&&row.shopId===s.activeShopId)for(const line of row.lines)reserved.set(line.sku,(reserved.get(line.sku)||0)+line.qty);
 return reserved;
}
function cartStockWarnings(s=state,products=new Map(s.products.map(p=>[p.id,p]))){
 const reserved=reservationCounts(s);
 return s.cart.flatMap(line=>{const p=products.get(line.productId);if(!p||p.deleted)return [];const held=reserved.get(p.sku)||0,available=Math.max(0,p.stock-held);return line.qty>available?[{productId:p.id,name:p.name,stock:p.stock,reserved:held,available,qty:line.qty,excess:line.qty-available}]:[];});
}
function stockWarningSignature(rows){return JSON.stringify([state.activeShopId,rows.map(r=>[r.productId,r.stock,r.reserved,r.qty])]);}
function stockWarningText(row){return '库存预警：'+row.name+'，实际库存 '+row.stock+'，已预定 '+row.reserved+'，可售 '+row.available+'，本次销售 '+row.qty;}
function renderStockWarning(row,showName=false){return `<section class="sale-stock-warning" data-stock-warning="${esc(row.productId)}" aria-label="库存预警"><strong>${showName?esc(row.name)+'：':''}⚠ 超出可售数量 ${row.excess} 件</strong><div class="stock-warning-values">${[['实际库存',row.stock],['已预定',row.reserved],['可售数量',row.available],['本次销售',row.qty]].map(([label,n])=>`<span>${label}<b>${n}</b></span>`).join('')}</div><p>${row.reserved?'继续销售可能占用预定商品，影响顾客提货。':'继续销售可能形成或增加负库存。'}</p></section>`;}
function renderCart(t,productsById){const warnings=cartStockWarnings(state,productsById),byId=new Map(warnings.map(w=>[w.productId,w]));
 const missing=state.cart.filter(l=>!cartUnitPrice(l,productsById.get(l.productId))).length;
 const action=!t.count?'empty':missing?'price':warnings.length?'warning':'ready';
 const label={empty:'请选择商品',price:'请填写单价 · '+missing+' 项',warning:'库存预警，继续结账',ready:'确认收款'}[action];
 return `<button class="cart-shade" id="cartShade" aria-label="关闭当前订单"></button><aside id="currentCart" class="cart" aria-label="当前订单"><button class="cart-close" id="closeCart" aria-label="收起当前订单">×</button><div class="cart-head"><div><h3><span id="cartTitle">${esc(state.cartLabel||'当前订单')}</span> <span class="badge" id="cartCount">${t.count}</span></h3></div><div class="cart-tools"><button type="button" id="openPockets">口袋 · ${shopPockets(state).length}</button><button class="text-button" id="clearCart">清空</button></div></div><div class="cart-items">${state.cart.map(l=>{const p=productsById.get(l.productId),warning=byId.get(p.id);return `<div data-cart-item="${p.id}" class="cart-row ${cartUnitPrice(l,p)?'':'needs-price'} ${warning?'has-stock-warning':''}"><div class="cart-row-top"><span>${esc(p.name)}</span><strong>${cartUnitPrice(l,p)?yuan(cartUnitPrice(l,p)*l.qty):'待填写单价'}</strong></div><div class="cart-row-bottom"><button class="cart-price-button ${cartUnitPrice(l,p)?'':'price-required'}" data-cart-price="${p.id}">${cartUnitPrice(l,p)?yuan(cartUnitPrice(l,p))+' / 件 · 修改':'＋ 输入单价（必填）'}</button><div class="stepper"><button data-qty="${p.id}" data-delta="-1" aria-label="减少 ${esc(p.name)}">−</button><span>${l.qty}</span><button data-qty="${p.id}" data-delta="1" aria-label="增加 ${esc(p.name)}">＋</button></div></div>${warning?renderStockWarning(warning):''}</div>`}).join('')||`<div class="empty"><span class="empty-symbol">${uiIcon('bag')}</span>订单为空<br><small>选择商品或扫码加入订单</small></div>`}</div><div class="cart-bottom"><div class="sum-line"><span>商品小计</span><span id="subtotal">${yuan(t.subtotal)}</span></div><div class="sum-line"><label for="discount">整单优惠（元）</label><input class="discount-input" id="discount" type="number" min="0" step="0.01" value="${(state.discount/100).toFixed(2)}"></div><div class="total-line"><span id="dueLabel">${missing?'已定价小计':'应收金额'}</span><strong id="due">${missing?yuan(t.subtotal):yuan(t.total)}</strong></div><button class="primary pay-button" id="checkout" data-action="${action}" ${state.cart.length?'':'disabled'}><span>${label}</span><span>${action==='ready'?yuan(t.total):t.count?'→':''}</span></button><p class="cart-note">确认实际到账后记账 · 同时更新库存</p></div></aside><button class="mobile-cart-bar ${missing?'has-missing-price':''} ${warnings.length?'has-stock-warning':''}" id="mobileCart" aria-controls="currentCart" aria-expanded="${mobileCartOpen}"><span>${warnings.length?'⚠ 库存预警':esc(state.cartLabel||'当前订单')} · ${t.count} 件</span><strong>${missing?'待定价':yuan(t.total)}</strong><span>${missing?'补价 · '+missing+' 项 ↑':warnings.length?'查看预警 / 结账 ↑':'查看 / 结账 ↑'}</span></button>`;}
function safeColor(c,fallback){return /^#[\da-f]{6}$/i.test(c)?c:fallback;}
function productNameCompare(a,b){const collator=productNameCompare.collator||(productNameCompare.collator=new Intl.Collator('zh-Hans',{numeric:true,sensitivity:'base'})),aa=a.name.trim(),bb=b.name.trim(),rank=s=>/^\d/.test(s)?0:/^[A-Za-z]/.test(s)?1:2;return rank(aa)-rank(bb)||collator.compare(aa,bb)||collator.compare(a.sku,b.sku);}
function renderProducts(){const held=reservationCounts(),products=activeProducts(),search=query.trim().toLowerCase(),list=products.filter(p=>(p.name+' '+p.code+' '+p.sku).toLowerCase().includes(search)).slice().sort(productNameCompare);return `<div class="section-title"><div class="inventory-count"><p class="sub">${products.length} 件商品 · ${products.filter(p=>p.stock<=0).length} 件售罄</p></div><div class="section-actions">${POSAuth.isAdmin()?'<button class="secondary" id="stocktake">盘库</button>':''}<button id="pickupOrders" class="secondary">自提订单</button><button class="primary" id="newProduct">＋ 新建商品</button></div></div><div class="toolbar inventory-controls"><div class="search-wrap">${uiIcon('search')}<input id="search" value="${esc(query)}" placeholder="名称、编码或 SKU" aria-label="搜索商品"></div><button class="secondary" id="scanInventory">${uiIcon('scan')}扫一扫</button></div><div class="panel table-wrap inventory-table"><table><thead><tr><th>商品 / 编码</th><th>售价</th><th>本产品成本</th><th>现有库存</th><th>预定数量</th><th>库存状态</th><th>操作</th></tr></thead><tbody>${list.map(p=>`<tr><td><div class="inventory-product"><span class="inventory-thumb">${p.cover?`<img loading="lazy" decoding="async" src="${esc(p.cover)}" alt="${esc(p.name)}封面">`:'◇'}</span><span><b>${esc(p.name)}</b><small>编码 ${esc(p.code)}</small><small>SKU ${esc(p.sku)}</small></span></div></td><td>${p.price?yuan(p.price):'收款时定价'}</td><td>${yuan(p.cost)}</td><td class="${p.stock<0?'negative-stock':''}">${p.stock}</td><td><strong class="reserved-count">${(held.get(p.sku)||0)}</strong><small><span>可预定</span> ${Math.max(0,p.stock-(held.get(p.sku)||0))}</small></td><td><span class="badge ${p.stock<=0?'red':'good'}">${p.stock<0?'负库存':p.stock===0?'售罄':'有库存'}</span></td><td><button data-edit="${p.id}">编辑</button><button data-stock="${p.id}" class="secondary">出入库</button><button data-more="${p.id}" class="product-more" aria-label="${esc(p.name)}的更多操作">${uiIcon('more')}</button></td></tr>`).join('')||'<tr><td colspan="7">'+(query.trim()?'没有匹配的商品':'暂无商品，请新建商品')+'</td></tr>'}</tbody></table></div><p class="hint">入库按移动加权平均更新成本；收款和退货保留成交时的价格与成本。</p>`;}
const signedQty=n=>(n>0?'+':'')+n,signedYuan=n=>(n>0?'+':n<0?'−':'')+yuan(Math.abs(n));
function renderStocktakeRecords(){if(!POSAuth.isAdmin()||!state.stocktakes.length)return '';const rows=state.stocktakes.slice().reverse().map(t=>`<tr><td><b>${esc(t.id)}</b><small>${time(t.time)}</small></td><td>${esc(t.note)}</td><td>${t.lines.length}</td><td class="${t.qtyDiff<0?'negative-stock':''}">${signedQty(t.qtyDiff)}</td><td class="${t.amountDiff<0?'negative-stock':''}">${signedYuan(t.amountDiff)}</td><td>${esc(actorLabel(t.actor))}</td><td><button data-stocktake-record="${esc(t.id)}">查看盘库表</button></td></tr>`).join('')||'<tr><td colspan="7">暂无盘库记录</td></tr>';return `<div class="panel stocktake-records"><div class="section-title"><div><h3>盘库数据表</h3><p class="sub">数量差异和金额差异按盘库时的商品成本计算</p></div></div><div class="table-wrap"><table><thead><tr><th>盘库单 / 时间</th><th>说明</th><th>商品数</th><th>数量差异</th><th>金额差异</th><th>操作人</th><th>操作</th></tr></thead><tbody>${rows}</tbody></table></div></div>`;}
function showStocktake(id){POSAuth.requireAdmin();const t=state.stocktakes.find(t=>t.id===id),productsById=new Map(state.products.map(p=>[p.id,p]));if(!t)fail('未找到盘库单');modal('盘库数据表',`<div class="receipt-meta"><span>盘库单 ${esc(t.id)}</span><span>${time(t.time)}</span><span>操作人：${esc(actorLabel(t.actor))}</span></div><p class="hint">${esc(t.note)}</p><div class="table-wrap"><table><thead><tr><th>商品 / SKU</th><th>账面数量</th><th>实盘数量</th><th>数量差异</th><th>商品成本</th><th>金额差异</th></tr></thead><tbody>${t.lines.map(l=>{const cover=productsById.get(l.productId)?.cover||'';return `<tr><td><div class="inventory-product stocktake-product"><span class="inventory-thumb">${cover?`<img loading="lazy" decoding="async" src="${esc(cover)}" alt="${esc(l.name)}封面">`:'◇'}</span><span><b>${esc(l.name)}</b><small>SKU ${esc(l.sku)}</small></span></div></td><td>${l.before}</td><td>${l.after}</td><td class="${l.delta<0?'negative-stock':''}">${signedQty(l.delta)}</td><td>${yuan(l.unitCost)}</td><td class="${l.amountDiff<0?'negative-stock':''}">${signedYuan(l.amountDiff)}</td></tr>`}).join('')}</tbody><tfoot><tr><th colspan="3">合计差异</th><th>${signedQty(t.qtyDiff)}</th><th></th><th>${signedYuan(t.amountDiff)}</th></tr></tfoot></table></div><div class="form-actions"><button class="primary" id="stocktakeDone">完成</button></div>`);$('stocktakeDone').onclick=()=>$('dialog').close();}
function recordToggle(){
 return '<button type="button" class="record-toggle" aria-label="展开记录" aria-expanded="false">'+uiIcon('chevron')+'</button>';
}
function renderRecordGroups(rows,head,renderRow,empty,label){
 if(!rows.length)return `<div class="panel empty">${empty}</div>`;
 const groups=new Map();
 for(const row of rows){const date=day(new Date(row.time));if(!groups.has(date))groups.set(date,[]);groups.get(date).push(row);}
 return [...groups].map(([date,items])=>{const [year,month,dateNumber]=date.split('-');return `<section class="record-day" data-record-date="${date}"><div class="record-day-heading"><h3><time datetime="${date}">${year}年${Number(month)}月${Number(dateNumber)}日</time></h3><span>${items.length} 条记录</span></div><div class="panel table-wrap records-table"><table aria-label="${date} ${label}"><thead><tr>${head.map(h=>`<th scope="col">${h}</th>`).join('')}</tr></thead><tbody>${items.map(renderRow).join('')}</tbody></table></div></section>`;}).join('');
}
function recordTimeCompare(a,b){return Date.parse(b.time)-Date.parse(a.time)||a.id.localeCompare(b.id);}
function renderMovements(){
 const rows=state.movements.filter(m=>movementType==='全部'||m.type===movementType).slice().sort(recordTimeCompare);
 return `<div class="section-title"><div><h2>库存流水</h2></div><button class="primary" id="newMovement">＋ 记录出入库</button></div>${renderStocktakeRecords()}<div class="filter-row"><select id="movementType" aria-label="流水类型">${['全部','采购入库','手动出库','编辑入库','编辑出库','盘点调整','盘库调整','同步调整','销售出库','自提核销','销售退货','期初库存','示例期初'].map(t=>`<option ${t===movementType?'selected':''}>${t}</option>`).join('')}</select></div>${renderRecordGroups(rows,['时间','商品','类型','变动数量','变动后库存','操作人','说明'],m=>`<tr class="movement-record"><td data-label="时间"><span class="day-part">${time(m.time).split(" ")[0]} </span>${time(m.time).split(" ").at(-1)}</td><td data-label="商品">${esc(m.name)}</td><td data-label="类型">${recordToggle()}<span class="badge">${esc(m.type)}</span></td><td data-label="变动数量" style="color:${m.delta>0?'var(--green)':'var(--red)'}">${signedQty(m.delta)}</td><td data-label="变动后库存">${m.after}</td><td data-label="操作人">${esc(actorLabel(m.actor))}</td><td data-label="说明">${esc(m.note)}${POSAuth.isAdmin()?`<button class="danger compact-action" data-delete-movement="${esc(m.id)}">删除</button>`:''}</td></tr>`,'暂无出入库记录','出入库记录')}`;
}
function renderReceipts(){
 const rows=state.orders.flatMap(o=>[{kind:'sale',order:o,time:o.time,id:o.id,actor:o.actor},...o.refunds.map(r=>({kind:'refund',order:o,refund:r,time:r.time,id:r.id,actor:r.actor}))]).filter(row=>(row.id+row.order.id+row.order.lines.map(l=>l.name).join('')+actorLabel(row.actor)+(row.refund?.note||'')).toLowerCase().includes(receiptQuery.toLowerCase())).sort(recordTimeCompare);
 return `<div class="section-title receipts-heading"><div><h2>交易明细</h2></div><span class="badge">${state.orders.length} 笔销售 · ${state.orders.reduce((n,o)=>n+o.refunds.length,0)} 笔退款</span></div><div class="toolbar"><div class="search-wrap">${uiIcon('search')}<input id="receiptSearch" placeholder="搜索小票 / 商品 / 操作人" value="${esc(receiptQuery)}" aria-label="搜索小票"></div></div>${renderRecordGroups(rows,['类型','商品','金额','单号 / 时间','操作人','状态','操作'],row=>{const o=row.order,r=row.refund;return `<tr data-record-type="${row.kind}"><td data-label="类型">${recordToggle()}<span class="badge ${r?'red':'good'}">${r?'退款':'销售'}</span></td><td data-label="商品">${r?esc(r.lines.map(l=>o.lines[l.lineIndex].name+' × '+l.qty).join('、')):esc(o.lines[0].name)+(o.lines.length>1?' 等 '+o.lines.length+' 项':'')}</td><td data-label="金额" class="${r?'refund-amount':''}">${r?'−'+yuan(r.amount):yuan(o.total)}</td><td data-label="单号 / 时间"><b>${esc(row.id)}</b><small><span class="day-part">${time(row.time).split(" ")[0]} </span>${time(row.time).split(" ").at(-1)}</small>${r?'<small>原订单 '+esc(o.id)+'</small>':''}</td><td data-label="操作人">${esc(actorLabel(row.actor))}</td><td data-label="状态">${r?'已退款':refundStatus(o)}</td><td data-label="操作">${r?'<button data-refund="'+esc(r.id)+'" data-order="'+esc(o.id)+'">查看退款</button>':'<button data-receipt="'+esc(o.id)+'">查看小票</button><button data-print-order="'+esc(o.id)+'">打印</button>'}${POSAuth.isAdmin()?'<button class="danger compact-action" data-delete-receipt="'+esc(o.id)+'">删除小票</button>':''}</td></tr>`},'暂无销售与退款记录','销售与退款记录')}`;
}
function inRange(t){const d=day(new Date(t));return d>=reportFrom&&d<=reportTo;}
function renderReports(){
 const today=day(),weekStart=day(new Date(Date.parse(today+'T12:00:00+08:00')-6*86400000));
 const t=reportTotals(),ds=[],daily=new Map();const itemRows=reportSaleItems(t.sales,state.products).map(i=>`<tr><td class="report-product-name">${i.cover?`<img loading="lazy" decoding="async" class="report-product-thumb" src="${esc(i.cover)}" alt="">`:`<span class="report-product-thumb report-product-placeholder">◇</span>`}<span>${esc(i.name)}</span></td><td>${i.qty}</td><td>${yuan(i.total)}</td></tr>`).join('')||'<tr><td colspan="3">当前日期范围内没有未退商品</td></tr>';for(const o of state.orders){const date=day(new Date(o.time));daily.set(date,(daily.get(date)||0)+o.total);}for(let i=6;i>=0;i--){const d=new Date(reportTo+'T12:00:00+08:00');d.setUTCDate(d.getUTCDate()-i);const date=day(d);const n=daily.get(date)||0;ds.push({date,n});}const max=Math.max(1,...ds.map(d=>d.n));return `<section class="reports-page"><div class="section-title report-heading"><div><h2>经营汇总</h2><p class="sub">按销售、退款和支出的实际发生日期统计</p></div><button id="addExpense" class="secondary">＋ 记录支出</button></div><div class="filter-row report-filters"><div class="report-date-range"><input id="reportFrom" type="date" value="${reportFrom}" aria-label="开始日期"><span>至</span><input id="reportTo" type="date" value="${reportTo}" aria-label="结束日期"></div><div class="report-presets"><button id="prevDayReport">上一天</button><button id="todayReport" aria-pressed="${reportFrom===today&&reportTo===today}">今天</button><button id="weekReport" aria-pressed="${reportFrom===weekStart&&reportTo===today}">近 7 天</button></div></div><div class="stats report-summary-stats">${[['净销售额',t.net,t.sales.length+' 笔成交 · 退款 '+yuan(t.returned),'reportNet'],['线下销售',t.regularNet,t.regularCount+' 笔现场成交 · 退款 '+yuan(t.regularReturned),'regularNet'],['预定销售',t.pickupNet,t.pickupCount+' 笔核销成交 · 退款 '+yuan(t.pickupReturned),'pickupNet'],['销售成本',t.cost,'含已核销预定销售的商品成本','reportCost'],['经营支出',t.spend,t.expenses.length+' 笔经营支出','reportSpend'],['估算利润',t.profit,'净销售额 − 成本 − 经营支出','reportProfit']].map(([label,n,hint,id])=>`<div class="stat" data-metric="${id}" data-negative="${n<0}">${uiIcon(id)}<span>${label}</span><strong id="${id}">${yuan(n)}</strong><small>${hint}</small></div>`).join('')}</div><p class="report-summary-note">净销售额 = 线下销售 + 预定核销销售，均已扣除对应退款；未核销预订单不计收入。</p><div class="panel report-items-panel"><div class="section-title"><h3>销售项目明细</h3><small>含已核销预定，扣除退货与优惠</small></div><div class="table-wrap"><table><thead><tr><th>商品名称</th><th>数量</th><th>总价</th></tr></thead><tbody>${itemRows}</tbody></table></div></div><div class="report-grid"><div class="panel"><h3>最近 7 天销售额</h3><p class="sub">截至 ${reportTo} · 合计收款额（含预定），未扣退货</p><div class="bars">${ds.map(d=>`<div class="bar-col"><span>${yuan(d.n)}</span><div class="bar" style="height:${d.n/max*140}px;--bar-share:${d.n/max*100}%"></div><small>${d.date.slice(5)}</small></div>`).join('')}</div></div><div class="panel"><h3>合计收款汇总</h3><p class="sub">普通销售与已核销预定销售合计</p><div class="setting-row"><span>成交收款</span><b>${yuan(t.gross)}</b></div><div class="setting-row"><span>已退款</span><b>${yuan(t.returned)}</b></div><div class="setting-row"><span>净收款</span><b>${yuan(t.net)}</b></div></div></div><section class="panel report-cash-summary" aria-label="现金收款统计"><div class="section-title"><h3>现金收款</h3><small>所选日期范围内 · ${t.cashCount} 笔现金销售</small></div><div class="cash-report-grid">${[['现金销售收款',t.cashGross,'cashGross'],['现金退款',t.cashReturned,'cashReturned'],['现金净收款',t.cashNet,'cashNet']].map(([label,n,id])=>`<div><span>${label}</span><strong id="${id}">${yuan(n)}</strong></div>`).join('')}</div><p class="hint">现金金额已计入总收款和利润；退款按实际退款日期统计，找零不计入销售额。</p></section><p class="hint">采购入库增加库存资产，销售时结转成本；不要把同一笔采购款重复记录为经营支出。手动出库／盘点损失尚未自动计入利润。</p></section>`;}
function appVersionLabel(){let version='1.0.1';try{version=window.NativePOS?.appVersion?.()||version;}catch{}return 'v'+version+(version.includes('test')?' 测试版':' 正式版');}
function renderSettings(){return `<div class="settings-intro"><h3>数据与设置</h3><p class="sub">管理店铺、账号、同步、打印机和小票样式。</p></div>${window.POSPrinter?.panel()||'<div class="panel printer-panel"><h3>小票机连接</h3><p class="hint">打印机模块尚未加载，请刷新预览页面后重试。</p></div>'}${window.POSPrinter?.stylePanel()||''}${POSShops.panel()}${POSAuth.panel()}${window.POSSync?.panel()||''}${CollectorCatalog.panel()}${POSAuth.isAdmin()?'<div class="panel"><h3>店铺设置</h3>':'<div hidden><h3>店铺设置</h3>'}<div class="setting-row"><div><b>${esc(state.store)}</b><p>显示在工作空间和销售小票上</p></div><button id="renameStore">修改店名</button></div></div><div class="panel"><h3>相机设置</h3><div class="field"><label for="cameraPreference">扫码与商品拍照使用的相机</label><select id="cameraPreference"><option value="">自动（优先后置相机）</option></select></div><p class="hint" id="cameraSettingsStatus">相机选项仅在本机保存。</p><button id="refreshCameras" class="secondary">授权并刷新相机列表</button></div>${POSAuth.isAdmin()?'<div class="panel"><h3>数据管理</h3>':'<div hidden><h3>数据管理</h3>'}<div class="setting-row"><div><b>导出账本备份</b><p>包括全部店铺的商品、库存、销售、退款、盘库、出入库、支出及本机当前订单。不含登录账号与同步设置；账号请通过数据同步获取。</p></div><button id="exportBackup" class="secondary">↓ 导出 JSON</button></div><div class="setting-row"><div><b>恢复备份</b><p>先预览文件内容，再确认替换本机账本；替换前请导出当前备份。</p></div><button id="importBackup">↑ 选择备份</button><input id="importFile" type="file" accept=".json,application/json" hidden></div><div class="setting-row"><div><b>导入 Loyverse 商品</b><p>仅导入商品列表 CSV，包括名称、SKU、条码、分类、售价、成本和库存；图片需重新添加。</p></div><button id="loyverseImport" class="secondary">↑ 选择商品 CSV</button><input id="loyverseImportFile" type="file" accept=".csv,text/csv" hidden></div>${state.demo&&state.shops.length===1?'<div class="setting-row"><div><b>开始正式使用</b><p>清空示例商品以及体验期间生成的订单、盘库单和流水，创建自己的商品。</p></div><button class="danger" id="resetDemo">清空示例账本</button></div>':''}</div><div class="panel"><h3>当前版本</h3><button id="checkAppUpdate" class="secondary">检查更新</button><p class="hint">后台检查新版本，发现更新时提醒；未联网时跳过检查。</p><p class="hint">Collector POS · ${esc(appVersionLabel())}。收款与退款需实际完成后在此确认记账。</p><p class="hint">${window.NativePOS?'卸载或清除应用数据会移除本机账本，请先完成数据同步或导出备份。':'清理浏览器网站数据会移除本机账本，请先完成数据同步或导出备份。'}</p></div>`;}
const settingsExpanded=new Map();
function organizeSettings(){
 const main=$('main'),printer=main.querySelector('.printer-panel'),style=main.querySelector('.receipt-style-panel');
 const sync=main.querySelector('.nas-panel');if(sync)main.querySelector('.settings-intro')?.after(sync);
 if(printer&&style){const group=document.createElement('section');group.className='panel receipt-settings';const title=document.createElement('h3');title.textContent='小票与打印';group.append(title);printer.before(group);group.append(printer,style);}
 for(const panel of main.querySelectorAll(':scope > .panel, :scope > [data-settings-always-open] > .panel')){
  if(panel.hasAttribute('data-settings-always-open')||panel.hidden||!panel.querySelector('button,input,select'))continue;
  const heading=panel.querySelector('h3'),title=heading?.textContent||'设置',details=document.createElement('details'),summary=document.createElement('summary'),label=document.createElement('span'),toggle=document.createElement('span');
  details.className='settings-fold';details.open=settingsExpanded.get(title)??false;label.textContent=title;toggle.className='fold-toggle';toggle.textContent=details.open?'收起':'展开';summary.append(label,toggle);details.append(summary);panel.before(details);details.append(panel);heading?.remove();
  details.addEventListener('toggle',()=>{if(details.isConnected)settingsExpanded.set(title,details.open);toggle.textContent=details.open?'收起':'展开';if(!details.open)hideSecrets(details);});
 }
}
function toggleCart(open){mobileCartOpen=open;document.body.classList.toggle('cart-open',open);$('mobileCart')?.setAttribute('aria-expanded',String(open));syncCartAccessibility();$(open?'closeCart':'mobileCart')?.focus();}
const cartFlights=new Set();
function flyCartFeedback(start,cover){
 if(matchMedia('(prefers-reduced-motion:reduce)').matches||!Element.prototype.animate)return;
 const target=matchMedia('(max-width:640px)').matches&&!mobileCartOpen?$('mobileCart'):$('cartCount');
 if(!target)return;const end=target.getBoundingClientRect();if(!end.width||!end.height)return;
 // Bound concurrent feedback; rapid additions still save each item immediately.
 if(cartFlights.size>=4){const oldest=cartFlights.values().next().value;oldest.animation.cancel();oldest.node.remove();cartFlights.delete(oldest);}
 const x=Math.min(innerWidth-30,Math.max(30,start.left+start.width*.6)),y=Math.min(innerHeight-30,Math.max(30,start.top+Math.min(start.height*.4,80)));
 const node=document.createElement('span');node.className='cart-flight';if(cover){const img=cover.cloneNode(false);img.loading='eager';node.append(img);}else node.textContent='+1';node.setAttribute('aria-hidden','true');node.style.left=(x-24)+'px';node.style.top=(y-24)+'px';document.body.append(node);
 const dx=end.left+end.width/2-x,dy=end.top+end.height/2-y;
 const animation=node.animate([{transform:'translate(0,0) scale(1)',opacity:1},{transform:'translate('+dx*.42+'px,'+(dy*.42-65)+'px) scale(1.15)',opacity:1,offset:.45},{transform:'translate('+dx+'px,'+dy+'px) scale(.35)',opacity:0}],{duration:320,easing:'cubic-bezier(.2,.65,.35,1)'});
 const flight={node,animation};cartFlights.add(flight);const clean=()=>{node.remove();cartFlights.delete(flight);};animation.onfinish=()=>{clean();if(target.isConnected)cartFeedback(target);};animation.oncancel=clean;
}
function wireCart(){
 const on=(id,fn,event='onclick')=>{if($(id))$(id)[event]=fn;};
 on('mobileCart',()=>toggleCart(true));on('closeCart',()=>toggleCart(false));on('cartShade',()=>toggleCart(false));
 document.querySelectorAll('[data-qty]').forEach(b=>b.onclick=()=>addToCart(b.dataset.qty,Number(b.dataset.delta)));
 document.querySelectorAll('[data-cart-price]').forEach(b=>b.onclick=()=>guarded(()=>editCartPrice(b.dataset.cartPrice)));
 on('openPockets',openPockets);
 on('clearCart',()=>transact(s=>{s.cart=[];s.discount=0},'cart'));
 on('discount',()=>guarded(()=>{const n=moneyInput('discount',true);if(n>totals().subtotal)fail('优惠不能超过商品小计');transact(s=>s.discount=n,'cart')}),'onchange');
 on('checkout',()=>guarded(()=>{
  const pending=state.cart.find(l=>!cartUnitPrice(l,product(l.productId)));
  if(pending){
   editCartPrice(pending.productId);$('cartUnitPrice').focus();return;}
  checkout();
 }));
}
function patchCartRow(current,next){
 if(current.nodeType===Node.TEXT_NODE){if(current.nodeValue!==next.nodeValue)current.nodeValue=next.nodeValue;return;}
 if(current.nodeType!==Node.ELEMENT_NODE)return;
 for(const attr of [...current.attributes])if(!next.hasAttribute(attr.name))current.removeAttribute(attr.name);
 for(const attr of next.attributes)if(current.getAttribute(attr.name)!==attr.value)current.setAttribute(attr.name,attr.value);
 if(current.childNodes.length!==next.childNodes.length){current.replaceChildren(...next.childNodes);return;}
 [...current.childNodes].forEach((node,i)=>{const fresh=next.childNodes[i];if(node.nodeType===fresh.nodeType&&node.nodeName===fresh.nodeName)patchCartRow(node,fresh);else node.replaceWith(fresh.cloneNode(true));});
}
const cartFeedbackAnimations=new WeakMap();
function cartFeedback(node,enter=false){
 if(!node||!node.animate||matchMedia('(prefers-reduced-motion:reduce)').matches)return;
 const previous=cartFeedbackAnimations.get(node),current=previous?getComputedStyle(node):null;
 const from=previous?{opacity:Number(current.opacity),transform:current.transform}:{opacity:enter?0:.45,transform:enter?'translateX(24px)':'none'};
 previous?.cancel();
 const animation=node.animate([from,{opacity:1,transform:'translateX(0)'}],{duration:enter?240:160,easing:'cubic-bezier(.16,1,.3,1)'});
 cartFeedbackAnimations.set(node,animation);
 animation.onfinish=()=>{if(cartFeedbackAnimations.get(node)===animation)cartFeedbackAnimations.delete(node);};
}
function refreshCart(switched=false){
 if(!$('currentCart')){render();return;}
 const list=$('currentCart').querySelector('.cart-items'),scroll=list.scrollTop,byId=new Map(state.products.map(p=>[p.id,p]));
 const template=document.createElement('template');template.innerHTML=renderCart(totals(byId),byId);
 const nextList=template.content.querySelector('.cart-items'),oldRows=new Map([...list.querySelectorAll('[data-cart-item]')].map(el=>[el.dataset.cartItem,el])),feedback=[];
 let cursor=list.firstElementChild;
 for(const fresh of [...nextList.children]){
  const existing=oldRows.get(fresh.dataset.cartItem);let row=fresh;
  if(existing){row=existing;if(row.innerHTML!==fresh.innerHTML||row.className!==fresh.className){row.className=fresh.className;patchCartRow(row,fresh);feedback.push([row,false]);}oldRows.delete(fresh.dataset.cartItem);}
  else if(fresh.dataset.cartItem)feedback.push([row,true]);
  if(row!==cursor)list.insertBefore(row,cursor);else cursor=cursor.nextElementSibling;
 }
 while(cursor){const next=cursor.nextElementSibling;cursor.remove();cursor=next;}
 for(const id of ['cartTitle','openPockets','cartCount','subtotal','dueLabel','due'])$(id).textContent=template.content.querySelector('#'+id).textContent;
 $('discount').value=template.content.querySelector('#discount').value;
 patchCartRow($('checkout'),template.content.querySelector('#checkout'));
 const bar=$('mobileCart'),freshBar=template.content.querySelector('#mobileCart'),changed=bar.innerHTML!==freshBar.innerHTML;
 bar.className=freshBar.className;
 if(changed){[...bar.children].forEach((el,i)=>el.textContent=freshBar.children[i].textContent);cartFeedback(bar);cartFeedback($('due'));}
 list.scrollTop=switched?0:scroll;wireCart();syncCartAccessibility();
 if(switched)cartFeedback(list,true);else feedback.forEach(([row,enter])=>cartFeedback(row,enter));
}

function wirePage(){POSPickup.wire();if(page==='settings')organizeSettings();POSShops.wirePanel();window.POSPrinter?.wireReceipts();
 if(page==='settings'){window.POSCamera.mountSettings();window.POSPrinter?.wirePanel();window.POSPrinter?.wireStylePanel();window.POSLoyverseImport?.wirePanel();POSAuth.wirePanel();window.POSSync?.wirePanel();CollectorCatalog.wire();}
 wireCart();
 const on=(id,fn,event='click')=>$(id)?.addEventListener(event,fn);
 wireSearch('search',value=>query=value);
 on('search',e=>{if(e.key==='Enter'&&!e.isComposing&&e.keyCode!==229&&page==='pos'){e.preventDefault();scanForSale(e.target.value);}},'keydown');
 document.querySelectorAll('[data-cat]').forEach(b=>b.onclick=()=>{category=b.dataset.cat;render()});
 document.querySelectorAll('[data-add]').forEach(b=>b.onclick=()=>{const cover=b.querySelector('img'),start=b.getBoundingClientRect();if(addToCart(b.dataset.add,1))flyCartFeedback(start,cover);});

 on('manageFavorites',()=>guarded(manageFavorites));


 
 document.querySelectorAll('[data-more]').forEach(b=>b.onclick=()=>guarded(()=>{
  const p=product(b.dataset.more);if(!p||p.deleted)fail('商品已删除');
  modal('更多操作',`<p><b>${esc(p.name)}</b></p><p class="hint">SKU ${esc(p.sku)} · 库存 ${p.stock}</p><div class="form-actions"><button id="closeMore">取消</button><button class="danger" data-delete="${p.id}">删除商品</button></div>`);
  $('closeMore').onclick=()=>$('dialog').close();
  $('dialogBody').querySelector('[data-delete]').onclick=()=>{if((state.pickups||[]).some(r=>r.status==='pending'&&r.lines.some(l=>l.sku===p.sku)))$('dialog').close();deleteProduct(p.id);};
 }));
 on('scanSearch',()=>ProductCodeScanner.openSearch(scanForSale));on('scanInventory',()=>ProductCodeScanner.openInventory(scanForInventory));
 on('newProduct',()=>editProduct());on('stocktake',()=>guarded(stocktakeDialog));document.querySelectorAll('[data-edit]').forEach(b=>b.onclick=()=>editProduct(b.dataset.edit));
 document.querySelectorAll('[data-stock]').forEach(b=>b.onclick=()=>stockDialog(b.dataset.stock));on('newMovement',()=>stockDialog());on('movementType',e=>{movementType=e.target.value;render()},'change');
 for(const table of document.querySelectorAll('.records-table tbody')){
  table.onclick=event=>{
   const row=event.target.closest('tr'),toggle=row?.querySelector('.record-toggle');
   if(!toggle||!toggle.getClientRects().length||(event.target.closest('button')&&!event.target.closest('.record-toggle')))return;
   const open=row.classList.toggle('expanded');
   toggle.setAttribute('aria-expanded',String(open));toggle.setAttribute('aria-label',open?'收起记录':'展开记录');
  };
 }
 wireSearch('receiptSearch',value=>receiptQuery=value);document.querySelectorAll('[data-receipt]').forEach(b=>b.onclick=()=>showReceipt(b.dataset.receipt));document.querySelectorAll('[data-refund]').forEach(b=>b.onclick=()=>showRefundReceipt(b.dataset.order,b.dataset.refund));document.querySelectorAll('[data-delete-receipt]').forEach(b=>b.onclick=()=>deleteReceiptRecord(b.dataset.deleteReceipt));document.querySelectorAll('[data-delete-movement]').forEach(b=>b.onclick=()=>deleteMovementRecord(b.dataset.deleteMovement));document.querySelectorAll('[data-stocktake-record]').forEach(b=>b.onclick=()=>guarded(()=>showStocktake(b.dataset.stocktakeRecord)));
 for(const id of ['reportFrom','reportTo'])on(id,()=>{const from=$('reportFrom').value,to=$('reportTo').value;if(!from||!to||from>to){toast('请选择有效的起止日期');render();return;}reportFrom=from;reportTo=to;render()},'change');
 on('prevDayReport',()=>{const fromDate=new Date(reportFrom+'T12:00:00+08:00'),toDate=new Date(reportTo+'T12:00:00+08:00');fromDate.setUTCDate(fromDate.getUTCDate()-1);toDate.setUTCDate(toDate.getUTCDate()-1);reportFrom=day(fromDate);reportTo=day(toDate);render()});on('todayReport',()=>{reportFrom=reportTo=day();render()});on('weekReport',()=>{reportTo=day();const d=new Date(reportTo+'T12:00:00+08:00');d.setUTCDate(d.getUTCDate()-6);reportFrom=day(d);render()});on('addExpense',expenseDialog);
 on('exportBackup',exportBackup);on('importBackup',()=>$('importFile').click());on('importFile',importBackup,'change');
 on('checkAppUpdate',()=>{if(window.NativePOS&&typeof NativePOS.checkUpdates==='function')NativePOS.checkUpdates();else toast('请在支持更新检查的安卓 App 中使用');});
 on('renameStore',()=>{if(!POSAuth.isAdmin()){toast('此操作仅管理员可用');return;}modal('修改店名',`<form>${field('店铺名称','storeName',state.store,'text','required maxlength="60"')}${actions('保存店名')}</form>`);wireForm(()=>{POSAuth.requireAdmin();const name=$('storeName').value.trim();if(!name)fail('请填写店名');if(transact(s=>s.store=name)){$('dialog').close();toast('店名已保存')}})});
 on('resetDemo',()=>{if(!POSAuth.isAdmin()){toast('此操作仅管理员可用');return;}modal('开始正式使用','<p>将清空当前示例账本，包括体验时生成的销售、库存流水、盘库单和支出。原经营账不会受到影响。</p><form>'+field('输入「清空示例」确认','resetText','')+actions('清空并开始')+'</form>');wireForm(()=>{POSAuth.requireAdmin();if($('resetText').value!=='清空示例')fail('请输入「清空示例」');if(state.shops.length>1)fail('多店铺模式不能清空共享商品，请逐项管理商品');if(transact(s=>Object.assign(s,{demo:false,products:[],orders:[],expenses:[],movements:[],stocktakes:[],cart:[],discount:0}))){category='全部';query='';$('dialog').close();render();toast('已准备好正式账本')}})});
}
function addToCart(id,delta){const saved=transact((s,products)=>{const p=products.get(id),l=s.cart.find(l=>l.productId===id),qty=(l?.qty||0)+delta;if(p.deleted)fail('商品已删除');if(qty<=0)s.cart=s.cart.filter(l=>l.productId!==id);else if(l)l.qty=qty;else s.cart.push({productId:id,qty});const subtotal=s.cart.reduce((sum,l)=>sum+cartUnitPrice(l,products.get(l.productId))*l.qty,0);s.discount=Math.min(s.discount,subtotal)},'cart');if(saved&&delta>0){const warning=cartStockWarnings().find(w=>w.productId===id);if(warning)toast(stockWarningText(warning));}return saved;}
function addMovement(s,p,delta,type,note,unitCost){s.movements.push({id:uid(),productId:p.id,name:p.name,sku:p.sku,code:p.code,delta,after:p.stock,type,note,...(unitCost===undefined?{}:{unitCost}),actor:POSAuth.actor(),time:new Date().toISOString()});}
function favoriteKey(){return 'TCGshop-Standalone-favorites:'+state.activeShopId+':'+POSAuth.user().id;}
function favoriteIds(){try{const ids=JSON.parse(localStorage.getItem(favoriteKey())||'[]');return Array.isArray(ids)?ids.filter(id=>typeof id==='string'):[];}catch{return [];}}
function renderFavorites(held=reservationCounts(),count=0){const ids=new Set(favoriteIds()),items=activeProducts().filter(p=>ids.has(p.id)).sort(productNameCompare);return `<section class="favorites-panel ${items.length&&!query?'populated':'compact'}" aria-label="常用商品"><div class="favorites-heading"><h3>${query?'搜索结果':items.length?'常用商品':'全部商品'} <small>${items.length&&!query?items.length:count}</small></h3><button id="manageFavorites" class="text-button">${uiIcon('star')}${items.length?'编辑常用':'设置常用'}</button></div><div class="favorites-strip">${items.map(p=>`<button class="favorite-product" data-add="${p.id}"><span class="favorite-thumb">${p.cover?`<img loading="lazy" decoding="async" src="${esc(p.cover)}" alt="">`:'◇'}</span><span><b>${esc(p.name)}</b><small class="reserved-qty ${held.get(p.sku)?'':'zero'}">预定 <b>${held.get(p.sku)||0}</b></small><small>${p.price?yuan(p.price):'收款时定价'} · 库存 ${p.stock}</small></span><span aria-hidden="true">＋</span></button>`).join('')||'<p class="hint">点击“编辑常用”，添加经常销售的商品。</p>'}</div></section>`;}
function manageFavorites(){const selected=new Set(favoriteIds());modal('编辑常用商品',`<form><p class="hint">选择常用商品，保存在本机当前账号与店铺下。</p><input id="favoriteSearch" type="search" placeholder="搜索商品名称、编码或 SKU" aria-label="搜索常用商品"><div class="favorite-options">${activeProducts().map(p=>`<label data-favorite-search="${esc((p.name+' '+p.code+' '+p.sku).toLowerCase())}"><input type="checkbox" data-favorite-id="${p.id}" ${selected.has(p.id)?'checked':''}><span class="favorite-thumb">${p.cover?`<img loading="lazy" decoding="async" src="${esc(p.cover)}" alt="">`:'◇'}</span><span>${esc(p.name)}<small>SKU ${esc(p.sku)}</small></span></label>`).join('')}</div>${actions('保存常用商品')}</form>`);$('favoriteSearch').oninput=()=>{const q=$('favoriteSearch').value.trim().toLowerCase();document.querySelectorAll('[data-favorite-search]').forEach(row=>row.hidden=!row.dataset.favoriteSearch.includes(q));};wireForm(()=>{localStorage.setItem(favoriteKey(),JSON.stringify([...document.querySelectorAll('[data-favorite-id]:checked')].map(el=>el.dataset.favoriteId)));$('dialog').close();render();toast('常用商品已保存');});}
function cartUnitPrice(line,p){return line.unitPrice??p.price;}
function editCartPrice(id){const line=state.cart.find(l=>l.productId===id),p=product(id);if(!line)return;modal('本次销售单价',`<form><p>${esc(p.name)}</p>${field('单价（元）','cartUnitPrice',cartUnitPrice(line,p)?(cartUnitPrice(line,p)/100).toFixed(2):'','number','required min="0.01" step="0.01" inputmode="decimal" placeholder="请输入本次售价" class="sale-price-input"')}<p class="hint">仅用于当前订单，不修改商品默认售价。</p>${actions('保存单价')}</form>`);wireForm(()=>{const amount=moneyInput('cartUnitPrice');if(transact(s=>{const item=s.cart.find(l=>l.productId===id);if(!item)fail('商品已移出订单');item.unitPrice=amount;s.discount=Math.min(s.discount,s.cart.reduce((sum,l)=>sum+cartUnitPrice(l,s.products.find(p=>p.id===l.productId))*l.qty,0));},'cart')){$('dialog').close();}});}
function checkout(stockAcknowledgement='',paymentChoice=window.POSScanPaymentPreview?'聚合扫码':'已收款',cashInput=''){
 if(!state.cart.length)return;for(const l of state.cart)if(!cartUnitPrice(l,product(l.productId)))fail('请先填写「'+product(l.productId).name+'」的单价');const discount=moneyInput('discount',true);if(discount>totals().subtotal)fail('优惠不能超过商品小计');if(discount!==state.discount&&!transact(s=>s.discount=discount))return;const t=totals();
 const warnings=cartStockWarnings();
 if(warnings.length&&stockAcknowledgement!==stockWarningSignature(warnings)){
  const signature=stockWarningSignature(warnings);
  modal('库存预警，请再次确认',`<p class="stock-warning-intro" role="alert">以下商品超过扣除预定后的可售数量。请核对后选择修改数量，或继续收款。</p>${warnings.map(w=>renderStockWarning(w,true)).join('')}<p class="hint">库存与预定数量按本机最近同步的数据计算。继续后仍需确认款项实际到账。</p><form><div class="form-actions"><button type="button" data-cancel>返回修改数量</button><button type="submit" class="primary">已了解，继续收款</button></div></form>`);
  wireForm(()=>checkout(signature,paymentChoice,cashInput));return;
 }
 const scanPreview=window.POSScanPaymentPreview;
 const selectedCart=scanPreview?checkoutCartKey():'';
 modal('确认收款',`<div class="receipt-meta"><span>${t.count} 件商品</span><span>待确认到账</span></div><p>应收金额</p><div class="receipt-total">${yuan(t.total)}</div>${warnings.length?'<p class="stock-warning-intro">已确认超出可售数量，请再次核对实物与预定安排。</p>':''}<p class="hint">请确认款项已实际到账。</p><form><label class="field checkout-payment">收款方式<select id="checkoutPayment" aria-label="收款方式">${scanPreview?'<option value="聚合扫码" '+(paymentChoice==='聚合扫码'?'selected':'')+'>聚合扫码（测试）</option>':''}<option value="已收款" ${paymentChoice==='已收款'?'selected':''}>其他收款（微信／支付宝等）</option><option value="现金" ${paymentChoice==='现金'?'selected':''}>现金收款</option></select></label><div id="cashPaymentFields" hidden>${field('实收现金（元）','cashTendered',cashInput||(t.total/100).toFixed(2),'number','min="'+(t.total/100).toFixed(2)+'" step="0.01" inputmode="decimal"')}<p id="cashChange" class="payment-change" role="status"></p></div>${actions('已到账，完成收款')}</form>`);
 function paymentPreview(){const chosen=$('checkoutPayment').value,isCash=chosen==='现金';$('dialogBody').querySelector('button[type="submit"]').textContent=chosen==='聚合扫码'?'生成测试收款码':'已到账，完成收款';$('cashPaymentFields').hidden=!isCash;$('cashTendered').disabled=!isCash;$('cashTendered').required=isCash;if(!isCash)return;try{const received=moneyInput('cashTendered',true),difference=received-t.total;$('cashChange').textContent=difference<0?'还差：'+yuan(-difference):'找零：'+yuan(difference);$('cashChange').classList.toggle('cash-insufficient',difference<0);}catch(e){$('cashChange').textContent=e.message;$('cashChange').classList.add('cash-insufficient');}}
 $('checkoutPayment').onchange=paymentPreview;$('cashTendered').oninput=paymentPreview;paymentPreview();
 wireForm(()=>{
  const payment=$('checkoutPayment').value,tendered=$('cashTendered').value;
  const latest=cartStockWarnings();
  if(latest.length&&stockAcknowledgement!==stockWarningSignature(latest)){checkout('',payment,tendered);return;}
  if(payment==='聚合扫码'&&scanPreview){
   if(t.total<=0)fail('应收金额为零，请选择其他收款方式');
   if(selectedCart!==checkoutCartKey())fail('订单已变更，请重新确认收款');
   scanPreview.open({total:t.total,count:t.count,
    back:()=>checkout(stockAcknowledgement,'聚合扫码'),
    cartKey:selectedCart,
    finish(channel,attempt){
     const reference='DEMO-'+attempt.id;
     if(state.orders.some(order=>order.id===reference))return reference;
     if(selectedCart!==checkoutCartKey())fail('订单已变更，请返回重新核对');
     if(!['微信','支付宝','已收款'].includes(channel))fail('支付渠道不正确');
     const id=recordCheckout(t.total,channel,t.total,{id:reference,providerOrder:attempt.providerOrder,channelOrder:attempt.channelOrder});
     if(!id)fail($('toast').textContent||'演示记账失败，请重试');
     return id;
    }
   });
   return;
  }
  if(!['已收款','现金'].includes(payment))fail('请选择有效收款方式');
  const cashReceived=payment==='现金'?moneyInput('cashTendered',true):t.total;
  if(cashReceived<t.total)fail('实收现金不能少于应收金额');
  const submit=$('dialogBody').querySelector('button[type=submit]');
  if(submit.disabled)return;
  submit.disabled=true;submit.textContent='正在记账…';
  if(recordCheckout(t.total,payment,cashReceived)){
   $('dialog').close();
   toast('收款已完成');
  }else{submit.disabled=false;paymentPreview();}
 });
}
function checkoutCartKey(){
 return JSON.stringify([state.activeShopId,state.discount,state.cart.map(line=>
  [line.productId,line.qty,cartUnitPrice(line,product(line.productId))])]);
}
function recordCheckout(total,payment,cashReceived,testing){
 const now=new Date().toISOString(),orderId=testing?.id||'POS-'+day().replaceAll('-','')+'-'+uid().slice(0,8).toUpperCase();
 const saved=transact(s=>{
  const products=new Map(s.products.map(p=>[p.id,p]));
  const lines=s.cart.map(line=>{
   const p=products.get(line.productId);
   if(!p||p.deleted)fail((p?.name||'商品')+' 已删除');
   return {productId:p.id,name:p.name,sku:p.sku,code:p.code,qty:line.qty,price:cartUnitPrice(line,p),cost:p.cost};
  });
  if(!lines.length)fail('订单内没有商品');
  const cost=lines.reduce((sum,line)=>sum+line.cost*line.qty,0);
  const order={id:orderId,time:now,actor:POSAuth.actor(),lines,total,discount:s.discount,cost,
   payment,cashReceived,change:cashReceived-total,refunded:false};
  if(testing?.providerOrder)order.paymentReference={provider:'saobei-test',order:testing.providerOrder,channelOrder:testing.channelOrder};
  s.orders.push(order);
  for(const line of lines){
   const p=products.get(line.productId);
   p.stock-=line.qty;
   addMovement(s,p,-line.qty,'销售出库',orderId);
  }
  s.cart=[];s.discount=0;
 },false);
 if(!saved)return null;
 mobileCartOpen=false;
 render();
 return orderId;
}
function deleteProduct(id){const p=product(id);if(!p||p.deleted)return;if((state.pickups||[]).some(r=>r.status==='pending'&&r.lines.some(l=>l.sku===p.sku))){toast('商品有待领取自提单，请先核销或取消预订单');return;}modal('删除商品',`<p>删除「${esc(p.name)}」？</p><p class="hint">此商品将从所有店铺的商品列表移除，不能继续销售。历史记录保留；已有 SKU 不会重复使用。</p><form>${actions('确认删除商品')}</form>`);wireForm(()=>{if(transact(s=>{s.products.find(p=>p.id===id).deleted=true;s.cart=s.cart.filter(l=>l.productId!==id);const subtotal=s.cart.reduce((n,l)=>n+cartUnitPrice(l,s.products.find(p=>p.id===l.productId))*l.qty,0);s.discount=Math.min(s.discount,subtotal);})){ $('dialog').close();toast('商品已删除');}});}
function expenseDialog(){modal('记录经营支出',`<form><div class="form-grid">${field('支出金额（元）','expenseAmount','','number','required min="0.01" step="0.01"')}${field('支出说明','expenseNote','','text','required maxlength="200"')}</div><p class="hint">用于记录手续费、房租、运费等，采购商品请使用采购入库。</p>${actions('保存支出')}</form>`);wireForm(()=>{const amount=moneyInput('expenseAmount'),note=$('expenseNote').value.trim();if(!note)fail('请填写说明');if(transact(s=>s.expenses.push({id:uid(),amount,note,actor:POSAuth.actor(),time:new Date().toISOString()}))){$('dialog').close();toast('支出已保存')}});}
function download(content,name){if(window.NativePOS){window.NativePOS.saveBackup(name,content);return;}const url=URL.createObjectURL(new Blob([content],{type:'application/json'})),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
function deleteMovementRecord(id){
 POSAuth.requireAdmin();const movement=state.movements.find(m=>m.id===id);if(!movement){toast('未找到出入库记录');return;}
 modal('删除出入库记录',`<p>确定删除「${esc(movement.name)}」的这条${esc(movement.type)}记录吗？</p><p class="hint">只删除历史记录，不调整当前库存数量。</p><form>${actions('确认删除')}</form>`);
 wireForm(()=>{POSAuth.requireAdmin();if(transact(s=>{const current=s.movements.find(m=>m.id===id);if(!current)fail('未找到出入库记录');const shop=s.shops.find(b=>b.id===s.activeShopId);shop.deletedRecords=shop.deletedRecords||[];shop.deletedRecords.push({kind:'movement',id,productId:current.productId,delta:current.delta,time:current.time,...(current.unitCost===undefined?{}:{unitCost:current.unitCost})});s.movements=s.movements.filter(m=>m.id!==id)},false)){$('dialog').close();render();toast('出入库记录已删除');}});
}
function deleteReceiptRecord(id){
 POSAuth.requireAdmin();const order=state.orders.find(o=>o.id===id);if(!order){toast('未找到销售小票');return;}
 modal('删除销售小票',`<p>确定删除小票「${esc(order.id)}」吗？</p><p class="hint">将同时删除该小票的退款记录和相关销售／退货库存流水，但不调整当前库存数量。</p><form>${actions('确认删除')}</form>`);
 wireForm(()=>{POSAuth.requireAdmin();if(transact(s=>{const current=s.orders.find(o=>o.id===id);if(!current)fail('未找到销售小票');const shop=s.shops.find(b=>b.id===s.activeShopId);shop.deletedRecords=shop.deletedRecords||[];shop.deletedRecords.push({kind:'order',id});for(const m of s.movements)if(m.note===id||(m.type==='销售退货'&&m.note.startsWith(id+' ·')))shop.deletedRecords.push({kind:'movement',id:m.id,productId:m.productId,delta:m.delta,time:m.time,...(m.unitCost===undefined?{}:{unitCost:m.unitCost})});s.movements=s.movements.filter(m=>!(m.note===id||(m.type==='销售退货'&&m.note.startsWith(id+' ·'))));s.orders=s.orders.filter(o=>o.id!==id)},false)){$('dialog').close();render();toast('销售小票已删除');}});
}
function exportBackup(){if(!POSAuth.isAdmin()){toast('此操作仅管理员可用');return;}download(readOnly?localStorage.getItem(KEY)||'':JSON.stringify(state,null,2),'TCGshop-Standalone-'+day()+(readOnly?'-原始数据':'')+'.json');toast(window.NativePOS?'请选择备份保存位置':'备份已导出');}
async function importBackup(e){
 if(!POSAuth.isAdmin()){toast('此操作仅管理员可用');return;}const file=e.target.files[0];if(!file)return;
 const before=localStorage.getItem(KEY),beforeDraft=ledgerStore.draft;
 try{
  if(file.size>20000000)fail('备份文件超过 20MB');const input=JSON.parse(await file.text());if(input?.workspaceKind==="internal-demo")fail("不能将内部演示备份恢复到正式账本");const next=validate(await POSSync.restoreLedger(validate(input)));
  const counts=next.shops.reduce((a,b)=>({orders:a.orders+b.orders.length,refunds:a.refunds+b.orders.reduce((n,o)=>n+o.refunds.length,0),movements:a.movements+b.movements.length,stocktakes:a.stocktakes+b.stocktakes.length,expenses:a.expenses+b.expenses.length}),{orders:0,refunds:0,movements:0,stocktakes:0,expenses:0});
  modal('恢复备份预览',`<p>包含店铺：${next.shops.map(b=>esc(b.name)).join('、')}</p><div class="notice">${next.shops.length} 家店铺 · ${next.products.filter(p=>!p.deleted).length} 件商品 · ${counts.orders} 笔销售 · ${counts.refunds} 笔退款 · ${counts.movements} 条库存流水 · ${counts.stocktakes} 张盘库单 · ${counts.expenses} 笔支出</div><p class="hint">将替换本机全部店铺的账本，登录账号与同步设置保留。请先导出当前备份，并输入「恢复备份」确认。</p><form>${field('确认恢复','restoreText','')}${actions('替换并恢复')}</form>`);
  wireForm(()=>{
   POSAuth.requireAdmin();if($('restoreText').value!=='恢复备份')fail('请输入「恢复备份」');
   if(!ledgerStore.current()||ledgerStore.draft!==beforeDraft||ledgerStore.raw!==before)fail('账本已更新，请重新选择备份并核对');
   if(POSAuth.snapshot().users.some(u=>!next.shops.some(b=>b.id===u.shopId)))fail('备份缺少现有账号的归属店铺，请使用包含全部店铺的备份或从服务器载入账号与账本');
   try{ledgerStore.save(next);state=next;readOnly=false;window.POSSync?.changed();category='全部';query='';$('dialog').close();render();toast('备份已恢复')}catch(e){fail('恢复未完成：'+e.message)}
  });
 }catch(e){toast('无法恢复：'+e.message)}finally{e.target.value=''}
}

document.querySelectorAll('[data-page]').forEach(b=>{
 const label=b.querySelector('.nav-label');
 if(label){b.setAttribute('aria-label',label.textContent);label.dataset.short={pos:'收银',products:'库存',receipts:'小票',movements:'出入库',reports:'经营',settings:'设置'}[b.dataset.page];}
});
document.querySelectorAll('[data-page]').forEach(b=>b.onclick=()=>{setNavigation(false);page=b.dataset.page;mobileCartOpen=false;query='';render();window.POSSync?.onPage();window.scrollTo(0,0)});$('closeDialog').onclick=()=>$('dialog').close();$('accountQuick').onclick=()=>guarded(()=>POSShops.choose());$('menuToggle').onclick=()=>setNavigation(!navigationOpen);$('closeNavigation').onclick=()=>setNavigation(false);$('navigationShade').onclick=()=>setNavigation(false);
$('dialog').addEventListener('close',()=>{if(!$('dialog').open){hideSecrets($('dialog'));if(category!=='全部'&&!state.products.some(p=>p.category===category))category=UNSELECTED;render();}});
document.addEventListener('click',event=>{
 const button=event.target.closest('[data-secret-label]');
 if(!button)return;
 const input=$(button.getAttribute('aria-controls'));
 const allowed=!button.hasAttribute('data-admin-secret')||POSAuth.isAdmin();
 if(input)setSecretVisibility(button,allowed&&input.type==='password');
});
document.addEventListener('visibilitychange',()=>{if(document.hidden)hideSecrets(document);});
window.addEventListener('pospause',()=>hideSecrets(document));
if(window.NativePOS)document.body.classList.add('native-app');
$('dateLabel').textContent=new Date().toLocaleDateString('zh-CN',{timeZone:'Asia/Shanghai',year:'numeric',month:'long',day:'numeric',weekday:'short'});

window.closePOSOverlay=()=>{const dialogs=[...document.querySelectorAll('dialog[open]')];if(dialogs.length){dialogs.at(-1).close();return true;}if(navigationOpen){setNavigation(false);return true;}if(mobileCartOpen){toggleCart(false);return true;}return false;};
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!document.querySelector('dialog[open]')&&(mobileCartOpen||navigationOpen)){window.closePOSOverlay();}});

function syncCartAccessibility(){const active=page==='pos'&&mobileCartOpen&&matchMedia('(max-width:640px)').matches;for(const el of document.querySelectorAll('.pos-layout>section,.sidebar,.topbar,footer'))el.inert=active;const navActive=navigationOpen&&matchMedia('(min-width:641px) and (max-width:1366px)').matches;document.querySelector('.workspace').inert=navActive;const nav=$('navigationPanel');nav.inert=active;if(navActive){nav.setAttribute('role','dialog');nav.setAttribute('aria-modal','true');}else{nav.removeAttribute('role');nav.removeAttribute('aria-modal');}const cart=$('currentCart');if(cart){if(active){cart.setAttribute('role','dialog');cart.setAttribute('aria-modal','true');}else{cart.removeAttribute('role');cart.removeAttribute('aria-modal');}}}
matchMedia('(max-width:640px)').addEventListener('change',()=>{syncCartAccessibility();});

function setNavigation(open){const wasOpen=navigationOpen;navigationOpen=!!open&&matchMedia('(min-width:641px) and (max-width:1366px)').matches;document.body.classList.toggle('navigation-open',navigationOpen);$('menuToggle').setAttribute('aria-expanded',String(navigationOpen));$('navigationShade').hidden=!navigationOpen;syncCartAccessibility();if(navigationOpen)document.querySelector('.sidebar [aria-current="page"]')?.focus();else if(wasOpen&&matchMedia('(min-width:641px) and (max-width:1366px)').matches)$('menuToggle').focus();}
matchMedia('(min-width:641px) and (max-width:1366px)').addEventListener('change',()=>setNavigation(false));
document.addEventListener('keydown',e=>{if(e.key==='Tab'&&navigationOpen){const nodes=[...document.querySelectorAll('.sidebar button')].filter(el=>el.getClientRects().length);const index=nodes.indexOf(document.activeElement);if(e.shiftKey&&index<=0){e.preventDefault();nodes.at(-1)?.focus();}else if(!e.shiftKey&&index===nodes.length-1){e.preventDefault();nodes[0]?.focus();}}});
function scanForInventory(code){code=String(code).trim();if(code.startsWith(POSPickupCore.prefix)){POSPickup.scan(code);return;}const p=activeProducts().find(p=>p.code===code||p.sku===code);if(!p){toast('未找到商品：'+code);$('search')?.focus();return;}guarded(()=>editProduct(p.id));}
function scanForSale(code){code=String(code).trim();if(!code){toast('请扫描或输入商品编码');return;}if(code.startsWith(POSPickupCore.prefix)){if(query===code){query='';render();}POSPickup.scan(code);return;}const p=activeProducts().find(p=>p.code===code);if(!p){toast('未入库商品：'+code);$('scanSearch')?.focus();return;}if(addToCart(p.id,1)){if(query){query='';render();}if(!cartStockWarnings().some(w=>w.productId===p.id))toast('已加入当前订单：'+p.name);}$('search')?.focus();}

(async()=>{let warning;const original=state,raw=ledgerStore.raw;try{if(!readOnly){const next=await POSSync.restoreLedger(state);if(state!==original||!ledgerStore.current()||ledgerStore.raw!==raw)throw Error('账本已由其他窗口更新，请重新打开应用');ledgerStore.compact(next);state=next;}}catch(e){warning=e.message;}finally{POSAssets.finishBoot();render();window.POSSync?.start();if(warning)toast('图片缓存未完成：'+warning);}})();
