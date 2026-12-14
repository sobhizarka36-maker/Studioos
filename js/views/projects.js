import { esc, uid, fmtDate, dateInputValue, parseDateInput } from '../utils.js';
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
const prioColor = p => ({ low: '#00b894', medium: '#f39c12', high: '#e17055' }[p] || '#888');
const CURRENCIES = ['USD', 'EUR', 'SYP', 'GBP', 'AED', 'SAR', 'TRY'];

function moneyToMinor(v) {
  if (v === '' || v == null) return 0;
  try {
    const r = parseMoney(String(v));
    if (typeof r === 'number' && Number.isFinite(r)) return Math.round(r);
  } catch { /* fall through */ }
  const n = parseFloat(String(v).replace(/,/g, ''));
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
}

export async function render(container, ctx) {
  const { navigate, settings } = ctx;
  let [projects, clients, tasks] = await Promise.all([db.all('projects'), db.all('clients'), db.all('tasks')]);
  const clientById = () => new Map(clients.map(c => [c.id, c]));
  let query = '';

  function progress(p) {
    const mine = tasks.filter(t => t.projectId === p.id);
    if (!mine.length) return { pct: p.status === 'done' ? 100 : 0, done: 0, total: 0 };
    const done = mine.filter(t => t.done).length;
    return { pct: Math.round(done / mine.length * 100), done, total: mine.length };
  }

  function cardHtml(p) {
    const idx = STATUSES.indexOf(p.status);
    const pr = progress(p);
    const overdue = p.deadline && p.deadline < Date.now() && p.status !== 'done';
    return `<div class="card kanban-card" draggable="true" data-drag="${esc(p.id)}" style="margin-bottom:.6rem;border-inline-start:4px solid ${esc(p.color || '#6c5ce7')}">
      <button class="btn btn-ghost" data-open="${esc(p.id)}" style="font-weight:700;text-align:start">${esc(p.title)}</button>
      <div class="muted" style="font-size:.9em">${esc(clientById().get(p.clientId)?.name || L('بدون عميل', 'No client'))}</div>
      <div class="row" style="gap:.4rem;flex-wrap:wrap;margin:.3rem 0">
        <span class="badge" style="background:${prioColor(p.priority)};color:#fff">${esc(prioLabel(p.priority))}</span>
        ${p.budgetMinor ? `<span class="badge">${esc(fmtMoney(p.budgetMinor, p.currency))}</span>` : ''}
        ${p.deadline ? `<span class="badge" style="${overdue ? 'background:#e17055;color:#fff' : ''}">📅 ${esc(fmtDate(p.deadline))}</span>` : ''}
      </div>
      <div class="progress" style="height:8px;background:var(--border,#ddd);border-radius:4px;overflow:hidden">
        <div style="height:100%;width:${pr.pct}%;background:var(--accent,#6c5ce7)"></div>
      </div>
      <div class="muted" style="font-size:.85em">${pr.pct}% · ${pr.done}/${pr.total} ${esc(L('مهمة', 'tasks'))}</div>
      <div class="row" style="gap:.4rem;flex-wrap:wrap;margin-top:.4rem">
        <button class="btn btn-ghost" data-move="${esc(p.id)}:-1" ${idx <= 0 ? 'disabled' : ''} title="${esc(L('الحالة السابقة', 'Previous status'))}">◀</button>
        <button class="btn btn-ghost" data-move="${esc(p.id)}:1" ${idx >= STATUSES.length - 1 ? 'disabled' : ''} title="${esc(L('الحالة التالية', 'Next status'))}">▶</button>
        <button class="btn" data-edit="${esc(p.id)}">${esc(L('تعديل', 'Edit'))}</button>
        <button class="btn btn-danger" data-del="${esc(p.id)}">${esc(L('حذف', 'Delete'))}</button>
      </div>
    </div>`;
  }

  function draw() {
    const q = query.trim().toLowerCase();
    const list = projects.filter(p => !q ||
      p.title.toLowerCase().includes(q) ||
      (clientById().get(p.clientId)?.name || '').toLowerCase().includes(q));
    container.innerHTML = `
      <div class="row" style="justify-content:space-between;flex-wrap:wrap;gap:.5rem">
        <h1>${esc(L('المشاريع', 'Projects'))} <span class="muted">(${list.length})</span></h1>
        <button class="btn btn-primary" id="add-project">${esc(L('+ مشروع جديد', '+ New project'))}</button>
      </div>
      <input class="input" id="q" type="search" placeholder="${esc(L('بحث بالمشروع أو العميل…', 'Search project or client…'))}" value="${esc(query)}" style="margin:.75rem 0;max-width:420px">
      ${clients.length ? '' : `<div class="card"><p class="muted">${esc(L('لا عملاء بعد — يمكنك إنشاء مشروع بدون عميل أو', 'No clients yet — create a project without one, or'))}
        <button class="btn" id="go-clients">${esc(L('أضف عميلًا أولًا', 'add a client first'))}</button></p></div>`}
      <div class="kanban" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(250px,1fr));gap:1rem;align-items:start">
        ${STATUSES.map(s => {
          const col = list.filter(p => p.status === s);
          return `<div class="kanban-col" data-col="${s}" style="min-height:140px">
            <h3>${esc(statusLabel(s))} <span class="badge">${col.length}</span></h3>
            ${col.map(cardHtml).join('') || `<p class="muted">${esc(L('فارغ — اسحب مشروعًا هنا', 'Empty — drag a project here'))}</p>`}
          </div>`;
        }).join('')}
      </div>`;
    bind();
    const qEl = container.querySelector('#q');
    qEl.addEventListener('input', () => {
      query = qEl.value; const pos = qEl.selectionStart; draw();
      const n = container.querySelector('#q'); n.focus(); n.setSelectionRange(pos, pos);
    });
    container.querySelector('#add-project').addEventListener('click', () => projectForm(null));
    container.querySelector('#go-clients')?.addEventListener('click', () => navigate('#/clients'));
  }

  async function refresh() {
    [projects, clients, tasks] = await Promise.all([db.all('projects'), db.all('clients'), db.all('tasks')]);
    draw();
  }
  async function saveProject(p) { await db.put('projects', p); await refresh(); }

  function projectForm(existing) {
    const p = existing || { status: 'todo', priority: 'medium', currency: settings?.baseCurrency || 'USD', color: '#6c5ce7' };
    const currencies = [...new Set([p.currency, settings?.baseCurrency, ...CURRENCIES].filter(Boolean))];
    const el = openModal(`
      <h2>${esc(existing ? L('تعديل مشروع', 'Edit project') : L('مشروع جديد', 'New project'))}</h2>
      <form id="project-form">
        <label class="label">${esc(L('العنوان *', 'Title *'))}<input class="input" name="title" required value="${esc(p.title || '')}"></label>
        <label class="label">${esc(L('العميل', 'Client'))}
          <select class="select" name="clientId">
            <option value="">${esc(L('— بدون عميل —', '— No client —'))}</option>
            ${clients.map(c => `<option value="${esc(c.id)}" ${p.clientId === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}
          </select></label>
        <label class="label">${esc(L('الوصف', 'Description'))}<textarea class="textarea" name="description" rows="3">${esc(p.description || '')}</textarea></label>
        <div class="row" style="gap:.5rem;flex-wrap:wrap">
          <label class="label" style="flex:1">${esc(L('الحالة', 'Status'))}
            <select class="select" name="status">${STATUSES.map(s => `<option value="${s}" ${p.status === s ? 'selected' : ''}>${esc(statusLabel(s))}</option>`).join('')}</select></label>
          <label class="label" style="flex:1">${esc(L('الأولوية', 'Priority'))}
            <select class="select" name="priority">${['low', 'medium', 'high'].map(x => `<option value="${x}" ${p.priority === x ? 'selected' : ''}>${esc(prioLabel(x))}</option>`).join('')}</select></label>
        </div>
        <div class="row" style="gap:.5rem;flex-wrap:wrap">
          <label class="label" style="flex:1">${esc(L('الميزانية', 'Budget'))}
            <input class="input" name="budget" type="number" step="0.01" min="0" value="${p.budgetMinor ? (p.budgetMinor / 100) : ''}"></label>
          <label class="label" style="flex:1">${esc(L('العملة', 'Currency'))}
            <select class="select" name="currency">${currencies.map(c => `<option value="${esc(c)}" ${p.currency === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></label>
          <label class="label" style="flex:1">${esc(L('الموعد النهائي', 'Deadline'))}
            <input class="input" name="deadline" type="date" value="${p.deadline ? esc(dateInputValue(p.deadline)) : ''}"></label>
          <label class="label">${esc(L('اللون', 'Color'))}
            <input class="input" name="color" type="color" value="${esc(p.color || '#6c5ce7')}"></label>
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
      const rec = {
        id: existing?.id || uid(),
        clientId: v.clientId || null,
        title: String(v.title).trim(),
        description: v.description || '',
        status: STATUSES.includes(v.status) ? v.status : 'todo',
        priority: ['low', 'medium', 'high'].includes(v.priority) ? v.priority : 'medium',
        deadline: v.deadline ? parseDateInput(v.deadline) : null,
        budgetMinor: moneyToMinor(v.budget),
        currency: v.currency || settings?.baseCurrency || 'USD',
        color: v.color || '#6c5ce7',
        createdAt: existing?.createdAt || Date.now(), updatedAt: Date.now(),
      };
      await db.put('projects', rec);
      closeModal();
      toast(L('حُفظ المشروع', 'Project saved'));
      await refresh();
    });
  }

  function bind() {
    container.querySelectorAll('[data-open]').forEach(b => b.addEventListener('click', () => navigate(`#/project/${b.dataset.open}`)));
    container.querySelectorAll('[data-edit]').forEach(b => b.addEventListener('click', () =>
      projectForm(projects.find(p => p.id === b.dataset.edit))));
    container.querySelectorAll('[data-del]').forEach(b => b.addEventListener('click', async () => {
      const p = projects.find(x => x.id === b.dataset.del);
      if (!p) return;
      if (!(await confirmDialog(L(
        `حذف مشروع «${p.title}» مع مهامه ومرفقاته وقيود وقته؟ لا يمكن التراجع.`,
        `Delete project “${p.title}” with its tasks, attachments and time entries? This cannot be undone.`)))) return;
      const [allTasks, atts, times] = await Promise.all([db.all('tasks'), db.all('attachments'), db.all('timeEntries')]);
      await Promise.all([
        ...allTasks.filter(t => t.projectId === p.id).map(t => db.del('tasks', t.id)),
        ...atts.filter(a => a.projectId === p.id).map(a => db.del('attachments', a.id)),
        ...times.filter(t => t.projectId === p.id).map(t => db.del('timeEntries', t.id)),
      ]);
      await db.del('projects', p.id);
      toast(L('حُذف المشروع', 'Project deleted'));
      await refresh();
    }));
    container.querySelectorAll('[data-move]').forEach(b => b.addEventListener('click', async () => {
      const [id, delta] = b.dataset.move.split(':');
      const p = projects.find(x => x.id === id);
      if (!p) return;
      const next = STATUSES[Math.min(STATUSES.length - 1, Math.max(0, STATUSES.indexOf(p.status) + Number(delta)))];
      if (next !== p.status) { p.status = next; p.updatedAt = Date.now(); await saveProject(p); toast(`${p.title} → ${statusLabel(next)}`); }
    }));
    container.querySelectorAll('[data-drag]').forEach(card => {
      card.addEventListener('dragstart', e => {
        e.dataTransfer.setData('text/plain', card.dataset.drag);
        e.dataTransfer.effectAllowed = 'move';
      });
    });
    container.querySelectorAll('[data-col]').forEach(col => {
      col.addEventListener('dragover', e => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; col.style.outline = '2px dashed var(--accent,#6c5ce7)'; });
      col.addEventListener('dragleave', () => { col.style.outline = ''; });
      col.addEventListener('drop', async e => {
        e.preventDefault(); col.style.outline = '';
        const p = projects.find(x => x.id === e.dataTransfer.getData('text/plain'));
        if (p && p.status !== col.dataset.col) {
          p.status = col.dataset.col; p.updatedAt = Date.now();
          await saveProject(p);
          toast(`${p.title} → ${statusLabel(p.status)}`);
        }
      });
    });
  }

  draw();
}
