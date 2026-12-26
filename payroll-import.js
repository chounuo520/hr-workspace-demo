const fs = require('node:fs');
const crypto = require('node:crypto');
const ExcelJS = require('exceljs');
const JSZip = require('jszip');
const pending = new Map();
const headers = ['姓名','出勤天数','本月系数','提成','激励','扣罚','个税','社保'];
const round = n => Math.round((n + Number.EPSILON) * 100) / 100;
const owner = req => (req.headers.cookie || '').split(';').map(x => x.trim()).find(x => x.startsWith('sid='));
const digest = db => crypto.createHash('sha256').update(JSON.stringify([db.employees, db.salaries])).digest('hex');

// Use the category recorded at payroll time, even after a transfer or promotion.
const common = [['deduction','扣罚'],['insurance','社保'],['tax','个税'],['net','实发工资']];
const gridPay = [['commission','提成'],['incentive','激励']];
const salesPay = [['performance','绩效']];
const groups = [
  { title:'网格长', categories:['C','D'], items:gridPay },
  { title:'销售经理', categories:['A','B'], items:salesPay },
  { title:'未分类历史记录', categories:[], items:[...salesPay,...gridPay] }
].map(({title,categories,items}) => ({title,categories,fields:[['base','底薪'],...items,...common]}));

