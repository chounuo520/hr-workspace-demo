const workspacePages = {
  '任务看板': { key: 'tasks', fields: [['title', '任务名称'], ['date', '截止日期', 'date'], ['status', '状态', ['待处理', '进行中', '已完成']], ['note', '备注']] },
  '个人待办': { key: 'tasks', fields: [['title', '任务名称'], ['date', '截止日期', 'date'], ['status', '状态', ['待处理', '进行中', '已完成']], ['note', '备注']] },
  '绩效管理': { key: 'performance', fields: [['employeeId', '员工', 'employee'], ['period', '考核周期'], ['title', '目标'], ['status', '状态', ['待开始', '进行中', '已完成']], ['note', '结果或备注']] },
  '学习发展': { key: 'training', fields: [['employeeId', '员工', 'employee'], ['title', '培训内容'], ['date', '截止日期', 'date'], ['status', '状态', ['待参加', '进行中', '已完成']], ['note', '备注']] },
  '考勤管理': { key: 'attendance', fields: [['employeeId', '员工', 'employee'], ['date', '日期', 'date'], ['status', '考勤状态', ['正常', '迟到', '早退', '缺卡', '请假']], ['note', '说明']] },
  '规则知识库': { key: 'knowledge', fields: [['title', '制度名称'], ['category', '分类'], ['date', '生效日期', 'date'], ['version', '版本'], ['note', '内容']] },
  '合同管理': { key: 'contracts', fields: [['employeeId', '员工', 'employee'], ['title', '合同或证照名称'], ['startDate', '开始日期', 'date'], ['date', '到期日期', 'date'], ['status', '状态', ['有效', '待续签', '已续签', '已结束']], ['note', '备注']] }
};

const recruitmentShell = shell;
const recruitmentShow = show;
document.addEventListener('click', event => {
  if (document.body.classList.contains('menu-open') && !event.target.closest('.side, .mobile-menu')) document.body.classList.remove('menu-open');
});
const originalLogin = login;
login = function () {
  originalLogin();
  const form = document.getElementById('loginform');
  const reset = document.createElement('button');
  reset.type = 'button';
  reset.className = 'auth-link';
  reset.textContent = '忘记密码';
  reset.onclick = resetPassword;
  form.append(reset);
  let loginAttempt = 0;
  form.addEventListener('input', () => { loginAttempt++; document.getElementById('loginerr').textContent = ''; });
  form.onsubmit = async event => {
    event.preventDefault();
    const attempt = ++loginAttempt;
    document.getElementById('loginerr').textContent = '';
    const values = Object.fromEntries(new FormData(form));
    try {
      const result = await api('/login', { method: 'POST', body: JSON.stringify(values) });
      if (result.setupRequired) await setupAuthenticator();
      else await load();
    } catch (error) { if (attempt === loginAttempt && document.getElementById('loginerr')) document.getElementById('loginerr').textContent = error.message; }
  };
};

function resetPassword() {
  root.innerHTML = `<main class="login"><form class="loginbox" id="reset-form"><h1>找回密码</h1><p class="sub">使用验证器生成的六位代码或一次性恢复码重设密码。</p><div class="field"><label>管理员账号</label><input name="username" value="admin" autocomplete="username" required></div><div class="field"><label>验证器代码或恢复码</label><input name="code" autocomplete="one-time-code" required></div><div class="field"><label>新密码（至少 12 位）</label><input name="next" type="password" minlength="12" autocomplete="new-password" required></div><div class="field"><label>确认新密码</label><input name="confirm" type="password" minlength="12" autocomplete="new-password" required></div><div id="reset-error" class="loginerr" role="status"></div><button>重设密码</button><button type="button" class="secondary" id="reset-back">返回登录</button></form></main>`;
  document.getElementById('reset-back').onclick = login;
  document.getElementById('reset-form').onsubmit = async event => {
    event.preventDefault();
    try {
      const values = Object.fromEntries(new FormData(event.target));
      if (values.next !== values.confirm) throw Error('两次输入的密码不一致');
      await api('/password/authenticator-reset', { method: 'POST', body: JSON.stringify(values) });
      login();
      document.getElementById('loginerr').textContent = '密码已重设，请登录。';
    } catch (error) { document.getElementById('reset-error').textContent = error.message; }
  };
}

