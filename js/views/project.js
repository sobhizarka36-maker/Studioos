import { esc, uid, fmtDate, fmtDateTime, dateInputValue, parseDateInput, downloadBlob } from '../utils.js';
import { fmtMoney, parseMoney } from '../money.js';
import { L } from '../i18n.js';
import { db } from '../db.js';
import { toast, openModal, closeModal, confirmDialog, formValues } from '../ui.js';

const STATUSES = ['todo', 'in-progress', 'review', 'done'];
const statusLabel = s => ({
  todo: L('للتنفيذ', 'To do'), 'in-progress': L('قيد التنفيذ', 'In progress'),
  review: L('مراجعة', 'Review'), done: L('منجز', 'Done'),
}[s] || s);
const prioLabel = p => ({ low: L('منخفضة', 'Low'), medium: L('متوسطة', 'Medium'), high: L('عالية', 'High') }[p] || p);
const CURRENCIES = ['USD', 'EUR', 'SYP', 'GBP', 'AED', 'SAR', 'TRY'];
const MAX_FILE = 25 * 1024 * 1024; // 25MB per attachment

function moneyToMinor(v) {
  if (v === '' || v == null) return 0;
  try {
    const r = parseMoney(String(v));
    if (typeof r === 'number' && Number.isFinite(r)) return Math.round(r);
  } catch { /* fall through */ }
  const n = parseFloat(String(v).replace(/,/g, ''));
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
}
function fmtDur(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 3600)}:${String(Math.floor(s % 3600 / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}
function fmtSize(n) {
  if (n < 1024) return n + ' B';
  if (n < 1024 ** 2) return (n / 1024).toFixed(1) + ' KB';
  return (n / 1024 ** 2).toFixed(1) + ' MB';
}

export async function render(container, ctx) {
  const { params, navigate, settings } = ctx;
  const projectId = params?.id;
  let project = projectId ? await db.get('projects', projectId) : null;
  if (!project) {
    container.innerHTML = `<div class="card"><h1>${esc(L('المشروع غير موجود', 'Project not found'))}</h1>
      <button class="btn btn-primary" id="back">${esc(L('عودة للمشاريع', 'Back to projects'))}</button></div>`;
    container.querySelector('#back').addEventListener('click', () => navigate('#/projects'));
    return;
  }
  let [clients, tasks, attachments, timeEntries] = await Promise.all([
    db.all('clients'), db.all('tasks'), db.all('attachments'), db.all('timeEntries'),
  ]);
  const myTasks = () => tasks.filter(t => t.projectId === project.id);
  const myAtts = () => attachments.filter(a => a.projectId === project.id);
  const myTime = () => timeEntries.filter(t => t.projectId === project.id)
    .sort((a, b) => (b.startedAt || 0) - (a.startedAt || 0));
  const running = () => myTime().find(t => !t.endedAt);

  async function refresh() {
    [project, clients, tasks, attachments, timeEntries] = await Promise.all([
      db.get('projects', projectId), db.all('clients'), db.all('tasks'),
      db.all('attachments'), db.all('timeEntries'),
    ]);
    if (!project) { navigate('#/projects'); return; }
    draw();
  }

  function taskHtml(t, depth) {
    const subs = myTasks().filter(x => x.parentTaskId === t.id);
    const overdue = t.dueAt && t.dueAt < Date.now() && !t.done;
    return `<div style="margin-inline-start:${depth * 1.5}rem;padding:.35rem 0;border-bottom:1px solid var(--border,#eee)">
      <div class="row" style="gap:.5rem;flex-wrap:wrap;align-items:center">
        <input type="checkbox" data-task-done="${esc(t.id)}" ${t.done ? 'checked' : ''}>
        <span style="${t.done ? 'text-decoration:line-through;opacity:.6' : ''}">${esc(t.title)}</span>
        ${t.dueAt ? `<span class="badge" style="${overdue ? 'background:#e17055;color:#fff' : ''}">📅 ${esc(fmtDate(t.dueAt))}</span>` : ''}
        ${t.estimateMinutes ? `<span class="muted">⏱ ${t.estimateMinutes}m</span>` : ''}
        <span style="flex:1"></span>
        <button class="btn btn-ghost" data-task-timer="${esc(t.id)}" title="${esc(L('بدء مؤقّت لهذه المهمة', 'Start timer for this task'))}">▶</button>
        ${depth < 2 ? `<button class="btn btn-ghost" data-task-sub="${esc(t.id)}">${esc(L('+ فرعية', '+ Sub'))}</button>` : ''}
        <button class="btn btn-ghost" data-task-edit="${esc(t.id)}">${esc(L('تعديل', 'Edit'))}</button>
        <button class="btn btn-danger" data-task-del="${esc(t.id)}">${esc(L('حذف', 'Delete'))}</button>
      </div>
      ${subs.map(s => taskHtml(s, depth + 1)).join('')}
    </div>`;
  }

  function draw() {
    const client = clients.find(c => c.id === project.clientId);
    const roots = myTasks().filter(t => !t.parentTaskId);
    const totalTasks = myTasks().length, doneTasks = myTasks().filter(t => t.done).length;
    const pct = totalTasks ? Math.round(doneTasks / totalTasks * 100) : (project.status === 'done' ? 100 : 0);
    const run = running();
    const totalMs = myTime().reduce((s, t) => s + Math.max(0, (t.endedAt || Date.now()) - (t.startedAt || 0)), 0);
    const billableMs = myTime().filter(t => t.billable)
      .reduce((s, t) => s + Math.max(0, (t.endedAt || Date.now()) - (t.startedAt || 0)), 0);

    container.innerHTML = `
      <button class="btn btn-ghost" id="back">← ${esc(L('المشاريع', 'Projects'))}</button>
      <div class="card" style="border-inline-start:5px solid ${esc(project.color || '#6c5ce7')}">
        <div class="row" style="justify-content:space-between;flex-wrap:wrap;gap:.5rem">
          <h1>${esc(project.title)}</h1>
          <div class="row" style="gap:.5rem;flex-wrap:wrap">
            ${run
              ? `<span class="badge" style="background:#00b894;color:#fff">⏱ <span data-live-timer data-started="${run.startedAt}">${fmtDur(Date.now() - run.startedAt)}</span></span>
                 <button class="btn btn-danger" id="stop-timer">${esc(L('إيقاف المؤقّت', 'Stop timer'))}</button>`
              : `<button class="btn btn-primary" id="start-timer">▶ ${esc(L('بدء مؤقّت', 'Start timer'))}</button>`}
            <button class="btn" id="edit-project">${esc(L('تعديل', 'Edit'))}</button>
            <button class="btn btn-danger" id="del-project">${esc(L('حذف المشروع', 'Delete project'))}</button>
          </div>
        </div>
        ${project.description ? `<p>${esc(project.description)}</p>` : ''}
        <div class="row" style="gap:.5rem;flex-wrap:wrap">
          <span class="badge">${esc(statusLabel(project.status))}</span>
          <span class="badge">${esc(L('أولوية', 'Priority'))}: ${esc(prioLabel(project.priority))}</span>
          ${client ? `<span class="badge">👤 ${esc(client.name)}</span>` : ''}
          ${project.budgetMinor ? `<span class="badge">💰 ${esc(fmtMoney(project.budgetMinor, project.currency))}</span>` : ''}
          ${project.deadline ? `<span class="badge" style="${project.deadline < Date.now() && project.status !== 'done' ? 'background:#e17055;color:#fff' : ''}">📅 ${esc(fmtDate(project.deadline))}</span>` : ''}
        </div>
        <div class="progress" style="height:10px;background:var(--border,#ddd);border-radius:5px;overflow:hidden;margin-top:.6rem">
          <div style="height:100%;width:${pct}%;background:var(--accent,#6c5ce7)"></div>
        </div>
        <div class="muted">${pct}% · ${doneTasks}/${totalTasks} ${esc(L('مهمة منجزة', 'tasks done'))} ·
          ⏱ ${esc(L('الوقت الكلي', 'Total time'))}: <strong data-total-time>${fmtDur(totalMs)}</strong>
          (${esc(L('قابل للفوترة', 'billable'))}: ${fmtDur(billableMs)})</div>
      </div>

      <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:1rem;align-items:start">
        <div class="card">
          <div class="row" style="justify-content:space-between">
            <h3>${esc(L('المهام', 'Tasks'))}</h3>
            <button class="btn btn-primary" id="add-task">${esc(L('+ مهمة', '+ Task'))}</button>
          </div>
          <form id="quick-task" class="row" style="gap:.5rem">
            <input class="input" name="title" placeholder="${esc(L('مهمة سريعة… ثم Enter', 'Quick task… then Enter'))}" style="flex:1">
            <button class="btn" type="submit">${esc(L('إضافة', 'Add'))}</button>
          </form>
          ${roots.length ? roots.map(t => taskHtml(t, 0)).join('') : `<p class="muted">${esc(L('لا مهام بعد', 'No tasks yet'))}</p>`}
        </div>

        <div>
          <div class="card">
            <h3>${esc(L('المرفقات', 'Attachments'))} (${myAtts().length})</h3>
            <label class="label">${esc(L('رفع ملفات (حتى 25MB للملف)', 'Upload files (up to 25MB each)'))}
              <input class="input" type="file" id="file-input" multiple></label>
            ${myAtts().length ? myAtts().map(a => `<div class="row" style="justify-content:space-between;gap:.5rem;flex-wrap:wrap;padding:.3rem 0">
              <span>📎 ${esc(a.fileName)} <span class="muted">(${fmtSize(a.size || 0)}${a.mimeType ? ' · ' + esc(a.mimeType) : ''})</span></span>
              <span class="row" style="gap:.4rem">
                <button class="btn" data-att-dl="${esc(a.id)}">${esc(L('تنزيل', 'Download'))}</button>
                <button class="btn btn-danger" data-att-del="${esc(a.id)}">${esc(L('حذف', 'Delete'))}</button>
              </span></div>`).join('') : `<p class="muted">${esc(L('لا مرفقات', 'No attachments'))}</p>`}
          </div>

          <div class="card">
            <div class="row" style="justify-content:space-between">
              <h3>${esc(L('قيود الوقت', 'Time entries'))}</h3>
              <button class="btn" id="go-time">${esc(L('كل الوقت', 'All time'))}</button>
            </div>
            ${myTime().length ? `<table class="table"><thead><tr>
              <th>${esc(L('البدء', 'Started'))}</th><th>${esc(L('المدة', 'Duration'))}</th>
              <th>${esc(L('ملاحظة', 'Note'))}</th><th>${esc(L('فوترة', 'Bill.'))}</th><th></th></tr></thead>
              <tbody>${myTime().slice(0, 20).map(t => `<tr>
                <td>${esc(fmtDateTime(t.startedAt))}</td>
                <td>${t.endedAt ? fmtDur(t.endedAt - t.startedAt) : `<span data-live-timer data-started="${t.startedAt}">${fmtDur(Date.now() - t.startedAt)}</span> ▶`}</td>
                <td>${esc(t.note || '')}${t.taskId ? ` <span class="muted">(${esc(myTasks().find(x => x.id === t.taskId)?.title || '')})</span>` : ''}</td>
                <td>${t.billable ? '✓' : '—'}</td>
                <td><button class="btn btn-danger" data-time-del="${esc(t.id)}">${esc(L('حذف', 'Delete'))}</button></td>
              </tr>`).join('')}</tbody></table>`
              : `<p class="muted">${esc(L('لا قيود وقت بعد — ابدأ المؤقّت', 'No time entries yet — start the timer'))}</p>`}
          </div>
        </div>
      </div>`;
    bind();
  }

  function projectForm() {
    const p = project;
    const currencies = [...new Set([p.currency, settings?.baseCurrency, ...CURRENCIES].filter(Boolean))];
    const el = openModal(`
      <h2>${esc(L('تعديل مشروع', 'Edit project'))}</h2>
      <form id="project-form">
        <label class="label">${esc(L('العنوان *', 'Title *'))}<input class="input" name="title" required value="${esc(p.title || '')}"></label>
        <label class="label">${esc(L('العميل', 'Client'))}
          <select class="select" name="clientId"><option value="">${esc(L('— بدون عميل —', '— No client —'))}</option>
          ${clients.map(c => `<option value="${esc(c.id)}" ${p.clientId === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>
        <label class="label">${esc(L('الوصف', 'Description'))}<textarea class="textarea" name="description" rows="3">${esc(p.description || '')}</textarea></label>
        <div class="row" style="gap:.5rem;flex-wrap:wrap">
          <label class="label" style="flex:1">${esc(L('الحالة', 'Status'))}
            <select class="select" name="status">${STATUSES.map(s => `<option value="${s}" ${p.status === s ? 'selected' : ''}>${esc(statusLabel(s))}</option>`).join('')}</select></label>
          <label class="label" style="flex:1">${esc(L('الأولوية', 'Priority'))}
            <select class="select" name="priority">${['low', 'medium', 'high'].map(x => `<option value="${x}" ${p.priority === x ? 'selected' : ''}>${esc(prioLabel(x))}</option>`).join('')}</select></label>
        </div>
        <div class="row" style="gap:.5rem;flex-wrap:wrap">
          <label class="label" style="flex:1">${esc(L('الميزانية', 'Budget'))}
            <input class="input" name="budget" type="number" step="0.01" min="0" value="${p.budgetMinor ? p.budgetMinor / 100 : ''}"></label>
          <label class="label" style="flex:1">${esc(L('العملة', 'Currency'))}
            <select class="select" name="currency">${currencies.map(c => `<option value="${esc(c)}" ${p.currency === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></label>
          <label class="label" style="flex:1">${esc(L('الموعد النهائي', 'Deadline'))}
            <input class="input" name="deadline" type="date" value="${p.deadline ? esc(dateInputValue(p.deadline)) : ''}"></label>
          <label class="label">${esc(L('اللون', 'Color'))}<input class="input" name="color" type="color" value="${esc(p.color || '#6c5ce7')}"></label>
        </div>
        <div class="row" style="gap:.5rem;justify-content:flex-end">
          <button type="button" class="btn btn-ghost" data-cancel>${esc(L('إلغاء', 'Cancel'))}</button>
          <button type="submit" class="btn btn-primary">${esc(L('حفظ', 'Save'))}</button>
        </div>
      </form>`);
    el.querySelector('[data-cancel]').addEventListener('click', closeModal);
    el.querySelector('#project-form').addEventListener('submit', async e => {
      e.preventDefault();
      const v = formValues(e.target);
      if (!String(v.title || '').trim()) { toast(L('العنوان مطلوب', 'Title is required')); return; }
      Object.assign(project, {
        title: String(v.title).trim(), clientId: v.clientId || null, description: v.description || '',
        status: STATUSES.includes(v.status) ? v.status : project.status,
        priority: ['low', 'medium', 'high'].includes(v.priority) ? v.priority : 'medium',
        deadline: v.deadline ? parseDateInput(v.deadline) : null,
        budgetMinor: moneyToMinor(v.budget), currency: v.currency || project.currency,
        color: v.color || '#6c5ce7', updatedAt: Date.now(),
      });
      await db.put('projects', project);
      closeModal(); toast(L('حُفظ المشروع', 'Project saved'));
      await refresh();
    });
  }

  function taskForm(existing, parentTaskId) {
    const t = existing || { parentTaskId: parentTaskId || null };
    const el = openModal(`
      <h2>${esc(existing ? L('تعديل مهمة', 'Edit task') : (parentTaskId ? L('مهمة فرعية جديدة', 'New subtask') : L('مهمة جديدة', 'New task')))}</h2>
      <form id="task-form">
        <label class="label">${esc(L('العنوان *', 'Title *'))}<input class="input" name="title" required value="${esc(t.title || '')}"></label>
        <div class="row" style="gap:.5rem;flex-wrap:wrap">
          <label class="label" style="flex:1">${esc(L('الاستحقاق', 'Due date'))}
            <input class="input" name="dueAt" type="date" value="${t.dueAt ? esc(dateInputValue(t.dueAt)) : ''}"></label>
          <label class="label" style="flex:1">${esc(L('التقدير (دقائق)', 'Estimate (minutes)'))}
            <input class="input" name="estimateMinutes" type="number" min="0" step="5" value="${t.estimateMinutes || ''}"></label>
        </div>
        <label class="label row" style="gap:.3rem"><input type="checkbox" name="done" ${t.done ? 'checked' : ''}> ${esc(L('منجزة', 'Done'))}</label>
        <div class="row" style="gap:.5rem;justify-content:flex-end">
          <button type="button" class="btn btn-ghost" data-cancel>${esc(L('إلغاء', 'Cancel'))}</button>
          <button type="submit" class="btn btn-primary">${esc(L('حفظ', 'Save'))}</button>
        </div>
      </form>`);
    el.querySelector('[data-cancel]').addEventListener('click', closeModal);
    el.querySelector('#task-form').addEventListener('submit', async e => {
      e.preventDefault();
      const v = formValues(e.target);
      if (!String(v.title || '').trim()) { toast(L('العنوان مطلوب', 'Title is required')); return; }
      const rec = {
        id: existing?.id || uid(), projectId: project.id,
        parentTaskId: existing ? (existing.parentTaskId || null) : (parentTaskId || null),
        title: String(v.title).trim(),
        done: v.done === true || v.done === 'on' || v.done === 'true',
        dueAt: v.dueAt ? parseDateInput(v.dueAt) : null,
        estimateMinutes: Math.max(0, parseInt(v.estimateMinutes, 10) || 0) || null,
        createdAt: existing?.createdAt || Date.now(), updatedAt: Date.now(),
      };
      await db.put('tasks', rec);
      closeModal(); toast(L('حُفظت المهمة', 'Task saved'));
      await refresh();
    });
  }

  async function startTimer(taskId) {
    const run = running();
    if (run) { toast(L('يوجد مؤقّت جارٍ لهذا المشروع أصلًا', 'A timer is already running for this project')); return; }
    await db.put('timeEntries', {
      id: uid(), projectId: project.id, taskId: taskId || null,
      startedAt: Date.now(), endedAt: null, note: '', billable: true,
    });
    toast(L('بدأ المؤقّت ▶', 'Timer started ▶'));
    await refresh();
  }

  function bind() {
    container.querySelector('#back').addEventListener('click', () => navigate('#/projects'));
    container.querySelector('#edit-project').addEventListener('click', projectForm);
    container.querySelector('#go-time').addEventListener('click', () => navigate('#/time'));
    container.querySelector('#start-timer')?.addEventListener('click', () => startTimer(null));
    container.querySelector('#stop-timer')?.addEventListener('click', async () => {
      const run = running();
      if (run) { run.endedAt = Date.now(); await db.put('timeEntries', run); toast(L('أُوقف المؤقّت', 'Timer stopped')); }
      await refresh();
    });
    container.querySelector('#del-project').addEventListener('click', async () => {
      if (!(await confirmDialog(L(
        `حذف مشروع «${project.title}» مع مهامه ومرفقاته وقيود وقته؟ لا يمكن التراجع.`,
        `Delete project “${project.title}” with its tasks, attachments and time entries? This cannot be undone.`)))) return;
      await Promise.all([
        ...myTasks().map(t => db.del('tasks', t.id)),
        ...myAtts().map(a => db.del('attachments', a.id)),
        ...myTime().map(t => db.del('timeEntries', t.id)),
      ]);
      await db.del('projects', project.id);
      toast(L('حُذف المشروع', 'Project deleted'));
      navigate('#/projects');
    });
    container.querySelector('#add-task').addEventListener('click', () => taskForm(null, null));
    container.querySelector('#quick-task').addEventListener('submit', async e => {
      e.preventDefault();
      const v = formValues(e.target);
      const title = String(v.title || '').trim();
      if (!title) return;
      await db.put('tasks', {
        id: uid(), projectId: project.id, parentTaskId: null, title,
        done: false, dueAt: null, estimateMinutes: null,
        createdAt: Date.now(), updatedAt: Date.now(),
      });
      await refresh();
      container.querySelector('#quick-task input')?.focus();
    });
    container.querySelectorAll('[data-task-done]').forEach(cb => cb.addEventListener('change', async () => {
      const t = myTasks().find(x => x.id === cb.dataset.taskDone);
      if (t) { t.done = cb.checked; t.updatedAt = Date.now(); await db.put('tasks', t); await refresh(); }
    }));
    container.querySelectorAll('[data-task-sub]').forEach(b => b.addEventListener('click', () => taskForm(null, b.dataset.taskSub)));
    container.querySelectorAll('[data-task-edit]').forEach(b => b.addEventListener('click', () =>
      taskForm(myTasks().find(t => t.id === b.dataset.taskEdit), null)));
    container.querySelectorAll('[data-task-timer]').forEach(b => b.addEventListener('click', () => startTimer(b.dataset.taskTimer)));
    container.querySelectorAll('[data-task-del]').forEach(b => b.addEventListener('click', async () => {
      const t = myTasks().find(x => x.id === b.dataset.taskDel);
      if (!t) return;
      const subs = myTasks().filter(x => x.parentTaskId === t.id);
      const msg = subs.length
        ? L(`حذف «${t.title}» ومهامها الفرعية (${subs.length})؟`, `Delete “${t.title}” and its ${subs.length} subtask(s)?`)
        : L(`حذف المهمة «${t.title}»؟`, `Delete task “${t.title}”?`);
      if (!(await confirmDialog(msg))) return;
      // delete descendants recursively
      const toDelete = [];
      const collect = id => { toDelete.push(id); myTasks().filter(x => x.parentTaskId === id).forEach(x => collect(x.id)); };
      collect(t.id);
      await Promise.all(toDelete.map(id => db.del('tasks', id)));
      toast(L('حُذفت المهمة', 'Task deleted'));
      await refresh();
    }));
    container.querySelector('#file-input').addEventListener('change', async e => {
      const files = [...e.target.files];
      let saved = 0;
      for (const f of files) {
        if (f.size > MAX_FILE) {
          toast(L(`«${f.name}» أكبر من 25MB ولم يُرفع`, `“${f.name}” exceeds 25MB and was not uploaded`));
          continue;
        }
        await db.put('attachments', {
          id: uid(), projectId: project.id, fileName: f.name,
          mimeType: f.type || 'application/octet-stream', size: f.size, blob: f,
          createdAt: Date.now(),
        });
        saved++;
      }
      if (saved) toast(L(`رُفع ${saved} ملف`, `${saved} file(s) uploaded`));
      await refresh();
    });
    container.querySelectorAll('[data-att-dl]').forEach(b => b.addEventListener('click', async () => {
      const a = await db.get('attachments', b.dataset.attDl);
      if (!a?.blob) { toast(L('الملف غير موجود', 'File not found')); return; }
      const blob = a.blob instanceof Blob ? a.blob : new Blob([a.blob], { type: a.mimeType });
      downloadBlob(blob, a.fileName);
    }));
    container.querySelectorAll('[data-att-del]').forEach(b => b.addEventListener('click', async () => {
      const a = myAtts().find(x => x.id === b.dataset.attDel);
      if (a && await confirmDialog(L(`حذف المرفق «${a.fileName}»؟`, `Delete attachment “${a.fileName}”?`))) {
        await db.del('attachments', a.id);
        toast(L('حُذف المرفق', 'Attachment deleted'));
        await refresh();
      }
    }));
    container.querySelectorAll('[data-time-del]').forEach(b => b.addEventListener('click', async () => {
      if (await confirmDialog(L('حذف قيد الوقت هذا؟', 'Delete this time entry?'))) {
        await db.del('timeEntries', b.dataset.timeDel);
        toast(L('حُذف القيد', 'Entry deleted'));
        await refresh();
      }
    }));
  }

  draw();
  const tick = setInterval(() => {
    const els = container.querySelectorAll('[data-live-timer]');
    if (!container.isConnected) { clearInterval(tick); return; }
    els.forEach(el => { el.textContent = fmtDur(Date.now() - Number(el.dataset.started)); });
  }, 1000);
  return () => clearInterval(tick);
}
