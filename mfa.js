const crypto = require('node:crypto');
const fs = require('node:fs');

const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function base32(buffer) {
  let bits = 0;
  let value = 0;
  let output = '';
  for (const byte of buffer) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) { output += alphabet[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits) output += alphabet[(value << (5 - bits)) & 31];
  return output;
}

function decode(secret) {
  let value = 0;
  let bits = 0;
  const bytes = [];
  for (const char of secret) {
    const index = alphabet.indexOf(char);
    if (index < 0) throw new Error('Invalid secret');
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) { bytes.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(bytes);
}

function validCode(secret, code, lastStep = -1) {
  if (!/^\d{6}$/.test(String(code || ''))) return -1;
  const current = Math.floor(Date.now() / 30000);
  for (let step = current - 1; step <= current + 1; step++) {
    if (step <= lastStep) continue;
    const counter = Buffer.alloc(8);
    counter.writeBigUInt64BE(BigInt(step));
    const mac = crypto.createHmac('sha1', decode(secret)).update(counter).digest();
    const offset = mac[mac.length - 1] & 15;
    const expected = String((mac.readUInt32BE(offset) & 0x7fffffff) % 1000000).padStart(6, '0');
    if (crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(String(code)))) return step;
  }
  return -1;
}

function recoveryHash(code) { return crypto.createHash('sha256').update(String(code).trim().toUpperCase()).digest('hex'); }

function verify(admin, code) {
  const step = validCode(admin.mfa.secret, code, admin.mfa.lastStep ?? -1);
  if (step >= 0) { admin.mfa.lastStep = step; return true; }
  const hash = recoveryHash(code);
  const index = admin.mfa.recoveryCodes.indexOf(hash);
  if (index < 0) return false;
  admin.mfa.recoveryCodes.splice(index, 1);
  return true;
}

async function setup(req, res, url, db, helpers) {
  if (!url.pathname.startsWith('/api/mfa/')) return false;
  const { sessions, cookie, send, readBody, DB, hashPassword, safeEqual } = helpers;
  const session = sessions.get(cookie(req, 'sid'));
  if (url.pathname === '/api/mfa/rebind' || url.pathname === '/api/mfa/rebind/confirm') {
    if (!session || session.expires < Date.now() || session.setupOnly || !db.admin.mfa) { send(res, 401, { error: '请重新登录' }); return true; }
    if (req.method !== 'POST') { send(res, 405, { error: '不支持此操作' }); return true; }
    let body;
    try { body = await readBody(req); } catch (error) { send(res, 400, { error: error.message }); return true; }
    session.rebindAttempts = (session.rebindAttempts || 0) + 1;
    if (session.rebindAttempts > 10) { sessions.delete(cookie(req, 'sid')); send(res, 429, { error: '尝试次数过多，请重新登录' }); return true; }
    if (url.pathname === '/api/mfa/rebind') {
      const hash = hashPassword(typeof body.password === 'string' ? body.password : '', db.admin.salt).hash;
      if (!safeEqual(hash, db.admin.hash)) { send(res, 401, { error: '当前密码不正确' }); return true; }
      session.rebindSecret = base32(crypto.randomBytes(20));
      session.rebindExpires = Date.now() + 10 * 60 * 1000;
      send(res, 200, { secret: session.rebindSecret });
      return true;
    }
    if (!session.rebindSecret || session.rebindExpires < Date.now()) { send(res, 400, { error: '绑定已过期，请重新开始' }); return true; }
    const step = validCode(session.rebindSecret, body.code);
    if (step < 0) { send(res, 400, { error: '验证码无效，请重试' }); return true; }
    const codes = Array.from({ length: 10 }, () => crypto.randomBytes(8).toString('hex').toUpperCase());
    const previous = db.admin.mfa;
    db.admin.mfa = { secret: session.rebindSecret, lastStep: step, recoveryCodes: codes.map(recoveryHash) };
    try { fs.writeFileSync(DB, JSON.stringify(db, null, 2), 'utf8'); } catch (error) { db.admin.mfa = previous; throw error; }
    delete session.rebindSecret;
    delete session.rebindExpires;
    delete session.rebindAttempts;
    const currentId = cookie(req, 'sid');
    sessions.clear();
    sessions.set(currentId, session);
    send(res, 200, { recoveryCodes: codes });
    return true;
  }
  if (!session || session.expires < Date.now() || !session.setupOnly || db.admin.mfa) { send(res, 401, { error: '请重新登录' }); return true; }
  if (req.method === 'GET' && url.pathname === '/api/mfa/setup') {
    if (!session.secret) session.secret = base32(crypto.randomBytes(20));
    const uri = `otpauth://totp/${encodeURIComponent('人事工作台:' + db.admin.username)}?secret=${session.secret}&issuer=${encodeURIComponent('人事工作台')}&algorithm=SHA1&digits=6&period=30`;
    send(res, 200, { secret: session.secret, uri });
    return true;
  }
  if (req.method === 'POST' && url.pathname === '/api/mfa/setup') {
    let body;
    try { body = await readBody(req); } catch (error) { send(res, 400, { error: error.message }); return true; }
    session.setupAttempts = (session.setupAttempts || 0) + 1;
    if (session.setupAttempts > 10) { sessions.delete(cookie(req, 'sid')); send(res, 429, { error: '尝试次数过多，请重新登录' }); return true; }
    const step = session.secret ? validCode(session.secret, body.code) : -1;
    if (step < 0) { send(res, 400, { error: '验证码无效，请重试' }); return true; }
    const codes = Array.from({ length: 10 }, () => crypto.randomBytes(8).toString('hex').toUpperCase());
    db.admin.mfa = { secret: session.secret, lastStep: step, recoveryCodes: codes.map(recoveryHash) };
    try { fs.writeFileSync(DB, JSON.stringify(db, null, 2), 'utf8'); } catch (error) { delete db.admin.mfa; throw error; }
    session.setupOnly = false;
    session.expires = Date.now() + 8 * 60 * 60 * 1000;
    delete session.secret;
    const secure = req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
    send(res, 200, { recoveryCodes: codes }, { 'Set-Cookie': `sid=${cookie(req, 'sid')}; HttpOnly; SameSite=Strict; Path=/; Max-Age=28800${secure}` });
    return true;
  }
  send(res, 404, { error: '接口不存在' });
  return true;
}

module.exports = { verify, setup };
