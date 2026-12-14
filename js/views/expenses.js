// StudioOS — expenses & profit reports.
import { esc, uid, fmtDate, dateInputValue, parseDateInput } from '../utils.js';
import { fmtMoney, parseMoney, parseRate, convertMinor } from '../money.js';
import { L, getLang } from '../i18n.js';
import { db } from '../db.js';
import { toast, openModal, closeModal, confirmDialog } from '../ui.js';
import { barChart, donutChart } from '../charts.js';

const CURRENCIES = ['USD', 'EUR', 'SYP'];
const CATEGORIES = ['software', 'hosting', 'assets', 'marketing', 'equipment', 'transport', 'office', 'rent', 'services', 'other'];
const PALETTE = ['#6c5ce7', '#00b894', '#fdcb6e', '#e17055', '#0984e3', '#e84393', '#00cec9', '#f39c12'];

function catLabel(c) {
  const map = {
    software: L('برامج واشتراكات', 'Software & subscriptions'),
    hosting: L('استضافة ونطاقات', 'Hosting & domains'),
    assets: L('أصول وموارد', 'Assets & resources'),
    marketing: L('تسويق', 'Marketing'),
    equipment: L('معدات', 'Equipment'),
    transport: L('نقل', 'Transport'),
    office: L('مكتب', 'Office'),
    rent: L('إيجار', 'Rent'),
    services: L('خدمات', 'Services'),
    other: L('أخرى', 'Other'),
  };
  return map[c] || c || map.other;
}
function rateFor(currency, settings) {
  const base = settings?.baseCurrency || 'USD';
  if (!currency || currency === base) return 1000000;
  const rates = settings?.rates || {};
  if (rates[currency]) return rates[currency];
  if (currency === 'USD' && rates[base]) return Math.round(1e12 / rates[base]);
  return 1000000;
}
function rateStr(rateScaled) {
  const v = (rateScaled || 1000000) / 1e6;
  return v.toFixed(6).replace(/\.?0+$/, '') || '0';
}
const confirmModal = msg => confirmDialog(msg);

