/* The ledger is the commit point. Drafts are local to a single revision and
   shop. A crash after checkout cannot replay the preceding customer's cart. */
window.createLedgerStore = function createLedgerStore(key) {
  'use strict';
  const draftKey = key + ':draft-v1';
  let raw = null, draftRaw = null, revision = null, shopId = null;
  const current = () => localStorage.getItem(key) === raw && localStorage.getItem(draftKey) === draftRaw;
  function assertCurrent() {
    if (!current()) throw Error('账本或订单已由其他窗口更新，请刷新后操作');
  }
  function load() {
    raw = localStorage.getItem(key);
    draftRaw = localStorage.getItem(draftKey);
    if (raw === null) {
      if (draftRaw !== null) throw Error('待结订单缺少对应的账本');
      return null;
    }
    const data = JSON.parse(raw);
    if (!data || typeof data !== 'object') throw Error('账本格式不正确');
    shopId = data.activeShopId;
    revision = data.localRevision;
    delete data.localRevision;
    if (revision && draftRaw !== null) {
      const d = JSON.parse(draftRaw);
      if (d.revision === revision) {
        if (d.shopId !== shopId || !Array.isArray(d.cartPockets)) throw Error('待结订单与店铺不匹配');
        for (const k of ['cart','discount','cartLabel','cartPockets','payment']) data[k] = d[k];
      }
    }
    return data;
  }
  function save(next, extras = []) {
    const token = crypto.randomUUID();
    const saved = POSAssets.serialize({...next, localRevision:token});
    assertCurrent();
    const undo = [];
    try {
      for (const [k,v] of extras) {
        const before = localStorage.getItem(k);
        localStorage.setItem(k,v);
        undo.push([k,before]);
      }
      localStorage.setItem(key,saved);
    } catch (error) {
      for (const [k,v] of undo.reverse()) {
        if (v === null) localStorage.removeItem(k);
        else localStorage.setItem(k,v);
      }
      throw error;
    }
    raw = saved;
    revision = token;
    shopId = next.activeShopId;
    if (draftRaw !== null) {
      try { localStorage.removeItem(draftKey); draftRaw = null; }
      catch { /* The new revision already invalidates this draft. */ }
    }
  }
  function saveDraft(next) {
    if (!revision) return save(next);
    if (shopId !== next.activeShopId) throw Error('待结订单所属店铺已变化');
    const {cart,discount,cartLabel,cartPockets,payment} = next;
    const saved = JSON.stringify({revision,shopId,cart,discount,cartLabel,cartPockets,payment});
    assertCurrent();
    if (saved !== draftRaw) localStorage.setItem(draftKey,saved);
    draftRaw = saved;
  }
  function compact(next) {
    if (raw !== null && (!revision || raw.includes('data:image/jpeg;base64,'))) {
      if (!revision || POSAssets.serialize({...next,localRevision:revision}) !== raw) save(next);
    }
  }
  return {load,save,saveDraft,compact,current,assertCurrent,get raw(){return raw;},get draft(){return draftRaw;}};
};