async function setupAuthenticator() {
  const setup = await api('/mfa/setup');
  root.innerHTML = `<main class="login"><form class="loginbox" id="mfa-form"><h1>绑定手机验证器</h1><p class="sub">在手机验证器中手动添加账号，输入下面的密钥，然后输入生成的六位代码。</p><div class="field"><label>密钥</label><input readonly value="${esc(setup.secret)}"></div><div class="field"><label>验证器代码</label><input name="code" inputmode="numeric" required autocomplete="one-time-code"></div><div id="mfa-error" class="loginerr"></div><button>确认绑定</button></form></main>`;
  document.getElementById('mfa-form').onsubmit = async event => {
    event.preventDefault();
    try {
      const result = await api('/mfa/setup', { method: 'POST', body: JSON.stringify(Object.fromEntries(new FormData(event.target))) });
      root.innerHTML = `<main class="login"><div class="loginbox"><h1>保存恢复码</h1><p class="sub">每个恢复码只能使用一次。请立即保存在安全位置，离开此页面后无法再次查看。</p><pre style="white-space:pre-wrap;user-select:all">${result.recoveryCodes.map(esc).join('\n')}</pre><button id="mfa-done">已保存，进入工作台</button></div></main>`;
      document.getElementById('mfa-done').onclick = () => load();
    } catch (error) { document.getElementById('mfa-error').textContent = error.message; }
  };
}
shell = function () {
  recruitmentShell();
  const side = document.querySelector('.side');
  const menu = document.createElement('button');
  menu.className = 'secondary mobile-menu';
  menu.type = 'button';
  menu.innerHTML = uiIcon('菜单');
  menu.setAttribute('aria-label', '展开或收起导航菜单');
  menu.onclick = () => {
    if (window.matchMedia('(max-width:620px)').matches) document.body.classList.toggle('menu-open');
    else document.body.classList.toggle('nav-hidden');
  };
  document.querySelector('.top').prepend(menu);
  const user = document.querySelector('.top .user');
  const xlsx = document.createElement('a');
  xlsx.className = 'secondary transfer-action';
  xlsx.href = '/api/export/xlsx';
  xlsx.textContent = '导出 Excel';
  const backup = document.createElement('a');
  backup.className = 'secondary transfer-action';
  backup.href = '/api/export/backup';
  backup.textContent = '导出备份';
  const restore = document.createElement('button');
  restore.className = 'secondary transfer-action';
  restore.textContent = '导入恢复';
  restore.onclick = openRestore;
  const files = document.createElement('details');
  files.className = 'data-menu';
  files.innerHTML = `<summary>${uiIcon('数据')}<span>数据管理</span></summary><div></div>`;
  files.querySelector('summary').setAttribute('aria-label', '数据管理');
  files.querySelector('div').append(xlsx, backup, restore);
  files.addEventListener('click', event => {
    if (event.target.closest('.transfer-action')) files.open = false;
  });
  const date = document.createElement('span');
  date.className = 'today';
  date.innerHTML = uiIcon('日期') + new Intl.DateTimeFormat('zh-CN', {
    month:'long', day:'numeric', weekday:'long', year:'numeric'
  }).format(new Date());
  user.prepend(date, files);
  const before = side.querySelector('[data-page="薪资管理"]');
  for (const name of Object.keys(workspacePages)) {
    const item = document.createElement('div');
    item.className = 'nav';
    item.dataset.page = name;
    item.innerHTML = `<span class="ico">▤</span>${esc(name)}`;
    item.onclick = () => show(name);
    side.insertBefore(item, before);
  }
  const entries = new Map([...side.querySelectorAll('.nav')].map(item => [item.dataset.page,item]));
  const groups = [
    ['', ['工作台','任务看板','个人待办']],
    ['人事管理',['员工花名册','招聘管理','入职管理','异动管理','离职管理','考勤管理','薪资管理']],
    ['组织与发展',['合同管理','绩效管理','学习发展','规则知识库']],
    ['', ['账号设置']]
  ];
  side.replaceChildren(side.querySelector('.brand'));
  for (const [label, names] of groups) {
    if (label) side.insertAdjacentHTML('beforeend', `<div class="group">${label}</div>`);
    for (const name of names) {
      const item = entries.get(name);
      if (!item) continue;
      item.innerHTML = uiIcon(name) + esc(name);
      item.setAttribute('role','button');
      item.tabIndex = 0;
      item.classList.toggle('active', name === activePage);
      item.onkeydown = event => {
        if (['Enter',' '].includes(event.key)) { event.preventDefault(); item.click(); }
      };
      side.append(item);
      entries.delete(name);
    }
  }
  side.append(...entries.values());
};

document.addEventListener('click', event => {
  if (!event.target.closest('.data-menu')) document.querySelector('.data-menu[open]')?.removeAttribute('open');
});
document.addEventListener('keydown', event => {
  if (event.key !== 'Escape') return;
  document.body.classList.remove('menu-open');
  document.querySelector('.data-menu[open]')?.removeAttribute('open');
  document.querySelector('.employee-sheet .close')?.click();
});

function setupEmployeeSheet(form) {
  const groups = [
    ['基本信息', ['name','department','date','manager']],
    ['岗位与薪资', ['position','status','baseSalary','trialEndDate']],
    ['联系方式', ['phone','email','dingtalkUserId']]
  ];
  const grid = form.querySelector('.formgrid');
  const category = document.createElement('output');
  category.className = 'category-preview';
  for (const [title, fields] of groups) {
    const heading = document.createElement('h3');
    heading.textContent = title;
    grid.append(heading);
    for (const key of fields) {
      const input = form.elements.namedItem(key);
      input.id = 'employee-' + key;
      const field = input.closest('.field');
      field.querySelector('label').htmlFor = input.id;
      grid.append(field);
    }
    if (fields.includes('position')) grid.append(category);
  }
  const refresh = () => {
    const {position,status} = form.elements;
    category.textContent = employeeCategory({position:position.value,status:status.value});
  };
  form.addEventListener('change',refresh);
  refresh();
  form.elements.namedItem('name').focus();
}

