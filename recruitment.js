const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

module.exports = async function recruitment(req, res, url, db, helpers) {
  const { send, readBody, clean, DB, DATA_DIR } = helpers;
  if (!url.pathname.startsWith('/api/candidates')) return false;
  if (!Array.isArray(db.candidates)) db.candidates = [];
  const save = () => fs.writeFileSync(DB, JSON.stringify(db, null, 2), 'utf8');
  const fail = (status, error) => { send(res, status, { error }); return true; };
  if (url.pathname === '/api/candidates' && req.method === 'GET') {
    send(res, 200, { candidates: db.candidates });
    return true;
  }
  if (url.pathname === '/api/candidates' && req.method === 'POST') {
    let body;
    try { body = await readBody(req); } catch (error) { return fail(400, error.message); }
    const name = clean(body.name, 80);
    if (!name) return fail(400, '请填写候选人姓名');
    const candidate = { id: crypto.randomUUID(), name, position: clean(body.position, 80), interviewDate: clean(body.interviewDate, 10), status: '待筛选', createdAt: new Date().toISOString(), attachments: [] };
    db.candidates.unshift(candidate);
    save();
    send(res, 201, candidate);
    return true;
  }
  const convert = url.pathname.match(/^\/api\/candidates\/([\w-]+)\/hire$/);
  if (convert && req.method === 'POST') {
    const candidate = db.candidates.find(item => item.id === convert[1]);
    if (!candidate) return fail(404, '候选人不存在');
    if (candidate.employeeId) return fail(409, '该候选人已转入员工档案');
    let body;
    try { body = await readBody(req); } catch (error) { return fail(400, error.message); }
    const department = clean(body.department, 60);
    const date = clean(body.date, 10);
    if (!department || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return fail(400, '请填写部门和入职日期');
    const employee = { id: crypto.randomUUID(), name: candidate.name, department, position: candidate.position, date, status: '待入职', phone: '', email: '', createdAt: new Date().toISOString(), history: [] };
    db.employees.unshift(employee);
    candidate.employeeId = employee.id;
    candidate.status = '已录用';
    save();
    send(res, 201, employee);
    return true;
  }
  const match = url.pathname.match(/^\/api\/candidates\/([\w-]+)(?:\/attachments(?:\/([\w-]+))?)?$/);
  if (!match) return fail(404, '接口不存在');
  const candidate = db.candidates.find(item => item.id === match[1]);
  if (!candidate) return fail(404, '候选人不存在');
  if (req.method === 'PUT' && !url.pathname.includes('/attachments')) {
    let body;
    try { body = await readBody(req); } catch (error) { return fail(400, error.message); }
    if (!clean(body.name, 80)) return fail(400, '请填写候选人姓名');
    const statuses = ['待筛选', '面试中', '已录用', '已入职', '不合适'];
    if (!statuses.includes(body.status)) return fail(400, '状态无效');
    Object.assign(candidate, { name: clean(body.name, 80), position: clean(body.position, 80), interviewDate: clean(body.interviewDate, 10), status: body.status });
    save();
    send(res, 200, candidate);
    return true;
  }
  const directory = path.join(DATA_DIR, 'candidate-attachments');
  if (req.method === 'DELETE' && !url.pathname.includes('/attachments')) {
    const index = db.candidates.indexOf(candidate);
    db.candidates.splice(index, 1);
    try { save(); } catch { db.candidates.splice(index, 0, candidate); return fail(500, '删除失败，请重试'); }
    for (const file of candidate.attachments || []) {
      if (typeof file.storedName !== 'string' || path.basename(file.storedName) !== file.storedName) continue;
      try { fs.unlinkSync(path.join(directory, file.storedName)); } catch (error) { if (error.code !== 'ENOENT') console.error('候选人附件清理失败'); }
    }
    send(res, 200, { ok: true });
    return true;
  }
  if (req.method === 'POST' && url.pathname.endsWith('/attachments')) {
    let original;
    try { original = path.basename(decodeURIComponent(req.headers['x-file-name'] || '').replace(/\\/g, '/')); } catch { return fail(400, '文件名无效'); }
    const ext = path.extname(original).toLowerCase();
    if (!['.pdf', '.doc', '.docx'].includes(ext)) return fail(400, '仅支持 PDF、DOC、DOCX 文件');
    const chunks = [];
    let size = 0;
    try {
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 20 * 1024 * 1024) return fail(413, '文件不能超过 20 MB');
        chunks.push(chunk);
      }
    } catch { return fail(400, '文件上传失败'); }
    if (!size) return fail(400, '文件为空');
    fs.mkdirSync(directory, { recursive: true });
    const id = crypto.randomUUID();
    const storedName = id + ext;
    fs.writeFileSync(path.join(directory, storedName), Buffer.concat(chunks));
    const attachment = { id, originalName: original, storedName, size, uploadedAt: new Date().toISOString() };
    if (!Array.isArray(candidate.attachments)) candidate.attachments = [];
    candidate.attachments.push(attachment);
    try { save(); } catch (error) { candidate.attachments.pop(); fs.unlinkSync(path.join(directory, storedName)); throw error; }
    send(res, 201, attachment);
    return true;
  }
  if (req.method === 'GET' && match[2]) {
    const attachment = (candidate.attachments || []).find(item => item.id === match[2]);
    if (!attachment) return fail(404, '附件不存在');
    const file = path.join(directory, path.basename(attachment.storedName));
    if (!fs.existsSync(file)) return fail(404, '附件文件不存在');
    res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(attachment.originalName)}`, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' });
    fs.createReadStream(file).pipe(res);
    return true;
  }
  return fail(405, '不支持此操作');
};
