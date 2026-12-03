'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {readBody} = require('./sync-http');

const route = '/api/catalog/settings';

function createCatalogSettings(store, dataDir, keyFile, send) {
  const settingsFile = path.join(dataDir, 'catalog-settings.json');
  function enabled() {
    try {
      return JSON.parse(fs.readFileSync(settingsFile, 'utf8')).enabled === true;
    } catch (error) {
      if (error.code === 'ENOENT') return false;
      throw error;
    }
  }
  function status() {
    const available = fs.existsSync(keyFile) && Boolean(store.read().data);
    return {available, enabled: available && enabled()};
  }
  async function handle(req, res) {
    try {
      if (req.method === 'GET') return send(res, 200, status());
      if (req.method !== 'PUT') return send(res, 405, {error: '不支持该新品设置操作'});
      const body = await readBody(req, 4096);
      if (typeof body?.enabled !== 'boolean' || typeof body.actorId !== 'string') {
        return send(res, 400, {error: '新品同步设置格式错误'});
      }
      const actor = store.read().data?.accounts.users.find(user => user.id === body.actorId);
      if (!actor?.enabled || actor.role !== 'admin') return send(res, 403, {error: '只有管理员可以修改新品同步设置'});
      if (!fs.existsSync(keyFile)) return send(res, 409, {error: '请先完成服务器的新品同步安装'});
      const pending = settingsFile + '.tmp';
      fs.writeFileSync(pending, JSON.stringify({enabled: body.enabled}), {mode: 0o600});
      fs.renameSync(pending, settingsFile);
      return send(res, 200, status());
    } catch (error) {
      return send(res, error.status || 500, {error: error.status ? error.message : '服务器未能读取或保存新品同步设置'});
    }
  }
  return {enabled, handle};
}

module.exports = {route, createCatalogSettings};
