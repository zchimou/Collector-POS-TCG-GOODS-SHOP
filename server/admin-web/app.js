'use strict';

const $ = id => document.getElementById(id);
const api = '/api/admin';
const labels = {
  overview: ['经营概览', '按门店与北京时间统计销售、退款、成本及支出。'],
  records: ['业务记录', '按店铺、日期或关键词查看 服务器 中的业务记录。'],
  products: ['商品管理', '店铺筛选用于查看库存。保存商品资料后，各门店的 POS 可通过同步获取更新。'],
  settings: ['软件设置', '管理共享的店铺名称与采购成本比例。']
};
const kindNames = {sales: '销售与退款', movements: '出入库', pickups: '自提订单', expenses: '经营支出', stocktakes: '盘库单'};
const shanghaiDay = new Intl.DateTimeFormat('sv-SE', {timeZone: 'Asia/Shanghai'});
const shanghaiTime = new Intl.DateTimeFormat('zh-CN', {timeZone: 'Asia/Shanghai', dateStyle: 'medium', timeStyle: 'short'});
const money = new Intl.NumberFormat('zh-CN', {style: 'currency', currency: 'CNY'});
const yuan = cents => money.format(cents / 100);
const quote = value => String(value ?? '').replace(/[&<>"']/g, ch =>
  ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'})[ch]);
const time = value => value ? shanghaiTime.format(new Date(value)) : '—';
const rate = value => (value / 100) + '%';
const state = {view: 'overview', kind: 'sales', page: 1, shops: [], csrf: '', version: 0, products: [], rates: []};

function dateForPreset(now, daysAgo) {
  return shanghaiDay.format(new Date(now - daysAgo * 86400000));
}

function updateDatePresets() {
  const now = Date.now();
  for (const button of $('datePresets').querySelectorAll('[data-days-ago]')) {
    const day = dateForPreset(now, Number(button.dataset.daysAgo));
    button.setAttribute('aria-pressed', String($('from').value === day && $('to').value === day));
  }
}

async function request(route, body) {
  const response = await fetch(api + route, body === undefined ? {} : {
    method: 'POST',
    headers: {'Content-Type': 'application/json', 'X-Admin-CSRF': state.csrf},
    body: JSON.stringify(body)
  });
  const result = await response.json();
  if (!response.ok) throw Object.assign(new Error(result.error || '请求失败，请稍后重试'), {status: response.status});
  return result;
}

function feedback(id, text, isError = false) {
  const target = $(id);
  target.textContent = text;
  target.hidden = !text;
  target.dataset.error = isError;
}

function showLogin(error = '') {
  state.version++;
  state.csrf = '';
  state.products = [];
  $('editor').close();
  $('productForm').replaceChildren();
  $('content').replaceChildren();
  $('accountName').textContent = '';
  $('shop').replaceChildren();
  $('query').value = '';
  $('loginForm').reset();
  setLoginPasswordVisibility(false);
  $('workspace').hidden = true;
  $('boot').hidden = true;
  $('loginPanel').hidden = false;
  feedback('loginError', error, true);
}

function updateShops(shops) {
  const picked = $('shop').value;
  state.shops = shops;
  $('shop').replaceChildren(new Option('全部店铺', '*'), ...shops.map(shop => new Option(shop.name, shop.id)));
  $('shop').value = shops.some(shop => shop.id === picked) ? picked : '*';
}

async function startSession() {
  const data = await request('/session');
  state.csrf = data.csrf;
  $('accountName').textContent = data.user.name;
  updateShops(data.shops);
  $('loginPanel').hidden = true;
  $('boot').hidden = true;
  $('workspace').hidden = false;
  await load();
}

function showError(error, target = 'notice') {
  if (error.status === 401) showLogin(error.message);
  else feedback(target, error.message, true);
}

function configureView() {
  const {view, kind} = state;
  $('viewTitle').textContent = labels[view][0];
  $('viewIntro').textContent = labels[view][1];
  $('filters').hidden = view === 'settings';
  $('dateFields').hidden = view === 'products';
  $('datePresets').hidden = view === 'products';
  $('from').disabled = $('to').disabled = view === 'products';
  updateDatePresets();
  $('queryField').hidden = view === 'overview';
  $('query').placeholder = view === 'products' ? '商品名称、SKU 或条码' : '单号、商品或说明';
  $('recordKinds').hidden = view !== 'records';
  for (const button of document.querySelectorAll('[data-view]')) {
    if (button.dataset.view === view) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  }
  for (const button of document.querySelectorAll('[data-kind]')) {
    button.setAttribute('aria-pressed', String(button.dataset.kind === kind));
  }
}

function queryString() {
  return new URLSearchParams({shop: $('shop').value || '*', from: $('from').value,
    to: $('to').value, q: state.view === 'overview' ? '' : $('query').value, page: state.page, kind: state.kind});
}

async function load({message = '', meta = false} = {}) {
  const started = ++state.version;
  const {view} = state;
  configureView();
  feedback('notice', '');
  $('content').innerHTML = '<p class="empty">正在加载…</p>';
  try {
    if (meta) {
      const data = await request('/session');
      if (started !== state.version) return;
      updateShops(data.shops);
    }
    const params = queryString();
    const data = await request('/' + view + (view === 'settings' ? '' : '?' + params));
    if (started !== state.version) return;
    if (view === 'products') {
      state.products = data.rows;
      state.rates = data.rates;
      $('content').innerHTML = productTable(data);
    } else if (view === 'settings') {
      updateShops(data.shops);
      renderSettings(data);
    } else {
      $('content').innerHTML = view === 'overview' ? overview(data) : recordTable(data);
    }
    if (data.page) state.page = data.page;
    if (message) feedback('notice', message);
  } catch (error) {
    if (started !== state.version) return;
    $('content').replaceChildren();
    showError(error);
  }
}

function table(title, columns, rows, foot = '', caption = '') {
  const cells = columns.map(([name, numeric]) => '<th scope="col"' + (numeric ? ' class="num"' : '') + '>' + name + '</th>').join('');
  return '<section class="panel"><header class="panel-header"><h2>' + title + '</h2><span>' + caption +
    '</span></header><div class="table-scroll"><table><thead><tr>' + cells + '</tr></thead><tbody>' +
    (rows || '<tr><td colspan="' + columns.length + '" class="empty">没有符合条件的记录</td></tr>') +
    '</tbody></table></div>' + foot + '</section>';
}

function pagination({page, pages}) {
  if (pages === 1) return '';
  return '<div class="pagination"><button type="button" class="secondary" data-offset="-1" ' +
    (page === 1 ? 'disabled' : '') + '>上一页</button><span>' + page + ' / ' + pages +
    '</span><button type="button" class="secondary" data-offset="1" ' +
    (page === pages ? 'disabled' : '') + '>下一页</button></div>';
}

function overview(data) {
  const metrics = [
    ['净销售额', data.net, data.sales + ' 笔成交 · 退款 ' + yuan(data.returned)],
    ['线下销售', data.regularNet, (data.sales - data.pickupCount) + ' 笔现场成交'],
    ['预定销售', data.pickupNet, data.pickupCount + ' 笔核销成交'],
    ['销售成本', data.cost, '已扣除退货成本'],
    ['经营支出', data.spend, data.expenses + ' 笔经营支出'],
    ['估算利润', data.profit, '净销售额减成本及支出']
  ];
  const cards = metrics.map(([label, amount, note], index) =>
    `<div class="metric${index === 0 ? ' primary-metric' : ''}">
      <span>${label}</span><strong>${yuan(amount)}</strong><small>${note}</small>
    </div>`).join('');
  const rows = data.rows.map(item => `<tr>
    <td><div class="product-cell">${thumbnail(item.cover)}<strong>${quote(item.name)}</strong></div></td>
    <td class="num">${item.qty}</td><td class="num"><strong>${yuan(item.amount)}</strong></td>
  </tr>`).join('');
  const itemColumns = [['商品名称'], ['数量', true], ['单品总金额', true]];
  const max = Math.max(1, ...data.trend.map(day => day.gross));
  const trend = data.trend.map(day => `<div class="trend-day">
    <span>${yuan(day.gross)}</span>
    <progress max="${max}" value="${day.gross}" aria-label="${day.date}收款额 ${yuan(day.gross)}"></progress>
    <small>${day.date.slice(5)}</small>
  </div>`).join('');
  const receipts = [['成交收款', data.gross], ['已退款', data.returned], ['净收款', data.net]];
  const cash = [['现金销售收款', data.cashGross], ['现金退款', data.cashReturned],
    ['现金净收款', data.cashGross - data.cashReturned]];
  return `<div class="metrics">${cards}</div>
    <div class="report-items">${table('销售项目明细', itemColumns, rows, pagination(data), '含已核销预定，扣除退货与优惠')}</div>
    <div class="report-grid">
      <section class="panel">
        <header class="panel-header"><h2>最近 7 天销售额</h2><span>收款额，未扣退款</span></header>
        <div class="panel-body sales-trend">${trend}</div>
      </section>
      ${reportBreakdown('合计收款汇总', receipts)}
    </div>
    ${reportBreakdown('现金收款', cash, data.cashCount + ' 笔现金销售')}`;
}

function reportBreakdown(title, entries, caption = '') {
  const amounts = entries.map(([label, amount]) => `<div><dt>${label}</dt><dd>${yuan(amount)}</dd></div>`).join('');
  return `<section class="panel">
    <header class="panel-header"><h2>${title}</h2><span>${caption}</span></header>
    <dl class="panel-body report-amounts">${amounts}</dl>
  </section>`;
}

function thumbnail(cover) {
  return cover ? '<img class="thumb" src="' + quote(cover) + '" loading="lazy" alt="">' :
    '<span class="thumb" aria-hidden="true">◇</span>';
}

function recordColumns(kind) {
  return [['时间 / 单号'], ['门店'], ['类型'], ['内容'], [kind === 'movements' ? '数量变化' : '金额', true], ['操作人']];
}

function recordRows(rows, kind) {
  return rows.map(row => {
    const amount = kind === 'movements' ? (row.qty > 0 ? '+' : '') + row.qty + '<small>结余 ' + row.after + '</small>' : yuan(row.amount);
    const extra = [row.note, row.reference && '原单 ' + row.reference, row.completedAt && '完成于 ' + time(row.completedAt),
      kind === 'stocktakes' && '数量差 ' + row.qty].filter(Boolean).map(value => '<small>' + quote(value) + '</small>').join('');
    return '<tr><td>' + time(row.time) + '<small>' + quote(row.id) + '</small></td><td>' + quote(row.shop) +
      '</td><td><span class="status">' + quote(row.type) + '</span></td><td><strong>' + quote(row.title) + '</strong>' +
      extra + '</td><td class="num' + ((row.qty ?? row.amount) < 0 ? ' negative' : '') + '">' + amount +
      '</td><td>' + quote(row.actor || '—') + '</td></tr>';
  }).join('');
}

function recordTable(data) {
  return table(kindNames[state.kind], recordColumns(state.kind), recordRows(data.rows, state.kind),
    pagination(data), '共 ' + data.total + ' 条');
}

function productTable(data) {
  const rows = data.rows.map((p, index) => '<tr><td><div class="product-cell">' + thumbnail(p.cover) +
    '<div><strong>' + quote(p.name) + '</strong><small>SKU ' + quote(p.sku) + '</small></div></div></td><td>' +
    quote(p.code) + '</td><td class="num">' + (p.price ? yuan(p.price) : '待定价') +
    '</td><td class="num">' + (p.cost === null ? '—' : yuan(p.cost)) +
    '</td><td class="num">' + p.stock + (p.reserved ? '<small>预留 ' + p.reserved + '</small>' : '') +
    '</td><td><button type="button" class="secondary table-action" data-product="' + index +
    '">编辑</button></td></tr>').join('');
  return table('商品列表', [['商品 / SKU'], ['编码 / 条码'], ['售价', true], ['库存成本', true], ['库存', true], ['操作']],
    rows, pagination(data), '共 ' + data.total + ' 件');
}

function renderSettings(data) {
  const accountRows = data.accounts.map(a => '<tr><td>' + quote(a.name) + '</td><td>' + quote(a.username) +
    '</td><td>' + (a.role === 'admin' ? '管理员' : '店员') + '</td><td>' +
    quote(data.shops.find(s => s.id === a.shopId)?.name || '—') + '</td><td>' + (a.enabled ? '启用' : '停用') + '</td></tr>').join('');
  $('content').innerHTML = '<div class="settings-layout"><section class="panel"><header class="panel-header"><h2>店铺与商品设置</h2></header>' +
    '<form id="settingsForm" class="panel-body"><div class="fields"><label>店铺<select name="shop">' +
    data.shops.map(shop => '<option value="' + quote(shop.id) + '">' + quote(shop.name) + '</option>').join('') +
    '</select></label><label>店铺名称<input name="name" maxlength="60" required></label></div>' +
    '<label>采购成本比例（所有店铺）<input name="rates" placeholder="如 50、65.5、80" value="' +
    quote(data.rates.map(rate).join('、')) + '"></label><p class="muted">填写 0% 至 100% 的比例，以逗号或顿号分隔。</p>' +
    '<p id="settingsError" class="error" role="alert" hidden></p><div class="form-actions"><button class="primary">保存设置</button></div></form></section>' +
    table('账号与权限', [['姓名'], ['账号'], ['角色'], ['所属门店'], ['状态']], accountRows) + '</div>';
  const form = $('settingsForm');
  const selected = state.settingsShop || $('shop').value;
  if (data.shops.some(shop => shop.id === selected)) form.elements.shop.value = selected;
  const nameForShop = () => form.elements.name.value = data.shops.find(shop => shop.id === form.elements.shop.value).name;
  nameForShop();
  form.elements.shop.addEventListener('change', () => {
    state.settingsShop = form.elements.shop.value;
    nameForShop();
  });
  form.addEventListener('submit', event => {
    event.preventDefault();
    applyForm(form, 'settingsError', async () => {
      const rates = form.elements.rates.value.split(/[、,，]/).map(item => item.trim()).filter(Boolean)
        .map(item => decimal(item.replace(/[%％]$/, ''), 10000, '采购成本比例'));
      await request('/settings', {shop: form.elements.shop.value, name: form.elements.name.value, rates, revision: data.revision});
      await load({message: '设置已保存'});
    });
  });
}

function decimal(value, max, label) {
  if (!/^\d+(\.\d{1,2})?$/.test(value) || Math.round(Number(value) * 100) > max) {
    throw Error(label + '格式不正确，最多保留两位小数');
  }
  return Math.round(Number(value) * 100);
}

async function coverData(file) {
  if (!/^image\//.test(file.type) || file.size > 20 * 1024 * 1024) throw Error('请选择不超过 20 MB 的图片');
  const bitmap = await createImageBitmap(file).catch(() => {throw Error('图片读取失败，请更换文件');});
  try {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    for (const limit of [640, 480, 320]) {
      const scale = Math.min(1, limit / Math.max(bitmap.width, bitmap.height));
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      for (const quality of [.82, .68, .52]) {
        const data = canvas.toDataURL('image/jpeg', quality);
        if (data.length <= 90000) return data;
      }
    }
    throw Error('无法压缩图片，请更换文件');
  } finally {
    bitmap.close();
  }
}

function editProduct(product) {
  const form = $('productForm');
  form.innerHTML = '<p class="muted">SKU ' + quote(product.sku) + '</p><label>商品名称<input name="name" required maxlength="200" value="' + quote(product.name) +
    '"></label><label>编码 / 条码<input name="code" required maxlength="80" value="' + quote(product.code) +
    '"></label><div class="fields"><label>售价（元）<input name="price" inputmode="decimal" placeholder="留空为待定价" value="' +
    (product.price ? (product.price / 100).toFixed(2) : '') + '"></label><label>低库存提醒<input name="min" type="number" min="0" max="1000000000" step="1" required value="' +
    product.min + '"></label></div><label>采购成本比例<select name="costRate"><option value="">手动录入采购成本</option>' +
    state.rates.map(value => '<option value="' + value + '">' + rate(value) + '</option>').join('') +
    '</select></label><label>更换商品封面<input type="file" name="cover" accept="image/*"></label>' +
    (product.cover ? '<label class="checkbox"><input type="checkbox" name="removeCover">移除现有封面</label>' : '') +
    '<p class="error" id="productError" role="alert" hidden></p><div class="form-actions"><button type="button" class="secondary" id="cancelEdit">取消</button>' +
    '<button class="primary" type="submit">保存商品</button></div>';
  const price = form.elements.price, costRate = form.elements.costRate;
  costRate.value = product.costRate ?? '';
  const updateRate = () => { costRate.disabled = !price.value.trim(); };
  price.addEventListener('input', updateRate);
  updateRate();
  $('cancelEdit').onclick = closeEditor;
  form.onsubmit = event => {
    event.preventDefault();
    applyForm(form, 'productError', async () => {
      const value = price.value.trim();
      const cents = value ? decimal(value, 1e9, '售价') : 0;
      const body = {name: form.elements.name.value, code: form.elements.code.value,
        min: Number(form.elements.min.value), price: cents,
        costRate: cents && costRate.value ? Number(costRate.value) : null, revision: product.revision};
      const file = form.elements.cover.files[0];
      if (file && form.elements.removeCover?.checked) throw Error('请选择更换或移除封面');
      if (file) body.cover = await coverData(file);
      else if (form.elements.removeCover?.checked) body.cover = '';
      await request('/products/' + product.id, body);
      $('editor').close();
      await load({message: '商品已保存，POS 同步后可看到更新'});
    });
  };
  $('editor').showModal();
}

async function applyForm(form, target, save) {
  const button = form.querySelector('button[type="submit"], button:not([type])');
  if (button.disabled) return;
  feedback(target, '');
  button.disabled = true;
  try { await save(); } catch (error) { showError(error, target); }
  finally { button.disabled = false; }
}

function setLoginPasswordVisibility(visible) {
  const button = $('toggleLoginPassword');
  $('loginPassword').type = visible ? 'text' : 'password';
  button.textContent = visible ? '隐藏' : '显示';
  button.setAttribute('aria-label', button.textContent + '密码');
}
$('toggleLoginPassword').onclick = () => setLoginPasswordVisibility($('loginPassword').type === 'password');
document.addEventListener('visibilitychange', () => {
  if (document.hidden) setLoginPasswordVisibility(false);
});

$('loginForm').addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const button = form.querySelector('button[type="submit"]');
  button.disabled = true;
  setLoginPasswordVisibility(false);
  feedback('loginError', '');
  try {
    await request('/login', Object.fromEntries(new FormData(form)));
    form.reset();
    await startSession();
  } catch (error) {
    feedback('loginError', error.message, true);
  } finally {
    button.disabled = false;
  }
});
$('logout').onclick = async () => {
  try { await request('/logout', {}); showLogin(); } catch (error) { showError(error); }
};
$('refresh').onclick = () => load({meta: true});
function editorBusy() {
  return $('productForm').querySelector('[type="submit"]')?.disabled;
}
function closeEditor() {
  if (!editorBusy()) $('editor').close();
}
$('closeEditor').onclick = closeEditor;
$('editor').addEventListener('cancel', event => { if (editorBusy()) event.preventDefault(); });
$('filters').addEventListener('submit', event => {
  event.preventDefault();
  state.page = 1;
  load();
});
$('dateFields').addEventListener('input', updateDatePresets);
$('datePresets').addEventListener('click', event => {
  const button = event.target.closest('[data-days-ago]');
  if (!button) return;
  const day = dateForPreset(Date.now(), Number(button.dataset.daysAgo));
  $('from').value = $('to').value = day;
  state.page = 1;
  load();
});
$('shop').addEventListener('change', () => {
  state.page = 1;
  load();
});
document.querySelector('nav').addEventListener('click', event => {
  const next = event.target.closest('[data-view]')?.dataset.view;
  if (!next || state.view === next) return;
  state.view = next;
  state.page = 1;
  $('query').value = '';
  load();
});
$('recordKinds').addEventListener('click', event => {
  const kind = event.target.closest('[data-kind]')?.dataset.kind;
  if (!kind || state.kind === kind) return;
  state.kind = kind;
  state.page = 1;
  load();
});
$('content').addEventListener('click', event => {
  const paging = event.target.closest('[data-offset]');
  if (paging) {
    state.page += Number(paging.dataset.offset);
    load();
  }
  const button = event.target.closest('[data-product]');
  if (button) editProduct(state.products[Number(button.dataset.product)]);
});
$('content').addEventListener('error', event => {
  if (event.target.matches('img.thumb')) event.target.outerHTML = thumbnail('');
}, true);

$('from').value = $('to').value = dateForPreset(Date.now(), 0);
startSession().catch(error => showLogin(error.status === 401 ? '' : error.message));
