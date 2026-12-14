import { esc, uid, fmtDate, dateInputValue, parseDateInput, daysFromNow } from '../utils.js';
import { fmtMoney, calcDoc } from '../money.js';
import { L } from '../i18n.js';
import { db } from '../db.js';
import { toast, openModal, closeModal, confirmDialog, formValues } from '../ui.js';

const STAGES = ['lead', 'contacted', 'proposal', 'negotiation', 'won', 'lost'];
const stageLabel = s => ({
  lead: L('عميل محتمل', 'Lead'), contacted: L('تم التواصل', 'Contacted'),
  proposal: L('عرض مقدّم', 'Proposal'), negotiation: L('تفاوض', 'Negotiation'),
  won: L('مكسوب', 'Won'), lost: L('خاسر', 'Lost'),
}[s] || s);

function docTotalMinor(doc) {
  try {
    const r = calcDoc(doc.items || [], doc.discountType, doc.discountValue, doc.taxBps);
    if (typeof r === 'number') return r;
    return r?.total ?? r?.grandTotal ?? r?.totalMinor ?? 0;
  } catch { return 0; }
}

export async function render(container, ctx) {
  const { navigate, rerender } = ctx;
  let clients = await db.all('clients');
  let viewMode = container.dataset.clientsView || 'list';
  let query = '', stageFilter = 'all', showArchived = false;

  function filtered() {
    const q = query.trim().toLowerCase();
    return clients.filter(c =>
      (showArchived || !c.archived) &&
      (stageFilter === 'all' || c.stage === stageFilter) &&
      (!q || [c.name, c.company, c.email, c.phone, c.country, ...(c.tags || [])]
        .join(' ').toLowerCase().includes(q)));
  }

  function followBadge(c) {
    if (!c.nextFollowUpAt) return '';
    const overdue = c.nextFollowUpAt < Date.now();
    return `<span class="badge" style="${overdue ? 'background:#e17055;color:#fff' : ''}">⏰ ${esc(fmtDate(c.nextFollowUpAt))}</span>`;
  }

  function cardHtml(c, inPipeline) {
    const idx = STAGES.indexOf(c.stage);
    return `<div class="card ${inPipeline ? 'kanban-card' : ''}" ${inPipeline ? `draggable="true" data-drag="${esc(c.id)}"` : ''} style="margin-bottom:.5rem;${c.archived ? 'opacity:.55' : ''}">
      <div class="row" style="justify-content:space-between;gap:.5rem;flex-wrap:wrap">
        <button class="btn btn-ghost" data-open="${esc(c.id)}" style="font-weight:700">${esc(c.name)}</button>
        <span class="badge">${esc(stageLabel(c.stage))}</span>
      </div>
      ${c.company ? `<div class="muted">${esc(c.company)}</div>` : ''}
      <div class="muted" style="font-size:.9em">
        ${c.email ? `✉ ${esc(c.email)} ` : ''}${c.phone ? `☎ ${esc(c.phone)} ` : ''}${c.country ? `🌍 ${esc(c.country)}` : ''}
      </div>
      ${(c.tags || []).length ? `<div>${c.tags.map(t => `<span class="badge">${esc(t)}</span>`).join(' ')}</div>` : ''}
      ${c.nextFollowUpAt ? `<div class="row" style="gap:.4rem;flex-wrap:wrap;margin-top:.3rem">${followBadge(c)}
        <button class="btn" data-follow-done="${esc(c.id)}">${esc(L('إتمام المتابعة', 'Done'))}</button>
        <button class="btn btn-ghost" data-follow-snooze="${esc(c.id)}">${esc(L('تأجيل أسبوع', 'Snooze 1w'))}</button></div>` : ''}
      <div class="row" style="gap:.4rem;flex-wrap:wrap;margin-top:.4rem">
        ${inPipeline ? `
          <button class="btn btn-ghost" data-move="${esc(c.id)}:-1" ${idx <= 0 ? 'disabled' : ''} title="${esc(L('المرحلة السابقة', 'Previous stage'))}">◀</button>
          <button class="btn btn-ghost" data-move="${esc(c.id)}:1" ${idx >= STAGES.length - 1 ? 'disabled' : ''} title="${esc(L('المرحلة التالية', 'Next stage'))}">▶</button>` : ''}
        <button class="btn" data-edit="${esc(c.id)}">${esc(L('تعديل', 'Edit'))}</button>
        <button class="btn btn-ghost" data-archive="${esc(c.id)}">${esc(c.archived ? L('إلغاء الأرشفة', 'Unarchive') : L('أرشفة', 'Archive'))}</button>
        <button class="btn btn-danger" data-del="${esc(c.id)}">${esc(L('حذف', 'Delete'))}</button>
      </div>
    </div>`;
  }

  function draw() {
    const list = filtered();
    container.innerHTML = `
      <div class="row" style="justify-content:space-between;flex-wrap:wrap;gap:.5rem">
        <h1>${esc(L('العملاء', 'Clients'))} <span class="muted">(${list.length})</span></h1>
        <div class="row" style="gap:.5rem;flex-wrap:wrap">
          <button class="btn ${viewMode === 'list' ? 'btn-primary' : ''}" data-view="list">${esc(L('قائمة', 'List'))}</button>
          <button class="btn ${viewMode === 'pipeline' ? 'btn-primary' : ''}" data-view="pipeline">${esc(L('مسار المبيعات', 'Pipeline'))}</button>
          <button class="btn btn-primary" id="add-client">${esc(L('+ عميل جديد', '+ New client'))}</button>
        </div>
      </div>
      <div class="row" style="gap:.5rem;flex-wrap:wrap;margin:.75rem 0">
        <input class="input" id="q" type="search" placeholder="${esc(L('بحث بالاسم، الشركة، البريد، الوسوم…', 'Search name, company, email, tags…'))}" value="${esc(query)}" style="flex:1;min-width:200px">
        <select class="select" id="stage-filter">
          <option value="all">${esc(L('كل المراحل', 'All stages'))}</option>
          ${STAGES.map(s => `<option value="${s}" ${stageFilter === s ? 'selected' : ''}>${esc(stageLabel(s))}</option>`).join('')}
        </select>
        <label class="label row" style="gap:.3rem"><input type="checkbox" id="show-arch" ${showArchived ? 'checked' : ''}> ${esc(L('إظهار المؤرشف', 'Show archived'))}</label>
      </div>
      <div id="clients-body"></div>`;

    const body = container.querySelector('#clients-body');
    if (!list.length) {
      body.innerHTML = `<div class="card"><p class="muted">${esc(L('لا عملاء مطابقين. أضف أول عميل!', 'No matching clients. Add your first one!'))}</p></div>`;
    } else if (viewMode === 'pipeline') {
      body.innerHTML = `<div class="pipeline kanban" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:1rem;align-items:start">
        ${STAGES.map(s => {
          const col = list.filter(c => c.stage === s);
          return `<div class="kanban-col" data-col="${s}" style="min-height:120px">
            <h3>${esc(stageLabel(s))} <span class="badge">${col.length}</span></h3>
            ${col.map(c => cardHtml(c, true)).join('') || `<p class="muted">${esc(L('فارغ', 'Empty'))}</p>`}
          </div>`;
        }).join('')}
      </div>`;
    } else {
      body.innerHTML = `<div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:1rem">${list.map(c => cardHtml(c, false)).join('')}</div>`;
    }
    bind();
    const q = container.querySelector('#q');
    if (document.activeElement?.id !== 'q' && query) { /* keep focus handling simple */ }
    q.addEventListener('input', () => {
      query = q.value;
      const pos = q.selectionStart;
      draw();
      const nq = container.querySelector('#q');
      nq.focus(); nq.setSelectionRange(pos, pos);
    });
    container.querySelector('#stage-filter').addEventListener('change', e => { stageFilter = e.target.value; draw(); });
    container.querySelector('#show-arch').addEventListener('change', e => { showArchived = e.target.checked; draw(); });
    container.querySelectorAll('[data-view]').forEach(b => b.addEventListener('click', () => {
      viewMode = b.dataset.view; container.dataset.clientsView = viewMode; draw();
    }));
    container.querySelector('#add-client').addEventListener('click', () => clientForm(null));
  }

  async function saveClient(c) {
    c.updatedAt = Date.now();
    await db.put('clients', c);
    clients = await db.all('clients');
    draw();
  }

  function clientForm(existing) {
    const c = existing || { stage: 'lead', tags: [] };
    const el = openModal(`
      <h2>${esc(existing ? L('تعديل عميل', 'Edit client') : L('عميل جديد', 'New client'))}</h2>
      <form id="client-form">
        <label class="label">${esc(L('الاسم *', 'Name *'))}<input class="input" name="name" required value="${esc(c.name || '')}"></label>
        <label class="label">${esc(L('الشركة', 'Company'))}<input class="input" name="company" value="${esc(c.company || '')}"></label>
        <label class="label">${esc(L('البريد', 'Email'))}<input class="input" name="email" type="email" value="${esc(c.email || '')}"></label>
        <label class="label">${esc(L('الهاتف', 'Phone'))}<input class="input" name="phone" value="${esc(c.phone || '')}"></label>
        <label class="label">${esc(L('الدولة', 'Country'))}<input class="input" name="country" value="${esc(c.country || '')}"></label>
        <label class="label">${esc(L('المرحلة', 'Stage'))}
          <select class="select" name="stage">${STAGES.map(s => `<option value="${s}" ${c.stage === s ? 'selected' : ''}>${esc(stageLabel(s))}</option>`).join('')}</select></label>
        <label class="label">${esc(L('وسوم (مفصولة بفواصل)', 'Tags (comma separated)'))}
          <input class="input" name="tags" value="${esc((c.tags || []).join(', '))}"></label>
        <label class="label">${esc(L('المتابعة القادمة', 'Next follow-up'))}
          <input class="input" name="nextFollowUpAt" type="date" value="${c.nextFollowUpAt ? esc(dateInputValue(c.nextFollowUpAt)) : ''}"></label>
        <label class="label">${esc(L('ملاحظات', 'Notes'))}<textarea class="textarea" name="notes" rows="3">${esc(c.notes || '')}</textarea></label>
        <div class="row" style="gap:.5rem;justify-content:flex-end">
          <button type="button" class="btn btn-ghost" data-cancel>${esc(L('إلغاء', 'Cancel'))}</button>
          <button type="submit" class="btn btn-primary">${esc(L('حفظ', 'Save'))}</button>
        </div>
      </form>`);
    el.querySelector('[data-cancel]').addEventListener('click', closeModal);
    el.querySelector('#client-form').addEventListener('submit', async e => {
      e.preventDefault();
      const v = formValues(e.target);
      if (!String(v.name || '').trim()) { toast(L('الاسم مطلوب', 'Name is required')); return; }
      const rec = {
        id: existing?.id || uid(),
        name: String(v.name).trim(), company: v.company || '', email: v.email || '',
        phone: v.phone || '', country: v.country || '', notes: v.notes || '',
        tags: String(v.tags || '').split(',').map(t => t.trim()).filter(Boolean),
        stage: STAGES.includes(v.stage) ? v.stage : 'lead',
        nextFollowUpAt: v.nextFollowUpAt ? parseDateInput(v.nextFollowUpAt) : null,
        archived: existing?.archived || false,
        createdAt: existing?.createdAt || Date.now(), updatedAt: Date.now(),
      };
      await db.put('clients', rec);
      closeModal();
      toast(L('حُفظ العميل', 'Client saved'));
      clients = await db.all('clients');
      draw();
    });
  }

  async function openProfile(id) {
    const c = clients.find(x => x.id === id);
    if (!c) return;
    const [projects, invoices, payments] = await Promise.all([db.all('projects'), db.all('invoices'), db.all('payments')]);
    const myProjects = projects.filter(p => p.clientId === id);
    const myInvoices = invoices.filter(i => i.clientId === id);
    const paidBy = new Map();
    payments.forEach(p => paidBy.set(p.invoiceId, (paidBy.get(p.invoiceId) || 0) + p.amountMinor));
    const el = openModal(`
      <h2>${esc(c.name)} <span class="badge">${esc(stageLabel(c.stage))}</span></h2>
      <p class="muted">${[c.company, c.email, c.phone, c.country].filter(Boolean).map(esc).join(' · ')}</p>
      ${(c.tags || []).length ? `<p>${c.tags.map(t => `<span class="badge">${esc(t)}</span>`).join(' ')}</p>` : ''}
      ${c.notes ? `<p>${esc(c.notes)}</p>` : ''}
      ${c.nextFollowUpAt ? `<p>⏰ ${esc(L('المتابعة القادمة', 'Next follow-up'))}: ${esc(fmtDate(c.nextFollowUpAt))}</p>` : ''}
      <h3>${esc(L('المشاريع', 'Projects'))} (${myProjects.length})</h3>
      ${myProjects.length ? myProjects.map(p => `<div class="row" style="justify-content:space-between">
        <button class="btn btn-ghost" data-go-project="${esc(p.id)}">${esc(p.title)}</button>
        <span class="badge">${esc(p.status)}</span>
        <span>${p.budgetMinor ? esc(fmtMoney(p.budgetMinor, p.currency)) : ''}</span></div>`).join('')
        : `<p class="muted">${esc(L('لا مشاريع بعد', 'No projects yet'))}</p>`}
      <h3>${esc(L('الفواتير', 'Invoices'))} (${myInvoices.length})</h3>
      ${myInvoices.length ? `<table class="table"><thead><tr><th>${esc(L('رقم', 'No.'))}</th><th>${esc(L('الحالة', 'Status'))}</th><th>${esc(L('الإجمالي', 'Total'))}</th><th>${esc(L('المدفوع', 'Paid'))}</th><th>${esc(L('الاستحقاق', 'Due'))}</th></tr></thead>
        <tbody>${myInvoices.map(inv => `<tr><td>${esc(inv.number || inv.id)}</td><td>${esc(inv.status)}</td>
          <td>${esc(fmtMoney(docTotalMinor(inv), inv.currency))}</td>
          <td>${esc(fmtMoney(paidBy.get(inv.id) || 0, inv.currency))}</td>
          <td>${inv.dueAt ? esc(fmtDate(inv.dueAt)) : '—'}</td></tr>`).join('')}</tbody></table>`
        : `<p class="muted">${esc(L('لا فواتير بعد', 'No invoices yet'))}</p>`}
      <div class="row" style="gap:.5rem;justify-content:flex-end;margin-top:1rem">
        <button class="btn" data-profile-edit>${esc(L('تعديل', 'Edit'))}</button>
        <button class="btn btn-ghost" data-close>${esc(L('إغلاق', 'Close'))}</button>
      </div>`);
    el.querySelector('[data-close]').addEventListener('click', closeModal);
    el.querySelector('[data-profile-edit]').addEventListener('click', () => { closeModal(); clientForm(c); });
    el.querySelectorAll('[data-go-project]').forEach(b => b.addEventListener('click', () => {
      closeModal(); navigate(`#/project/${b.dataset.goProject}`);
    }));
  }

  function bind() {
    container.querySelectorAll('[data-open]').forEach(b => b.addEventListener('click', () => openProfile(b.dataset.open)));
    container.querySelectorAll('[data-edit]').forEach(b => b.addEventListener('click', () =>
      clientForm(clients.find(c => c.id === b.dataset.edit))));
    container.querySelectorAll('[data-archive]').forEach(b => b.addEventListener('click', async () => {
      const c = clients.find(x => x.id === b.dataset.archive);
      if (c) { c.archived = !c.archived; await saveClient(c); toast(c.archived ? L('أُرشف العميل', 'Client archived') : L('أُلغيت الأرشفة', 'Client unarchived')); }
    }));
    container.querySelectorAll('[data-del]').forEach(b => b.addEventListener('click', async () => {
      const c = clients.find(x => x.id === b.dataset.del);
      if (!c) return;
      const [projects, invoices] = await Promise.all([db.all('projects'), db.all('invoices')]);
      const linked = projects.filter(p => p.clientId === c.id).length + invoices.filter(i => i.clientId === c.id).length;
      const msg = linked
        ? L(`حذف «${c.name}»؟ لديه ${linked} مشروع/فاتورة مرتبطة ستبقى بدون عميل.`, `Delete “${c.name}”? ${linked} linked project(s)/invoice(s) will be left without a client.`)
        : L(`حذف «${c.name}» نهائيًا؟`, `Permanently delete “${c.name}”?`);
      if (await confirmDialog(msg)) {
        await db.del('clients', c.id);
        toast(L('حُذف العميل', 'Client deleted'));
        clients = await db.all('clients'); draw();
      }
    }));
    container.querySelectorAll('[data-follow-done]').forEach(b => b.addEventListener('click', async () => {
      const c = clients.find(x => x.id === b.dataset.followDone);
      if (c) { c.nextFollowUpAt = null; await saveClient(c); toast(L('أُنجزت المتابعة', 'Follow-up done')); }
    }));
    container.querySelectorAll('[data-follow-snooze]').forEach(b => b.addEventListener('click', async () => {
      const c = clients.find(x => x.id === b.dataset.followSnooze);
      if (c) { c.nextFollowUpAt = daysFromNow(7); await saveClient(c); toast(L('أُجّلت المتابعة أسبوعًا', 'Follow-up snoozed 1 week')); }
    }));
    container.querySelectorAll('[data-move]').forEach(b => b.addEventListener('click', async () => {
      const [id, delta] = b.dataset.move.split(':');
      const c = clients.find(x => x.id === id);
      if (!c) return;
      const next = STAGES[Math.min(STAGES.length - 1, Math.max(0, STAGES.indexOf(c.stage) + Number(delta)))];
      if (next !== c.stage) { c.stage = next; await saveClient(c); toast(`${c.name} → ${stageLabel(next)}`); }
    }));
    // HTML5 drag & drop between pipeline columns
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
        const id = e.dataTransfer.getData('text/plain');
        const c = clients.find(x => x.id === id);
        if (c && c.stage !== col.dataset.col) {
          c.stage = col.dataset.col;
          await saveClient(c);
          toast(`${c.name} → ${stageLabel(c.stage)}`);
        }
      });
    });
  }

  draw();
}
