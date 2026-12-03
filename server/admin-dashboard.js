'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const core = require('./sync-core');
const {readBody} = require('./sync-http');
const {createAdminSession, fail} = require('./admin-session');

const base = '/api/admin';
const pageSize = 30;
const dayFormat = new Intl.DateTimeFormat('sv-SE', {timeZone: 'Asia/Shanghai'});
const collator = new Intl.Collator('zh-CN', {numeric: true});
const hash = value => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
const number = (value, max = 1e9) => Number.isSafeInteger(value) && value >= 0 && value <= max;
const normalize = value => String(value ?? '').normalize('NFKC').toLowerCase().trim();
const person = row => row.actor?.name || '';
const publicShops = ledger => ledger.shops.map(({id, name}) => ({id, name}));
const recordKinds = new Set(['sales', 'movements', 'pickups', 'expenses', 'stocktakes']);

function dateRange(params) {
  const today = dayFormat.format(new Date());
  const from = params.get('from') ?? today;
  const to = params.get('to') ?? today;
  function valid(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(value + 'T00:00:00Z');
    return Number.isFinite(+date) && date.toISOString().slice(0, 10) === value;
  }
  if (!valid(from) || !valid(to) || from > to) fail('请选择有效的日期范围');
  const start = Date.parse(from + 'T00:00:00+08:00');
  const end = Date.parse(to + 'T00:00:00+08:00') + 86400000;
  return {lastDay: to, includes(time) {
    const timestamp = Date.parse(time);
    return timestamp >= start && timestamp < end;
  }};
}

function selectedShops(ledger, id) {
  if (id === '*') return ledger.shops;
  const shop = ledger.shops.find(shop => shop.id === id);
  if (!shop) fail('店铺不存在，请刷新页面', 404);
  return [shop];
}

// Match the App: items use sales in range, adjusted for all returns against those sales.
// Summary cards recognize each refund on its actual refund date.
function addSaleItems(order, items, catalog) {
  const returned = new Map();
  for (const refund of order.refunds) {
    for (const line of refund.lines) {
      const item = returned.get(line.lineIndex) ?? {qty: 0, amount: 0};
      item.qty += line.qty;
      item.amount += line.amount;
      returned.set(line.lineIndex, item);
    }
  }
  const subtotal = BigInt(order.total + order.discount);
  const paid = BigInt(order.total);
  let included = 0n;
  for (const [index, line] of order.lines.entries()) {
    const before = included;
    included += BigInt(line.qty * line.price);
    const refund = returned.get(index);
    const qty = line.qty - (refund?.qty ?? 0);
    if (qty === 0) continue;
    // Differences of the rounded cumulative totals preserve the exact receipt cents.
    const amount = Number(paid * included / subtotal - paid * before / subtotal);
    const item = items.get(line.productId) ?? {
      name: line.name, cover: catalog.get(line.productId)?.cover ? base + '/images/' + line.productId : '',
      qty: 0, amount: 0
    };
    item.qty += qty;
    item.amount += amount - (refund?.amount ?? 0);
    items.set(line.productId, item);
  }
}