function openRestore() {
  const host = document.getElementById('modalhost');
  const labels = { employees: '人员档案', salaries: '薪资', candidates: '招聘', tasks: '任务', performance: '绩效', training: '学习发展', attendance: '考勤', knowledge: '规则知识库', contracts: '合同', profile: '昵称、头像和提醒设置' };
  host.innerHTML = `<div class="modalback open"><section class="modal"><div class="modalhead"><h2>导入恢复</h2><button type="button" class="close" id="restore-close">关闭</button></div><p class="sub">选择本工作台导出的 ZIP 备份，预览后选择需要恢复的模块。</p><input id="restore-file" type="file" accept=".zip"><div id="restore-preview"></div><div id="restore-points"></div></section></div>`;
  document.getElementById('restore-close').onclick = () => { host.innerHTML = ''; };
  api('/restore/points').then(({ points }) => {
    const target = document.getElementById('restore-points');
    if (target && points.length) target.innerHTML = `<h2>已保存的恢复点</h2>${points.map(name => `<div><a href="/api/restore/points/${encodeURIComponent(name)}">${esc(name)}</a></div>`).join('')}`;
  }).catch(error => toast(error.message));
  document.getElementById('restore-file').onchange = async event => {
    const file = event.target.files[0];
    if (!file) return;
    const preview = document.getElementById('restore-preview');
    preview.textContent = '正在读取备份…';
    try {
      const response = await fetch('/api/restore/preview', { method: 'POST', body: file });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || '读取失败');
      preview.innerHTML = `<p class="sub">备份时间 ${esc(result.createdAt || '未知')}。勾选模块将替换其当前记录，恢复前会保存恢复点。</p><form id="restore-form">${Object.entries(labels).map(([key, label]) => `<div class="field"><label><input type="checkbox" name="groups" value="${key}"> ${label}（当前 ${result.counts[key].current} 条，备份 ${result.counts[key].backup} 条）</label></div>`).join('')}<button>预览并恢复</button></form><div id="restore-status" role="status"></div>`;
      document.getElementById('restore-form').onsubmit = async submitEvent => {
        submitEvent.preventDefault();
        const selected = new FormData(submitEvent.target).getAll('groups');
        if (!selected.length) { document.getElementById('restore-status').textContent = '请至少选择一个模块'; return; }
        if (!confirm('所选模块的记录将被备份内容替换。确认继续？')) return;
        const button = submitEvent.target.querySelector('button');
        button.disabled = true;
        try {
          const apply = async confirmMissing => {
            const response = await fetch('/api/restore/apply', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: result.token, groups: selected, confirmMissing }) });
            return { response, data: await response.json() };
          };
          let outcome = await apply(false);
          if (outcome.data.missingEmployees) {
            if (!confirm('需要补入以下员工档案：\n' + outcome.data.missingEmployees.join('、') + '\n\n确认补入并恢复？')) { button.disabled = false; return; }
            outcome = await apply(true);
          }
          if (!outcome.response.ok) throw new Error(outcome.data.error || '恢复失败');
          host.innerHTML = '';
          await load(false);
          toast('恢复完成，已保存恢复点');
        } catch (error) { document.getElementById('restore-status').textContent = error.message; button.disabled = false; }
      };
    } catch (error) { preview.textContent = error.message; }
  };
}

show = function (name) {
  document.body.classList.remove('menu-open');
  if (!workspacePages[name]) return recruitmentShow(name);
  activePage = name;
  document.querySelectorAll('.nav').forEach(item => item.classList.toggle('active', item.dataset.page === name));
  document.getElementById('crumb').textContent = name;
  renderWorkspace(name).catch(error => toast(error.message));
};

