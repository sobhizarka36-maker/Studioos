import { esc, uid, fmtDateTime, parseDateInput } from '../utils.js';
import { L } from '../i18n.js';
import { db } from '../db.js';
import { toast, openModal, closeModal, confirmDialog, formValues } from '../ui.js';
import { donutChart } from '../charts.js';

function fmtDur(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 3600)}:${String(Math.floor(s % 3600 / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}
const hours = ms => (ms / 36e5).toFixed(2) + 'h';
function toLocalInput(ts) {
  const d = new Date(ts);
  const pad = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export async function render(container, ctx) {
  const { navigate } = ctx;
  let [projects, clients, tasks, entries] = await Promise.all([
    db.all('projects'), db.all('clients'), db.all('tasks'), db.all('timeEntries'),
  ]);
  let period = 'week'; // today | week | month | all | custom
  let customFrom = '', customTo = '';

  const projById = () => new Map(projects.map(p => [p.id, p]));
  const clientById = () => new Map(clients.map(c => [c.id, c]));
  const taskById = () => new Map(tasks.map(t => [t.id, t]));

  function periodRange() {
    const now = new Date(); now.setHours(0, 0, 0, 0);
    if (period === 'today') return [now.getTime(), Infinity];
    if (period === 'week') {
      const d = new Date(now); d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
      return [d.getTime(), Infinity];
    }
    if (period === 'month') { const d = new Date(now); d.setDate(1); return [d.getTime(), Infinity]; }
    if (period === 'custom') {
      const from = customFrom ? parseDateInput(customFrom) : null;
      const to = customTo ? parseDateInput(customTo) : null;
      return [from ?? -Infinity, to ? to + 864e5 : Infinity];
    }
    return [-Infinity, Infinity];
  }
  function inPeriod(t) {
    const [from, to] = periodRange();
    return (t.startedAt || 0) >= from && (t.startedAt || 0) < to;
  }
  const entryMs = t => Math.max(0, (t.endedAt || Date.now()) - (t.startedAt || 0));

  async function refresh() {
    [projects, clients, tasks, entries] = await Promise.all([
      db.all('projects'), db.all('clients'), db.all('tasks'), db.all('timeEntries'),
    ]);
    draw();
  }

  function reportRows(keyFn, nameFn) {
    const map = new Map();
    entries.filter(inPeriod).forEach(t => {
      const k = keyFn(t);
      if (!map.has(k)) map.set(k, { name: nameFn(t), billable: 0, nonBillable: 0, count: 0 });
      const r = map.get(k);
      if (t.billable) r.billable += entryMs(t); else r.nonBillable += entryMs(t);
      r.count++;
    });
    return [...map.values()].sort((a, b) => (b.billable + b.nonBillable) - (a.billable + a.nonBillable));
  }

  function draw() {
    const running = entries.filter(t => !t.endedAt);
    const periodEntries = entries.filter(inPeriod).sort((a, b) => (b.startedAt || 0) - (a.startedAt || 0));
    const totalMs = periodEntries.reduce((s, t) => s + entryMs(t), 0);
    const billableMs = periodEntries.filter(t => t.billable).reduce((s, t) => s + entryMs(t), 0);
    const byProject = reportRows(t => t.projectId || 'none',
      t => projById().get(t.projectId)?.title || L('بدون مشروع', 'No project'));
    const byClient = reportRows(t => projById().get(t.projectId)?.clientId || 'none',
      t => clientById().get(projById().get(t.projectId)?.clientId)?.name || L('بدون عميل', 'No client'));
    const periodBtn = (val, label) =>
      `<button class="btn ${period === val ? 'btn-primary' : ''}" data-period="${val}">${esc(label)}</button>`;

    container.innerHTML = `
      <div class="row" style="justify-content:space-between;flex-wrap:wrap;gap:.5rem">
        <h1>${esc(L('تتبع الوقت', 'Time tracking'))}</h1>
        <button class="btn btn-primary" id="manual-add">${esc(L('+ قيد يدوي', '+ Manual entry'))}</button>
      </div>

      ${running.length ? `<div class="card" style="border-inline-start:4px solid #00b894">
        <h3>⏱ ${esc(L('مؤقّتات جارية', 'Running timers'))} (${running.length})</h3>
        ${running.map(t => `<div class="row" style="justify-content:space-between;gap:.5rem;flex-wrap:wrap;padding:.3rem 0">
          <span><strong>${esc(projById().get(t.projectId)?.title || L('بدون مشروع', 'No project'))}</strong>
          ${t.taskId ? `· ${esc(taskById().get(t.taskId)?.title || '')}` : ''}
          ${t.note ? `— ${esc(t.note)}` : ''}
          <span class="muted">${esc(L('منذ', 'since'))} ${esc(fmtDateTime(t.startedAt))}</span></span>
          <span class="row" style="gap:.5rem">
            <strong data-live-timer data-started="${t.startedAt}" style="font-size:1.2rem">${fmtDur(Date.now() - t.startedAt)}</strong>
            <button class="btn btn-danger" data-stop="${esc(t.id)}">${esc(L('إيقاف', 'Stop'))}</button>
          </span></div>`).join('')}
      </div>` : ''}

      <div class="card">
        <h3>${esc(L('بدء مؤقّت لمشروع', 'Start a project timer'))}</h3>
        ${projects.length ? `<div class="row" style="gap:.5rem;flex-wrap:wrap">
          ${projects.filter(p => p.status !== 'done').map(p => {
            const isRunning = running.some(t => t.projectId === p.id);
            return `<span class="row" style="gap:.3rem;border:1px solid var(--border,#ddd);border-radius:8px;padding:.3rem .6rem">
              <span style="display:inline-block;width:10px;height:10px;border-radius:50%;background:${esc(p.color || '#6c5ce7')}"></span>
              <button class="btn btn-ghost" data-go-project="${esc(p.id)}">${esc(p.title)}</button>
              ${isRunning
                ? `<button class="btn btn-danger" data-stop-project="${esc(p.id)}">■ ${esc(L('إيقاف', 'Stop'))}</button>`
                : `<button class="btn btn-primary" data-start="${esc(p.id)}">▶ ${esc(L('بدء', 'Start'))}</button>`}
            </span>`;
          }).join('') || `<p class="muted">${esc(L('كل المشاريع منجزة', 'All projects are done'))}</p>`}
        </div>` : `<p class="muted">${esc(L('لا مشاريع بعد.', 'No projects yet.'))}
          <button class="btn" id="go-projects">${esc(L('أنشئ مشروعًا', 'Create a project'))}</button></p>`}
      </div>

      <div class="row" style="gap:.5rem;flex-wrap:wrap;align-items:center;margin:.75rem 0">
        ${periodBtn('today', L('اليوم', 'Today'))}
        ${periodBtn('week', L('هذا الأسبوع', 'This week'))}
        ${periodBtn('month', L('هذا الشهر', 'This month'))}
        ${periodBtn('all', L('الكل', 'All time'))}
        ${periodBtn('custom', L('فترة مخصصة', 'Custom'))}
        ${period === 'custom' ? `
          <input class="input" type="date" id="from" value="${esc(customFrom)}">
          <span>—</span>
          <input class="input" type="date" id="to" value="${esc(customTo)}">` : ''}
        <span style="flex:1"></span>
        <span class="badge">${esc(L('المجموع', 'Total'))}: ${hours(totalMs)}</span>
        <span class="badge" style="background:#00b894;color:#fff">${esc(L('قابل للفوترة', 'Billable'))}: ${hours(billableMs)}</span>
        <span class="badge">${esc(L('غير قابل', 'Non-billable'))}: ${hours(totalMs - billableMs)}</span>
      </div>

      <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:1rem;align-items:start">
        <div class="card"><h3>${esc(L('حسب المشروع', 'By project'))}</h3>
          ${byProject.length ? `<canvas id="time-donut" style="width:100%;height:220px"></canvas>
          <table class="table"><thead><tr><th>${esc(L('المشروع', 'Project'))}</th><th>${esc(L('قابل للفوترة', 'Billable'))}</th><th>${esc(L('غير قابل', 'Non-bill.'))}</th><th>${esc(L('المجموع', 'Total'))}</th></tr></thead>
          <tbody>${byProject.map(r => `<tr><td>${esc(r.name)}</td><td>${hours(r.billable)}</td><td>${hours(r.nonBillable)}</td><td><strong>${hours(r.billable + r.nonBillable)}</strong></td></tr>`).join('')}</tbody></table>`
          : `<p class="muted">${esc(L('لا بيانات في هذه الفترة', 'No data in this period'))}</p>`}
        </div>
        <div class="card"><h3>${esc(L('حسب العميل', 'By client'))}</h3>
          ${byClient.length ? `<table class="table"><thead><tr><th>${esc(L('العميل', 'Client'))}</th><th>${esc(L('قابل للفوترة', 'Billable'))}</th><th>${esc(L('غير قابل', 'Non-bill.'))}</th><th>${esc(L('المجموع', 'Total'))}</th><th>${esc(L('قيود', 'Entries'))}</th></tr></thead>
          <tbody>${byClient.map(r => `<tr><td>${esc(r.name)}</td><td>${hours(r.billable)}</td><td>${hours(r.nonBillable)}</td><td><strong>${hours(r.billable + r.nonBillable)}</strong></td><td>${r.count}</td></tr>`).join('')}</tbody></table>`
          : `<p class="muted">${esc(L('لا بيانات في هذه الفترة', 'No data in this period'))}</p>`}
        </div>
      </div>

      <div class="card"><h3>${esc(L('القيود', 'Entries'))} (${periodEntries.length})</h3>
        ${periodEntries.length ? `<table class="table"><thead><tr>
          <th>${esc(L('المشروع / المهمة', 'Project / task'))}</th><th>${esc(L('البدء', 'Started'))}</th>
          <th>${esc(L('الانتهاء', 'Ended'))}</th><th>${esc(L('المدة', 'Duration'))}</th>
          <th>${esc(L('ملاحظة', 'Note'))}</th><th>${esc(L('فوترة', 'Bill.'))}</th><th></th></tr></thead>
          <tbody>${periodEntries.map(t => `<tr>
            <td>${esc(projById().get(t.projectId)?.title || L('بدون مشروع', 'No project'))}
              ${t.taskId ? `<div class="muted">${esc(taskById().get(t.taskId)?.title || '')}</div>` : ''}</td>
            <td>${esc(fmtDateTime(t.startedAt))}</td>
            <td>${t.endedAt ? esc(fmtDateTime(t.endedAt)) : `<span class="badge" style="background:#00b894;color:#fff">${esc(L('جارٍ', 'Running'))}</span>`}</td>
            <td>${t.endedAt ? fmtDur(entryMs(t)) : `<span data-live-timer data-started="${t.startedAt}">${fmtDur(Date.now() - t.startedAt)}</span>`}</td>
            <td>${esc(t.note || '')}</td>
            <td>${t.billable ? '✓' : '—'}</td>
            <td><div class="row" style="gap:.3rem">
              ${t.endedAt ? '' : `<button class="btn btn-danger" data-stop="${esc(t.id)}">${esc(L('إيقاف', 'Stop'))}</button>`}
              <button class="btn" data-edit="${esc(t.id)}">${esc(L('تعديل', 'Edit'))}</button>
              <button class="btn btn-danger" data-del="${esc(t.id)}">${esc(L('حذف', 'Delete'))}</button>
            </div></td></tr>`).join('')}</tbody></table>`
        : `<p class="muted">${esc(L('لا قيود في هذه الفترة — ابدأ مؤقّتًا أو أضف قيدًا يدويًا', 'No entries in this period — start a timer or add one manually'))}</p>`}
      </div>`;
    bind(byProject);
  }

  function entryForm(existing) {
    const t = existing || { startedAt: Date.now() - 36e5, endedAt: Date.now(), billable: true };
    const el = openModal(`
      <h2>${esc(existing ? L('تعديل قيد وقت', 'Edit time entry') : L('قيد وقت يدوي', 'Manual time entry'))}</h2>
      <form id="entry-form">
        <label class="label">${esc(L('المشروع', 'Project'))}
          <select class="select" name="projectId">
            <option value="">${esc(L('— بدون مشروع —', '— No project —'))}</option>
            ${projects.map(p => `<option value="${esc(p.id)}" ${t.projectId === p.id ? 'selected' : ''}>${esc(p.title)}</option>`).join('')}
          </select></label>
        <label class="label">${esc(L('المهمة (اختياري)', 'Task (optional)'))}
          <select class="select" name="taskId" id="task-select">
            <option value="">${esc(L('— بدون مهمة —', '— No task —'))}</option>
          </select></label>
        <div class="row" style="gap:.5rem;flex-wrap:wrap">
          <label class="label" style="flex:1">${esc(L('البدء *', 'Started *'))}
            <input class="input" name="startedAt" type="datetime-local" required value="${esc(toLocalInput(t.startedAt))}"></label>
          <label class="label" style="flex:1">${esc(L('الانتهاء', 'Ended'))}
            <input class="input" name="endedAt" type="datetime-local" value="${t.endedAt ? esc(toLocalInput(t.endedAt)) : ''}"></label>
        </div>
        <p class="muted">${esc(L('اترك الانتهاء فارغًا ليبقى المؤقّت جاريًا.', 'Leave “Ended” empty to keep the timer running.'))}</p>
        <label class="label">${esc(L('ملاحظة', 'Note'))}<input class="input" name="note" value="${esc(t.note || '')}"></label>
        <label class="label row" style="gap:.3rem"><input type="checkbox" name="billable" ${t.billable ? 'checked' : ''}> ${esc(L('قابل للفوترة', 'Billable'))}</label>
        <div class="row" style="gap:.5rem;justify-content:flex-end">
          <button type="button" class="btn btn-ghost" data-cancel>${esc(L('إلغاء', 'Cancel'))}</button>
          <button type="submit" class="btn btn-primary">${esc(L('حفظ', 'Save'))}</button>
        </div>
      </form>`);
    const projSelect = el.querySelector('[name="projectId"]');
    const taskSelect = el.querySelector('#task-select');
    const fillTasks = () => {
      const mine = tasks.filter(x => x.projectId === projSelect.value);
      taskSelect.innerHTML = `<option value="">${esc(L('— بدون مهمة —', '— No task —'))}</option>` +
        mine.map(x => `<option value="${esc(x.id)}" ${t.taskId === x.id ? 'selected' : ''}>${esc(x.title)}</option>`).join('');
    };
    fillTasks();
    projSelect.addEventListener('change', fillTasks);
    el.querySelector('[data-cancel]').addEventListener('click', closeModal);
    el.querySelector('#entry-form').addEventListener('submit', async e => {
      e.preventDefault();
      const v = formValues(e.target);
      const startedAt = v.startedAt ? new Date(v.startedAt).getTime() : NaN;
      const endedAt = v.endedAt ? new Date(v.endedAt).getTime() : null;
      if (!Number.isFinite(startedAt)) { toast(L('وقت البدء مطلوب', 'Start time is required')); return; }
      if (endedAt !== null && (!Number.isFinite(endedAt) || endedAt <= startedAt)) {
        toast(L('وقت الانتهاء يجب أن يكون بعد البدء', 'End time must be after start time')); return;
      }
      await db.put('timeEntries', {
        id: existing?.id || uid(),
        projectId: v.projectId || null,
        taskId: v.taskId || null,
        startedAt, endedAt,
        note: v.note || '',
        billable: v.billable === true || v.billable === 'on' || v.billable === 'true',
      });
      closeModal();
      toast(L('حُفظ القيد', 'Entry saved'));
      await refresh();
    });
  }

  async function stopEntry(id) {
    const t = entries.find(x => x.id === id);
    if (t && !t.endedAt) {
      t.endedAt = Date.now();
      await db.put('timeEntries', t);
      toast(L('أُوقف المؤقّت', 'Timer stopped'));
    }
    await refresh();
  }

  function bind(byProject) {
    container.querySelector('#manual-add').addEventListener('click', () => entryForm(null));
    container.querySelector('#go-projects')?.addEventListener('click', () => navigate('#/projects'));
    container.querySelectorAll('[data-period]').forEach(b => b.addEventListener('click', () => { period = b.dataset.period; draw(); }));
    container.querySelector('#from')?.addEventListener('change', e => { customFrom = e.target.value; draw(); });
    container.querySelector('#to')?.addEventListener('change', e => { customTo = e.target.value; draw(); });
    container.querySelectorAll('[data-go-project]').forEach(b => b.addEventListener('click', () => navigate(`#/project/${b.dataset.goProject}`)));
    container.querySelectorAll('[data-start]').forEach(b => b.addEventListener('click', async () => {
      await db.put('timeEntries', {
        id: uid(), projectId: b.dataset.start, taskId: null,
        startedAt: Date.now(), endedAt: null, note: '', billable: true,
      });
      toast(L('بدأ المؤقّت ▶', 'Timer started ▶'));
      await refresh();
    }));
    container.querySelectorAll('[data-stop]').forEach(b => b.addEventListener('click', () => stopEntry(b.dataset.stop)));
    container.querySelectorAll('[data-stop-project]').forEach(b => b.addEventListener('click', async () => {
      const run = entries.find(t => t.projectId === b.dataset.stopProject && !t.endedAt);
      if (run) await stopEntry(run.id);
    }));
    container.querySelectorAll('[data-edit]').forEach(b => b.addEventListener('click', () =>
      entryForm(entries.find(t => t.id === b.dataset.edit))));
    container.querySelectorAll('[data-del]').forEach(b => b.addEventListener('click', async () => {
      if (await confirmDialog(L('حذف قيد الوقت هذا؟', 'Delete this time entry?'))) {
        await db.del('timeEntries', b.dataset.del);
        toast(L('حُذف القيد', 'Entry deleted'));
        await refresh();
      }
    }));
    const canvas = container.querySelector('#time-donut');
    if (canvas && byProject.length) {
      requestAnimationFrame(() => {
        if (canvas.isConnected) donutChart(canvas, {
          labels: byProject.map(r => r.name),
          values: byProject.map(r => Math.round((r.billable + r.nonBillable) / 36e5 * 100) / 100),
          height: 220,
        });
      });
    }
  }

  draw();
  const tick = setInterval(() => {
    if (!container.isConnected) { clearInterval(tick); return; }
    container.querySelectorAll('[data-live-timer]').forEach(el => {
      el.textContent = fmtDur(Date.now() - Number(el.dataset.started));
    });
  }, 1000);
  return () => clearInterval(tick);
}