module.exports = async function(req, res, url, db, {send, readBody, DB}) {
  if (!url.pathname.startsWith('/api/payroll/')) return false;
  const fail = (status, error) => { send(res, status, {error}); return true; };
  if (req.method === 'GET' && url.pathname === '/api/payroll/export') {
    const month = url.searchParams.get('month');
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month || '')) return fail(400, '请选择有效月份');
    const workbook = new ExcelJS.Workbook();
    const records = db.salaries.filter(r => r.month === month);
    for (const group of groups) {
      const rows = records.filter(r => group.categories.length ? group.categories.includes(r.category)
        : !groups.some(g => g.categories.includes(r.category)));
      if (!group.categories.length && !rows.length) continue;
      const sheet = workbook.addWorksheet(group.title);
      const columns = [['name','姓名'],['month','月份'],['category','类别'],...group.fields];
      sheet.columns = columns.map(([key,header]) => ({header,key,width:16}));
      for (const r of rows) sheet.addRow({...r, name: r.name || db.employees.find(e => e.id === r.employeeId)?.name || '未知员工'});
      for (const [key] of group.fields) sheet.getColumn(key).numFmt = '#,##0.00';
      const head = sheet.getRow(1);
      head.height = 24;
      head.font = {bold:true,color:{argb:'FFFFFFFF'}};
      head.fill = {type:'pattern',pattern:'solid',fgColor:{argb:'FF095641'}};
      sheet.views = [{state:'frozen',xSplit:1,ySplit:1}];
      sheet.autoFilter = {from:{row:1,column:1},to:{row:1,column:columns.length}};
    }
    const bytes = await workbook.xlsx.writeBuffer();
    res.writeHead(200, {'Content-Type':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','Content-Disposition':'attachment; filename="payroll.xlsx"','Cache-Control':'private, no-store'}); res.end(bytes); return true;
  }
  if (req.method === 'POST' && url.pathname === '/api/payroll/preview') {
    const month = url.searchParams.get('month');
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month || '')) return fail(400, '请选择有效月份');
    try {
      let size = 0; const chunks = [];
      for await (const chunk of req) { size += chunk.length; if (size > 5*1024*1024) return fail(413, '文件不能超过5MB'); chunks.push(chunk); }
      const bytes = Buffer.concat(chunks), zip = await JSZip.loadAsync(bytes), files = Object.values(zip.files);
      if (files.length > 1000 || files.reduce((s,f) => s + (f._data?.uncompressedSize || 0),0) > 30*1024*1024) return fail(400, '文件内容过大');
      const book = new ExcelJS.Workbook(); await book.xlsx.load(bytes); const sheet = book.worksheets[0];
      if (!sheet || sheet.rowCount > 5001 || sheet.columnCount > 100) return fail(400, '表格为空或超出行列限制');
      const cols = headers.map(h => { const matches = []; sheet.getRow(1).eachCell((c,i) => {if (c.value === h) matches.push(i)}); return matches.length === 1 ? matches[0] : 0; });
      if (cols.some(x => !x)) return fail(400, '首行必须包含且仅包含一次：' + headers.join('、'));
      const rows = [], seen = new Set();
      for (let n=2;n<=sheet.rowCount;n++) {
        const raw = cols.map(c => sheet.getRow(n).getCell(c).value);
        if (raw.every(v => v == null || v === '')) continue;
        const errors = [], name = typeof raw[0] === 'string' ? raw[0].trim() : '';
        if (!name) errors.push('姓名必填');
        if (seen.has(name)) errors.push('表格中姓名重复'); seen.add(name);
        const matches = db.employees.filter(e => String(e.name || '').trim() === name);
        if (matches.length !== 1) errors.push(matches.length ? '员工姓名重复，无法确认身份' : '未找到员工');
        const e = matches.length === 1 ? matches[0] : null;
        if (e && (!['销售经理','网格长'].includes(e.position) || !['在职','试用期'].includes(e.status) || e.baseSalary == null || !Number.isFinite(Number(e.baseSalary)) || Number(e.baseSalary)<0)) errors.push('岗位、状态或基本工资无效');
        if (e && db.salaries.some(s => s.employeeId === e.id && s.month === month)) errors.push('该员工本月已有薪资记录');
        const nums = raw.slice(1).map((v,i) => { if (i === 1 && e?.position === '网格长') return 0; if (v === null || v === '' || typeof v === 'object' || !Number.isFinite(Number(v)) || Number(v)<0 || Number(v)>100000000) { errors.push(headers[i+1]+'需填写非负数字'); return 0; } return Number(v); });
        const [days, coefficient, commission, incentive, deduction, tax, insurance] = nums;
        let record = null;
        if (!errors.length) {
          const trial = e.status === '试用期', sales = e.position === '销售经理';
          const unroundedBase = Number(e.baseSalary)*(trial?0.8:1)/21*days;
          const base = round(unroundedBase), performance = sales ? round(unroundedBase*0.6*coefficient) : 0;
          const gross = sales ? round(unroundedBase*(1+0.6*coefficient)) : round(unroundedBase+commission+incentive);
          record = {id:crypto.randomUUID(),employeeId:e.id,name,month,category:sales?(trial?'B':'A'):(trial?'D':'C'),base,performance,commission:sales?0:commission,incentive:sales?0:incentive,deduction,tax,insurance,gross,net:round(gross-deduction-tax-insurance),attendanceDays:days,coefficient,updatedAt:new Date().toISOString()};
        }
        rows.push({number:n,name,errors,record});
      }
      if (!rows.length) return fail(400,'没有可导入的数据');
      const token = crypto.randomBytes(24).toString('hex');
      for (const [k,v] of pending) if (v.expires < Date.now()) pending.delete(k);
      pending.set(token,{owner:owner(req),digest:digest(db),expires:Date.now()+600000,rows});
      send(res,200,{token,rows}); return true;
    } catch { return fail(400,'无法读取 Excel，请使用有效的 xlsx 文件'); }
  }
  if (req.method === 'POST' && url.pathname === '/api/payroll/apply') {
    let body; try { body = await readBody(req); } catch(e) { return fail(400,e.message); }
    const p = pending.get(body.token);
    if (!p || p.owner !== owner(req) || p.expires < Date.now()) return fail(400,'预览已过期，请重新导入');
    if (p.digest !== digest(db)) return fail(409,'员工或薪资数据已变化，请重新预览');
    if (p.rows.some(r => r.errors.length)) return fail(400,'请修正表格中的错误后重新导入');
    const salaries = [...p.rows.map(r => r.record),...db.salaries], temp = DB+'.'+crypto.randomUUID()+'.tmp';
    try { fs.writeFileSync(temp,JSON.stringify({...db,salaries},null,2),{flag:'wx'}); fs.renameSync(temp,DB); db.salaries=salaries; } catch { try {fs.unlinkSync(temp)} catch {} return fail(500,'保存失败，原数据未更改'); }
    pending.delete(body.token); send(res,201,{count:p.rows.length}); return true;
  }
  return fail(404,'接口不存在');
};
module.exports.groups = groups;