export async function render(container, ctx) {
  const settings = ctx.settings || await db.get('settings', 'app') ||
    { id: 'app', baseCurrency: 'USD', rates: { EUR: 1080000, SYP: 75 } };
  const base = settings.baseCurrency || 'USD';
  let expenses = [], payments = [], invoices = [], projects = [];
  let search = '', catFilter = 'all';

  async function load() {
    [expenses, payments, invoices, projects] = await Promise.all([
      db.all('expenses'), db.all('payments'), db.all('invoices'), db.all('projects'),
    ]);
  }
  await load();
  const projectTitle = id => projects.find(p => p.id === id)?.title || '';
  const expenseBase = e => convertMinor(e.amountMinor || 0, e.rateScaled || rateFor(e.currency, settings));
  const paymentBase = p => convertMinor(p.amountMinor || 0, p.rateScaled || rateFor(p.currency, settings));

  container.innerHTML = `
    <div class="row" style="justify-content:space-between;align-items:center;flex-wrap:wrap;gap:.5rem">
      <h1>${L('المصاريف والتقارير', 'Expenses & Reports')}</h1>
      <button type="button" class="btn btn-primary" data-new>+ ${L('مصروف جديد', 'New expense')}</button>
    </div>
    <div data-stats></div>
    <div class="grid" style="margin-top:1rem">
      <div class="card"><h3>${L('الإيرادات المدفوعة شهريًا', 'Paid revenue by month')} (${esc(base)})</h3>
        <canvas data-chart-revenue style="width:100%;height:240px"></canvas></div>
      <div class="card"><h3>${L('المصاريف شهريًا', 'Expenses by month')} (${esc(base)})</h3>
        <canvas data-chart-expenses style="width:100%;height:240px"></canvas></div>
      <div class="card"><h3>${L('المصاريف حسب الفئة', 'Expenses by category')} (${esc(base)})</h3>
        <canvas data-chart-categories style="width:100%;height:240px"></canvas></div>
    </div>
    <div class="card" style="margin-top:1rem;overflow-x:auto">
      <h3>${L('الربح لكل مشروع', 'Profit per project')} (${esc(base)})</h3>
      <div data-project-profit></div>
    </div>
    <div class="row" style="gap:.5rem;flex-wrap:wrap;margin:1rem 0 .5rem">
      <input class="input" data-search type="search" placeholder="${L('بحث في المصاريف…', 'Search expenses…')}" style="flex:1;min-width:180px">
      <select class="select" data-cat-filter>
        <option value="all">${L('كل الفئات', 'All categories')}</option>
        ${CATEGORIES.map(c => `<option value="${c}">${esc(catLabel(c))}</option>`).join('')}
      </select>
    </div>
    <div data-body></div>`;

  function drawStats() {
    const revenue = payments.reduce((s, p) => s + paymentBase(p), 0);
    const spent = expenses.reduce((s, e) => s + expenseBase(e), 0);
    container.querySelector('[data-stats]').innerHTML = `<div class="grid">
      <div class="stat card"><div class="muted">${L('إيرادات مدفوعة', 'Paid revenue')}</div><strong>${esc(fmtMoney(revenue, base))}</strong></div>
      <div class="stat card"><div class="muted">${L('إجمالي المصاريف', 'Total expenses')}</div><strong>${esc(fmtMoney(spent, base))}</strong></div>
      <div class="stat card"><div class="muted">${L('صافي الربح', 'Net profit')}</div><strong>${esc(fmtMoney(revenue - spent, base))}</strong></div>
    </div>`;
  }

  function drawCharts() {
    const locale = getLang() === 'ar' ? 'ar' : 'en';
    const months = [];
    const now = new Date();
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      months.push({
        key: d.getFullYear() + '-' + d.getMonth(),
        label: new Intl.DateTimeFormat(locale, { month: 'short' }).format(d),
        revenue: 0, spent: 0,
      });
    }
    const keyOf = ts => { const d = new Date(ts); return d.getFullYear() + '-' + d.getMonth(); };
    for (const p of payments) {
      const m = months.find(x => x.key === keyOf(p.paidAt || 0));
      if (m) m.revenue += paymentBase(p);
    }
    for (const e of expenses) {
      const m = months.find(x => x.key === keyOf(e.spentAt || 0));
      if (m) m.spent += expenseBase(e);
    }
    barChart(container.querySelector('[data-chart-revenue]'), {
      labels: months.map(m => m.label), values: months.map(m => m.revenue / 100), color: '#00b894',
    });
    barChart(container.querySelector('[data-chart-expenses]'), {
      labels: months.map(m => m.label), values: months.map(m => m.spent / 100), color: '#e17055',
    });

    const byCat = new Map();
    for (const e of expenses) {
      const c = e.category || 'other';
      byCat.set(c, (byCat.get(c) || 0) + expenseBase(e));
    }
    const cats = [...byCat.entries()].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
    donutChart(container.querySelector('[data-chart-categories]'), {
      labels: cats.map(([c]) => catLabel(c)),
      values: cats.map(([, v]) => v / 100),
      colors: PALETTE,
    });
  }

  function drawProjectProfit() {
    const invoiceProject = new Map(invoices.map(i => [i.id, i.projectId || null]));
    const rows = new Map();
    const ensure = id => {
      if (!rows.has(id)) rows.set(id, { revenue: 0, spent: 0 });
      return rows.get(id);
    };
    for (const p of payments) ensure(invoiceProject.get(p.invoiceId) ?? null).revenue += paymentBase(p);
    for (const e of expenses) ensure(e.projectId || null).spent += expenseBase(e);
    const list = [...rows.entries()]
      .filter(([, v]) => v.revenue || v.spent)
      .sort((a, b) => (b[1].revenue - b[1].spent) - (a[1].revenue - a[1].spent));
    container.querySelector('[data-project-profit]').innerHTML = list.length
      ? `<table class="table"><thead><tr><th>${L('المشروع', 'Project')}</th>
         <th>${L('الإيرادات المدفوعة', 'Paid revenue')}</th><th>${L('المصاريف', 'Expenses')}</th><th>${L('الربح', 'Profit')}</th></tr></thead>
         <tbody>${list.map(([id, v]) => `<tr>
           <td>${id ? esc(projectTitle(id) || '—') : `<span class="muted">${L('غير مرتبط بمشروع', 'Not linked to a project')}</span>`}</td>
           <td>${esc(fmtMoney(v.revenue, base))}</td>
           <td>${esc(fmtMoney(v.spent, base))}</td>
           <td><strong>${esc(fmtMoney(v.revenue - v.spent, base))}</strong></td></tr>`).join('')}
         </tbody></table>`
      : `<p class="muted">${L('لا بيانات بعد — أضف دفعات ومصاريف لتظهر هنا.', 'No data yet — add payments and expenses to see profit here.')}</p>`;
  }

  function drawBody() {
    const q = search.trim().toLowerCase();
    const list = expenses
      .filter(e => (catFilter === 'all' || e.category === catFilter) &&
        (!q || [e.title, catLabel(e.category), e.note, e.notes, e.vendor, projectTitle(e.projectId)]
          .some(v => String(v || '').toLowerCase().includes(q))))
      .sort((a, b) => (b.spentAt || 0) - (a.spentAt || 0));
    const bodyEl = container.querySelector('[data-body]');
    bodyEl.innerHTML = `<div class="card" style="overflow-x:auto">${list.length
      ? `<table class="table"><thead><tr><th>${L('العنوان', 'Title')}</th><th>${L('الفئة', 'Category')}</th>
         <th>${L('التاريخ', 'Date')}</th><th>${L('المبلغ', 'Amount')}</th><th>${L('بالأساسية', 'In base')}</th><th>${L('إجراءات', 'Actions')}</th></tr></thead>
         <tbody>${list.map(e => `<tr>
           <td><strong>${esc(e.title)}</strong>
             ${e.projectId ? `<div class="muted">${esc(projectTitle(e.projectId))}</div>` : ''}
             ${(e.note || e.notes) ? `<div class="muted">${esc(e.note || e.notes)}</div>` : ''}</td>
           <td><span class="badge">${esc(catLabel(e.category))}</span></td>
           <td>${e.spentAt ? esc(fmtDate(e.spentAt)) : '—'}</td>
           <td><strong>${esc(fmtMoney(e.amountMinor, e.currency))}</strong></td>
           <td>${esc(fmtMoney(expenseBase(e), base))}</td>
           <td><div class="row" style="gap:.35rem">
             <button type="button" class="btn btn-ghost" data-act="edit" data-id="${esc(e.id)}">${L('تعديل', 'Edit')}</button>
             <button type="button" class="btn btn-danger" data-act="delete" data-id="${esc(e.id)}">${L('حذف', 'Delete')}</button>
           </div></td></tr>`).join('')}</tbody></table>`
      : `<p class="muted">${L('لا توجد مصاريف مطابقة.', 'No matching expenses.')}</p>`}</div>`;
    bodyEl.querySelectorAll('[data-act]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const expense = expenses.find(e => e.id === btn.dataset.id);
        if (!expense) return;
        if (btn.dataset.act === 'edit') openEditor(expense);
        else if (await confirmModal(L('حذف هذا المصروف نهائيًا؟', 'Permanently delete this expense?'))) {
          await db.del('expenses', expense.id);
          await load();
          drawAll();
          toast(L('تم الحذف', 'Deleted'));
        }
      });
    });
  }

  function drawAll() { drawStats(); drawCharts(); drawProjectProfit(); drawBody(); }

  function openEditor(existing) {
    const e = existing || {
      id: uid(), title: '', category: 'software', amountMinor: 0,
      currency: base, rateScaled: rateFor(base, settings),
      spentAt: Date.now(), projectId: null, note: '',
    };
    const knownCat = CATEGORIES.includes(e.category);
    const el = openModal(`
    <form data-form class="card" style="max-width:640px">
      <h2>${existing ? L('تعديل مصروف', 'Edit expense') : L('مصروف جديد', 'New expense')}</h2>
      <div class="grid">
        <label class="label">${L('العنوان', 'Title')} *
          <input class="input" name="title" value="${esc(e.title || '')}" required></label>
        <label class="label">${L('الفئة', 'Category')}
          <select class="select" name="category">
            ${CATEGORIES.map(c => `<option value="${c}" ${c === e.category ? 'selected' : ''}>${esc(catLabel(c))}</option>`).join('')}
            ${!knownCat && e.category ? `<option value="${esc(e.category)}" selected>${esc(e.category)}</option>` : ''}
          </select></label>
        <label class="label">${L('المبلغ', 'Amount')} *
          <input class="input" name="amount" inputmode="decimal" value="${existing ? Math.round(e.amountMinor || 0) / 100 : ''}" required></label>
        <label class="label">${L('العملة', 'Currency')}
          <select class="select" name="currency">
            ${CURRENCIES.map(c => `<option value="${c}" ${c === e.currency ? 'selected' : ''}>${c}</option>`).join('')}
          </select></label>
        <label class="label">${L('سعر الصرف إلى العملة الأساسية', 'Rate to base currency')}
          <input class="input" name="rate" inputmode="decimal" value="${rateStr(e.rateScaled || rateFor(e.currency, settings))}">
          <span class="muted">${L('قيمة وحدة واحدة بالعملة الأساسية', 'Value of 1 unit in base currency')} (${esc(base)})</span></label>
        <label class="label">${L('التاريخ', 'Date')}
          <input class="input" type="date" name="spentAt" value="${e.spentAt ? esc(dateInputValue(e.spentAt)) : ''}"></label>
        <label class="label">${L('المشروع', 'Project')}
          <select class="select" name="projectId">
            <option value="">${L('بدون مشروع', 'No project')}</option>
            ${projects.map(p => `<option value="${esc(p.id)}" ${p.id === e.projectId ? 'selected' : ''}>${esc(p.title)}</option>`).join('')}
          </select></label>
        <label class="label">${L('ملاحظة', 'Note')}
          <input class="input" name="note" value="${esc(e.note || e.notes || '')}"></label>
      </div>
      <p data-error style="color:var(--danger,#c0392b)"></p>
      <div class="row" style="gap:.5rem;justify-content:flex-end">
        <button type="button" class="btn btn-ghost" data-cancel>${L('إلغاء', 'Cancel')}</button>
        <button type="submit" class="btn btn-primary">${L('حفظ', 'Save')}</button>
      </div>
    </form>`);
    const form = el.querySelector('[data-form]');
    const errorEl = el.querySelector('[data-error]');
    form.currency.addEventListener('change', () => {
      form.rate.value = rateStr(rateFor(form.currency.value, settings));
    });
    el.querySelector('[data-cancel]').addEventListener('click', closeModal);
    form.addEventListener('submit', async ev => {
      ev.preventDefault();
      const amountMinor = parseMoney(form.amount.value);
      const rateScaled = parseRate(form.rate.value);
      if (!form.title.value.trim()) { errorEl.textContent = L('العنوان مطلوب.', 'Title is required.'); return; }
      if (amountMinor === null || amountMinor <= 0) { errorEl.textContent = L('مبلغ غير صالح.', 'Invalid amount.'); return; }
      if (rateScaled === null || rateScaled <= 0) { errorEl.textContent = L('سعر صرف غير صالح.', 'Invalid exchange rate.'); return; }
      await db.put('expenses', {
        ...e,
        title: form.title.value.trim(),
        category: form.category.value,
        amountMinor, currency: form.currency.value, rateScaled,
        spentAt: form.spentAt.value ? parseDateInput(form.spentAt.value) : Date.now(),
        projectId: form.projectId.value || null,
        note: form.note.value.trim(), notes: form.note.value.trim(),
        createdAt: e.createdAt || Date.now(), updatedAt: Date.now(),
      });
      await load();
      closeModal();
      drawAll();
      toast(L('تم الحفظ', 'Saved'));
    });
  }

  container.querySelector('[data-new]').addEventListener('click', () => openEditor(null));
  container.querySelector('[data-search]').addEventListener('input', ev => { search = ev.target.value; drawBody(); });
  container.querySelector('[data-cat-filter]').addEventListener('change', ev => { catFilter = ev.target.value; drawBody(); });

  drawAll();
}
