// StudioOS — contract templates & contracts.
import { esc, uid, fmtDate } from '../utils.js';
import { fmtMoney, parseMoney } from '../money.js';
import { L } from '../i18n.js';
import { db } from '../db.js';
import { toast, openModal, closeModal, confirmDialog } from '../ui.js';

const VARIABLES = ['clientName', 'studioName', 'projectTitle', 'date', 'amount'];
const STATUSES = ['draft', 'sent', 'signed'];

function statusLabel(s) {
  const map = { draft: L('مسودة', 'Draft'), sent: L('مُرسل', 'Sent'), signed: L('موقّع', 'Signed') };
  return map[s] || s;
}
const confirmModal = msg => confirmDialog(msg);

export async function render(container, ctx) {
  const settings = ctx.settings || await db.get('settings', 'app') ||
    { id: 'app', baseCurrency: 'USD', studioName: 'StudioOS' };
  let templates = [], contracts = [], clients = [], projects = [];
  let search = '';

  async function load() {
    [templates, contracts, clients, projects] = await Promise.all([
      db.all('templates'), db.all('contracts'), db.all('clients'), db.all('projects'),
    ]);
  }
  await load();
  const clientName = id => clients.find(c => c.id === id)?.name || '—';
  const projectTitle = id => projects.find(p => p.id === id)?.title || '';
  const templateName = id => templates.find(t => t.id === id)?.name || '';

  function fillVariables(body, { clientId, projectId, amountMinor }) {
    const client = clients.find(c => c.id === clientId);
    const values = {
      clientName: client?.name || '',
      clientCompany: client?.company ? ` — ${client.company}` : '',
      clientEmail: client?.email || '',
      studioName: settings.studioName || 'StudioOS',
      projectTitle: projectTitle(projectId),
      date: fmtDate(Date.now()),
      amount: fmtMoney(amountMinor || 0, settings.baseCurrency || 'USD'),
    };
    let out = String(body || '');
    for (const [v, val] of Object.entries(values)) out = out.split(`{{${v}}}`).join(val);
    return out;
  }

  container.innerHTML = `
    <div class="row" style="justify-content:space-between;align-items:center;flex-wrap:wrap;gap:.5rem">
      <h1>${L('العقود', 'Contracts')}</h1>
      <div class="row" style="gap:.5rem">
        <button type="button" class="btn" data-new-template>+ ${L('قالب جديد', 'New template')}</button>
        <button type="button" class="btn btn-primary" data-new-contract>+ ${L('عقد جديد', 'New contract')}</button>
      </div>
    </div>
    <input class="input" data-search type="search" placeholder="${L('بحث في العقود والقوالب…', 'Search contracts and templates…')}"
      style="width:100%;margin:.75rem 0">
    <h2>${L('القوالب', 'Templates')}</h2>
    <div data-templates></div>
    <h2 style="margin-top:1.5rem">${L('العقود', 'Contracts')}</h2>
    <div data-contracts></div>`;

  function draw() {
    const q = search.trim().toLowerCase();
    const tList = templates.filter(t => !q ||
      [t.name, t.body].some(v => String(v || '').toLowerCase().includes(q)));
    const tEl = container.querySelector('[data-templates]');
    tEl.innerHTML = tList.length ? `<div class="grid">${tList.map(t => `
      <div class="card">
        <strong>${esc(t.name)}</strong>
        <p class="muted" style="white-space:pre-wrap;max-height:120px;overflow:hidden">${esc(String(t.body || '').slice(0, 280))}</p>
        <div class="row" style="gap:.35rem;flex-wrap:wrap">
          <button type="button" class="btn" data-t-act="use" data-id="${esc(t.id)}">${L('إنشاء عقد منه', 'Create contract')}</button>
          <button type="button" class="btn btn-ghost" data-t-act="edit" data-id="${esc(t.id)}">${L('تعديل', 'Edit')}</button>
          <button type="button" class="btn btn-danger" data-t-act="delete" data-id="${esc(t.id)}">${L('حذف', 'Delete')}</button>
        </div>
      </div>`).join('')}</div>`
      : `<p class="muted">${L('لا قوالب بعد. أنشئ قالبًا بمتغيرات مثل', 'No templates yet. Create one with variables like')} <code dir="ltr">{{clientName}}</code>.</p>`;
    tEl.querySelectorAll('[data-t-act]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const t = templates.find(x => x.id === btn.dataset.id);
        if (!t) return;
        if (btn.dataset.tAct === 'edit') openTemplateEditor(t);
        else if (btn.dataset.tAct === 'use') openContractEditor(null, t.id);
        else if (await confirmModal(L('حذف هذا القالب؟ العقود المنشأة منه لن تتأثر.', 'Delete this template? Existing contracts will not be affected.'))) {
          await db.del('templates', t.id);
          await load();
          draw();
          toast(L('تم الحذف', 'Deleted'));
        }
      });
    });

    const cList = contracts
      .filter(c => !q || [c.title, c.body, clientName(c.clientId), projectTitle(c.projectId)]
        .some(v => String(v || '').toLowerCase().includes(q)))
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    const cEl = container.querySelector('[data-contracts]');
    cEl.innerHTML = `<div class="card" style="overflow-x:auto">${cList.length
      ? `<table class="table"><thead><tr><th>${L('العنوان', 'Title')}</th><th>${L('العميل', 'Client')}</th>
         <th>${L('القالب', 'Template')}</th><th>${L('التاريخ', 'Date')}</th><th>${L('الحالة', 'Status')}</th><th>${L('إجراءات', 'Actions')}</th></tr></thead>
         <tbody>${cList.map(c => `<tr>
           <td><strong>${esc(c.title)}</strong>${c.projectId ? `<div class="muted">${esc(projectTitle(c.projectId))}</div>` : ''}</td>
           <td>${esc(clientName(c.clientId))}</td>
           <td>${esc(templateName(c.templateId) || '—')}</td>
           <td>${c.createdAt ? esc(fmtDate(c.createdAt)) : '—'}</td>
           <td><select class="select" data-c-status="${esc(c.id)}" aria-label="${L('حالة العقد', 'Contract status')}">
             ${STATUSES.map(s => `<option value="${s}" ${s === c.status ? 'selected' : ''}>${esc(statusLabel(s))}</option>`).join('')}
           </select></td>
           <td><div class="row" style="gap:.35rem;flex-wrap:wrap">
             <button type="button" class="btn btn-ghost" data-c-act="edit" data-id="${esc(c.id)}">${L('تعديل', 'Edit')}</button>
             <button type="button" class="btn btn-ghost" data-c-act="print" data-id="${esc(c.id)}">${L('طباعة / PDF', 'Print / PDF')}</button>
             <button type="button" class="btn btn-danger" data-c-act="delete" data-id="${esc(c.id)}">${L('حذف', 'Delete')}</button>
           </div></td></tr>`).join('')}</tbody></table>`
      : `<p class="muted">${L('لا عقود بعد.', 'No contracts yet.')}</p>`}</div>`;
    cEl.querySelectorAll('[data-c-status]').forEach(sel => {
      sel.addEventListener('change', async () => {
        const c = contracts.find(x => x.id === sel.dataset.cStatus);
        if (!c) return;
        c.status = sel.value;
        c.updatedAt = Date.now();
        await db.put('contracts', c);
        toast(L('تم تحديث الحالة', 'Status updated'));
      });
    });
    cEl.querySelectorAll('[data-c-act]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const c = contracts.find(x => x.id === btn.dataset.id);
        if (!c) return;
        if (btn.dataset.cAct === 'edit') openContractEditor(c);
        else if (btn.dataset.cAct === 'print') openPrint(c);
        else if (await confirmModal(L('حذف هذا العقد نهائيًا؟', 'Permanently delete this contract?'))) {
          await db.del('contracts', c.id);
          await load();
          draw();
          toast(L('تم الحذف', 'Deleted'));
        }
      });
    });
  }

  function variableButtons() {
    return `<div class="row" style="gap:.35rem;flex-wrap:wrap;margin:.4rem 0">
      <span class="muted">${L('إدراج متغير:', 'Insert variable:')}</span>
      ${VARIABLES.map(v => `<button type="button" class="btn btn-ghost" data-var="${v}" dir="ltr">{{${v}}}</button>`).join('')}
    </div>`;
  }
  function bindVariableButtons(el, textarea) {
    el.querySelectorAll('[data-var]').forEach(btn => {
      btn.addEventListener('click', () => {
        const token = `{{${btn.dataset.var}}}`;
        const start = textarea.selectionStart ?? textarea.value.length;
        const end = textarea.selectionEnd ?? textarea.value.length;
        textarea.value = textarea.value.slice(0, start) + token + textarea.value.slice(end);
        textarea.focus();
        textarea.selectionStart = textarea.selectionEnd = start + token.length;
      });
    });
  }

  function openTemplateEditor(existing) {
    const t = existing || { id: uid(), name: '', body: '' };
    const el = openModal(`
    <form data-form class="card" style="max-width:760px">
      <h2>${existing ? L('تعديل قالب', 'Edit template') : L('قالب جديد', 'New template')}</h2>
      <label class="label">${L('اسم القالب', 'Template name')} *
        <input class="input" name="name" value="${esc(t.name || '')}" required></label>
      ${variableButtons()}
      <label class="label">${L('نص القالب', 'Template body')} *
        <textarea class="textarea" name="body" rows="14">${esc(t.body || '')}</textarea></label>
      <p data-error style="color:var(--danger,#c0392b)"></p>
      <div class="row" style="gap:.5rem;justify-content:flex-end">
        <button type="button" class="btn btn-ghost" data-cancel>${L('إلغاء', 'Cancel')}</button>
        <button type="submit" class="btn btn-primary">${L('حفظ', 'Save')}</button>
      </div>
    </form>`);
    const form = el.querySelector('[data-form]');
    bindVariableButtons(el, form.body);
    el.querySelector('[data-cancel]').addEventListener('click', closeModal);
    form.addEventListener('submit', async ev => {
      ev.preventDefault();
      const errorEl = el.querySelector('[data-error]');
      if (!form.name.value.trim()) { errorEl.textContent = L('اسم القالب مطلوب.', 'Template name is required.'); return; }
      if (!form.body.value.trim()) { errorEl.textContent = L('نص القالب مطلوب.', 'Template body is required.'); return; }
      await db.put('templates', {
        ...t, name: form.name.value.trim(), body: form.body.value, content: form.body.value,
        createdAt: t.createdAt || Date.now(), updatedAt: Date.now(),
      });
      await load();
      closeModal();
      draw();
      toast(L('تم الحفظ', 'Saved'));
    });
  }

  function openContractEditor(existing, presetTemplateId) {
    const c = existing || {
      id: uid(), clientId: clients[0]?.id || '', projectId: null,
      templateId: presetTemplateId || templates[0]?.id || '',
      title: '', body: '', status: 'draft', createdAt: Date.now(),
    };
    const el = openModal(`
    <form data-form class="card" style="max-width:820px">
      <h2>${existing ? L('تعديل عقد', 'Edit contract') : L('عقد جديد', 'New contract')}</h2>
      <div class="grid">
        <label class="label">${L('العنوان', 'Title')} *
          <input class="input" name="title" value="${esc(c.title || '')}" required></label>
        <label class="label">${L('القالب', 'Template')}
          <select class="select" name="templateId">
            <option value="">${L('بدون قالب (نص حر)', 'No template (free text)')}</option>
            ${templates.map(t => `<option value="${esc(t.id)}" ${t.id === c.templateId ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}
          </select></label>
        <label class="label">${L('العميل', 'Client')} *
          <select class="select" name="clientId" required>
            <option value="">${L('اختر عميلًا…', 'Choose a client…')}</option>
            ${clients.map(cl => `<option value="${esc(cl.id)}" ${cl.id === c.clientId ? 'selected' : ''}>${esc(cl.name)}${cl.company ? ' — ' + esc(cl.company) : ''}</option>`).join('')}
          </select></label>
        <label class="label">${L('المشروع', 'Project')}
          <select class="select" name="projectId">
            <option value="">${L('بدون مشروع', 'No project')}</option>
            ${projects.map(p => `<option value="${esc(p.id)}" ${p.id === c.projectId ? 'selected' : ''}>${esc(p.title)}</option>`).join('')}
          </select></label>
        <label class="label">${L('المبلغ', 'Amount')} (${esc(settings.baseCurrency || 'USD')})
          <input class="input" name="amount" inputmode="decimal" placeholder="0"></label>
        <label class="label">${L('الحالة', 'Status')}
          <select class="select" name="status">
            ${STATUSES.map(s => `<option value="${s}" ${s === c.status ? 'selected' : ''}>${esc(statusLabel(s))}</option>`).join('')}
          </select></label>
      </div>
      <div class="row" style="gap:.5rem;margin:.6rem 0;flex-wrap:wrap">
        <button type="button" class="btn" data-generate>${L('توليد النص من القالب واستبدال المتغيرات', 'Generate text from template (replace variables)')}</button>
        <span class="muted">${L('يستبدل', 'Replaces')} <span dir="ltr">{{clientName}} {{studioName}} {{projectTitle}} {{date}} {{amount}}</span></span>
      </div>
      ${variableButtons()}
      <label class="label">${L('نص العقد', 'Contract body')} *
        <textarea class="textarea" name="body" rows="16">${esc(c.body || '')}</textarea></label>
      <p data-error style="color:var(--danger,#c0392b)"></p>
      <div class="row" style="gap:.5rem;justify-content:flex-end">
        <button type="button" class="btn btn-ghost" data-cancel>${L('إلغاء', 'Cancel')}</button>
        <button type="submit" class="btn btn-primary">${L('حفظ', 'Save')}</button>
      </div>
    </form>`);
    const form = el.querySelector('[data-form]');
    const errorEl = el.querySelector('[data-error]');
    bindVariableButtons(el, form.body);

    function generate() {
      const t = templates.find(x => x.id === form.templateId.value);
      if (!t) { errorEl.textContent = L('اختر قالبًا أولًا لتوليد النص.', 'Choose a template first to generate text.'); return false; }
      const amountMinor = form.amount.value.trim() ? parseMoney(form.amount.value) : 0;
      if (amountMinor === null) { errorEl.textContent = L('مبلغ غير صالح.', 'Invalid amount.'); return false; }
      errorEl.textContent = '';
      form.body.value = fillVariables(t.body, {
        clientId: form.clientId.value,
        projectId: form.projectId.value || null,
        amountMinor,
      });
      if (!form.title.value.trim()) {
        const cl = clients.find(x => x.id === form.clientId.value);
        form.title.value = t.name + (cl ? ` — ${cl.name}` : '');
      }
      return true;
    }
    el.querySelector('[data-generate]').addEventListener('click', () => {
      if (generate()) toast(L('تم توليد النص — راجعه وعدّله قبل الحفظ', 'Text generated — review and edit before saving'));
    });
    // Auto-generate for a fresh contract created from a template.
    if (!existing && c.templateId && !c.body) generate();

    el.querySelector('[data-cancel]').addEventListener('click', closeModal);
    form.addEventListener('submit', async ev => {
      ev.preventDefault();
      if (!form.title.value.trim()) { errorEl.textContent = L('العنوان مطلوب.', 'Title is required.'); return; }
      if (!form.clientId.value) { errorEl.textContent = L('اختر العميل أولًا.', 'Choose a client first.'); return; }
      if (!form.body.value.trim()) {
        errorEl.textContent = L('نص العقد فارغ — ولّده من قالب أو اكتبه يدويًا.', 'Contract body is empty — generate it from a template or write it manually.');
        return;
      }
      await db.put('contracts', {
        ...c,
        title: form.title.value.trim(),
        templateId: form.templateId.value || null,
        clientId: form.clientId.value,
        projectId: form.projectId.value || null,
        body: form.body.value,
        status: form.status.value,
        createdAt: c.createdAt || Date.now(), updatedAt: Date.now(),
      });
      await load();
      closeModal();
      draw();
      toast(L('تم الحفظ', 'Saved'));
    });
  }

  function openPrint(c) {
    const docHtml = `
        <div class="row" style="justify-content:space-between;align-items:start">
          <h1 style="margin:0">${esc(settings.studioName || 'StudioOS')}</h1>
          <span class="badge badge-${esc(c.status)}">${esc(statusLabel(c.status))}</span>
        </div>
        <hr>
        <h2>${esc(c.title)}</h2>
        <p class="muted">${L('العميل', 'Client')}: ${esc(clientName(c.clientId))}
          ${c.projectId ? ` · ${L('المشروع', 'Project')}: ${esc(projectTitle(c.projectId))}` : ''}
          · ${L('التاريخ', 'Date')}: ${esc(fmtDate(c.createdAt || Date.now()))}</p>
        <div style="white-space:pre-wrap;line-height:1.9">${esc(c.body || '')}</div>
        <div class="row" style="justify-content:space-between;margin-top:3rem;gap:2rem">
          <div style="flex:1;border-top:1px solid currentColor;padding-top:.4rem">${esc(settings.studioName || 'StudioOS')}</div>
          <div style="flex:1;border-top:1px solid currentColor;padding-top:.4rem">${esc(clientName(c.clientId))}</div>
        </div>`;
    const el = openModal(`
    <div>
      <div class="card" style="max-width:820px">${docHtml}</div>
      <div class="print-area">${docHtml}</div>
      <div class="row" style="gap:.5rem;justify-content:flex-end;margin-top:1rem">
        <button type="button" class="btn btn-ghost" data-close>${L('إغلاق', 'Close')}</button>
        <button type="button" class="btn btn-primary" data-print>${L('طباعة / حفظ PDF', 'Print / Save PDF')}</button>
      </div>
    </div>`);
    el.querySelector('[data-close]').addEventListener('click', closeModal);
    el.querySelector('[data-print]').addEventListener('click', () => window.print());
  }

  container.querySelector('[data-new-template]').addEventListener('click', () => openTemplateEditor(null));
  container.querySelector('[data-new-contract]').addEventListener('click', () => {
    if (!clients.length) { toast(L('أضف عميلًا أولًا من صفحة العملاء.', 'Add a client first from the Clients page.')); return; }
    openContractEditor(null);
  });
  container.querySelector('[data-search]').addEventListener('input', e => { search = e.target.value; draw(); });

  draw();
}
