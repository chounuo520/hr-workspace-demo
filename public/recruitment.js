const originalShell = shell;
const originalShow = show;

shell = function () {
  originalShell();
  const side = document.querySelector('.side');
  const item = document.createElement('div');
  item.className = 'nav';
  item.dataset.page = '招聘管理';
  item.innerHTML = '<span class="ico">◇</span>招聘管理';
  side.querySelector('[data-page="员工花名册"]').after(item);
  item.onclick = () => show('招聘管理');
};

show = function (pageName) {
  if (pageName !== '招聘管理') return originalShow(pageName);
  activePage = pageName;
  document.querySelectorAll('.nav').forEach(item => item.classList.toggle('active', item.dataset.page === pageName));
  document.getElementById('crumb').textContent = pageName;
  showRecruitment().catch(error => toast(error.message));
};

async function showRecruitment() {
  const result = await api('/candidates');
  const candidates = result.candidates;
  const page = document.getElementById('page');
  page.innerHTML = `<div class="heading"><div><h1>招聘管理</h1><div class="sub">候选人 ${candidates.length} 人</div></div><button id="new-candidate">＋ 新增候选人</button></div>
    <div class="panel"><h2>导入 BOSS 直聘简历</h2><p class="sub">先从 BOSS 客户端下载 PDF、DOC 或 DOCX 简历，再选择文件。每份文件单独核对姓名、岗位与关联对象。</p><input id="resume-files" type="file" accept=".pdf,.doc,.docx" multiple><p class="sub">BOSS 自动同步尚未接入，等待接口授权资料。</p><div id="resume-review"></div></div>
    <div class="tablebox" style="margin-top:16px"><div class="tablehead"><h2>候选人</h2></div><table><thead><tr><th>姓名</th><th>应聘岗位</th><th>状态</th><th>简历附件</th><th>操作</th></tr></thead><tbody>${candidates.map(candidate => `<tr><td>${esc(candidate.name)}</td><td>${esc(candidate.position || '—')}</td><td>${esc(candidate.status)}</td><td>${(candidate.attachments || []).map(file => `<a href="/api/candidates/${encodeURIComponent(candidate.id)}/attachments/${encodeURIComponent(file.id)}">${esc(file.originalName)}</a>`).join('<br>') || '—'}</td><td><button class="secondary" data-candidate="${esc(candidate.id)}">编辑</button></td></tr>`).join('')}</tbody></table>${candidates.length ? '' : '<div class="empty" style="display:block">暂无候选人，可新增或导入简历</div>'}</div>`;
  document.getElementById('new-candidate').onclick = () => editCandidate();
  page.querySelectorAll('[data-candidate]').forEach(button => button.onclick = () => editCandidate(candidates.find(candidate => candidate.id === button.dataset.candidate)));
  for (const candidate of candidates) {
    const edit = page.querySelector(`[data-candidate="${candidate.id}"]`);
    const remove = document.createElement('button');
    remove.className = 'danger';
    remove.textContent = '删除';
    remove.onclick = async () => {
      if (!confirm(`确定删除候选人“${candidate.name}”及其简历附件吗？${candidate.employeeId ? '已转入的员工档案不会删除。' : ''}此操作无法撤销。`)) return;
      try { await api('/candidates/' + encodeURIComponent(candidate.id), { method: 'DELETE' }); await showRecruitment(); toast('候选人已删除'); }
      catch (error) { toast(error.message); }
    };
    edit.after(remove);
  }
  for (const candidate of candidates.filter(item => !item.employeeId)) {
    const edit = page.querySelector(`[data-candidate="${candidate.id}"]`);
    const hire = document.createElement('button');
    hire.className = 'secondary';
    hire.textContent = '转入员工';
    hire.onclick = () => hireCandidate(candidate);
    edit.after(hire);
  }
  document.getElementById('resume-files').onchange = event => reviewFiles(Array.from(event.target.files), candidates);
}

function hireCandidate(candidate) {
  const host = document.getElementById('modalhost');
  host.innerHTML = `<div class="modalback open"><section class="modal"><div class="modalhead"><h2>转入员工档案 · ${esc(candidate.name)}</h2><button type="button" class="close" id="hire-close">关闭</button></div><form id="hire-form"><div class="field"><label>部门</label><input name="department" required maxlength="60"></div><div class="field"><label>入职日期</label><input name="date" type="date" required></div><div class="modalfoot"><button>确认转入</button></div></form></section></div>`;
  document.getElementById('hire-close').onclick = () => { host.innerHTML = ''; };
  document.getElementById('hire-form').onsubmit = async event => {
    event.preventDefault();
    try {
      await api('/candidates/' + candidate.id + '/hire', { method: 'POST', body: JSON.stringify(Object.fromEntries(new FormData(event.target))) });
      staff = (await api('/employees')).employees;
      host.innerHTML = '';
      await showRecruitment();
      toast('已转入员工档案');
    } catch (error) { toast(error.message); }
  };
}

