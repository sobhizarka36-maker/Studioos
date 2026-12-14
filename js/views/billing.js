// StudioOS — quotes & invoices (billing).
import { esc, uid, fmtDate, dateInputValue, parseDateInput } from '../utils.js';
import { fmtMoney, parseMoney, parseQty, fmtQty, lineTotal, calcDoc, parseRate, convertMinor } from '../money.js';
import { L } from '../i18n.js';
import { db } from '../db.js';
import { toast, openModal, closeModal, confirmDialog } from '../ui.js';

const CURRENCIES = ['USD', 'EUR', 'SYP'];
const QUOTE_STATUSES = ['draft', 'sent', 'accepted', 'rejected'];
const INVOICE_STATUSES = ['draft', 'sent', 'partial', 'paid', 'overdue'];
const METHODS = ['cash', 'bank', 'card', 'other'];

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
function bpsToStr(bps) {
  const v = (bps || 0) / 100;
  return String(Math.round(v * 100) / 100);
}
function parsePercentBps(str) {
  const v = parseFloat(String(str ?? '').replace(',', '.'));
  if (!Number.isFinite(v) || v < 0) return null;
  return Math.round(v * 100);
}
function moneyInputValue(minor) {
  return String(Math.round((minor || 0)) / 100);
}
function statusLabel(kind, status) {
  const map = {
    draft: L('مسودة', 'Draft'), sent: L('مُرسل', 'Sent'),
    accepted: L('مقبول', 'Accepted'), rejected: L('مرفوض', 'Rejected'),
    partial: L('مدفوع جزئيًا', 'Partially paid'), paid: L('مدفوع', 'Paid'),
    overdue: L('متأخر', 'Overdue'),
  };
  return map[status] || status;
}
function methodLabel(m) {
  const map = { cash: L('نقدًا', 'Cash'), bank: L('تحويل بنكي', 'Bank transfer'), card: L('بطاقة', 'Card'), other: L('أخرى', 'Other') };
  return map[m] || m || '—';
}
function paymentsOf(payments, invoiceId) {
  return payments.filter(p => p.invoiceId === invoiceId)
    .sort((a, b) => (a.paidAt || 0) - (b.paidAt || 0));
}
// Paid amount expressed in the invoice currency (minor units).
function paidInInvoiceCurrency(invoice, payments, settings) {
  const invRate = rateFor(invoice.currency, settings);
  let sum = 0;
  for (const p of paymentsOf(payments, invoice.id)) {
    if (p.currency === invoice.currency) sum += p.amountMinor || 0;
    else sum += Math.round((p.amountMinor || 0) * (p.rateScaled || rateFor(p.currency, settings)) / invRate);
  }
  return sum;
}
function effectiveStatus(invoice, payments, settings) {
  const total = calcDoc(invoice).total;
  const paid = paidInInvoiceCurrency(invoice, payments, settings);
  if (total > 0 && paid >= total) return 'paid';
  if (invoice.dueAt && invoice.dueAt < Date.now() && invoice.status !== 'draft') return 'overdue';
  if (paid > 0) return 'partial';
  return invoice.status === 'overdue' ? 'sent' : (invoice.status || 'draft');
}
const confirmModal = msg => confirmDialog(msg);