async function renderWorkspace(name) {
  const config = workspacePages[name];
  const { items } = await api('/workspace/' + config.key);
  if (activePage !== name) return;
  if (name === '个人待办') items.sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999'));
  const columns = [...config.fields];
  if (config.key === 'contracts') {
    columns.splice(columns.findIndex(([key]) => key === 'date') + 1, 0, ['remainingDays', '剩余天数']);
  }
  const value = (item, field) => {
    if (field[0] === 'remainingDays') {
      const days = item.remainingDays;
      if (days == null) return '—';
      if (days === 0) return '今天到期';
      return days < 0 ? `已逾期 ${-days} 天` : `剩余 ${days} 天`;
    }
    return field[2] === 'employee' ? staff.find(person => person.id === item[field[0]])?.name || '—' : item[field[0]] || '—';
  };
  const page = document.getElementById('page');
  page.innerHTML = `<div class="heading"><div><h1>${esc(name)}</h1><div class="sub">共 ${items.length} 条记录${name === '考勤管理' ? ' · 演示数据，钉钉尚未连接' : ''}</div></div><button id="workspace-add">＋ 新增</button></div><div class="tablebox"><table><thead><tr>${columns.map(field => `<th>${esc(field[1])}</th>`).join('')}<th>操作</th></tr></thead><tbody>${items.map(item => `<tr>${columns.map(field => `<td>${esc(value(item, field))}</td>`).join('')}<td><div class="actions"><button class="secondary" data-edit-work="${esc(item.id)}">编辑</button><button class="danger" data-delete-work="${esc(item.id)}">删除</button></div></td></tr>`).join('')}</tbody></table>${items.length ? '' : '<div class="empty" style="display:block">暂无记录</div>'}</div>`;
  if (name === '考勤管理') {
    const panel = document.createElement('section');
    panel.className = 'panel';
    panel.style.marginBottom = '16px';
    panel.innerHTML = `<h2>钉钉考勤同步</h2><div id="ding-status" class="sub">正在检查连接配置</div><form id="ding-form"><div class="formgrid"><div class="field"><label>开始日期</label><input type="date" name="start" required value="${dateToday()}"></div><div class="field"><label>结束日期</label><input type="date" name="end" required value="${dateToday()}"></div></div><button>同步所选日期</button></form>`;
    page.querySelector('.tablebox').before(panel);
    api('/dingtalk/status').then(status => {
      const message = document.getElementById('ding-status');
      if (!message) return;
      message.textContent = status.configured ? `已配置钉钉应用。${status.lastSuccess ? '最近同步 ' + new Date(status.lastSuccess).toLocaleString('zh-CN') : '尚未完成同步。'}` : '当前为演示模式。配置钉钉应用凭据并填写员工钉钉用户 ID 后可同步。';
      page.querySelector('.heading .sub').textContent = `共 ${items.length} 条记录`;
      document.querySelector('#ding-form button').disabled = !status.configured;
    }).catch(error => toast(error.message));
    panel.querySelector('form').onsubmit = async event => {
      event.preventDefault();
      const button = event.target.querySelector('button');
      button.disabled = true;
      try {
        const result = await api('/dingtalk/sync', { method: 'POST', body: JSON.stringify(Object.fromEntries(new FormData(event.target))) });
        await renderWorkspace(name);
        toast(`已同步 ${result.lastCount} 条打卡结果`);
      } catch (error) { toast(error.message); button.disabled = false; }
    };
  }
  if (name === '任务看板') {
    page.querySelector('.tablebox').outerHTML = `<div class="grid">${['待处理', '进行中', '已完成'].map(status => `<section class="panel"><h2>${status}</h2>${items.filter(item => item.status === status).map(item => `<div class="todo"><div><strong>${esc(item.title)}</strong><small>${esc(item.date || '未设置截止日期')}</small><div class="actions"><button class="secondary" data-edit-work="${esc(item.id)}">编辑</button><button class="danger" data-delete-work="${esc(item.id)}">删除</button></div></div></div>`).join('') || '<div class="empty" style="display:block">暂无任务</div>'}</section>`).join('')}</div>`;
  }
  if (config.key !== 'tasks') {
    const header = page.querySelector('thead tr');
    const title = document.createElement('th');
    title.textContent = '附件';
    header.lastElementChild.before(title);
    page.querySelectorAll('tbody tr').forEach((row, index) => {
      const item = items[index];
      const cell = document.createElement('td');
      for (const file of item.attachments || []) {
        const link = document.createElement('a');
        link.href = `/api/workspace/${config.key}/${encodeURIComponent(item.id)}/attachments/${encodeURIComponent(file.id)}`;
        link.textContent = file.originalName;
        cell.append(link, document.createElement('br'));
      }
      const upload = document.createElement('input');
      upload.type = 'file';
      upload.accept = '.pdf,.doc,.docx,.xlsx,.png,.jpg,.jpeg';
      upload.setAttribute('aria-label', '上传附件');
      upload.onchange = async () => {
        const file = upload.files[0];
        if (!file) return;
        try {
          const response = await fetch(`/api/workspace/${config.key}/${encodeURIComponent(item.id)}/attachments`, { method: 'POST', headers: { 'X-File-Name': encodeURIComponent(file.name) }, body: file });
          const result = await response.json();
          if (!response.ok) throw Error(result.error || '上传失败');
          await renderWorkspace(name);
          toast('附件已保存');
        } catch (error) { toast(error.message); }
      };
      cell.append(upload);
      row.lastElementChild.before(cell);
    });
  }
  document.getElementById('workspace-add').onclick = () => editWorkspace(name);
  page.querySelectorAll('[data-edit-work]').forEach(button => button.onclick = () => editWorkspace(name, items.find(item => item.id === button.dataset.editWork)));
  page.querySelectorAll('[data-delete-work]').forEach(button => button.onclick = async () => {
    if (!confirm('删除这条记录？')) return;
    try { await api('/workspace/' + config.key + '/' + button.dataset.deleteWork, { method: 'DELETE' }); await renderWorkspace(name); } catch (error) { toast(error.message); }
  });
}

function editWorkspace(name, entry = {}) {
  const config = workspacePages[name];
  const host = document.getElementById('modalhost');
  const fieldHtml = ([key, label, type]) => {
    const current = entry[key] || '';
    let input;
    if (type === 'employee') input = `<select name="${key}"><option value="">请选择</option>${staff.map(person => `<option value="${esc(person.id)}" ${person.id === current ? 'selected' : ''}>${esc(person.name)} · ${esc(person.department)}</option>`).join('')}</select>`;
    else if (Array.isArray(type)) input = `<select name="${key}">${type.map(option => `<option ${option === current ? 'selected' : ''}>${esc(option)}</option>`).join('')}</select>`;
    else input = `<input name="${key}" type="${type === 'date' ? 'date' : 'text'}" value="${esc(current)}" ${key === 'title' ? 'required' : ''}>`;
    return `<div class="field"><label>${esc(label)}</label>${input}</div>`;
  };
  host.innerHTML = `<div class="modalback open"><section class="modal"><div class="modalhead"><h2>${entry.id ? '编辑' : '新增'}${esc(name)}</h2><button type="button" class="close" id="work-close">关闭</button></div><form id="work-form"><div class="formgrid">${config.fields.map(fieldHtml).join('')}</div><div class="modalfoot"><button>保存</button></div></form></section></div>`;
  document.getElementById('work-close').onclick = () => { host.innerHTML = ''; };
  document.getElementById('work-form').onsubmit = async event => {
    event.preventDefault();
    try {
      await api('/workspace/' + config.key + (entry.id ? '/' + entry.id : ''), { method: entry.id ? 'PUT' : 'POST', body: JSON.stringify(Object.fromEntries(new FormData(event.target))) });
      host.innerHTML = '';
      await renderWorkspace(name);
      toast('已保存');
    } catch (error) { toast(error.message); }
  };
}

