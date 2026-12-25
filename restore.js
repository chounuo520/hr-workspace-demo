const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const JSZip = require('jszip');

const groups = ['employees', 'salaries', 'candidates', 'tasks', 'performance', 'training', 'attendance', 'knowledge', 'contracts'];
const workspaceGroups = groups.slice(3);
const pending = new Map();
const maxBytes = 50 * 1024 * 1024;

function owner(req) {
  return (req.headers.cookie || '').split(';').map(part => part.trim()).find(part => part.startsWith('sid=')) || '';
}

function digest(db) {
  return crypto.createHash('sha256').update(JSON.stringify(db)).digest('hex');
}

function currentGroups(db) {
  const result = { employees: db.employees || [], salaries: db.salaries || [], candidates: db.candidates || [] };
  for (const name of workspaceGroups) result[name] = db.workspace?.[name] || [];
  return result;
}

async function makeRecovery(db, dataDir) {
  const zip = new JSZip();
  zip.file('backup.json', JSON.stringify({ version: 1, createdAt: new Date().toISOString(), groups: currentGroups(db), profile: db.admin.profile || {} }, null, 2));
  for (const directory of ['candidate-attachments', 'resumes', 'avatars', 'workspace-attachments']) {
    const folder = path.join(dataDir, directory);
    if (!fs.existsSync(folder)) continue;
    for (const name of fs.readdirSync(folder)) {
      const file = path.join(folder, name);
      if (fs.statSync(file).isFile()) zip.file(directory + '/' + name, fs.readFileSync(file));
    }
  }
  const recoveryDir = path.join(dataDir, 'recovery');
  fs.mkdirSync(recoveryDir, { recursive: true });
  const filename = `recovery-${Date.now()}-${crypto.randomUUID()}.zip`;
  fs.writeFileSync(path.join(recoveryDir, filename), await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }), { flag: 'wx' });
  return filename;
}

