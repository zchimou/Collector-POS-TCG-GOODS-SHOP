'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const core = require('./sync-core');
const {readBody} = require('./sync-http');

const route = '/api/internal/catalog/products';
const hash = input => crypto.createHash('sha256').update(input).digest('hex');
const normalizedName = value => value.normalize('NFKC').replace(/^.*?朱&紫\s*/, '').replace(/[\s“”「」]/g, '');
const fail = (message, status = 400) => Object.assign(Error(message), {status});

function createCatalogIntake(store, keyFile, send, enabled) {
  return async function catalogIntake(req, res) {
    try {
      if (req.method !== 'POST' || !fs.existsSync(keyFile)) return send(res, 404, {error: 'Not found'});
      const token = fs.readFileSync(keyFile, 'utf8').trim();
      const actual = req.headers.authorization || '';
      if (!/^[a-f0-9]{64}$/.test(token) || !crypto.timingSafeEqual(Buffer.from(hash(actual), 'hex'), Buffer.from(hash(`Bearer ${token}`), 'hex'))) {
        return send(res, 401, {error: '建档凭证无效'});
      }
      const input = await readBody(req, 90 * 1024);
      const {source, name, category, price, cover} = input || {};
      if (!/^pokemon-cn:\d{1,12}:[a-f0-9]{32}$/.test(source) || typeof name !== 'string' || name !== name.trim() || !name || name.length > 100 || /[\x00-\x1f\x7f]/.test(name)) {
        throw fail('新品来源或名称不正确');
      }
      if (typeof category !== 'string' || category.length > 40 || !Number.isSafeInteger(price) || price <= 0 || price > 1e9) throw fail('分类或售价不正确');
      if (typeof cover !== 'string' || !/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(cover)) throw fail('缺少 JPEG 商品封面');
      const bytes = Buffer.from(cover.slice('data:image/jpeg;base64,'.length), 'base64');
      if (bytes.length < 4 || bytes.length > 60 * 1024 || bytes[0] !== 255 || bytes[1] !== 216 || bytes.at(-2) !== 255 || bytes.at(-1) !== 217) throw fail('封面必须是 60 KiB 以内的 JPEG');

      if (!enabled()) return send(res, 409, {error: '宝可梦新品自动同步已关闭'});
      const current = store.read();
      if (!current.data) throw fail('POS 账本尚未初始化', 409);
      const id = 'pkmcn-' + hash(source).slice(0, 32);
      const existing = current.data.ledger.products.find(p => p.id === id || (!p.deleted && normalizedName(p.name) === normalizedName(name)));
      if (existing) return send(res, 200, {result: 'skipped', sku: existing.sku, name: existing.name});

      const next = structuredClone(current.data);
      const ledger = next.ledger;
      const used = new Set(ledger.products.flatMap(p => [p.sku, p.code]));
      let sequence = ledger.nextSku;
      while (used.has(String(sequence).padStart(6, '0'))) sequence++;
      const sku = String(sequence).padStart(6, '0');
      ledger.nextSku = sequence + 1;
      ledger.products.push({id, name, sku, code: sku, category: ledger.categories.includes(category) ? category : '未选择',
        price, stock: 0, cost: 0, catalogCost: 0, min: 0, cover, symbol: '◇', tint: '#e8eee4', art: '#6f9c66'});
      for (const shop of ledger.shops) shop.inventory[id] = {stock: 0, cost: 0};
      // Read, duplicate check and commit are synchronous within this request.
      store.commit(core.validate(next), current);
      return send(res, 201, {result: 'created', name, sku, price, stock: 0, coverHash: hash(bytes)});
    } catch (error) {
      return send(res, error.status || 500, {error: error.status ? error.message : 'POS 新品建档未确认，请查阅 服务器 日志'});
    }
  };
}

module.exports = {route, createCatalogIntake};