const salaryFields = [['base','基本工资'], ['bonus','奖金'], ['performance','绩效'], ['phoneCommission','手机提成'], ['tabletCommission','平板提成'], ['incentive','专项激励'], ['attendanceDeduction','考勤扣款'], ['otherDeduction','其他扣罚'], ['gross','应发工资'], ['insurance','社保扣除'], ['tax','个税'], ['net','实发工资']];
const salaryMoney = value => Number(value || 0).toLocaleString('zh-CN', {minimumFractionDigits: 2, maximumFractionDigits: 2});
async function salaryPage(page) {
  try {
    const { salaries: records } = await api('/salaries');
    if (activePage !== '薪资管理') return;
    page.innerHTML = `<div class="salary-hero"><div><span class="eyebrow">PAYROLL / 薪资管理</span><h1>每一笔付出，都清晰可见</h1><p>记录每月薪资构成，核对扣款与实发金额。</p></div><button id="salary-add">＋ 新增薪资</button></div><div class="salary-overview"><div><span>薪资记录</span><strong>${records.length}<small> 条</small></strong></div><div><span>应发工资合计</span><strong>¥ ${salaryMoney(records.reduce((n,r)=>n+Number(r.gross||0),0))}</strong></div><div><span>实发工资合计</span><strong>¥ ${salaryMoney(records.reduce((n,r)=>n+Number(r.net||0),0))}</strong></div></div><div class="tablebox salary-box"><div class="salary-box-head"><div><h2>薪资明细</h2><p>按员工和月份查看各项工资</p></div><span>${records.length} 条记录</span></div><div class="salary-scroll"><table class="salary-detail"><thead><tr><th>员工</th><th>月份</th>${salaryFields.map(([,label])=>`<th>${label}</th>`).join('')}<th>操作</th></tr></thead><tbody>${records.map(record=>`<tr><td><strong>${esc(staff.find(person=>person.id===record.employeeId)?.name||'未知员工')}</strong></td><td>${esc(record.month)}</td>${salaryFields.map(([key])=>`<td class="${key==='net'?'net-value':''}">${record[key] == null ? "—" : salaryMoney(record[key])}</td>`).join('')}<td><div class="actions"><button class="secondary" data-salary-edit="${esc(record.id)}">编辑</button><button class="danger" data-salary-delete="${esc(record.id)}">删除</button></div></td></tr>`).join('')}</tbody></table>${records.length?'':'<div class="salary-empty">还没有薪资记录，点击右上角新增。</div>'}</div><p class="salary-hint">应发工资 = 工资、奖金及提成合计 − 考勤扣款 − 其他扣罚；实发工资 = 应发工资 − 社保扣除 − 个税。历史记录保留原计算结果。</p></div>`;
    document.getElementById('salary-add').onclick = () => salaryForm();
    page.querySelectorAll('[data-salary-edit]').forEach(button => button.onclick = () => salaryForm(records.find(r => r.id === button.dataset.salaryEdit)));
    page.querySelectorAll('[data-salary-delete]').forEach(button => button.onclick = async () => { if (confirm('删除这条薪资记录？')) { try { await api('/salaries/' + button.dataset.salaryDelete, { method: 'DELETE' }); await salaryPage(page); } catch (error) { toast(error.message); } } });
  } catch (error) { toast(error.message); }
}

