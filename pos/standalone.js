/* Edition adapter for server-free pickups. The same rules also run on the sync server. */
window.POSStandalone = {
  pickup(body, user) {
    let result;
    let error;
    const saved = transact(draft => {
      const snapshot = {
        schema: POSSyncCore.schema,
        storeId: 'local-standalone',
        accounts: POSAuth.snapshot(),
        ledger: POSSyncCore.project(draft)
      };
      const store = {
        read: () => ({data: snapshot}),
        commit(updated) {
          draft.shops = updated.ledger.shops;
          draft.pickups = updated.ledger.pickups;
          POSSyncCore.activate(draft, draft.activeShopId, true);
        }
      };
      try {
        result = POSPickupRules(store, {...body, actorId: user.id});
      } catch (caught) {
        error = caught;
        throw caught;
      }
    }, false);
    if (!saved) throw error || Error('自提操作未能写入本机账本');
    return result;
  },

  updateServer(url) {
    window.NativePOS?.setUpdateServer?.(url || '');
  }
};
