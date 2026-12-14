import { esc, fmtDate, fmtDateTime } from '../utils.js';
import { fmtMoney, calcDoc } from '../money.js';
import { L, getLang } from '../i18n.js';
import { db } from '../db.js';
import { toast } from '../ui.js';
import { barChart } from '../charts.js';

function toBaseMinor(amountMinor, currency, settings, rateScaled) {
  const base = settings?.baseCurrency || 'USD';
  if (!currency || currency === base) return Math.round(amountMinor || 0);
  const rate = rateScaled || settings?.rates?.[currency];
  if (!rate) return Math.round(amountMinor || 0);
  return Math.round((amountMinor || 0) * rate / 1e6);
}
function docTotalMinor(doc) {
  try {
    const r = calcDoc(doc.items || [], doc.discountType, doc.discountValue, doc.taxBps);
    if (typeof r === 'number') return r;
    return r?.total ?? r?.grandTotal ?? r?.totalMinor ?? 0;
  } catch { return 0; }
}
function dur(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), sec = s % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}

export async function render(container, ctx) {
  const { settings, navigate, rerender } = ctx;
  const base = settings?.baseCurrency || 'USD';
  const [clients, projects, tasks, timeEntries, invoices, payments, expenses, posts] = await Promise.all([
    db.all('clients'), db.all('projects'), db.all('tasks'), db.all('timeEntries'),
    db.all('invoices'), db.all('payments'), db.all('expenses'), db.all('posts').catch(() => []),
  ]);
  const now = Date.now();
  const monthStart = new Date(); monthStart.setDate(1); monthStart.setHours(0, 0, 0, 0);
  const weekStart = new Date(); weekStart.setHours(0, 0, 0, 0);
  weekStart.setDate(weekStart.getDate() - ((weekStart.getDay() + 6) % 7)); // Monday

  const activeProjects = projects.filter(p => p.status !== 'done');
  const revenueBase = payments.reduce((s, p) => s + toBaseMinor(p.amountMinor, p.currency, settings, p.rateScaled), 0);
  const monthExpenses = expenses.filter(e => (e.spentAt || 0) >= monthStart.getTime())
    .reduce((s, e) => s + toBaseMinor(e.amountMinor, e.currency, settings, e.rateScaled), 0);
  const monthRevenue = payments.filter(p => (p.paidAt || 0) >= monthStart.getTime())
    .reduce((s, p) => s + toBaseMinor(p.amountMinor, p.currency, settings, p.rateScaled), 0);
  const profitMonth = monthRevenue - monthExpenses;
  const weekMs = timeEntries.reduce((s, t) => {
    const start = Math.max(t.startedAt || 0, weekStart.getTime());
    const end = t.endedAt || now;
    return s + Math.max(0, end - start) * ((t.startedAt || 0) < weekStart.getTime() && end < weekStart.getTime() ? 0 : 1);
  }, 0);
  const running = timeEntries.filter(t => !t.endedAt);
  const projById = new Map(projects.map(p => [p.id, p]));
  const clientById = new Map(clients.map(c => [c.id, c]));

  const followUps = clients.filter(c => !c.archived && c.nextFollowUpAt && c.nextFollowUpAt <= now + 864e5)
    .sort((a, b) => a.nextFollowUpAt - b.nextFollowUpAt);
  const deadlines = [
    ...activeProjects.filter(p => p.deadline).map(p => ({ at: p.deadline, title: p.title, kind: L('مشروع', 'Project'), hash: `#/project/${p.id}` })),
    ...tasks.filter(t => !t.done && t.dueAt).map(t => ({ at: t.dueAt, title: t.title, kind: L('مهمة', 'Task'), hash: `#/project/${t.projectId}` })),
    ...(posts || []).filter(p => p.scheduledAt && p.status !== 'published').map(p => ({ at: p.scheduledAt, title: p.title, kind: L('منشور', 'Post'), hash: '#/calendar' })),
  ].filter(d => d.at >= now - 864e5).sort((a, b) => a.at - b.at).slice(0, 8);

  const paidByInvoice = new Map();
  payments.forEach(p => paidByInvoice.set(p.invoiceId, (paidByInvoice.get(p.invoiceId) || 0) + p.amountMinor));
  const dueInvoices = invoices.filter(inv => !['paid', 'cancelled', 'draft'].includes(inv.status))
    .map(inv => ({ inv, total: docTotalMinor(inv), paid: paidByInvoice.get(inv.id) || 0 }))
    .filter(x => x.total - x.paid > 0)
    .sort((a, b) => (a.inv.dueAt || Infinity) - (b.inv.dueAt || Infinity)).slice(0, 8);

  // last 6 months revenue vs expenses (base currency, major units for chart)
  const labels = [], revVals = [], expVals = [];
  const locale = getLang() === 'ar' ? 'ar' : 'en';
  for (let i = 5; i >= 0; i--) {
    const d = new Date(); d.setDate(1); d.setHours(0, 0, 0, 0); d.setMonth(d.getMonth() - i);
    const next = new Date(d); next.setMonth(next.getMonth() + 1);
    labels.push(d.toLocaleDateString(locale, { month: 'short' }));
    revVals.push(payments.filter(p => p.paidAt >= d.getTime() && p.paidAt < next.getTime())
      .reduce((s, p) => s + toBaseMinor(p.amountMinor, p.currency, settings, p.rateScaled), 0) / 100);
    expVals.push(expenses.filter(e => e.spentAt >= d.getTime() && e.spentAt < next.getTime())
      .reduce((s, e) => s + toBaseMinor(e.amountMinor, e.currency, settings, e.rateScaled), 0) / 100);
  }

  const stat = (label, value, sub = '') => `
    <div class="card stat"><div class="muted">${esc(label)}</div>
    <div style="font-size:1.6rem;font-weight:700">${esc(value)}</div>
    ${sub ? `<div class="muted">${esc(sub)}</div>` : ''}</div>`;

  container.innerHTML = `
    <div class="row" style="justify-content:space-between;flex-wrap:wrap;gap:.5rem">
      <h1>${esc(settings?.studioName || 'StudioOS')} — ${esc(L('لوحة التحكم', 'Dashboard'))}</h1>
      <div class="row" style="gap:.5rem;flex-wrap:wrap">
        <button class="btn btn-primary" data-nav="#/clients">${esc(L('+ عميل', '+ Client'))}</button>
        <button class="btn btn-primary" data-nav="#/projects">${esc(L('+ مشروع', '+ Project'))}</button>
        <button class="btn" data-nav="#/invoices">${esc(L('فاتورة جديدة', 'New invoice'))}</button>
        <button class="btn" data-nav="#/time">${esc(L('تتبع الوقت', 'Time tracking'))}</button>
        <button class="btn" data-nav="#/expenses">${esc(L('مصروف', 'Expense'))}</button>
        <button class="btn" data-nav="#/calendar">${esc(L('منشور', 'Post'))}</button>
      </div>
    </div>

    ${running.length ? `<div class="card" style="border-inline-start:4px solid var(--accent,#6c5ce7)">
      <h3>⏱ ${esc(L('مؤقّتات جارية', 'Running timers'))}</h3>
      ${running.map(t => `<div class="row" style="justify-content:space-between;gap:.5rem;flex-wrap:wrap">
        <span><strong>${esc(projById.get(t.projectId)?.title || L('بدون مشروع', 'No project'))}</strong>
        ${t.note ? `— ${esc(t.note)}` : ''} <span class="muted">${esc(L('منذ', 'since'))} ${esc(fmtDateTime(t.startedAt))}</span></span>
        <span class="row" style="gap:.5rem"><strong data-timer="${esc(t.id)}" data-started="${t.startedAt}">${dur(now - t.startedAt)}</strong>
        <button class="btn btn-danger" data-stop="${esc(t.id)}">${esc(L('إيقاف', 'Stop'))}</button></span>
      </div>`).join('')}
    </div>` : ''}

    <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:1rem">
      ${stat(L('العملاء', 'Clients'), String(clients.filter(c => !c.archived).length), `${clients.filter(c => c.stage === 'won').length} ${L('مكسوب', 'won')}`)}
      ${stat(L('مشاريع نشطة', 'Active projects'), String(activeProjects.length), `${projects.filter(p => p.status === 'done').length} ${L('منجز', 'done')}`)}
      ${stat(L('إيرادات مدفوعة (الكل)', 'Paid revenue (all time)'), fmtMoney(revenueBase, base))}
      ${stat(L('إيرادات هذا الشهر', 'Revenue this month'), fmtMoney(monthRevenue, base))}
      ${stat(L('مصاريف هذا الشهر', 'Expenses this month'), fmtMoney(monthExpenses, base))}
      ${stat(L('ربح هذا الشهر', 'Profit this month'), fmtMoney(profitMonth, base))}
      ${stat(L('ساعات هذا الأسبوع', 'Hours this week'), (weekMs / 36e5).toFixed(1) + 'h')}
      ${stat(L('مهام مفتوحة', 'Open tasks'), String(tasks.filter(t => !t.done).length))}
    </div>

    <div class="card">
      <h3>${esc(L('الإيرادات مقابل المصاريف — آخر 6 أشهر', 'Revenue vs expenses — last 6 months'))} (${esc(base)})</h3>
      <div class="row" style="gap:1rem"><span><span style="display:inline-block;width:12px;height:12px;background:#00b894;border-radius:3px"></span> ${esc(L('إيرادات', 'Revenue'))}</span>
      <span><span style="display:inline-block;width:12px;height:12px;background:#e17055;border-radius:3px"></span> ${esc(L('مصاريف', 'Expenses'))}</span></div>
      <canvas id="dash-chart" style="width:100%;height:260px"></canvas>
      <div class="muted">${labels.map((l, i) => `${esc(l)}: ${esc(fmtMoney(Math.round(revVals[i] * 100), base))} / ${esc(fmtMoney(Math.round(expVals[i] * 100), base))}`).join(' · ')}</div>
    </div>

    <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:1rem">
      <div class="card"><h3>${esc(L('متابعات مستحقة', 'Follow-ups due'))}</h3>
        ${followUps.length ? followUps.map(c => `<div class="row" style="justify-content:space-between;gap:.5rem">
          <button class="btn btn-ghost" data-nav="#/clients">${esc(c.name)}</button>
          <span class="badge" style="${c.nextFollowUpAt < now ? 'background:#e17055;color:#fff' : ''}">${esc(fmtDate(c.nextFollowUpAt))}</span>
          <button class="btn" data-follow-done="${esc(c.id)}">${esc(L('تمت', 'Done'))}</button>
        </div>`).join('') : `<p class="muted">${esc(L('لا متابعات مستحقة 🎉', 'No follow-ups due 🎉'))}</p>`}
      </div>
      <div class="card"><h3>${esc(L('مواعيد قريبة', 'Upcoming deadlines'))}</h3>
        ${deadlines.length ? deadlines.map(d => `<div class="row" style="justify-content:space-between;gap:.5rem">
          <button class="btn btn-ghost" data-nav="${esc(d.hash)}">${esc(d.title)}</button>
          <span class="muted">${esc(d.kind)}</span>
          <span class="badge" style="${d.at < now ? 'background:#e17055;color:#fff' : ''}">${esc(fmtDate(d.at))}</span>
        </div>`).join('') : `<p class="muted">${esc(L('لا مواعيد قريبة', 'Nothing upcoming'))}</p>`}
      </div>
      <div class="card"><h3>${esc(L('فواتير مستحقة / متأخرة', 'Invoices due / overdue'))}</h3>
        ${dueInvoices.length ? dueInvoices.map(({ inv, total, paid }) => `<div class="row" style="justify-content:space-between;gap:.5rem">
          <button class="btn btn-ghost" data-nav="#/invoices">${esc(inv.number || inv.id)}</button>
          <span class="muted">${esc(clientById.get(inv.clientId)?.name || '')}</span>
          <strong>${esc(fmtMoney(total - paid, inv.currency))}</strong>
          <span class="badge" style="${inv.dueAt && inv.dueAt < now ? 'background:#e17055;color:#fff' : ''}">${inv.dueAt ? esc(fmtDate(inv.dueAt)) : '—'}</span>
        </div>`).join('') : `<p class="muted">${esc(L('لا فواتير مستحقة', 'No outstanding invoices'))}</p>`}
      </div>
    </div>`;

  container.querySelectorAll('[data-nav]').forEach(b => b.addEventListener('click', () => navigate(b.dataset.nav)));
  container.querySelectorAll('[data-stop]').forEach(b => b.addEventListener('click', async () => {
    const t = await db.get('timeEntries', b.dataset.stop);
    if (t && !t.endedAt) { t.endedAt = Date.now(); await db.put('timeEntries', t); toast(L('أُوقف المؤقّت', 'Timer stopped')); }
    rerender();
  }));
  container.querySelectorAll('[data-follow-done]').forEach(b => b.addEventListener('click', async () => {
    const c = await db.get('clients', b.dataset.followDone);
    if (c) { c.nextFollowUpAt = null; c.updatedAt = Date.now(); await db.put('clients', c); toast(L('أُنجزت المتابعة', 'Follow-up done')); }
    rerender();
  }));

  // Combined chart: draw revenue bars, then overlay expenses by reusing barChart on
  // interleaved series is confusing; instead draw grouped via two passes is not
  // supported, so show net-friendly interleaved labels.
  const canvas = container.querySelector('#dash-chart');
  if (canvas) {
    const gLabels = [], gValues = [], gColors = [];
    labels.forEach((l, i) => {
      gLabels.push(l, '');
      gValues.push(revVals[i], expVals[i]);
      gColors.push('#00b894', '#e17055');
    });
    requestAnimationFrame(() => { if (canvas.isConnected) barChart(canvas, { labels: gLabels, values: gValues, color: gColors, height: 260 }); });
  }
  const tick = setInterval(() => {
    const els = container.querySelectorAll('[data-timer]');
    if (!els.length || !container.isConnected) { clearInterval(tick); return; }
    els.forEach(el => { el.textContent = dur(Date.now() - Number(el.dataset.started)); });
  }, 1000);
  return () => clearInterval(tick);
}
