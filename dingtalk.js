const fs = require('node:fs');
const crypto = require('node:crypto');

let tokenCache = null;
let running = false;
const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const shanghaiDay = date => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);

async function token() {
  if (tokenCache && tokenCache.expires > Date.now()) return tokenCache.value;
  const response = await fetch('https://api.dingtalk.com/v1.0/oauth2/accessToken', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ appKey: process.env.HR_DINGTALK_APP_KEY, appSecret: process.env.HR_DINGTALK_APP_SECRET }),
    signal: AbortSignal.timeout(15000)
  });
  const data = await response.json();
  if (!response.ok || !data.accessToken) throw new Error('钉钉授权失败，请检查应用凭据和权限');
  tokenCache = { value: data.accessToken, expires: Date.now() + Math.max(60, Number(data.expireIn || 7200) - 120) * 1000 };
  return tokenCache.value;
}

async function sync(db, DB, start, end) {
  if (!process.env.HR_DINGTALK_APP_KEY || !process.env.HR_DINGTALK_APP_SECRET) throw new Error('钉钉应用尚未配置');
  if (running) throw new Error('考勤同步正在进行');
  if (!datePattern.test(start) || !datePattern.test(end)) throw new Error('请选择有效的日期');
  const first = Date.parse(start + 'T00:00:00Z'), last = Date.parse(end + 'T00:00:00Z');
  if (!Number.isFinite(first) || !Number.isFinite(last) || new Date(first).toISOString().slice(0, 10) !== start || new Date(last).toISOString().slice(0, 10) !== end || last < first || last - first > 30 * 86400000) throw new Error('日期无效或同步范围超过 31 天');
  const employees = db.employees.filter(person => person.dingtalkUserId).map(person => ({ id: person.id, dingtalkUserId: person.dingtalkUserId }));
  if (!employees.length) throw new Error('请先在员工档案填写钉钉用户 ID');
  if (new Set(employees.map(person => person.dingtalkUserId)).size !== employees.length) throw new Error('员工档案存在重复钉钉用户 ID');
  running = true;
  try {
    const accessToken = await token();
    const records = [];
    for (let day = first; day <= last; day += 86400000) {
      const date = new Date(day).toISOString().slice(0, 10);
      for (let index = 0; index < employees.length; index += 50) {
        const batch = employees.slice(index, index + 50);
        let offset = 0;
        let more;
        do {
          const response = await fetch('https://oapi.dingtalk.com/attendance/list?access_token=' + encodeURIComponent(accessToken), {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(20000),
            body: JSON.stringify({ workDateFrom: date + ' 00:00:00', workDateTo: date + ' 23:59:59', userIdList: batch.map(person => person.dingtalkUserId), offset, limit: 50, isI18n: false })
          });
          const result = await response.json();
          if (!response.ok || result.errcode !== 0 || !Array.isArray(result.recordresult)) throw new Error('钉钉考勤查询失败，请检查权限及日期范围');
          for (const record of result.recordresult) {
            const employee = batch.find(person => person.dingtalkUserId === record.userId);
            if (!employee || record.id == null) continue;
            const status = { Normal: '正常', Early: '早退', Late: '迟到', SeriousLate: '严重迟到', Absenteeism: '旷工', NotSigned: '缺卡' }[record.timeResult] || String(record.timeResult || '未知');
            records.push({ source: 'dingtalk', sourceId: String(record.id), employeeId: employee.id, date, status, note: record.checkType === 'OnDuty' ? '钉钉上班打卡' : record.checkType === 'OffDuty' ? '钉钉下班打卡' : '钉钉打卡记录', checkTime: record.userCheckTime || null });
          }
          more = result.hasMore === true;
          if (more && !result.recordresult.length) throw new Error('钉钉分页结果异常');
          offset += result.recordresult.length;
          if (offset > 10000) throw new Error('钉钉分页结果超出限制');
        } while (more);
      }
    }
    if (employees.some(person => !db.employees.some(current => current.id === person.id && current.dingtalkUserId === person.dingtalkUserId))) throw new Error('同步期间员工钉钉关联发生变化，请重试');
    const next = structuredClone(db);
    if (!next.workspace) next.workspace = {};
    if (!Array.isArray(next.workspace.attendance)) next.workspace.attendance = [];
    const rows = next.workspace.attendance;
    for (const record of records) {
      const existing = rows.find(item => item.source === 'dingtalk' && item.sourceId === record.sourceId);
      if (existing) Object.assign(existing, record, { updatedAt: new Date().toISOString() });
      else rows.push({ id: crypto.randomUUID(), ...record, createdAt: new Date().toISOString() });
    }
    next.dingtalk = { lastSuccess: new Date().toISOString(), lastStart: start, lastEnd: end, lastCount: records.length };
    const temp = DB + '.' + crypto.randomUUID() + '.tmp';
    try { fs.writeFileSync(temp, JSON.stringify(next, null, 2), { flag: 'wx' }); fs.renameSync(temp, DB); }
    catch (error) { try { fs.unlinkSync(temp); } catch {} throw error; }
    db.workspace = next.workspace;
    db.dingtalk = next.dingtalk;
    return next.dingtalk;
  } finally { running = false; }
}

async function route(req, res, url, db, { send, readBody, DB }) {
  if (!url.pathname.startsWith('/api/dingtalk/')) return false;
  if (req.method === 'GET' && url.pathname === '/api/dingtalk/status') {
    send(res, 200, { configured: Boolean(process.env.HR_DINGTALK_APP_KEY && process.env.HR_DINGTALK_APP_SECRET), ...(db.dingtalk || {}) });
    return true;
  }
  if (req.method === 'POST' && url.pathname === '/api/dingtalk/sync') {
    try {
      const body = await readBody(req);
      const result = await sync(db, DB, body.start, body.end);
      send(res, 200, result);
    } catch (error) { send(res, 400, { error: error.message || '考勤同步失败' }); }
    return true;
  }
  send(res, 404, { error: '接口不存在' });
  return true;
}

module.exports = { route, sync, shanghaiDay };