function summaries(ledger, shops, params) {
  const {includes, lastDay} = dateRange(params);
  const totals = {sales: 0, gross: 0, refunds: 0, returned: 0, cost: 0, spend: 0, expenses: 0,
    pickupGross: 0, pickupReturned: 0, pickupCount: 0, cashGross: 0, cashReturned: 0, cashCount: 0};
  const items = new Map();
  const catalog = new Map(ledger.products.map(product => [product.id, product]));
  const last = Date.parse(lastDay + 'T00:00:00+08:00');
  const firstTrendDay = last - 6 * 86400000;
  const trend = Array.from({length: 7}, (_, day) => ({
    date: dayFormat.format(new Date(firstTrendDay + day * 86400000)), gross: 0
  }));
  const pickupOrders = new Map();
  for (const row of ledger.pickups) {
    if (row.status !== 'redeemed' || !row.orderId) continue;
    if (!pickupOrders.has(row.shopId)) pickupOrders.set(row.shopId, new Set());
    pickupOrders.get(row.shopId).add(row.orderId);
  }
  for (const shop of shops) {
    for (const order of shop.orders) {
      const pickup = order.pickupId || pickupOrders.get(shop.id)?.has(order.id);
      const cash = order.payment === '现金';
      const dayIndex = Math.floor((Date.parse(order.time) - firstTrendDay) / 86400000);
      if (trend[dayIndex]) trend[dayIndex].gross += order.total;
      if (includes(order.time)) {
        totals.sales++;
        totals.gross += order.total;
        totals.cost += order.cost;
        addSaleItems(order, items, catalog);
        if (pickup) {
          totals.pickupGross += order.total;
          totals.pickupCount++;
        }
        if (cash) {
          totals.cashGross += order.total;
          totals.cashCount++;
        }
      }
      for (const refund of order.refunds) {
        if (!includes(refund.time)) continue;
        totals.refunds++;
        totals.returned += refund.amount;
        totals.cost -= refund.cost;
        if (pickup) totals.pickupReturned += refund.amount;
        if (cash) totals.cashReturned += refund.amount;
      }
    }
    for (const expense of shop.expenses) {
      if (!includes(expense.time)) continue;
      totals.expenses++;
      totals.spend += expense.amount;
    }
  }
  totals.net = totals.gross - totals.returned;
  totals.pickupNet = totals.pickupGross - totals.pickupReturned;
  totals.regularNet = totals.net - totals.pickupNet;
  totals.profit = totals.net - totals.cost - totals.spend;
  const rows = [...items.values()].sort((a, b) => b.amount - a.amount || collator.compare(a.name, b.name));
  return {...totals, trend, ...pageOf(rows, params)};
}

function pageOf(rows, params) {
  const requested = Number(params.get('page') || 1);
  if (!Number.isSafeInteger(requested) || requested < 1) fail('页码不正确');
  const total = rows.length;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(requested, pages);
  return {rows: rows.slice((page - 1) * pageSize, page * pageSize), page, pages, total};
}

function filterQuery(params) {
  const query = normalize(params.get('q')).slice(0, 120);
  return (...values) => !query || values.some(value => normalize(value).includes(query));
}

function records(ledger, shops, params) {
  const kind = params.get('kind') || 'sales';
  if (!recordKinds.has(kind)) fail('记录类型不正确');
  const {includes} = dateRange(params);
  const matches = filterQuery(params), rows = [];
  const add = (shop, row) => rows.push({...row, shop: shop.name});
  const shopsById = new Map(shops.map(shop => [shop.id, shop]));
  const states = {pending: '待取货', redeemed: '已核销', cancelled: '已取消'};
  const saleLines = lines => lines.slice(0, 100).map(({name, qty}) => name + ' × ' + qty);
  if (kind === 'pickups') {
    for (const row of ledger.pickups) {
      const shop = shopsById.get(row.shopId);
      if (!shop || !includes(row.time) || (!matches(row.number, row.note) && !row.lines.some(line => matches(line.name)))) continue;
      add(shop, {id: row.number, time: row.time, title: saleLines(row.lines).join('、'), type: states[row.status],
        amount: row.total, actor: person(row), note: row.note, completedAt: row.completedAt});
    }
  }
  for (const shop of shops) {
    if (kind === 'sales') {
      for (const order of shop.orders) {
        if (includes(order.time) && (matches(order.id, person(order), order.payment) || order.lines.some(line => matches(line.name)))) {
          add(shop, {id: order.id, time: order.time, title: saleLines(order.lines).join('、'), type: '销售',
            amount: order.total, actor: person(order), note: order.payment});
        }
        for (const refund of order.refunds) {
          if (!includes(refund.time)) continue;
          const lines = refund.lines.map(line => ({name: order.lines[line.lineIndex].name, qty: line.qty}));
          if (!matches(refund.id, order.id, person(refund), refund.note) && !lines.some(line => matches(line.name))) continue;
          add(shop, {id: refund.id, time: refund.time, title: saleLines(lines).join('、'), type: '退款',
            amount: -refund.amount, actor: person(refund), note: refund.note, reference: order.id});
        }
      }
    }
    if (kind === 'movements') {
      for (const row of shop.movements) {
        if (!includes(row.time) || !matches(row.name, row.sku, row.code, row.type, person(row), row.note)) continue;
        add(shop, {id: row.id, time: row.time, title: row.name, type: row.type, qty: row.delta,
          after: row.after, actor: person(row), note: row.note});
      }
    }
    if (kind === 'expenses' || kind === 'stocktakes') {
      for (const row of shop[kind]) {
        if (!includes(row.time) || !matches(row.id, row.note, person(row))) continue;
        add(shop, {id: row.id, time: row.time, title: row.note, type: kind === 'expenses' ? '支出' : '盘库',
          amount: row.amount ?? row.amountDiff, qty: row.qtyDiff, actor: person(row)});
      }
    }
  }
  rows.sort((a, b) => Date.parse(b.time) - Date.parse(a.time));
  return pageOf(rows, params);
}