module.exports = async function restore(req, res, url, db, { send, readBody, DB, DATA_DIR }) {
  if (!url.pathname.startsWith('/api/restore/')) return false;
  const fail = (status, error) => { send(res, status, { error }); return true; };
  for (const [token, entry] of pending) if (entry.expires < Date.now()) pending.delete(token);
  if (req.method === 'GET' && url.pathname === '/api/restore/points') {
    const folder = path.join(DATA_DIR, 'recovery');
    const points = fs.existsSync(folder) ? fs.readdirSync(folder).filter(name => /^recovery-\d+-[\w-]+\.zip$/.test(name)).sort().reverse() : [];
    send(res, 200, { points });
    return true;
  }
  const point = url.pathname.match(/^\/api\/restore\/points\/(recovery-\d+-[\w-]+\.zip)$/);
  if (req.method === 'GET' && point) {
    const file = path.join(DATA_DIR, 'recovery', point[1]);
    if (!fs.existsSync(file)) return fail(404, '恢复点不存在');
    res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Disposition': `attachment; filename="${point[1]}"`, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' });
    fs.createReadStream(file).pipe(res);
    return true;
  }
  if (req.method !== 'POST') return fail(405, '不支持此操作');
  if (url.pathname === '/api/restore/preview') {
    const chunks = [];
    let length = 0;
    try {
      for await (const chunk of req) {
        length += chunk.length;
        if (length > maxBytes) return fail(413, '备份文件不能超过 50 MB');
        chunks.push(chunk);
      }
      const zip = await JSZip.loadAsync(Buffer.concat(chunks), { checkCRC32: false });
      const entries = Object.values(zip.files);
      if (entries.length > 5000 || entries.some(entry => entry.unsafeOriginalName && entry.unsafeOriginalName !== entry.name)) return fail(400, '备份包含无效路径或过多文件');
      const total = entries.reduce((sum, entry) => sum + (entry._data?.uncompressedSize || 0), 0);
      if (total > maxBytes * 2) return fail(400, '备份解压后超过大小限制');
      const manifest = zip.file('backup.json');
      if (!manifest || (manifest._data?.uncompressedSize || 0) > 10 * 1024 * 1024) return fail(400, '备份清单缺失或过大');
      const backup = JSON.parse(await manifest.async('string'));
      if (backup.version !== 1 || !backup.groups || typeof backup.groups !== 'object') return fail(400, '备份版本或数据格式无效');
      for (const name of groups) {
        if (!Array.isArray(backup.groups[name])) return fail(400, `备份缺少 ${name} 数据`);
        const ids = new Set();
        for (const item of backup.groups[name]) {
          if (!item || typeof item !== 'object' || typeof item.id !== 'string' || !/^[\w-]+$/.test(item.id) || ids.has(item.id)) return fail(400, `${name} 包含无效或重复的记录`);
          ids.add(item.id);
        }
      }
      const token = crypto.randomBytes(24).toString('hex');
      pending.set(token, { zip, backup, owner: owner(req), digest: digest(db), expires: Date.now() + 10 * 60 * 1000 });
      const current = currentGroups(db);
      const counts = Object.fromEntries(groups.map(name => [name, { current: current[name].length, backup: backup.groups[name].length }]));
      counts.profile = { current: 1, backup: backup.profile && typeof backup.profile === 'object' ? 1 : 0 };
      send(res, 200, { token, createdAt: backup.createdAt, counts });
      return true;
    } catch { return fail(400, '无法读取备份，请确认 ZIP 文件完整'); }
  }
  if (url.pathname !== '/api/restore/apply') return fail(404, '接口不存在');
  let body;
  try { body = await readBody(req); } catch (error) { return fail(400, error.message); }
  const entry = pending.get(body.token);
  if (!entry || entry.owner !== owner(req) || entry.expires < Date.now()) return fail(400, '恢复预览已过期，请重新选择文件');
  if (entry.digest !== digest(db)) return fail(409, '数据在预览后发生变化，请重新预览');
  if (!Array.isArray(body.groups) || !body.groups.length || body.groups.some(name => ![...groups, 'profile'].includes(name))) return fail(400, '请选择有效的恢复模块');
  const selected = new Set(body.groups);
  const before = currentGroups(db);
  const next = structuredClone(before);
  for (const name of selected) if (name !== 'profile') next[name] = structuredClone(entry.backup.groups[name]);
  if (selected.has('profile') && (!entry.backup.profile || typeof entry.backup.profile !== 'object')) return fail(400, '备份中没有工作台设置');
  const available = new Map(next.employees.map(employee => [employee.id, employee]));
  const backupEmployees = new Map(entry.backup.groups.employees.map(employee => [employee.id, employee]));
  const addedEmployees = [];
  for (const name of ['salaries', 'candidates', ...workspaceGroups]) {
    for (const item of next[name]) {
      if (!item.employeeId || available.has(item.employeeId)) continue;
      const employee = backupEmployees.get(item.employeeId) || before.employees.find(person => person.id === item.employeeId);
      if (!employee) return fail(400, `记录关联的员工 ${item.employeeId} 无法找到，恢复已停止`);
      next.employees.push(structuredClone(employee));
      available.set(employee.id, employee);
      addedEmployees.push(employee.name || employee.id);
    }
  }
  if (addedEmployees.length && !body.confirmMissing) return send(res, 409, { error: '需要补入缺失员工', missingEmployees: addedEmployees }) || true;
  const required = [];
  if (selected.has('candidates')) for (const candidate of next.candidates) for (const file of candidate.attachments || []) required.push(['candidate-attachments', file.storedName]);
  if (selected.has('profile') && entry.backup.profile.avatar) required.push(['avatars', entry.backup.profile.avatar]);
  for (const name of workspaceGroups) if (selected.has(name)) for (const item of next[name]) for (const file of item.attachments || []) required.push(['workspace-attachments', file.storedName]);
  for (const employee of next.employees) {
    if ((selected.has('employees') || !before.employees.some(person => person.id === employee.id)) && employee.resume?.storedName) required.push(['resumes', employee.resume.storedName]);
  }
  const writes = [];
  const staged = new Map();
  try {
    for (const [directory, filename] of required) {
      if (typeof filename !== 'string' || path.basename(filename) !== filename || !/^[\w.-]+$/.test(filename)) return fail(400, '备份包含无效附件名');
      const file = entry.zip.file(directory + '/' + filename);
      if (!file) return fail(400, `备份缺少附件 ${filename}`);
      const bytes = await file.async('nodebuffer');
      const target = path.join(DATA_DIR, directory, filename);
      if (staged.has(target)) {
        if (!staged.get(target).equals(bytes)) return fail(409, `附件 ${filename} 内容冲突`);
        continue;
      }
      staged.set(target, bytes);
      if (fs.existsSync(target)) {
        if (!fs.readFileSync(target).equals(bytes)) return fail(409, `附件 ${filename} 与当前文件冲突`);
      } else writes.push({ target, bytes });
    }
    if (entry.digest !== digest(db)) return fail(409, '数据在预览后发生变化，请重新预览');
    const recovery = await makeRecovery(db, DATA_DIR);
    if (entry.digest !== digest(db)) return fail(409, '数据在恢复期间发生变化，请重新预览');
    const nextDb = structuredClone(db);
    nextDb.employees = next.employees;
    nextDb.salaries = next.salaries;
    nextDb.candidates = next.candidates;
    if (selected.has('profile')) {
      const profile = entry.backup.profile;
      nextDb.admin.profile = { ...nextDb.admin.profile, nickname: typeof profile.nickname === 'string' ? profile.nickname.slice(0, 40) : '管理员', avatar: typeof profile.avatar === 'string' ? profile.avatar : '' };
      if (profile.reminders && ['contract', 'probation', 'interview', 'training'].every(key => Number.isInteger(profile.reminders[key]) && profile.reminders[key] >= 0 && profile.reminders[key] <= 365)) nextDb.admin.profile.reminders = profile.reminders;
    }
    nextDb.workspace = { ...(nextDb.workspace || {}) };
    for (const name of workspaceGroups) nextDb.workspace[name] = next[name];
    const created = [];
    const temp = DB + '.' + crypto.randomUUID() + '.tmp';
    try {
      for (const file of writes) {
        fs.mkdirSync(path.dirname(file.target), { recursive: true });
        fs.writeFileSync(file.target, file.bytes, { flag: 'wx' });
        created.push(file.target);
      }
      fs.writeFileSync(temp, JSON.stringify(nextDb, null, 2), { flag: 'wx' });
      fs.renameSync(temp, DB);
      Object.assign(db, nextDb);
    } catch (error) {
      for (const file of created) try { fs.unlinkSync(file); } catch {}
      try { fs.unlinkSync(temp); } catch {}
      throw error;
    }
    pending.delete(body.token);
    send(res, 200, { ok: true, addedEmployees, recovery });
    return true;
  } catch { return fail(500, '恢复失败，现有数据保持不变'); }
};
