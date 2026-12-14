// StudioOS — global search across all record types.
import { esc, fmtDate, fmtDateTime } from '../utils.js';
import { fmtMoney, calcDoc } from '../money.js';
import { L } from '../i18n.js';
import { db } from '../db.js';

function highlight(text, q) {
  const s = String(text ?? '');
  if (!q) return esc(s);
  const lower = s.toLowerCase();
  const needle = q.toLowerCase();
  let out = '', i = 0;
  while (i < s.length) {
    const idx = lower.indexOf(needle, i);
    if (idx === -1) { out += esc(s.slice(i)); break; }
    out += esc(s.slice(i, idx)) + '<mark>' + esc(s.slice(idx, idx + needle.length)) + '</mark>';
    i = idx + needle.length;
  }
  return out;
}
const matches = (q, fields) =>
  fields.some(v => String(v ?? '').toLowerCase().includes(q));

export async function render(container, ctx) {
  let q = String(ctx.query?.get?.('q') || ctx.query?.q || '').trim();
  const [clients, projects, tasks, invoices, quotes, expenses, posts, contracts] =
    await Promise.all([
      db.all('clients'), db.all('projects'), db.all('tasks'), db.all('invoices'),
      db.all('quotes'), db.all('expenses'), db.all('posts'), db.all('contracts'),
    ]);
  const clientName = id => clients.find(c => c.id === id)?.name || '';
  const projectTitle = id => projects.find(p => p.id === id)?.title || '';

  container.innerHTML = `
    <h1>${L('البحث الشامل', 'Global Search')}</h1>
    <form data-form class="row" style="gap:.5rem;margin:.75rem 0">
      <input class="input" data-input type="search" value="${esc(q)}"
        placeholder="${L('ابحث عن عميل، مشروع، مهمة، فاتورة، عرض، مصروف، منشور، عقد…',
          'Search clients, projects, tasks, invoices, quotes, expenses, posts, contracts…')}"
        style="flex:1">
      <button type="submit" class="btn btn-primary">${L('بحث', 'Search')}</button>
    </form>
    <div data-results></div>`;

  const resultsEl = container.querySelector('[data-results]');
  const input = container.querySelector('[data-input]');

  function collect(query) {
    const needle = query.toLowerCase();
    const results = [];
    for (const c of clients) {
      if (matches(needle, [c.name, c.company, c.email, c.phone, c.notes])) {
        results.push({
          type: L('عميل', 'Client'), href: '#/clients',
          title: c.name || '—',
          sub: [c.company, c.email, c.phone].filter(Boolean).join(' · '),
        });
      }
    }
    for (const p of projects) {
      if (matches(needle, [p.title, p.description, p.status, clientName(p.clientId)])) {
        results.push({
          type: L('مشروع', 'Project'), href: '#/project/' + encodeURIComponent(p.id),
          title: p.title || '—',
          sub: [clientName(p.clientId), p.status].filter(Boolean).join(' · '),
        });
      }
    }
    for (const t of tasks) {
      if (matches(needle, [t.title, t.description, t.status, projectTitle(t.projectId)])) {
        results.push({
          type: L('مهمة', 'Task'), href: t.projectId ? '#/project/' + encodeURIComponent(t.projectId) : '#/projects',
          title: t.title || '—',
          sub: [projectTitle(t.projectId), t.status,
            t.dueAt ? fmtDate(t.dueAt) : ''].filter(Boolean).join(' · '),
        });
      }
    }
    for (const inv of invoices) {
      if (matches(needle, [inv.number, inv.notes, inv.status, clientName(inv.clientId),
        ...(inv.items || []).map(i => i.desc)])) {
        results.push({
          type: L('فاتورة', 'Invoice'), href: '#/invoices',
          title: `${inv.number || '—'} — ${fmtMoney(calcDoc(inv).total, inv.currency)}`,
          sub: [clientName(inv.clientId), inv.status,
            inv.dueAt ? fmtDate(inv.dueAt) : ''].filter(Boolean).join(' · '),
        });
      }
    }
    for (const qt of quotes) {
      if (matches(needle, [qt.number, qt.notes, qt.status, clientName(qt.clientId),
        ...(qt.items || []).map(i => i.desc)])) {
        results.push({
          type: L('عرض سعر', 'Quote'), href: '#/quotes',
          title: `${qt.number || '—'} — ${fmtMoney(calcDoc(qt).total, qt.currency)}`,
          sub: [clientName(qt.clientId), qt.status,
            qt.validUntil ? fmtDate(qt.validUntil) : ''].filter(Boolean).join(' · '),
        });
      }
    }
    for (const e of expenses) {
      if (matches(needle, [e.title, e.category, e.note, e.notes, e.vendor, projectTitle(e.projectId)])) {
        results.push({
          type: L('مصروف', 'Expense'), href: '#/expenses',
          title: `${e.title || '—'} — ${fmtMoney(e.amountMinor, e.currency)}`,
          sub: [e.category, projectTitle(e.projectId),
            e.spentAt ? fmtDate(e.spentAt) : ''].filter(Boolean).join(' · '),
        });
      }
    }
    for (const p of posts) {
      if (matches(needle, [p.title, p.caption, p.content, p.platform, p.status, projectTitle(p.projectId)])) {
        results.push({
          type: L('منشور', 'Post'), href: '#/calendar',
          title: p.title || '—',
          sub: [p.platform, p.status,
            p.scheduledAt ? fmtDateTime(p.scheduledAt) : ''].filter(Boolean).join(' · '),
        });
      }
    }
    for (const c of contracts) {
      if (matches(needle, [c.title, c.body, c.status, clientName(c.clientId)])) {
        results.push({
          type: L('عقد', 'Contract'), href: '#/contracts',
          title: c.title || '—',
          sub: [clientName(c.clientId), c.status,
            c.createdAt ? fmtDate(c.createdAt) : ''].filter(Boolean).join(' · '),
        });
      }
    }
    return results;
  }

  function draw() {
    if (!q) {
      resultsEl.innerHTML = `<p class="muted">${L(
        'اكتب كلمة للبحث عبر العملاء والمشاريع والمهام والفواتير وعروض الأسعار والمصاريف والمنشورات والعقود.',
        'Type to search across clients, projects, tasks, invoices, quotes, expenses, posts, and contracts.')}</p>`;
      return;
    }
    const results = collect(q);
    resultsEl.innerHTML = `
      <p class="muted">${results.length} ${L('نتيجة عن', 'result(s) for')} «${esc(q)}»</p>
      ${results.length ? `<div class="grid">${results.map(r => `
        <a class="card" href="${esc(r.href)}" style="text-decoration:none;color:inherit;display:block">
          <span class="badge">${esc(r.type)}</span>
          <div style="margin-top:.4rem"><strong>${highlight(r.title, q)}</strong></div>
          ${r.sub ? `<div class="muted">${highlight(r.sub, q)}</div>` : ''}
        </a>`).join('')}</div>`
      : `<p class="muted">${L('لا نتائج مطابقة. جرّب كلمة أخرى.', 'No matching results. Try another word.')}</p>`}`;
  }

  let timer = null;
  input.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => { q = input.value.trim(); draw(); }, 150);
  });
  container.querySelector('[data-form]').addEventListener('submit', e => {
    e.preventDefault();
    q = input.value.trim();
    draw();
    if (ctx.navigate) ctx.navigate('#/search?q=' + encodeURIComponent(q));
  });

  draw();
  input.focus();
}