function salaryForm(record = null) {
  const host = document.getElementById('modalhost');
  const fields = salaryFields.filter(([key]) => !['gross','net'].includes(key));
  host.innerHTML = `<div class="modalback open"><section class="modal salary-modal"><div class="modalhead"><div><span class="eyebrow">PAYROLL ENTRY</span><h2>${record?'编辑':'新增'}月度薪资</h2></div><button type="button" class="close" id="salary-close">关闭</button></div><form id="salary-form"><div class="salary-form-section"><h3>基本信息</h3><div class="formgrid"><div class="field"><label>员工</label><select name="employeeId" required ${record?'disabled':''}><option value="">请选择员工</option>${staff.map(person => `<option value="${esc(person.id)}" ${record?.employeeId===person.id?'selected':''}>${esc(person.name)} · ${esc(person.department)}</option>`).join('')}</select></div><div class="field"><label>月份</label><input type="month" name="month" required value="${esc(record?.month||'')}"></div></div></div><div class="salary-form-section"><h3>薪资构成 <small>金额单位：元</small></h3><div class="formgrid">${fields.map(([key,label]) => `<div class="field"><label>${label}</label><input type="number" name="${key}" min="0" max="100000000" step="0.01" value="${esc(record?.[key]??0)}"></div>`).join('')}</div></div><div class="salary-calculation"><div><span>应发工资</span><strong id="salary-gross">¥ 0.00</strong></div><div><span>实发工资</span><strong id="salary-net">¥ 0.00</strong></div></div><p class="salary-form-note">应发工资已扣除考勤扣款和其他扣罚；实发工资再扣除社保及个税。${record && !('performance' in record)?'此历史记录使用旧薪资项目，保存前请核对新字段；保存将按新规则重新计算。':''}</p><div class="modalfoot"><button class="secondary" type="button" id="salary-cancel">取消</button><button>保存薪资</button></div></form></section></div>`;
  const form = document.getElementById('salary-form');
  if (!record) form.elements.employeeId.addEventListener('change', () => { const person = staff.find(item => item.id === form.elements.employeeId.value); form.elements.base.value = person?.baseSalary ?? 0; form.elements.base.dispatchEvent(new Event('input', { bubbles: true })); });
  const update = () => { const n = key => Number(form.elements[key].value)||0; const gross = n('base')+n('bonus')+n('performance')+n('phoneCommission')+n('tabletCommission')+n('incentive')-n('attendanceDeduction')-n('otherDeduction'); document.getElementById('salary-gross').textContent='¥ '+salaryMoney(gross); document.getElementById('salary-net').textContent='¥ '+salaryMoney(gross-n('insurance')-n('tax')); };
  form.addEventListener('input', update); update();
  const close = () => { host.innerHTML = ''; }; document.getElementById('salary-close').onclick = close; document.getElementById('salary-cancel').onclick = close;
  form.onsubmit = async event => { event.preventDefault(); try { await api('/salaries'+(record?'/'+record.id:''), { method: record?'PUT':'POST', body: JSON.stringify(Object.fromEntries(new FormData(form))) }); close(); await salaryPage(document.getElementById('page')); toast('薪资已保存'); } catch (error) { toast(error.message); } };
}

function payrollTable(group, rows, preview = false) {
  const {title, categories, fields} = group;
  const total = rows.reduce((sum, row) => sum + Math.round((row.record.net || 0) * 100), 0);
  const heading = `<div class="salary-box-head"><h2>${esc(title)}<small>${rows.length} 条</small></h2>
    <span>实发合计 <strong>¥ ${salaryMoney(total / 100)}</strong></span></div>`;
  if (!rows.length) return `<section class="tablebox salary-box">${heading}<div class="salary-empty">本月暂无${esc(title)}薪资记录</div></section>`;
  const categoryLabel = code => categories.includes(code)
    ? code + ' · ' + (['A','C'].includes(code) ? '正式' : '试用') : code || '历史';
  return `<section class="tablebox salary-box">${heading}
    <div class="salary-scroll"><table class="salary-detail" aria-label="${esc(title)}薪资明细">
      <thead><tr><th>姓名</th><th>${preview?'来源行':'月份'}</th><th>类别</th>
      ${fields.map(([, label]) => `<th>${esc(label)}</th>`).join('')}<th>${preview?'检查结果':'操作'}</th></tr></thead>
      <tbody>${rows.map(({record:r,number}) => `<tr>
        <td>${esc(r.name || staff.find(p=>p.id===r.employeeId)?.name || '未知员工')}</td>
        <td>${preview ? number : esc(r.month)}</td><td>${esc(categoryLabel(r.category))}</td>
        ${fields.map(([key])=>`<td>${r[key] == null ? '—' : salaryMoney(r[key])}</td>`).join('')}
        <td>${preview?'通过':`<button class="danger" data-payroll-delete="${esc(r.id)}">删除</button>`}</td>
      </tr>`).join('')}</tbody>
    </table></div>
    ${categories.length?'':'<p class="salary-hint">这些记录没有可识别的发薪类别，请对照原始工资表核对。</p>'}
  </section>`;
}

function payrollSections(groups, rows, preview = false) {
  const sections = groups.map(group => ({group, rows:[]}));
  const errors = [];
  for (const row of rows) {
    if (!row.record || row.errors?.length) { errors.push(row); continue; }
    const target = sections.find(s => s.group.categories.includes(row.record.category))
      || sections.find(s => !s.group.categories.length);
    target.rows.push(row);
  }
  const issues = errors.length ? `<section class="payroll-errors"><h3>需修正（${errors.length} 条）</h3>
    ${errors.map(r=>`<p>第 ${r.number} 行　${esc(r.name)}　${esc(r.errors.join('；'))}</p>`).join('')}</section>` : '';
  return issues + sections.filter(s => s.rows.length || (!preview && s.group.categories.length))
    .map(s => payrollTable(s.group, s.rows, preview)).join('');
}

