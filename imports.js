const fs = require('node:fs');
const crypto = require('node:crypto');
const ExcelJS = require('exceljs');
const JSZip = require('jszip');

const pending = new Map();
const fields = { '姓名': 'name', '部门': 'department', '岗位': 'position', '入职日期': 'date', '日期': 'date', '手机号': 'phone', '手机': 'phone', '邮箱': 'email', '状态': 'status' };
const sid = req => (req.headers.cookie || '').split(';').map(part => part.trim()).find(part => part.startsWith('sid=')) || '';
const digest = employees => crypto.createHash('sha256').update(JSON.stringify(employees)).digest('hex');

module.exports = async function importEmployees(req, res, url, db, { send, readBody, DB }) {
  if (!url.pathname.startsWith('/api/import/employees/')) return false;
  const fail = (status, error) => { send(res, status, { error }); return true; };
  for (const [token, entry] of pending) if (entry.expires < Date.now()) pending.delete(token);
  if (req.method !== 'POST') return fail(405, '不支持此操作');
  if (url.pathname === '/api/import/employees/preview') {
    let size = 0;
    const chunks = [];
    try {
      for await (const chunk of req) { size += chunk.length; if (size > 5 * 1024 * 1024) return fail(413, '文件不能超过 5 MB'); chunks.push(chunk); }
      const buffer = Buffer.concat(chunks);
      const archive = await JSZip.loadAsync(buffer);
      const files = Object.values(archive.files);
      if (files.length > 1000 || files.reduce((sum, file) => sum + (file._data?.uncompressedSize || 0), 0) > 30 * 1024 * 1024) return fail(400, 'Excel 文件内容过大');
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(buffer);
      const sheet = workbook.worksheets[0];
      if (!sheet || sheet.rowCount > 5001 || sheet.columnCount > 100) return fail(400, '工作表为空或行列数超出限制');
      const columns = new Map();
      sheet.getRow(1).eachCell((cell, column) => { const field = fields[String(cell.value || '').trim()]; if (field) columns.set(column, field); });
      if (!['name', 'department', 'date'].every(field => [...columns.values()].includes(field))) return fail(400, '首行需要包含姓名、部门和入职日期');
      const rows = [];
      const seen = new Set(db.employees.map(employee => String(employee.name).trim().toLowerCase()));
      for (let number = 2; number <= sheet.rowCount; number++) {
        const row = sheet.getRow(number);
        const values = {};
        for (const [column, field] of columns) {
          let value = row.getCell(column).value;
          if (value instanceof Date) value = value.toISOString().slice(0, 10);
          else if (typeof value !== 'string' && typeof value !== 'number') value = '';
          values[field] = String(value ?? '').trim().slice(0, 120);
        }
        if (!Object.values(values).some(Boolean)) continue;
        const errors = [];
        if (!values.name || !values.department || !/^\d{4}-\d{2}-\d{2}$/.test(values.date || '')) errors.push('姓名、部门和有效格式的入职日期必填');
        const name = (values.name || '').toLowerCase();
        if (name && seen.has(name)) errors.push('姓名重复，请核对后修改表格');
        if (name) seen.add(name);
        if (values.status && !['待入职', '试用期', '在职', '离职'].includes(values.status)) errors.push('状态无效');
        rows.push({ number, values, errors });
      }
      if (!rows.length) return fail(400, '没有可导入的数据行');
      const token = crypto.randomBytes(24).toString('hex');
      pending.set(token, { rows, owner: sid(req), digest: digest(db.employees), expires: Date.now() + 10 * 60 * 1000 });
      send(res, 200, { token, rows });
      return true;
    } catch { return fail(400, '无法读取 Excel 文件，请选择有效的 .xlsx 文件'); }
  }
  if (url.pathname !== '/api/import/employees/apply') return fail(404, '接口不存在');
  let body;
  try { body = await readBody(req); } catch (error) { return fail(400, error.message); }
  const entry = pending.get(body.token);
  if (!entry || entry.owner !== sid(req) || entry.expires < Date.now()) return fail(400, '导入预览已过期，请重新选择文件');
  if (entry.digest !== digest(db.employees)) return fail(409, '员工档案已发生变化，请重新预览');
  if (entry.rows.some(row => row.errors.length)) return fail(400, '请先修正表格中列出的错误');
  const employees = entry.rows.map(({ values }) => ({ id: crypto.randomUUID(), name: values.name, department: values.department, position: values.position || '', manager: '', date: values.date, status: values.status || '待入职', phone: values.phone || '', email: values.email || '', history: [], createdAt: new Date().toISOString() }));
  const next = { ...db, employees: [...employees, ...db.employees] };
  const temp = DB + '.' + crypto.randomUUID() + '.tmp';
  try { fs.writeFileSync(temp, JSON.stringify(next, null, 2), { flag: 'wx' }); fs.renameSync(temp, DB); db.employees = next.employees; }
  catch { try { fs.unlinkSync(temp); } catch {} return fail(500, '导入失败，原员工档案保持不变'); }
  pending.delete(body.token);
  send(res, 201, { count: employees.length });
  return true;
};
