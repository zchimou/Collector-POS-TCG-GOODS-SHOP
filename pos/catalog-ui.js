window.CollectorCatalog = {
  panel() {
    if (!POSAuth.isAdmin()) return '';
    return '<section class="panel"><h3>宝可梦新品</h3>' +
      '<div class="setting-row"><label for="collectorCatalogEnabled"><b>自动同步宝可梦新品</b>' +
      '<p>开启后由服务器检查简体中文宝可梦卡牌官网，并为新商品建立档案。</p></label>' +
      '<input id="collectorCatalogEnabled" class="catalog-switch" type="checkbox" role="switch" disabled></div>' +
      '<p id="collectorCatalogStatus" class="hint" role="status">展开后读取服务器设置。</p></section>';
  },

  wire() {
    const control = $('collectorCatalogEnabled');
    if (!control) return;
    const status = $('collectorCatalogStatus');
    const section = control.closest('details');
    let saved = false;
    function show(value) {
      saved = value.enabled;
      control.checked = saved;
      control.disabled = !value.available;
      status.textContent = value.available
        ? (saved ? '已开启 · 新品以官网建议售价建档，初始库存为 0。' : '已关闭 · 服务器暂停自动建档。')
        : '请安装支持新品同步的 Collector POS 服务器，并完成首次账本同步。';
    }
    async function refresh() {
      if (!section.open || !control.isConnected) return;
      if (!POSSync.catalogSettings) { status.textContent = '单机模式下无需使用新品同步。'; return; }
      control.disabled = true;
      try { show(await POSSync.catalogSettings()); }
      catch (error) { status.textContent = error.message; }
    }
    control.onchange = async () => {
      const wanted = control.checked;
      control.disabled = true;
      status.textContent = '正在保存服务器设置…';
      try { show(await POSSync.catalogSettings(wanted)); }
      catch (error) {
        control.checked = saved;
        control.disabled = false;
        status.textContent = error.message;
      }
    };
    section.addEventListener('toggle', refresh);
    refresh();
  }
};