salaryPage = async function(page, selectedMonth) {
  try {
    const {salaries: records, groups} = await api('/salaries');
    if (activePage !== '薪资管理') return;
    const today = new Date(), month = selectedMonth || `${today.getFullYear()}-${String(today.getMonth()+1).padStart(2,'0')}`;
    page.innerHTML = `<div class="salary-hero"><div><h1>月度薪资管理</h1><p>网格长按底薪、提成和激励计算，销售经理按底薪和绩效计算。</p></div></div><div class="salary-box-head"><div class="field"><label>薪资月份</label><input type="month" id="payroll-month" value="${month}"></div><div class="actions"><button id="choose-payroll">导入数据源</button><input id="payroll-file" type="file" accept=".xlsx" hidden><button class="secondary" id="payroll-export">导出本月薪资</button></div></div><div id="payroll-sections"></div>`;
    const monthEl = document.getElementById('payroll-month');
    document.getElementById('choose-payroll').onclick = () => document.getElementById('payroll-file').click();
    function renderRows() {
      const rows = records.filter(r=>r.month===monthEl.value).map(record => ({record}));
      document.getElementById('payroll-sections').innerHTML = payrollSections(groups, rows);
      page.querySelectorAll('[data-payroll-delete]').forEach(button=>button.onclick=async()=>{if(confirm('删除这条薪资记录？')){try{await api('/salaries/'+button.dataset.payrollDelete,{method:'DELETE'});await salaryPage(page,monthEl.value)}catch(e){toast(e.message)}}});
    }
    monthEl.onchange = renderRows; renderRows();
    document.getElementById('payroll-export').onclick = () => { if (!monthEl.value) return toast('请选择月份'); window.location.href='/api/payroll/export?month='+encodeURIComponent(monthEl.value); };
    document.getElementById('payroll-file').onchange = async event => {
      const file = event.target.files[0]; if (!file) return;
      try {
        if (!monthEl.value) throw Error('请选择薪资月份');
        const response = await fetch('/api/payroll/preview?month='+encodeURIComponent(monthEl.value),{method:'POST',headers:{'Content-Type':'application/octet-stream'},body:file});
        const result = await response.json(); if(!response.ok) throw Error(result.error || '导入失败');
        const host = document.getElementById('modalhost');
        host.innerHTML = `<div class="modalback open"><section class="modal salary-modal"><div class="modalhead"><h2>核对导入结果 · ${esc(monthEl.value)}</h2><button type="button" class="close" id="payroll-close">关闭</button></div><p>共 ${result.rows.length} 条。${result.rows.some(r=>r.errors.length)?'请修正以下错误后重新导入。':'请按岗位核对明细后保存。'}</p>${payrollSections(groups,result.rows,true)}<div class="modalfoot"><button id="payroll-cancel" class="secondary">取消</button><button id="payroll-apply" ${result.rows.some(r=>r.errors.length)?'disabled':''}>确认保存</button></div></section></div>`;
        const close=()=>{host.innerHTML='';}; document.getElementById('payroll-close').onclick=close; document.getElementById('payroll-cancel').onclick=close;
        document.getElementById('payroll-apply').onclick=async()=>{try{const saved=await api('/payroll/apply',{method:'POST',body:JSON.stringify({token:result.token})});close();await salaryPage(page,monthEl.value);toast(`已保存 ${saved.count} 条薪资`)}catch(e){toast(e.message)}};
      } catch(e) { toast(e.message); } finally {event.target.value='';}
    };
  } catch(e) { toast(e.message); }
};

