'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assets = new Set(["index.html","style.css","theme.css","local-pickups.js","pickup-core.js","sync-core.js","sync-delta.js","sync-assets.js","ledger-store.js","nas-sync.js","auth.js","shops.js","camera.js","scanner.js","product-editor.js","refunds.js","receipt-codes.js","printer.js","loyverse-import.js","pickup-logo.js","pickup-voucher.js","raffle.js","pickup.js","app.js","vendor/zxing-browser-0.2.1.min.js","standalone.js","catalog-ui.js"]);
const types = {'.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css'};

module.exports = function servePOS(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return false;
  const route = req.url.split('?')[0];
  const name = route === '/' ? 'index.html' : route.slice(1);
  if (!assets.has(name)) return false;
  const file = fs.readFileSync(path.join(__dirname, 'pos-web', name));
  res.writeHead(200, {'Content-Type': types[path.extname(name)] + '; charset=utf-8',
    'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Length': file.length});
  res.end(req.method === 'HEAD' ? undefined : file);
  return true;
};