function editCandidate(candidate) {
  const host = document.getElementById('modalhost');
  const statuses = ['待筛选', '面试中', '已录用', '已入职', '不合适'];
  host.innerHTML = `<div class="modalback open"><section class="modal"><div class="modalhead"><h2>${candidate ? '编辑' : '新增'}候选人</h2><button type="button" class="close" id="candidate-close">关闭</button></div><form id="candidate-form"><div class="field"><label>姓名</label><input name="name" required maxlength="80" value="${esc(candidate?.name || '')}"></div><div class="field"><label>应聘岗位</label><input name="position" maxlength="80" value="${esc(candidate?.position || '')}"></div>${candidate ? `<div class="field"><label>状态</label><select name="status">${statuses.map(status => `<option ${candidate.status === status ? 'selected' : ''}>${status}</option>`).join('')}</select></div>` : ''}<div class="modalfoot"><button>保存</button></div></form></section></div>`;
  const interview = document.createElement('div');
  interview.className = 'field';
  interview.innerHTML = `<label>面试日期</label><input name="interviewDate" type="date" value="${esc(candidate?.interviewDate || '')}">`;
  host.querySelector('.modalfoot').before(interview);
  document.getElementById('candidate-close').onclick = () => { host.innerHTML = ''; };
  document.getElementById('candidate-form').onsubmit = async event => {
    event.preventDefault();
    try {
      await api('/candidates' + (candidate ? '/' + candidate.id : ''), { method: candidate ? 'PUT' : 'POST', body: JSON.stringify(Object.fromEntries(new FormData(event.target))) });
      host.innerHTML = '';
      await showRecruitment();
      toast('候选人已保存');
    } catch (error) { toast(error.message); }
  };
}

function reviewFiles(files, candidates) {
  const review = document.getElementById('resume-review');
  review.innerHTML = files.map((file, index) => `<form class="panel" data-index="${index}" style="margin-top:12px"><strong>${esc(file.name)}</strong><div class="formgrid"><div class="field"><label>关联候选人</label><select name="existing"><option value="">新建候选人</option>${candidates.map(candidate => `<option value="${esc(candidate.id)}">${esc(candidate.name)} ${esc(candidate.position)}</option>`).join('')}</select></div><div class="field"><label>新候选人姓名</label><input name="name" value="${esc(file.name.replace(/\.[^.]+$/, ''))}" maxlength="80"></div><div class="field"><label>应聘岗位</label><input name="position" maxlength="80"></div></div><button>确认并上传</button> <span class="sub" role="status"></span></form>`).join('');
  review.querySelectorAll('form').forEach(form => {
    form.onsubmit = async event => {
      event.preventDefault();
      const button = form.querySelector('button');
      const status = form.querySelector('[role="status"]');
      const values = Object.fromEntries(new FormData(form));
      button.disabled = true;
      try {
        let candidateId = values.existing || form.dataset.createdId;
        if (!candidateId) {
          const candidate = await api('/candidates', { method: 'POST', body: JSON.stringify({ name: values.name, position: values.position }) });
          candidateId = candidate.id;
          form.dataset.createdId = candidateId;
        }
        const file = files[Number(form.dataset.index)];
        const response = await fetch('/api/candidates/' + encodeURIComponent(candidateId) + '/attachments', { method: 'POST', headers: { 'X-File-Name': encodeURIComponent(file.name) }, body: file });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || '上传失败');
        status.textContent = '已上传';
        button.textContent = '已完成';
      } catch (error) {
        status.textContent = error.message;
        button.disabled = false;
      }
    };
  });
}

function tenure(date, status) {
  if (!date || status === '待入职') return '—';
  const days = Math.max(0, Math.floor((Date.now() - new Date(date).getTime()) / 86400000));
  return Number.isFinite(days) ? `${days} 天` : '—';
}

function resumePanel(employee) {
  if (employee.resume) {
    window.open('/api/employees/' + encodeURIComponent(employee.id) + '/resume', '_blank', 'noopener');
    return;
  }
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.pdf,.doc,.docx';
  input.onchange = async () => {
    const file = input.files[0];
    if (!file) return;
    try {
      const response = await fetch('/api/employees/' + encodeURIComponent(employee.id) + '/resume', { method: 'POST', headers: { 'X-File-Name': encodeURIComponent(file.name) }, body: file });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || '上传失败');
      await load(false);
      toast('简历已上传');
    } catch (error) { toast(error.message); }
  };
  input.click();
}