async function profilePage(page) {
  try {
    const data = await api('/profile');
    if (activePage !== '账号设置') return;
    page.innerHTML = `<div class="heading"><h1>工作台设置</h1></div><div class="panel"><h2>个人资料</h2><form id="profile-form"><div class="field"><label>账号</label><input value="${esc(data.username)}" disabled></div><div class="field"><label>昵称</label><input name="nickname" required maxlength="40" value="${esc(data.nickname || '')}"></div><button>保存昵称</button></form><div class="field"><label>头像</label><input id="avatar-file" type="file" accept="image/png,image/jpeg,image/webp"></div></div><div class="panel" style="margin-top:16px"><h2>修改密码</h2><form id="password-form"><div class="field"><label>当前密码</label><input name="current" type="password" required></div><div class="field"><label>新密码（至少 12 位）</label><input name="next" type="password" minlength="12" required></div><button>更新密码</button></form></div>`;
    document.getElementById('profile-form').onsubmit = async event => { event.preventDefault(); try { await api('/profile', { method: 'POST', body: JSON.stringify(Object.fromEntries(new FormData(event.target))) }); toast('昵称已保存'); } catch (error) { toast(error.message); } };
    const reminderForm = document.createElement('form');
    const reminderValues = data.reminders || {};
    reminderForm.className = 'panel';
    reminderForm.style.marginTop = '16px';
    reminderForm.innerHTML = `<h2>提前提醒天数</h2><div class="formgrid">${[['contract', '合同到期', 30], ['probation', '预计转正', 7], ['interview', '面试', 7], ['training', '培训截止', 7]].map(([key, label, fallback]) => `<div class="field"><label>${label}</label><input type="number" name="${key}" min="0" max="365" required value="${esc(reminderValues[key] ?? fallback)}"></div>`).join('')}</div><button>保存提醒设置</button>`;
    page.append(reminderForm);
    reminderForm.onsubmit = async event => { event.preventDefault(); try { await api('/reminder-settings', { method: 'POST', body: JSON.stringify(Object.fromEntries(new FormData(event.target))) }); toast('提醒设置已保存'); } catch (error) { toast(error.message); } };
    const rebindForm = document.createElement('form');
    rebindForm.className = 'panel';
    rebindForm.style.marginTop = '16px';
    rebindForm.innerHTML = '<h2>更换手机验证器</h2><p class="sub">更换后旧验证器和旧恢复码失效。</p><div class="field"><label>当前密码</label><input name="password" type="password" required></div><button>开始更换</button><div class="rebind-status" role="status"></div>';
    page.append(rebindForm);
    rebindForm.onsubmit = async event => {
      event.preventDefault();
      try {
        const result = await api('/mfa/rebind', { method: 'POST', body: JSON.stringify(Object.fromEntries(new FormData(event.target))) });
        rebindForm.innerHTML = `<h2>绑定新验证器</h2><p class="sub">在手机验证器中手动添加密钥，输入生成的六位代码。</p><div class="field"><label>密钥</label><input readonly value="${esc(result.secret)}"></div><div class="field"><label>验证器代码</label><input name="code" inputmode="numeric" required></div><button>确认更换</button><div class="rebind-status" role="status"></div>`;
        rebindForm.onsubmit = async confirmEvent => {
          confirmEvent.preventDefault();
          try {
            const confirmed = await api('/mfa/rebind/confirm', { method: 'POST', body: JSON.stringify(Object.fromEntries(new FormData(confirmEvent.target))) });
            rebindForm.innerHTML = `<h2>保存新恢复码</h2><p class="sub">每个恢复码只能使用一次，离开页面后无法再次查看。</p><pre style="white-space:pre-wrap;user-select:all">${confirmed.recoveryCodes.map(esc).join('\n')}</pre>`;
          } catch (error) { rebindForm.querySelector('.rebind-status').textContent = error.message; }
        };
      } catch (error) { rebindForm.querySelector('.rebind-status').textContent = error.message; }
    };
    const accountForm = document.createElement('form');
    accountForm.innerHTML = `<h2>修改登录账号</h2><div class="field"><label>新账号</label><input name="username" required maxlength="40" value="${esc(data.username)}"></div><div class="field"><label>当前密码</label><input name="current" type="password" required></div><button>更新账号</button>`;
    document.getElementById('profile-form').after(accountForm);
    accountForm.onsubmit = async event => { event.preventDefault(); try { await api('/account/username', { method: 'POST', body: JSON.stringify(Object.fromEntries(new FormData(event.target))) }); toast('账号已更新'); await profilePage(page); } catch (error) { toast(error.message); } };
    document.getElementById('password-form').onsubmit = async event => { event.preventDefault(); try { await api('/password', { method: 'POST', body: JSON.stringify(Object.fromEntries(new FormData(event.target))) }); event.target.reset(); toast('密码已更新'); } catch (error) { toast(error.message); } };
    document.getElementById('avatar-file').onchange = async event => { const file = event.target.files[0]; if (!file) return; try { const response = await fetch('/api/profile/avatar', { method: 'POST', headers: { 'X-File-Name': encodeURIComponent(file.name) }, body: file }); const result = await response.json(); if (!response.ok) throw Error(result.error); toast('头像已更新'); } catch (error) { toast(error.message); } };
  } catch (error) { toast(error.message); }
}

const showWithWorkspace = show;
show = function (name) {
  const result = showWithWorkspace(name);
  if (name === '员工花名册') {
    const button = document.createElement('button');
    button.className = 'secondary';
    button.textContent = '导入 Excel';
    button.onclick = openEmployeeImport;
    document.getElementById('add')?.before(button);
  }
  return result;
};

function openEmployeeImport() {
  const host = document.getElementById('modalhost');
  host.innerHTML = `<div class="modalback open"><section class="modal"><div class="modalhead"><h2>导入员工花名册</h2><button type="button" class="close" id="import-close">关闭</button></div><p class="sub">选择 .xlsx 文件。首行需要包含姓名、部门、入职日期，可包含岗位、手机号、邮箱和状态。</p><input id="import-file" type="file" accept=".xlsx"><div id="import-preview"></div></section></div>`;
  document.getElementById('import-close').onclick = () => { host.innerHTML = ''; };
  document.getElementById('import-file').onchange = async event => {
    const file = event.target.files[0];
    if (!file) return;
    const panel = document.getElementById('import-preview');
    panel.textContent = '正在读取…';
    try {
      const response = await fetch('/api/import/employees/preview', { method: 'POST', body: file });
      const result = await response.json();
      if (!response.ok) throw Error(result.error || '读取失败');
      const errors = result.rows.filter(row => row.errors.length).length;
      panel.innerHTML = `<p>共 ${result.rows.length} 条，${errors} 条需要修正。</p><div style="max-height:280px;overflow:auto"><table><thead><tr><th>行</th><th>姓名</th><th>部门</th><th>入职日期</th><th>检查结果</th></tr></thead><tbody>${result.rows.map(row => `<tr><td>${row.number}</td><td>${esc(row.values.name)}</td><td>${esc(row.values.department)}</td><td>${esc(row.values.date)}</td><td>${esc(row.errors.join('；') || '可导入')}</td></tr>`).join('')}</tbody></table></div><div class="modalfoot"><button id="import-apply" ${errors ? 'disabled' : ''}>确认导入</button></div><div id="import-status" role="status"></div>`;
      document.getElementById('import-apply').onclick = async event => {
        event.target.disabled = true;
        try {
          const applied = await api('/import/employees/apply', { method: 'POST', body: JSON.stringify({ token: result.token }) });
          host.innerHTML = '';
          await load(false);
          toast(`已导入 ${applied.count} 名员工`);
        } catch (error) { document.getElementById('import-status').textContent = error.message; event.target.disabled = false; }
      };
    } catch (error) { panel.textContent = error.message; }
  };
}
