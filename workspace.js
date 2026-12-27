const fs = require('node:fs');
const crypto = require('node:crypto');
const path = require('node:path');

const collections = {
  tasks: ['title', 'date', 'status', 'note'],
  performance: ['employeeId', 'period', 'title', 'status', 'note'],
  training: ['employeeId', 'title', 'date', 'status', 'note'],
  attendance: ['employeeId', 'date', 'status', 'note'],
  knowledge: ['title', 'category', 'date', 'version', 'note'],
  contracts: ['employeeId', 'title', 'startDate', 'date', 'status', 'note']
};

function calendarDay(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const time = Date.parse(value + 'T00:00:00Z');
  if (!Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== value) return null;
  return time / 86400000;
}

function contractClosed(entry) {
  return ['已续签', '已结束'].includes(entry.status);
}

module.exports = async function workspace(req, res, url, db, { send, readBody, clean, DB, DATA_DIR }) {
  const attachmentMatch = url.pathname.match(/^\/api\/workspace\/([a-z]+)\/([\w-]+)\/attachments(?:\/([\w-]+))?$/);
  if (attachmentMatch) {
    const [, kind, id, fileId] = attachmentMatch;
    if (!collections[kind]) { send(res, 404, { error: '模块不存在' }); return true; }
    const entry = (db.workspace?.[kind] || []).find(item => item.id === id);
    if (!entry) { send(res, 404, { error: '记录不存在' }); return true; }
    const folder = path.join(DATA_DIR, 'workspace-attachments');
    if (req.method === 'POST' && !fileId) {
      let original;
      try { original = path.basename(decodeURIComponent(req.headers['x-file-name'] || '').replace(/\\/g, '/')); } catch { send(res, 400, { error: '文件名无效' }); return true; }
      const ext = path.extname(original).toLowerCase();
      if (!['.pdf', '.doc', '.docx', '.xlsx', '.png', '.jpg', '.jpeg'].includes(ext)) { send(res, 400, { error: '不支持此附件类型' }); return true; }
      let size = 0;
      const chunks = [];
      for await (const chunk of req) { size += chunk.length; if (size > 20 * 1024 * 1024) { send(res, 413, { error: '附件不能超过 20 MB' }); return true; } chunks.push(chunk); }
      if (!size) { send(res, 400, { error: '文件为空' }); return true; }
      const file = { id: crypto.randomUUID(), originalName: original, size, uploadedAt: new Date().toISOString() };
      file.storedName = file.id + ext;
      fs.mkdirSync(folder, { recursive: true });
      const target = path.join(folder, file.storedName);
      fs.writeFileSync(target, Buffer.concat(chunks), { flag: 'wx' });
      if (!Array.isArray(entry.attachments)) entry.attachments = [];
      entry.attachments.push(file);
      try { fs.writeFileSync(DB, JSON.stringify(db, null, 2), 'utf8'); } catch (error) { entry.attachments.pop(); fs.unlinkSync(target); throw error; }
      send(res, 201, file);
      return true;
    }
    if (req.method === 'GET' && fileId) {
      const file = (entry.attachments || []).find(item => item.id === fileId);
      if (!file || !fs.existsSync(path.join(folder, path.basename(file.storedName)))) { send(res, 404, { error: '附件不存在' }); return true; }
      res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(file.originalName)}`, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' });
      fs.createReadStream(path.join(folder, path.basename(file.storedName))).pipe(res);
      return true;
    }
    send(res, 405, { error: '不支持此操作' });
    return true;
  }
  const match = url.pathname.match(/^\/api\/workspace\/([a-z]+)(?:\/([\w-]+))?$/);
  if (!match) return false;
  const [, kind, id] = match;
  if (!collections[kind]) { send(res, 404, { error: '模块不存在' }); return true; }
  if (!db.workspace) db.workspace = {};
  if (!Array.isArray(db.workspace[kind])) db.workspace[kind] = [];
  const items = db.workspace[kind];
  if (req.method === 'GET' && !id) {
    const today = calendarDay(new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' }).format(new Date()));
    if (kind === 'contracts') {
      const limit = db.admin.profile?.reminders?.contract ?? 30;
      const counts = { upcoming: 0, overdue: 0 };
      const rows = items.map(entry => {
        const end = calendarDay(entry.date);
        const remainingDays = end === null ? null : end - today;
        if (!contractClosed(entry) && remainingDays !== null && remainingDays <= limit) {
          if (remainingDays < 0) counts.overdue++;
          else counts.upcoming++;
        }
        return { ...entry, remainingDays };
      });
      send(res, 200, url.searchParams.get('summary') === '1' ? counts : { items: rows });
      return true;
    }
    if (kind === 'tasks') {
      let changed = false;
      const settings = db.admin.profile?.reminders || {};
      const sources = [
        ['contracts', db.workspace.contracts || [], settings.contract ?? 30, '合同到期：', entry => entry.date, entry => entry.title, contractClosed],
        ['training', db.workspace.training || [], settings.training ?? 7, '培训截止：', entry => entry.date, entry => entry.title, entry => entry.status === '已完成'],
        ['interview', db.candidates || [], settings.interview ?? 7, '面试：', entry => entry.interviewDate, entry => entry.name, entry => ['已录用', '已入职', '不合适'].includes(entry.status)],
        ['probation', db.employees || [], settings.probation ?? 7, '预计转正：', entry => entry.trialEndDate, entry => entry.name, entry => ['在职', '离职'].includes(entry.status)]
      ];
      for (const [source, entries, days, prefix, dateOf, titleOf, done] of sources) {
        for (const entry of entries) {
          const date = dateOf(entry);
          const sourceId = source + ':' + entry.id;
          const existing = items.find(item => item.sourceId === sourceId);
          if (done(entry) || !date) {
            if (existing && existing.status !== '已完成') { existing.status = '已完成'; changed = true; }
            continue;
          }
          if (source === 'contracts') {
            const end = calendarDay(date);
            if (end === null || end - today > days) continue;
          } else {
            const due = new Date(date + 'T00:00:00');
            if (!Number.isFinite(due.getTime()) || due.getTime() > Date.now() + days * 86400000) continue;
          }
          const title = prefix + titleOf(entry);
          if (existing) {
            if (existing.title !== title || existing.date !== date) { existing.title = title; existing.date = date; existing.status = '待处理'; changed = true; }
            continue;
          }
          items.push({ id: crypto.randomUUID(), sourceId, title, date, status: '待处理', note: '', createdAt: new Date().toISOString() });
          changed = true;
        }
      }
      if (changed) fs.writeFileSync(DB, JSON.stringify(db, null, 2), 'utf8');
    }
    send(res, 200, { items }); return true;
  }
  const index = id ? items.findIndex(item => item.id === id) : -1;
  if (id && index < 0) { send(res, 404, { error: '记录不存在' }); return true; }
  if (req.method === 'DELETE' && id) {
    items.splice(index, 1);
    fs.writeFileSync(DB, JSON.stringify(db, null, 2), 'utf8');
    send(res, 200, { ok: true });
    return true;
  }
  if ((req.method !== 'POST' || id) && (req.method !== 'PUT' || !id)) {
    send(res, 405, { error: '不支持此操作' }); return true;
  }
  let body;
  try { body = await readBody(req); } catch (error) { send(res, 400, { error: error.message }); return true; }
  const values = {};
  for (const field of collections[kind]) values[field] = clean(body[field], field === 'note' ? 2000 : 120);
  if (kind === 'contracts') {
    if (id && body.startDate === undefined) values.startDate = items[index].startDate || '';
    if ([values.startDate, values.date].some(value => value && calendarDay(value) === null)) {
      send(res, 400, { error: '请填写有效的合同日期' }); return true;
    }
    if (values.date && values.startDate > values.date) {
      send(res, 400, { error: '到期日期不能早于开始日期' }); return true;
    }
  }
  if (kind === 'attendance' && (!values.employeeId || !values.date)) { send(res, 400, { error: '请选择员工并填写日期' }); return true; }
  if (kind !== 'attendance' && !values.title) { send(res, 400, { error: '请填写标题' }); return true; }
  if (values.employeeId && !db.employees.some(employee => employee.id === values.employeeId)) { send(res, 400, { error: '员工不存在' }); return true; }
  const entry = id ? items[index] : { id: crypto.randomUUID(), createdAt: new Date().toISOString() };
  Object.assign(entry, values, { updatedAt: new Date().toISOString() });
  if (!id) items.unshift(entry);
  fs.writeFileSync(DB, JSON.stringify(db, null, 2), 'utf8');
  send(res, id ? 200 : 201, entry);
  return true;
};
