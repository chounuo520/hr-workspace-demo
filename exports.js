const fs = require('node:fs');
const path = require('node:path');
const ExcelJS = require('exceljs');
const JSZip = require('jszip');

const labels = { employees: '员工花名册', salaries: '薪资', candidates: '招聘', tasks: '任务', performance: '绩效', training: '学习发展', attendance: '考勤', knowledge: '规则知识库', contracts: '合同' };
const headings = { name: '姓名', department: '部门', position: '岗位', date: '日期', status: '状态', phone: '手机', email: '邮箱', month: '月份', employeeId: '员工编号', title: '名称', category: '分类', period: '周期', version: '版本', note: '备注', gross: '应发', net: '实发', base: '基本工资', bonus: '奖金', performance: '绩效', phoneCommission: '手机提成', tabletCommission: '平板提成', incentive: '专项激励', attendanceDeduction: '考勤扣款', otherDeduction: '其他扣罚', allowance: '津贴', overtime: '加班', deduction: '扣款', tax: '个税', insurance: '社保', housing: '公积金', manager: '主管', id: '编号' };

module.exports = async function exportFiles(req, res, url, db, { DATA_DIR }) {
  if (req.method !== 'GET' || !['/api/export/xlsx', '/api/export/backup'].includes(url.pathname)) return false;
  const groups = { employees: db.employees || [], salaries: db.salaries || [], candidates: db.candidates || [], ...(db.workspace || {}) };
  for (const key of Object.keys(labels)) if (!Array.isArray(groups[key])) groups[key] = [];
  if (url.pathname.endsWith('/xlsx')) {
    const workbook = new ExcelJS.Workbook();
    for (const [key, name] of Object.entries(labels)) {
      const sheet = workbook.addWorksheet(name);
      const rows = groups[key] || [];
      const keys = key === 'salaries' ? ['employeeId', 'month', 'base', 'bonus', 'performance', 'phoneCommission', 'tabletCommission', 'incentive', 'attendanceDeduction', 'otherDeduction', 'gross', 'insurance', 'tax', 'net'] : [...new Set(rows.flatMap(row => Object.keys(row).filter(field => typeof row[field] !== 'object')))];
      if (!keys.length) keys.push('id');
      sheet.columns = keys.map(field => ({ header: headings[field] || field, key: field, width: 20 }));
      for (const row of rows) sheet.addRow(Object.fromEntries(keys.map(field => [field, row[field] ?? ''])));
      sheet.getRow(1).font = { bold: true };
      sheet.views = [{ state: 'frozen', ySplit: 1 }];
    }
    const bytes = await workbook.xlsx.writeBuffer();
    res.writeHead(200, { 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': 'attachment; filename="hr-workspace.xlsx"', 'Cache-Control': 'private, no-store' });
    res.end(bytes);
    return true;
  }
  const zip = new JSZip();
  zip.file('backup.json', JSON.stringify({ version: 1, createdAt: new Date().toISOString(), groups, profile: db.admin.profile || {} }, null, 2));
  for (const directory of ['candidate-attachments', 'resumes', 'avatars', 'workspace-attachments']) {
    const folder = path.join(DATA_DIR, directory);
    if (!fs.existsSync(folder)) continue;
    for (const name of fs.readdirSync(folder)) {
      const file = path.join(folder, name);
      if (fs.statSync(file).isFile()) zip.file(directory + '/' + name, fs.readFileSync(file));
    }
  }
  const bytes = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
  res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Disposition': 'attachment; filename="hr-backup.zip"', 'Cache-Control': 'private, no-store' });
  res.end(bytes);
  return true;
};