function productFields(product) {
  const {name, code, price, min, costRate = null, cover = ''} = product;
  return {name, code, price, min, costRate, cover};
}

function products(data, shops, params) {
  const matches = filterQuery(params);
  const rows = data.ledger.products.filter(p => !p.deleted && matches(p.name, p.code, p.sku));
  rows.sort((a, b) => collator.compare(a.name, b.name) || collator.compare(a.sku, b.sku));
  const page = pageOf(rows, params);
  const reserved = new Map(), selected = new Set(shops.map(shop => shop.id));
  for (const order of data.ledger.pickups) {
    if (order.status !== 'pending' || !selected.has(order.shopId)) continue;
    for (const line of order.lines) reserved.set(line.sku, (reserved.get(line.sku) || 0) + line.qty);
  }
  page.rows = page.rows.map(product => {
    const fields = productFields(product);
    return {...fields, id: product.id, sku: product.sku,
      cover: fields.cover ? base + '/images/' + product.id : '',
      stock: shops.reduce((sum, shop) => sum + shop.inventory[product.id].stock, 0),
      cost: shops.length === 1 ? shops[0].inventory[product.id].cost : null,
      reserved: reserved.get(product.sku) || 0,
      revision: hash([data.storeId, fields])};
  });
  return {...page, rates: data.ledger.costRates};
}

function settings(data) {
  const shops = publicShops(data.ledger), rates = data.ledger.costRates;
  const accounts = data.accounts.users.map(({username, name, role, enabled, shopId}) =>
    ({username, name, role, enabled, shopId}));
  return {shops, rates, accounts, revision: hash([data.storeId, shops, rates])};
}

function checkedLabel(value, max, error) {
  const label = typeof value === 'string' ? value.trim() : '';
  if (!label || label.length > max || /[\u0000-\u001f\u007f]/.test(label)) fail(error);
  return label;
}

function saveProduct(store, current, id, body) {
  const before = current.data.ledger.products.find(p => !p.deleted && p.id === id);
  if (!before) fail('商品已删除或不存在', 404);
  const fields = productFields(before);
  if (body?.revision !== hash([current.data.storeId, fields])) fail('商品已在其他设备修改，请刷新后再编辑', 409);
  const name = checkedLabel(body.name, 200, '商品名称不正确');
  const code = checkedLabel(body.code, 80, '编码或条码不正确');
  if (!number(body.price) || !number(body.min)) fail('售价或低库存提醒数量不正确');
  if (body.costRate !== null && (!body.price || !current.data.ledger.costRates.includes(body.costRate))) {
    fail('请选择有效的采购成本比例');
  }
  if (current.data.ledger.products.some(p => !p.deleted && p.id !== id && p.code === code)) fail('编码或条码已被使用', 409);
  const cover = body.cover === undefined ? fields.cover : body.cover;
  if (body.cover !== undefined && cover !== '') {
    if (typeof cover !== 'string' || cover.length > 100000 || !/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(cover)) {
      fail('请选择有效的商品封面');
    }
    const bytes = Buffer.from(cover.slice(23), 'base64');
    if (bytes[0] !== 255 || bytes[1] !== 216 || bytes.at(-2) !== 255 || bytes.at(-1) !== 217) fail('商品封面格式不正确');
  }
  const updates = {name, code, price: body.price, min: body.min, costRate: body.costRate, cover};
  if (hash(updates) === hash(fields)) return;
  const next = structuredClone(current.data);
  const product = next.ledger.products.find(p => p.id === id);
  Object.assign(product, updates);
  if (product.costRate === null) delete product.costRate;
  store.commit(next, current);
}

