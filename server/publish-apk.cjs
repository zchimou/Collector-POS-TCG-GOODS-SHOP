'use strict';
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const {readManifest} = require('./updates');

const [apk, versionName, code, notes = '功能与体验更新'] = process.argv.slice(2);
const versionCode = Number(code);
if (!apk || !/^\d+\.\d+\.\d+$/.test(versionName) || !Number.isSafeInteger(versionCode) ||
    versionCode < 1 || versionCode > 2147483647 || notes.length > 4000) {
  throw Error('用法：node publish-apk.cjs <签名APK> <版本> <内部版本号> [更新说明]');
}
const file = fs.readFileSync(apk);
if (file.length > 100 * 1024 * 1024 || file.subarray(0, 4).toString('hex') !== '504b0304') throw Error('APK 文件无效');
const dir = path.join(__dirname, 'data', 'updates');
const latest = path.join(dir, 'latest.json');
const sha256 = crypto.createHash('sha256').update(file).digest('hex');
fs.mkdirSync(dir,{recursive:true});
const lock = path.join(dir,'.publish.lock');
const fd = fs.openSync(lock,'wx');
const pending = latest + '.tmp-' + process.pid;
try {
  if (fs.existsSync(latest)) {
    const old = readManifest(dir);
    if (versionCode <= old.versionCode) throw Error('内部版本号必须大于已发布版本');
  }
  fs.writeFileSync(path.join(dir, sha256 + '.apk'), file);
  const manifest = {schema:1, packageName:'com.tcgshop.pos.standalone', versionName, versionCode,
    size:file.length, sha256, notes};
  fs.writeFileSync(pending, JSON.stringify(manifest));
  fs.renameSync(pending, latest);
  console.log('已发布', versionName, '内部版本号', versionCode);
} finally {
  fs.closeSync(fd);
  fs.rmSync(pending,{force:true});
  fs.unlinkSync(lock);
}
