// Shared line icons and the employee overview.
const iconPaths = {
  工作台:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  任务看板:'M3 4h18v16H3zM9 4v16M15 4v16M5 8h2m4 4h2m4-4h2',
  个人待办:'M20 11v9H4V4h12M8 11l4 4 9-11',
  员工花名册:'M2 21v-2a6 5 0 0112 0v2M12 7a4 4 0 11-8 0 4 4 0 018 0M16 4a4 4 0 010 7m1 3q5 1 5 7',
  入职管理:'M2 21a7 6 0 0114 0M13 8a4 4 0 11-8 0 4 4 0 018 0M19 7v8m-4-4h8',
  招聘管理:'M3 7h18v14H3zM8 7V3h8v4M3 12q9 4 18 0M12 13v3',
  异动管理:'M3 7h18l-4-4m4 14H3l4 4',
  离职管理:'M12 4H4v16h8M10 12h12l-4-4m4 4-4 4',
  薪资管理:'M2 5h20v15H2zM2 9h20M6 15h5',
  考勤管理:'M3 5h18v16H3zM7 3v4m10-4v4M3 10h18m-13 5 3 3 5-5',
  绩效管理:'M3 3v18h18M7 16l5-6 4 3 5-8',
  学习发展:'M1 9l11-5 11 5-11 5zM5 11v6q7 5 14 0v-6M22 10v7',
  合同管理:'M5 3h10l4 4v14H5zM14 3v5h5M8 12h8M8 16h5',
  规则知识库:'M2 5q5-2 10 1 5-3 10-1v15q-5-2-10 1-5-3-10-1zM12 6v15',
  账号设置:'M12 2l9 5v10l-9 5-9-5V7zM16 12a4 4 0 11-8 0 4 4 0 018 0',
  部门:'M9 3h6v6H9zM2 15h6v6H2zM16 15h6v6h-6zM5 15v-3h14v3m-7-6v3',
  日期:'M3 5h18v16H3zM7 3v4m10-4v4M3 10h18',
  数据:'M4 5a8 3 0 1016 0 8 3 0 10-16 0v14a8 3 0 0016 0V5M4 12a8 3 0 0016 0',
  菜单:'M3 5h18M3 12h18M3 19h18', 前往:'M9 5l7 7-7 7', 添加:'M12 4v16M4 12h16'
};
function uiIcon(name) {
  return `<svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="${iconPaths[name] || iconPaths.工作台}"/></svg>`;
}
function contourLines() {
  return `<svg class="contours" aria-hidden="true" viewBox="0 0 240 128" fill="none" stroke="currentColor" stroke-width="1">${Array.from({length:22},(_,i)=>`<path d="M-5 ${105+i*2} C 70 ${106+i*2} 65 ${18+i*5} 118 ${55+i*3} S 192 ${-10+i*5} 250 ${12+i*4}"/>`).join('')}</svg>`;
}
async function loadContractReminder(label) {
  try {
    const { upcoming, overdue } = await api('/workspace/contracts?summary=1');
    label.textContent = `即将到期 ${upcoming} 份 · 已逾期 ${overdue} 份`;
  } catch {
    label.textContent = '提醒读取失败';
  }
}
function dashboard() {
  const current = staff.filter(p => ['在职','试用期'].includes(p.status));
  const pending = staff.filter(p => p.status === '待入职').length;
  const trial = current.filter(p => p.status === '试用期').length;
  const departments = new Map();
  for (const person of current) {
    const name = person.department || '未设置部门';
    departments.set(name, (departments.get(name) || 0) + 1);
  }
  const ranked = [...departments].sort((a,b) => b[1]-a[1]);
  const recent = current.filter(p => p.date).sort((a,b) => b.date.localeCompare(a.date)).slice(0,5);
  const stats = [
    ['在职员工', current.length, '员工花名册'], ['待入职', pending, '入职管理'],
    ['部门数', departments.size, '部门'], ['离职员工', staff.filter(p=>p.status==='离职').length, '离职管理']
  ];
  const links = [['入职管理','办理入职',pending+' 人待入职'], ['异动管理','转正与调岗',trial+' 人试用中'], ['合同管理','合同到期提醒','正在读取…'], ['薪资管理','月度薪资','核对薪资']];
  return `<div class="heading dashboard-heading"><div><h1>工作台</h1><span class="sub">今日人事概览</span></div><button id="add">${uiIcon('添加')}添加员工</button></div>
    <div class="cards dashboard-cards">${stats.map(([label,value,icon],i)=>`<div class="card"><div class="label">${label}</div><div class="metric">${value}<small>${i===2?'个':'人'}</small></div>${i===0?contourLines():`<span class="metric-icon">${uiIcon(icon)}</span>`}</div>`).join('')}</div>
    <div class="dashboard-grid">
      <section class="panel shortcuts"><h2>人事事项</h2>
        ${links.map(([page,title,detail])=>`<button class="todo-link" data-goto="${page}"><span class="shortcut-icon">${uiIcon(page)}</span>${title}<small>${detail}</small>${uiIcon('前往')}</button>`).join('')}
      </section>
      <section class="panel"><div class="panel-title"><h2>部门人数</h2><span>在职含试用期</span></div>
        ${ranked.length?`<div class="department-chart">${ranked.map(([name,n])=>`<div class="department-row"><span title="${esc(name)}">${esc(name)}</span><div><i style="width:${n/ranked[0][1]*100}%"></i></div><strong>${n}</strong></div>`).join('')}</div>`:'<div class="overview-empty">员工入职后，这里将显示各部门人数</div>'}
      </section>
    </div>
    <section class="panel arrivals"><div class="panel-title"><h2>最近入职</h2><button class="todo-link" data-goto="员工花名册">查看花名册 ${uiIcon('前往')}</button></div>
      ${recent.length?`<table><thead><tr><th>姓名</th><th>部门</th><th>岗位</th><th>入职日期</th><th>状态</th></tr></thead>
      <tbody>${recent.map(p=>`<tr><td><div class="person"><span class="mini">${esc(p.name.slice(0,1))}</span>${esc(p.name)}</div></td><td>${esc(p.department)}</td><td>${esc(p.position||'—')}</td><td>${esc(p.date)}</td><td><span class="state" data-status="${esc(p.status)}">${p.status==='在职'?'正式员工':'试用期'}</span></td></tr>`).join('')}</tbody></table>`:'<div class="overview-empty">暂无入职记录<button id="quickadd" class="secondary">新增员工档案</button></div>'}
    </section>`;
}