function saveSettings(store, current, body) {
  const saved = settings(current.data);
  if (body?.revision !== saved.revision) fail('设置已在其他设备修改，请刷新后再编辑', 409);
  const shop = saved.shops.find(shop => shop.id === body.shop);
  if (!shop) fail('请选择有效的店铺');
  const name = checkedLabel(body.name, 60, '店铺名称不正确');
  if (saved.shops.some(other => other.id !== shop.id && normalize(other.name) === normalize(name))) fail('店铺名称重复', 409);
  const rates = body.rates;
  if (!Array.isArray(rates) || rates.length > 200 || new Set(rates).size !== rates.length ||
    rates.some(rate => !number(rate, 10000))) fail('采购成本比例需为 0% 到 100%，且不可重复');
  if (current.data.ledger.products.some(p => !p.deleted && saved.rates.includes(p.costRate) && !rates.includes(p.costRate))) {
    fail('该成本比例仍有商品使用，请先调整对应商品', 409);
  }
  if (name === shop.name && hash(rates) === hash(saved.rates)) return;
  const next = structuredClone(current.data);
  next.ledger.shops.find(shop => shop.id === body.shop).name = name;
  next.ledger.store = next.ledger.shops[0].name;
  next.ledger.costRates = rates;
  store.commit(next, current);
}

function createAdminDashboard(store) {
  const session = createAdminSession(store, {base, cookieName: 'tcgshop_standalone_admin_session',
    csrfHeader: 'x-admin-csrf', denied: '此后台仅允许管理员账号使用'});
  const assets = new Map([
    ['/', ['index.html', 'text/html']], ['/style.css', ['style.css', 'text/css']],
    ['/app.js', ['app.js', 'application/javascript']]
  ]);
  const headers = {'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer', 'Content-Security-Policy':
    "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"};
  function send(res, status, data, extra = {}) {
    res.writeHead(status, {...headers, 'Content-Type': 'application/json; charset=utf-8', ...extra});
    res.end(JSON.stringify(data));
  }
  return async function handle(req, res) {
    try {
      const url = new URL(req.url, 'http://localhost');
      const route = url.pathname.slice(base.length) || '/';
      if (req.method === 'GET' && assets.has(route)) {
        const [file, type] = assets.get(route);
        const bytes = fs.readFileSync(path.join(__dirname, 'admin-web', file));
        res.writeHead(200, {...headers, 'Content-Type': type + '; charset=utf-8'});
        res.end(bytes);
        return;
      }
      if (req.method === 'POST' && route === '/login') {
        const result = await session.login(req);
        return send(res, 200, result.data, {'Set-Cookie': result.cookie});
      }
      const {session: active, user, current} = session.admin(req);
      const ledger = current.data.ledger;
      if (req.method === 'GET') {
        if (route === '/session') return send(res, 200, {user: {name: user.name}, csrf: active.csrf, shops: publicShops(ledger)});
        if (route === '/settings') return send(res, 200, settings(current.data));
        const image = /^\/images\/([-a-zA-Z0-9]{1,100})$/.exec(route);
        if (image) {
          const cover = ledger.products.find(p => p.id === image[1])?.cover;
          if (!cover) fail('商品封面不存在', 404);
          const bytes = Buffer.from(store.imageGet(cover.slice(6)).split(',')[1], 'base64');
          res.writeHead(200, {...headers, 'Content-Type': 'image/jpeg', 'Content-Length': bytes.length});
          res.end(bytes);
          return;
        }
        const shops = selectedShops(ledger, url.searchParams.get('shop') || '*');
        if (route === '/overview') return send(res, 200, summaries(ledger, shops, url.searchParams));
        if (route === '/records') return send(res, 200, records(ledger, shops, url.searchParams));
        if (route === '/products') return send(res, 200, products(current.data, shops, url.searchParams));
      }
      if (req.method === 'POST') {
        session.csrf(req, active);
        if (route === '/logout') return send(res, 200, {ok: true}, {'Set-Cookie': session.logout(req)});
        const product = /^\/products\/([-a-zA-Z0-9]{1,100})$/.exec(route);
        if (product || route === '/settings') {
          const body = await readBody(req, product ? 110000 : 8192);
          const authorized = session.admin(req);
          session.csrf(req, authorized.session);
          if (product) saveProduct(store, authorized.current, product[1], body);
          else saveSettings(store, authorized.current, body);
          return send(res, 200, {ok: true});
        }
      }
      return send(res, 404, {error: '页面或接口不存在'});
    } catch (error) {
      const known = error.status || !(error instanceof TypeError || error.code);
      return send(res, error.status || (known ? 400 : 500), {error: known ? error.message : '后台暂时无法读取或保存数据'});
    }
  };
}

module.exports = {createAdminDashboard};