export async function render(container, ctx) {
  const settings = ctx.settings || await db.get('settings', 'app') ||
    { id: 'app', baseCurrency: 'USD', rates: { EUR: 1080000, SYP: 75 }, studioName: 'StudioOS', invoiceSeq: 1, quoteSeq: 1 };
  let kind = ctx.params?.kind || ctx.query?.type || (ctx.type === 'quote' ? 'quotes' : ctx.type === 'invoice' ? 'invoices' : 'invoices');
  if (kind !== 'quotes' && kind !== 'invoices') kind = 'invoices';
  let clients = [], projects = [], quotes = [], invoices = [], payments = [];
  let search = '', statusFilter = 'all';

  async function load() {
    [clients, projects, quotes, invoices, payments] = await Promise.all([
      db.all('clients'), db.all('projects'), db.all('quotes'), db.all('invoices'), db.all('payments'),
    ]);
  }
  await load();
  const clientName = id => clients.find(c => c.id === id)?.name || '—';
  const projectTitle = id => projects.find(p => p.id === id)?.title || '';
  const docs = () => (kind === 'quotes' ? quotes : invoices);
  const store = () => kind;
  const isQuote = () => kind === 'quotes';

  container.innerHTML = `
    <div class="row" style="justify-content:space-between;align-items:center;flex-wrap:wrap;gap:.5rem">
      <h1>${L('الفوترة', 'Billing')}</h1>
      <div class="row" style="gap:.5rem">
        <button type="button" class="btn" data-tab="quotes">${L('عروض الأسعار', 'Quotes')}</button>
        <button type="button" class="btn" data-tab="invoices">${L('الفواتير', 'Invoices')}</button>
        <button type="button" class="btn btn-primary" data-new>+ ${L('جديد', 'New')}</button>
      </div>
    </div>
    <div class="row" style="gap:.5rem;flex-wrap:wrap;margin:.75rem 0">
      <input class="input" data-search type="search" placeholder="${L('بحث بالرقم أو العميل…', 'Search by number or client…')}" style="flex:1;min-width:180px">
      <select class="select" data-status-filter></select>
    </div>
    <div data-body></div>`;

  const bodyEl = container.querySelector('[data-body]');
  const filterEl = container.querySelector('[data-status-filter]');

  function syncTabs() {
    container.querySelectorAll('[data-tab]').forEach(b => {
      b.classList.toggle('btn-primary', b.dataset.tab === kind);
    });
    const statuses = isQuote() ? QUOTE_STATUSES : INVOICE_STATUSES;
    filterEl.innerHTML = `<option value="all">${L('كل الحالات', 'All statuses')}</option>` +
      statuses.map(s => `<option value="${s}">${esc(statusLabel(kind, s))}</option>`).join('');
    filterEl.value = statuses.includes(statusFilter) ? statusFilter : 'all';
    statusFilter = filterEl.value;
  }

  function statsHtml() {
    const base = settings.baseCurrency || 'USD';
    if (isQuote()) {
      const total = quotes.reduce((s, q) => s + convertMinor(calcDoc(q).total, rateFor(q.currency, settings)), 0);
      const accepted = quotes.filter(q => q.status === 'accepted')
        .reduce((s, q) => s + convertMinor(calcDoc(q).total, rateFor(q.currency, settings)), 0);
      return `<div class="grid">
        <div class="stat card"><div class="muted">${L('إجمالي العروض', 'Total quoted')}</div><strong>${esc(fmtMoney(total, base))}</strong></div>
        <div class="stat card"><div class="muted">${L('عروض مقبولة', 'Accepted')}</div><strong>${esc(fmtMoney(accepted, base))}</strong></div>
        <div class="stat card"><div class="muted">${L('العدد', 'Count')}</div><strong>${quotes.length}</strong></div>
      </div>`;
    }
    const invoiced = invoices.reduce((s, i) => s + convertMinor(calcDoc(i).total, rateFor(i.currency, settings)), 0);
    const paidBase = payments.reduce((s, p) => s + convertMinor(p.amountMinor || 0, p.rateScaled || rateFor(p.currency, settings)), 0);
    const overdue = invoices.filter(i => effectiveStatus(i, payments, settings) === 'overdue').length;
    return `<div class="grid">
      <div class="stat card"><div class="muted">${L('إجمالي الفواتير', 'Total invoiced')}</div><strong>${esc(fmtMoney(invoiced, base))}</strong></div>
      <div class="stat card"><div class="muted">${L('المُحصَّل', 'Collected')}</div><strong>${esc(fmtMoney(paidBase, base))}</strong></div>
      <div class="stat card"><div class="muted">${L('المتبقي', 'Outstanding')}</div><strong>${esc(fmtMoney(Math.max(0, invoiced - paidBase), base))}</strong></div>
      <div class="stat card"><div class="muted">${L('متأخرة', 'Overdue')}</div><strong>${overdue}</strong></div>
    </div>`;
  }

  function drawBody() {
    syncTabs();
    const q = search.trim().toLowerCase();
    const list = docs()
      .filter(d => {
        const st = isQuote() ? d.status : effectiveStatus(d, payments, settings);
        if (statusFilter !== 'all' && st !== statusFilter) return false;
        if (!q) return true;
        return [d.number, clientName(d.clientId), projectTitle(d.projectId), d.notes]
          .some(v => String(v || '').toLowerCase().includes(q));
      })
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

    const rows = list.map(d => {
      const total = calcDoc(d).total;
      const st = isQuote() ? (d.status || 'draft') : effectiveStatus(d, payments, settings);
      const dateTs = isQuote() ? d.validUntil : d.dueAt;
      let moneyCell = `<strong>${esc(fmtMoney(total, d.currency))}</strong>`;
      if (!isQuote()) {
        const paid = paidInInvoiceCurrency(d, payments, settings);
        const remaining = Math.max(0, total - paid);
        moneyCell += `<div class="muted">${L('مدفوع', 'Paid')}: ${esc(fmtMoney(paid, d.currency))} · ${L('متبقٍّ', 'Due')}: ${esc(fmtMoney(remaining, d.currency))}</div>`;
      }
      return `<tr>
        <td><strong>${esc(d.number || '—')}</strong>
          <div class="muted">${esc(clientName(d.clientId))}${d.projectId ? ' · ' + esc(projectTitle(d.projectId)) : ''}</div></td>
        <td>${dateTs ? esc(fmtDate(dateTs)) : '—'}<div class="muted">${isQuote() ? L('صالح حتى', 'Valid until') : L('الاستحقاق', 'Due')}</div></td>
        <td>${moneyCell}</td>
        <td><span class="badge badge-${esc(st)}">${esc(statusLabel(kind, st))}</span></td>
        <td><div class="row" style="gap:.35rem;flex-wrap:wrap">
          <button type="button" class="btn btn-ghost" data-act="edit" data-id="${esc(d.id)}">${L('تعديل', 'Edit')}</button>
          ${!isQuote() ? `<button type="button" class="btn btn-ghost" data-act="payments" data-id="${esc(d.id)}">${L('الدفعات', 'Payments')}</button>` : ''}
          ${isQuote() && d.status === 'accepted' ? `<button type="button" class="btn" data-act="convert" data-id="${esc(d.id)}">${L('تحويل لفاتورة', 'Convert to invoice')}</button>` : ''}
          <button type="button" class="btn btn-ghost" data-act="print" data-id="${esc(d.id)}">${L('طباعة / PDF', 'Print / PDF')}</button>
          <button type="button" class="btn btn-danger" data-act="delete" data-id="${esc(d.id)}">${L('حذف', 'Delete')}</button>
        </div></td>
      </tr>`;
    }).join('');

    bodyEl.innerHTML = `${statsHtml()}
      <div class="card" style="margin-top:1rem;overflow-x:auto">
      ${list.length ? `<table class="table"><thead><tr>
        <th>${L('الرقم / العميل', 'Number / Client')}</th><th>${L('التاريخ', 'Date')}</th>
        <th>${L('الإجمالي', 'Total')}</th><th>${L('الحالة', 'Status')}</th><th>${L('إجراءات', 'Actions')}</th>
      </tr></thead><tbody>${rows}</tbody></table>`
      : `<p class="muted">${isQuote() ? L('لا توجد عروض أسعار بعد.', 'No quotes yet.') : L('لا توجد فواتير بعد.', 'No invoices yet.')}</p>`}
      </div>`;

    bodyEl.querySelectorAll('[data-act]').forEach(btn => {
      btn.addEventListener('click', () => handleAction(btn.dataset.act, btn.dataset.id));
    });
  }

  async function handleAction(act, id) {
    const doc = docs().find(d => d.id === id);
    if (!doc) return;
    if (act === 'edit') openEditor(doc);
    else if (act === 'payments') openPayments(doc);
    else if (act === 'print') openPrint(doc);
    else if (act === 'convert') {
      if (!await confirmModal(L('تحويل هذا العرض المقبول إلى فاتورة جديدة؟', 'Convert this accepted quote into a new invoice?'))) return;
      const invoice = {
        id: uid(), clientId: doc.clientId, projectId: doc.projectId || null,
        number: nextNumber('invoices'), currency: doc.currency,
        items: (doc.items || []).map(i => ({ ...i })),
        discountType: doc.discountType || 'none', discountValue: doc.discountValue || 0,
        taxBps: doc.taxBps || 0, status: 'draft',
        dueAt: Date.now() + 14 * 24 * 3600 * 1000, notes: doc.notes || '',
        createdAt: Date.now(), updatedAt: Date.now(),
      };
      Object.assign(invoice, calcDoc(invoice), { totalMinor: calcDoc(invoice).total });
      await db.put('invoices', invoice);
      await bumpSeq('invoices');
      await load();
      kind = 'invoices';
      drawBody();
      toast(L('تم إنشاء الفاتورة ', 'Invoice created ') + invoice.number);
    } else if (act === 'delete') {
      const msg = isQuote()
        ? L('حذف عرض السعر هذا نهائيًا؟', 'Permanently delete this quote?')
        : L('حذف هذه الفاتورة ودفعاتها نهائيًا؟', 'Permanently delete this invoice and its payments?');
      if (!await confirmModal(msg)) return;
      if (!isQuote()) {
        for (const p of paymentsOf(payments, doc.id)) await db.del('payments', p.id);
      }
      await db.del(store(), doc.id);
      await load();
      drawBody();
      toast(L('تم الحذف', 'Deleted'));
    }
  }

  function nextNumber(forKind) {
    const seq = (forKind === 'invoices' ? settings.invoiceSeq : settings.quoteSeq) || 1;
    return (forKind === 'invoices' ? 'INV-' : 'Q-') + String(seq).padStart(4, '0');
  }
  async function bumpSeq(forKind) {
    if (forKind === 'invoices') settings.invoiceSeq = (settings.invoiceSeq || 1) + 1;
    else settings.quoteSeq = (settings.quoteSeq || 1) + 1;
    await db.put('settings', settings);
  }

  function openEditor(existing) {
    const docKind = kind;
    const quote = docKind === 'quotes';
    const doc = existing || {
      id: uid(), clientId: clients[0]?.id || '', projectId: null,
      number: nextNumber(docKind), currency: settings.baseCurrency || 'USD',
      items: [{ desc: '', qtyMilli: 1000, unitMinor: 0 }],
      discountType: 'none', discountValue: 0, taxBps: 0, status: 'draft',
      ...(quote ? { validUntil: Date.now() + 14 * 24 * 3600 * 1000 } : { dueAt: Date.now() + 14 * 24 * 3600 * 1000 }),
      notes: '',
    };
    const dateTs = quote ? doc.validUntil : doc.dueAt;
    const statusOptions = quote ? QUOTE_STATUSES : ['draft', 'sent'];
    const currentStatus = statusOptions.includes(doc.status) ? doc.status : 'sent';

    const el = openModal(`
    <form data-form class="card" style="max-width:860px">
      <h2>${existing ? L('تعديل', 'Edit') : L('إنشاء', 'New')} ${quote ? L('عرض سعر', 'Quote') : L('فاتورة', 'Invoice')}</h2>
      <div class="grid">
        <label class="label">${L('العميل', 'Client')} *
          <select class="select" name="clientId" required>
            <option value="">${L('اختر عميلًا…', 'Choose a client…')}</option>
            ${clients.map(c => `<option value="${esc(c.id)}" ${c.id === doc.clientId ? 'selected' : ''}>${esc(c.name)}${c.company ? ' — ' + esc(c.company) : ''}</option>`).join('')}
          </select></label>
        <label class="label">${L('المشروع', 'Project')}
          <select class="select" name="projectId">
            <option value="">${L('بدون مشروع', 'No project')}</option>
            ${projects.map(p => `<option value="${esc(p.id)}" ${p.id === doc.projectId ? 'selected' : ''}>${esc(p.title)}</option>`).join('')}
          </select></label>
        <label class="label">${L('الرقم', 'Number')}
          <input class="input" name="number" value="${esc(doc.number || '')}" required></label>
        <label class="label">${L('العملة', 'Currency')}
          <select class="select" name="currency">
            ${CURRENCIES.map(c => `<option value="${c}" ${c === doc.currency ? 'selected' : ''}>${c}</option>`).join('')}
          </select></label>
        <label class="label">${quote ? L('صالح حتى', 'Valid until') : L('تاريخ الاستحقاق', 'Due date')}
          <input class="input" type="date" name="date" value="${dateTs ? esc(dateInputValue(dateTs)) : ''}"></label>
        <label class="label">${L('الحالة', 'Status')}
          <select class="select" name="status">
            ${statusOptions.map(s => `<option value="${s}" ${s === currentStatus ? 'selected' : ''}>${esc(statusLabel(docKind, s))}</option>`).join('')}
          </select>
          ${!quote && existing ? `<span class="muted">${L('حالة الدفع (جزئي/مدفوع/متأخر) تُحسب تلقائيًا من الدفعات.', 'Payment status (partial/paid/overdue) is computed from payments.')}</span>` : ''}
        </label>
      </div>
      <h3>${L('البنود', 'Items')}</h3>
      <div data-items></div>
      <button type="button" class="btn" data-add-item>+ ${L('إضافة بند', 'Add item')}</button>
      <div class="grid" style="margin-top:1rem">
        <label class="label">${L('نوع الخصم', 'Discount type')}
          <select class="select" name="discountType">
            <option value="none" ${doc.discountType === 'none' ? 'selected' : ''}>${L('بدون خصم', 'None')}</option>
            <option value="percent" ${doc.discountType === 'percent' ? 'selected' : ''}>${L('نسبة %', 'Percent %')}</option>
            <option value="fixed" ${doc.discountType === 'fixed' ? 'selected' : ''}>${L('مبلغ ثابت', 'Fixed amount')}</option>
          </select></label>
        <label class="label">${L('قيمة الخصم', 'Discount value')}
          <input class="input" name="discountValue" inputmode="decimal"
            value="${doc.discountType === 'percent' ? bpsToStr(doc.discountValue) : doc.discountType === 'fixed' ? moneyInputValue(doc.discountValue) : '0'}"></label>
        <label class="label">${L('الضريبة %', 'Tax %')}
          <input class="input" name="taxPercent" inputmode="decimal" value="${bpsToStr(doc.taxBps)}"></label>
      </div>
      <div data-totals class="card" style="margin-top:1rem"></div>
      <label class="label" style="margin-top:1rem">${L('ملاحظات', 'Notes')}
        <textarea class="textarea" name="notes" rows="3">${esc(doc.notes || '')}</textarea></label>
      <p class="muted" data-error style="color:var(--danger,#c0392b)"></p>
      <div class="row" style="gap:.5rem;justify-content:flex-end">
        <button type="button" class="btn btn-ghost" data-cancel>${L('إلغاء', 'Cancel')}</button>
        <button type="submit" class="btn btn-primary">${L('حفظ', 'Save')}</button>
      </div>
    </form>`);

    const form = el.querySelector('[data-form]');
    const itemsEl = el.querySelector('[data-items]');
    const totalsEl = el.querySelector('[data-totals]');
    const errorEl = el.querySelector('[data-error]');

    function itemRow(item) {
      const row = document.createElement('div');
      row.className = 'row';
      row.style.cssText = 'gap:.5rem;align-items:end;flex-wrap:wrap;margin-bottom:.5rem';
      row.innerHTML = `
        <label class="label" style="flex:3;min-width:160px">${L('الوصف', 'Description')}
          <input class="input" data-f="desc" value="${esc(item.desc || '')}"></label>
        <label class="label" style="flex:1;min-width:80px">${L('الكمية', 'Qty')}
          <input class="input" data-f="qty" inputmode="decimal" value="${esc(fmtQty(item.qtyMilli ?? 1000))}"></label>
        <label class="label" style="flex:1;min-width:100px">${L('سعر الوحدة', 'Unit price')}
          <input class="input" data-f="price" inputmode="decimal" value="${moneyInputValue(item.unitMinor)}"></label>
        <div style="min-width:110px"><div class="muted">${L('المجموع', 'Line total')}</div><strong data-line-total></strong></div>
        <button type="button" class="btn btn-danger" data-remove aria-label="${L('حذف البند', 'Remove item')}">×</button>`;
      row.querySelector('[data-remove]').addEventListener('click', () => {
        if (itemsEl.children.length <= 1) { toast(L('يجب بقاء بند واحد على الأقل', 'At least one item is required')); return; }
        row.remove(); recalc();
      });
      return row;
    }
    (doc.items?.length ? doc.items : [{ desc: '', qtyMilli: 1000, unitMinor: 0 }])
      .forEach(item => itemsEl.appendChild(itemRow(item)));

    function readDoc() {
      const items = [...itemsEl.children].map(row => ({
        desc: row.querySelector('[data-f="desc"]').value.trim(),
        qtyMilli: parseQty(row.querySelector('[data-f="qty"]').value),
        unitMinor: parseMoney(row.querySelector('[data-f="price"]').value),
        row,
      }));
      const discountType = form.discountType.value;
      let discountValue = 0;
      if (discountType === 'percent') discountValue = parsePercentBps(form.discountValue.value);
      else if (discountType === 'fixed') discountValue = parseMoney(form.discountValue.value);
      const taxBps = parsePercentBps(form.taxPercent.value || '0');
      return { items, discountType, discountValue, taxBps, currency: form.currency.value };
    }
    function recalc() {
      const d = readDoc();
      const calcItems = d.items.map(i => ({
        desc: i.desc, qtyMilli: i.qtyMilli ?? 0, unitMinor: i.unitMinor ?? 0,
      }));
      d.items.forEach((i, idx) => {
        i.row.querySelector('[data-line-total]').textContent = fmtMoney(lineTotal(calcItems[idx].qtyMilli, calcItems[idx].unitMinor), d.currency);
      });
      const t = calcDoc({
        items: calcItems, discountType: d.discountType,
        discountValue: d.discountValue ?? 0, taxBps: d.taxBps ?? 0,
      });
      totalsEl.innerHTML = `
        <div class="row" style="justify-content:space-between"><span>${L('المجموع الفرعي', 'Subtotal')}</span><strong>${esc(fmtMoney(t.subtotal, d.currency))}</strong></div>
        <div class="row" style="justify-content:space-between"><span>${L('الخصم', 'Discount')}</span><strong>− ${esc(fmtMoney(t.discount, d.currency))}</strong></div>
        <div class="row" style="justify-content:space-between"><span>${L('الضريبة', 'Tax')}</span><strong>+ ${esc(fmtMoney(t.tax, d.currency))}</strong></div>
        <div class="row" style="justify-content:space-between;font-size:1.15em"><span>${L('الإجمالي', 'Total')}</span><strong>${esc(fmtMoney(t.total, d.currency))}</strong></div>`;
    }
    form.addEventListener('input', recalc);
    form.addEventListener('change', recalc);
    el.querySelector('[data-add-item]').addEventListener('click', () => {
      itemsEl.appendChild(itemRow({ desc: '', qtyMilli: 1000, unitMinor: 0 }));
      recalc();
    });
    el.querySelector('[data-cancel]').addEventListener('click', closeModal);
    recalc();

    form.addEventListener('submit', async e => {
      e.preventDefault();
      errorEl.textContent = '';
      const d = readDoc();
      const fail = msg => { errorEl.textContent = msg; };
      if (!form.clientId.value) return fail(L('اختر العميل أولًا.', 'Choose a client first.'));
      if (!form.number.value.trim()) return fail(L('الرقم مطلوب.', 'Number is required.'));
      const items = [];
      for (const i of d.items) {
        if (!i.desc && !i.unitMinor) continue;
        if (!i.desc) return fail(L('كل بند يحتاج وصفًا.', 'Every item needs a description.'));
        if (i.qtyMilli === null || i.qtyMilli <= 0) return fail(L('كمية غير صالحة في أحد البنود.', 'Invalid quantity in an item.'));
        if (i.unitMinor === null || i.unitMinor < 0) return fail(L('سعر غير صالح في أحد البنود.', 'Invalid price in an item.'));
        items.push({ desc: i.desc, qtyMilli: i.qtyMilli, unitMinor: i.unitMinor });
      }
      if (!items.length) return fail(L('أضف بندًا واحدًا على الأقل.', 'Add at least one item.'));
      if (d.discountValue === null || d.discountValue < 0) return fail(L('قيمة الخصم غير صالحة.', 'Invalid discount value.'));
      if (d.discountType === 'percent' && d.discountValue > 10000) return fail(L('نسبة الخصم لا تتجاوز 100%.', 'Discount percent cannot exceed 100%.'));
      if (d.taxBps === null) return fail(L('نسبة الضريبة غير صالحة.', 'Invalid tax percent.'));

      const saved = {
        ...doc,
        clientId: form.clientId.value,
        projectId: form.projectId.value || null,
        number: form.number.value.trim(),
        currency: d.currency, items,
        discountType: d.discountType, discountValue: d.discountValue || 0,
        taxBps: d.taxBps || 0, status: form.status.value,
        notes: form.notes.value.trim(),
        createdAt: doc.createdAt || Date.now(), updatedAt: Date.now(),
      };
      const ts = form.date.value ? parseDateInput(form.date.value) : null;
      if (quote) saved.validUntil = ts; else saved.dueAt = ts;
      if (!quote) {
        const total = calcDoc(saved).total;
        const paid = paidInInvoiceCurrency(saved, payments, settings);
        if (total > 0 && paid >= total) saved.status = 'paid';
        else if (paid > 0) saved.status = 'partial';
      }
      Object.assign(saved, calcDoc(saved), { totalMinor: calcDoc(saved).total });
      await db.put(docKind, saved);
      if (!existing) await bumpSeq(docKind);
      await load();
      closeModal();
      drawBody();
      toast(L('تم الحفظ', 'Saved'));
    });
  }

  function openPayments(invoice) {
    const total = calcDoc(invoice).total;
    const el = openModal(`
    <div class="card" style="max-width:760px">
      <h2>${L('دفعات الفاتورة', 'Invoice payments')} ${esc(invoice.number || '')}</h2>
      <div data-summary></div>
      <div data-list style="margin:1rem 0"></div>
      <form data-form>
        <h3>${L('إضافة دفعة', 'Add payment')}</h3>
        <div class="grid">
          <label class="label">${L('المبلغ', 'Amount')} *
            <input class="input" name="amount" inputmode="decimal" required></label>
          <label class="label">${L('العملة', 'Currency')}
            <select class="select" name="currency">
              ${CURRENCIES.map(c => `<option value="${c}" ${c === invoice.currency ? 'selected' : ''}>${c}</option>`).join('')}
            </select></label>
          <label class="label">${L('سعر الصرف إلى العملة الأساسية', 'Rate to base currency')}
            <input class="input" name="rate" inputmode="decimal" value="${rateStr(rateFor(invoice.currency, settings))}">
            <span class="muted">${L('قيمة وحدة واحدة بالعملة الأساسية', 'Value of 1 unit in base currency')} (${esc(settings.baseCurrency || 'USD')})</span></label>
          <label class="label">${L('التاريخ', 'Date')}
            <input class="input" type="date" name="paidAt" value="${esc(dateInputValue(Date.now()))}"></label>
          <label class="label">${L('طريقة الدفع', 'Method')}
            <select class="select" name="method">
              ${METHODS.map(m => `<option value="${m}">${esc(methodLabel(m))}</option>`).join('')}
            </select></label>
          <label class="label">${L('ملاحظة', 'Note')}
            <input class="input" name="note"></label>
        </div>
        <p data-error style="color:var(--danger,#c0392b)"></p>
        <div class="row" style="gap:.5rem;justify-content:flex-end">
          <button type="button" class="btn btn-ghost" data-close>${L('إغلاق', 'Close')}</button>
          <button type="submit" class="btn btn-primary">${L('إضافة الدفعة', 'Add payment')}</button>
        </div>
      </form>
    </div>`);
    const form = el.querySelector('[data-form]');
    const summaryEl = el.querySelector('[data-summary]');
    const listEl = el.querySelector('[data-list]');
    const errorEl = el.querySelector('[data-error]');

    function refresh() {
      const paid = paidInInvoiceCurrency(invoice, payments, settings);
      const remaining = Math.max(0, total - paid);
      const st = effectiveStatus(invoice, payments, settings);
      summaryEl.innerHTML = `<div class="grid">
        <div class="stat card"><div class="muted">${L('الإجمالي', 'Total')}</div><strong>${esc(fmtMoney(total, invoice.currency))}</strong></div>
        <div class="stat card"><div class="muted">${L('المدفوع', 'Paid')}</div><strong>${esc(fmtMoney(paid, invoice.currency))}</strong></div>
        <div class="stat card"><div class="muted">${L('المتبقي', 'Remaining')}</div><strong>${esc(fmtMoney(remaining, invoice.currency))}</strong></div>
        <div class="stat card"><div class="muted">${L('الحالة', 'Status')}</div><span class="badge badge-${esc(st)}">${esc(statusLabel('invoices', st))}</span></div>
      </div>`;
      const list = paymentsOf(payments, invoice.id);
      listEl.innerHTML = list.length ? `<table class="table"><thead><tr>
        <th>${L('التاريخ', 'Date')}</th><th>${L('المبلغ', 'Amount')}</th><th>${L('بالأساسية', 'In base')}</th>
        <th>${L('الطريقة', 'Method')}</th><th>${L('ملاحظة', 'Note')}</th><th></th></tr></thead>
        <tbody>${list.map(p => `<tr>
          <td>${p.paidAt ? esc(fmtDate(p.paidAt)) : '—'}</td>
          <td><strong>${esc(fmtMoney(p.amountMinor, p.currency))}</strong></td>
          <td>${esc(fmtMoney(convertMinor(p.amountMinor || 0, p.rateScaled || rateFor(p.currency, settings)), settings.baseCurrency || 'USD'))}</td>
          <td>${esc(methodLabel(p.method))}</td>
          <td>${esc(p.note || '')}</td>
          <td><button type="button" class="btn btn-danger" data-del-pay="${esc(p.id)}">${L('حذف', 'Delete')}</button></td>
        </tr>`).join('')}</tbody></table>`
        : `<p class="muted">${L('لا دفعات بعد.', 'No payments yet.')}</p>`;
      listEl.querySelectorAll('[data-del-pay]').forEach(btn => {
        btn.addEventListener('click', async () => {
          if (!await confirmModal(L('حذف هذه الدفعة؟', 'Delete this payment?'))) { openPayments(invoice); return; }
          await db.del('payments', btn.dataset.delPay);
          await load();
          await syncInvoiceStatus(invoice);
          drawBody();
          openPayments(invoices.find(i => i.id === invoice.id) || invoice);
          toast(L('تم حذف الدفعة', 'Payment deleted'));
        });
      });
      const remainingInput = Math.max(0, total - paid);
      if (!form.amount.value) form.amount.value = moneyInputValue(remainingInput);
    }

    async function syncInvoiceStatus(inv) {
      const fresh = invoices.find(i => i.id === inv.id) || inv;
      const st = effectiveStatus(fresh, payments, settings);
      const stored = st === 'overdue' ? (paidInInvoiceCurrency(fresh, payments, settings) > 0 ? 'partial' : 'sent') : st;
      if (fresh.status !== stored) {
        fresh.status = stored;
        fresh.updatedAt = Date.now();
        await db.put('invoices', fresh);
      }
    }

    form.currency.addEventListener('change', () => {
      form.rate.value = rateStr(rateFor(form.currency.value, settings));
    });
    el.querySelector('[data-close]').addEventListener('click', closeModal);
    form.addEventListener('submit', async e => {
      e.preventDefault();
      errorEl.textContent = '';
      const amountMinor = parseMoney(form.amount.value);
      const rateScaled = parseRate(form.rate.value);
      if (amountMinor === null || amountMinor <= 0) { errorEl.textContent = L('مبلغ غير صالح.', 'Invalid amount.'); return; }
      if (rateScaled === null || rateScaled <= 0) { errorEl.textContent = L('سعر صرف غير صالح.', 'Invalid exchange rate.'); return; }
      const payment = {
        id: uid(), invoiceId: invoice.id, amountMinor,
        currency: form.currency.value, rateScaled,
        paidAt: form.paidAt.value ? parseDateInput(form.paidAt.value) : Date.now(),
        method: form.method.value, note: form.note.value.trim(),
        createdAt: Date.now(),
      };
      await db.put('payments', payment);
      await load();
      await syncInvoiceStatus(invoice);
      form.amount.value = '';
      form.note.value = '';
      refresh();
      drawBody();
      toast(L('تمت إضافة الدفعة', 'Payment added'));
    });
    refresh();
  }

  function openPrint(doc) {
    const quote = kind === 'quotes';
    const t = calcDoc(doc);
    const client = clients.find(c => c.id === doc.clientId);
    const paid = quote ? 0 : paidInInvoiceCurrency(doc, payments, settings);
    const remaining = Math.max(0, t.total - paid);
    const dateTs = quote ? doc.validUntil : doc.dueAt;
    const docHtml = `
        <div class="row" style="justify-content:space-between;align-items:start">
          <div>
            <h1 style="margin:0">${esc(settings.studioName || 'StudioOS')}</h1>
            ${settings.studioEmail ? `<div class="muted" dir="ltr">${esc(settings.studioEmail)}</div>` : ''}
          </div>
          <div style="text-align:end">
            <h2 style="margin:0">${quote ? L('عرض سعر', 'Quotation') : L('فاتورة', 'Invoice')}</h2>
            <div><strong>${esc(doc.number || '')}</strong></div>
            <div class="muted">${L('التاريخ', 'Date')}: ${esc(fmtDate(doc.createdAt || Date.now()))}</div>
            ${dateTs ? `<div class="muted">${quote ? L('صالح حتى', 'Valid until') : L('تاريخ الاستحقاق', 'Due date')}: ${esc(fmtDate(dateTs))}</div>` : ''}
          </div>
        </div>
        <hr>
        <p><strong>${L('إلى', 'Billed to')}:</strong> ${esc(client?.name || '—')}${client?.company ? ' — ' + esc(client.company) : ''}
          ${client?.email ? `<br><span class="muted" dir="ltr">${esc(client.email)}</span>` : ''}
          ${client?.phone ? `<br><span class="muted" dir="ltr">${esc(client.phone)}</span>` : ''}
          ${doc.projectId ? `<br><span class="muted">${L('المشروع', 'Project')}: ${esc(projectTitle(doc.projectId))}</span>` : ''}
        </p>
        <table class="table" style="width:100%">
          <thead><tr><th>${L('الوصف', 'Description')}</th><th>${L('الكمية', 'Qty')}</th>
          <th>${L('سعر الوحدة', 'Unit price')}</th><th>${L('المجموع', 'Amount')}</th></tr></thead>
          <tbody>${(doc.items || []).map(i => `<tr>
            <td>${esc(i.desc)}</td><td>${esc(fmtQty(i.qtyMilli))}</td>
            <td>${esc(fmtMoney(i.unitMinor, doc.currency))}</td>
            <td>${esc(fmtMoney(lineTotal(i.qtyMilli, i.unitMinor), doc.currency))}</td></tr>`).join('')}
          </tbody>
        </table>
        <div style="margin-top:1rem;max-width:360px;margin-inline-start:auto">
          <div class="row" style="justify-content:space-between"><span>${L('المجموع الفرعي', 'Subtotal')}</span><span>${esc(fmtMoney(t.subtotal, doc.currency))}</span></div>
          ${t.discount ? `<div class="row" style="justify-content:space-between"><span>${L('الخصم', 'Discount')}</span><span>− ${esc(fmtMoney(t.discount, doc.currency))}</span></div>` : ''}
          ${t.tax ? `<div class="row" style="justify-content:space-between"><span>${L('الضريبة', 'Tax')} (${bpsToStr(doc.taxBps)}%)</span><span>+ ${esc(fmtMoney(t.tax, doc.currency))}</span></div>` : ''}
          <div class="row" style="justify-content:space-between;font-size:1.2em;border-top:2px solid currentColor;padding-top:.4rem">
            <strong>${L('الإجمالي', 'Total')}</strong><strong>${esc(fmtMoney(t.total, doc.currency))}</strong></div>
          ${!quote ? `
          <div class="row" style="justify-content:space-between"><span>${L('المدفوع', 'Paid')}</span><span>${esc(fmtMoney(paid, doc.currency))}</span></div>
          <div class="row" style="justify-content:space-between"><strong>${L('المتبقي', 'Balance due')}</strong><strong>${esc(fmtMoney(remaining, doc.currency))}</strong></div>` : ''}
        </div>
        ${doc.notes ? `<hr><p style="white-space:pre-wrap">${esc(doc.notes)}</p>` : ''}
        <p class="muted" style="text-align:center;margin-top:2rem">${L('شكرًا لتعاملكم معنا', 'Thank you for your business')} — ${esc(settings.studioName || 'StudioOS')}</p>`;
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

  container.querySelectorAll('[data-tab]').forEach(b => {
    b.addEventListener('click', () => { kind = b.dataset.tab; statusFilter = 'all'; drawBody(); });
  });
  container.querySelector('[data-new]').addEventListener('click', () => {
    if (!clients.length) { toast(L('أضف عميلًا أولًا من صفحة العملاء.', 'Add a client first from the Clients page.')); return; }
    openEditor(null);
  });
  container.querySelector('[data-search]').addEventListener('input', e => { search = e.target.value; drawBody(); });
  filterEl.addEventListener('change', e => { statusFilter = e.target.value; drawBody(); });

  drawBody();
}
