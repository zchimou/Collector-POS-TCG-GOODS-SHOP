'use strict';
const crypto = require('node:crypto');
const {promisify} = require('node:util');
const {readBody} = require('./sync-http');
const derive = promisify(crypto.pbkdf2);
const lifetime = 8 * 60 * 60 * 1000;

function fail(message, status = 400) {
  throw Object.assign(new Error(message), {status});
}

function createAdminSession(store, {base, cookieName, csrfHeader, denied}) {
  const sessions = new Map();
  const attempts = new Map();
  let checking = 0;

  function sessionId(req) {
    const pair = (req.headers.cookie || '').split(';').map(value => value.trim())
      .find(value => value.startsWith(cookieName + '='));
    return pair?.slice(cookieName.length + 1) || '';
  }
  function cookie(req, value, age) {
    const secure = req.socket.encrypted || req.headers['x-forwarded-proto'] === 'https' ||
      String(req.headers.origin || '').startsWith('https:');
    return cookieName + '=' + value + '; Path=' + base + '; HttpOnly; SameSite=Strict; Max-Age=' + age +
      (secure ? '; Secure' : '');
  }
  function admin(req) {
    const id = sessionId(req);
    const session = sessions.get(id);
    if (!session || session.expires <= Date.now()) {
      sessions.delete(id);
      fail('请使用管理员账号登录', 401);
    }
    const current = store.read();
    const user = current.data?.accounts.users.find(user => user.id === session.userId);
    if (!user?.enabled || user.role !== 'admin' || user.hash !== session.hash) {
      sessions.delete(id);
      fail('管理员权限已变化，请重新登录', 401);
    }
    return {session, user, current};
  }
  function csrf(req, session) {
    if (req.headers['sec-fetch-site'] === 'cross-site' || req.headers[csrfHeader] !== session.csrf) {
      fail('页面验证已失效，请刷新后重试', 403);
    }
  }
  async function login(req) {
    if (req.headers['sec-fetch-site'] === 'cross-site') fail('请从本站登录', 403);
    const body = await readBody(req, 8192);
    if (typeof body?.username !== 'string' || body.username.length > 32 ||
        typeof body.password !== 'string' || body.password.length < 8 || body.password.length > 128) {
      fail('账号或密码不正确', 401);
    }
    const username = body.username.normalize('NFKC').trim().toLowerCase();
    const key = req.socket.remoteAddress + '|' + username;
    const now = Date.now();
    for (const [id, attempt] of attempts) if (attempt.until <= now) attempts.delete(id);
    const attempt = attempts.get(key);
    if (attempt?.count >= 8) fail('尝试次数过多，请稍后再登录', 429);
    if (checking >= 4) fail('登录繁忙，请稍后重试', 429);
    if (attempts.size >= 1000 && !attempt) attempts.delete(attempts.keys().next().value);
    attempts.set(key, {count: (attempt?.count || 0) + 1, until: attempt?.until || now + 300000});
    const user = store.read().data?.accounts.users.find(user =>
      user.username.normalize('NFKC').trim().toLowerCase() === username);
    checking++;
    let actual;
    try {
      actual = await derive(body.password, Buffer.from(user?.salt || '0'.repeat(32), 'hex'), 600000, 32, 'sha256');
    } finally {
      checking--;
    }
    if (!user?.enabled || !crypto.timingSafeEqual(actual, Buffer.from(user.hash, 'hex'))) {
      fail('账号或密码不正确', 401);
    }
    if (user.role !== 'admin') fail(denied, 403);
    attempts.delete(key);
    for (const [id, session] of sessions) if (session.expires <= now) sessions.delete(id);
    if (sessions.size >= 256) sessions.delete(sessions.keys().next().value);
    const id = crypto.randomBytes(32).toString('hex');
    const csrf = crypto.randomBytes(24).toString('hex');
    sessions.set(id, {userId: user.id, hash: user.hash, csrf, expires: now + lifetime});
    return {data: {user: {id: user.id, name: user.name}, csrf}, cookie: cookie(req, id, lifetime / 1000)};
  }
  function logout(req) {
    sessions.delete(sessionId(req));
    return cookie(req, '', 0);
  }
  return {admin, csrf, login, logout};
}

module.exports = {createAdminSession, fail};
