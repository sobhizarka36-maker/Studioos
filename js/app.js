/* StudioOS app shell: bootstrap, navigation, hash router, global search,
 * generated notifications, language/theme toggles, service worker. */
import { db, initDB } from './db.js';
import { seedIfEmpty } from './seed.js';
import { getLang, setLang, L, t } from './i18n.js';
import { esc, fmtDate, dateInputValue } from './utils.js';
import { calcDoc, fmtMoney } from './money.js';
import { openModal, closeModal, toast } from './ui.js';

/* ------------------------------- icons ------------------------------- */

const icon = (paths) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;

const ICONS = {
  dashboard: icon('<rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/>'),
  clients: icon('<circle cx="9" cy="8" r="3.5"/><path d="M3 20c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5"/><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8"/><path d="M18.4 14.8c1.6.8 2.6 2.5 2.6 5.2"/>'),
  projects: icon('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v11M15 4v7"/>'),
  time: icon('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.2 2"/>'),
  quotes: icon('<path d="M7 3h7l4 4v14H7z"/><path d="M14 3v4h4"/><path d="M10 12h5M10 16h5"/>'),
  invoices: icon('<path d="M6 3h12v18l-2-1.5L14 21l-2-1.5L10 21l-2-1.5L6 21z"/><path d="M9.5 8h5M9.5 12h5"/>'),
  expenses: icon('<rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10h18"/><circle cx="16.5" cy="14.8" r="1" fill="currentColor"/>'),
  calendar: icon('<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>'),
  contracts: icon('<path d="M7 3h7l4 4v14H7z"/><path d="M14 3v4h4"/><path d="M9.5 17.5c1.8 0 1.8-4.5 3.5-4.5s1.7 2.7 3.5 2.7"/>'),
  settings: icon('<path d="M4 7h9M17.5 7H20M4 17h3.5M12 17h8"/><circle cx="15" cy="7" r="2.2"/><circle cx="9.5" cy="17" r="2.2"/>'),
  search: icon('<circle cx="11" cy="11" r="7"/><path d="m20 20-3.8-3.8"/>'),
  bell: icon('<path d="M18 9a6 6 0 1 0-12 0c0 6-2.5 7-2.5 7h17S18 15 18 9"/><path d="M10 20a2.2 2.2 0 0 0 4 0"/>'),
  sun: icon('<circle cx="12" cy="12" r="4"/><path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.6 4.6l1.8 1.8M17.6 17.6l1.8 1.8M19.4 4.6l-1.8 1.8M6.4 17.6l-1.8 1.8"/>'),
  moon: icon('<path d="M20.5 14.5A8.5 8.5 0 1 1 9.5 3.5a7 7 0 0 0 11 11z"/>'),
  more: icon('<rect x="3.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.5"/>'),
};

const NAV = [
  { key: 'dashboard', hash: '#/' },
  { key: 'clients', hash: '#/clients' },
  { key: 'projects', hash: '#/projects' },
  { key: 'time', hash: '#/time' },
  { key: 'quotes', hash: '#/quotes' },
  { key: 'invoices', hash: '#/invoices' },
  { key: 'expenses', hash: '#/expenses' },
  { key: 'calendar', hash: '#/calendar' },
  { key: 'contracts', hash: '#/contracts' },
  { key: 'settings', hash: '#/settings' },
];

const BOTTOM_KEYS = ['dashboard', 'clients', 'projects', 'time'];

/* ------------------------------- state ------------------------------- */

const DEFAULT_SETTINGS = {
  id: 'app',
  lang: 'ar',
  theme: 'dark',
  baseCurrency: 'USD',
  rates: { EUR: 1080000, SYP: 75 },
  studioName: 'StudioOS',
  studioEmail: '',
  invoiceSeq: 100,
  quoteSeq: 200,
};

let settings = { ...DEFAULT_SETTINGS };
let notifications = [];
let renderToken = 0;

async function loadSettings() {
  const stored = await db.get('settings', 'app');
  settings = { ...DEFAULT_SETTINGS, ...(stored || {}), id: 'app' };
  if (!settings.rates || typeof settings.rates !== 'object') {
    settings.rates = { ...DEFAULT_SETTINGS.rates };
  }
  return settings;
}

async function saveSettings(patch) {
  settings = { ...settings, ...patch, id: 'app', updatedAt: Date.now() };
  await db.put('settings', settings);
  return settings;
}

function applySettings() {
  const theme = settings.theme === 'light' ? 'light' : 'dark';
  document.documentElement.dataset.theme = theme;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', theme === 'light' ? '#f4f6fb' : '#0b0f14');
  setLang(settings.lang === 'en' || settings.lang === 'ar' ? settings.lang : getLang());
}

/* ------------------------------- routing ------------------------------- */

function parseRoute() {
  const raw = location.hash.replace(/^#/, '') || '/';
  const [pathPart, queryPart = ''] = raw.split('?');
  const segments = pathPart.split('/').filter(Boolean).map(decodeURIComponent);
  return { segments, query: new URLSearchParams(queryPart) };
}

function routeTarget(segments) {
  const [head, param] = segments;
  switch (head) {
    case undefined:
      return { name: 'dashboard', view: 'dashboard', navKey: 'dashboard', params: {} };
    case 'clients':
      return { name: 'clients', view: 'clients', navKey: 'clients', params: {} };
    case 'projects':
      return { name: 'projects', view: 'projects', navKey: 'projects', params: {} };
    case 'project':
      return { name: 'project', view: 'project', navKey: 'projects', params: { id: param || '' } };
    case 'time':
      return { name: 'time', view: 'time', navKey: 'time', params: {} };
    case 'quotes':
      return { name: 'quotes', view: 'billing', navKey: 'quotes', params: {}, type: 'quote' };
    case 'invoices':
      return { name: 'invoices', view: 'billing', navKey: 'invoices', params: {}, type: 'invoice' };
    case 'expenses':
      return { name: 'expenses', view: 'expenses', navKey: 'expenses', params: {} };
    case 'calendar':
      return { name: 'calendar', view: 'calendar', navKey: 'calendar', params: {} };
    case 'contracts':
      return { name: 'contracts', view: 'contracts', navKey: 'contracts', params: {} };
    case 'settings':
      return { name: 'settings', view: 'settings', navKey: 'settings', params: {} };
    case 'search':
      return { name: 'search', view: 'search', navKey: 'search', params: {} };
    default:
      return { name: 'not-found', view: null, navKey: '', params: {} };
  }
}

export function navigate(hash) {
  const target = hash.startsWith('#') ? hash : `#${hash.startsWith('/') ? hash : `/${hash}`}`;
  if (location.hash === target) {
    renderRoute();
  } else {
    location.hash = target;
  }
}

export async function rerender() {
  await loadSettings();
  applySettings();
  buildShell();
  await renderRoute();
}

function updateActiveNav(navKey) {
  document.querySelectorAll('[data-nav-key]').forEach((el) => {
    el.classList.toggle('active', el.dataset.navKey === navKey);
  });
  const item = NAV.find((n) => n.key === navKey);
  const studio = settings.studioName || 'StudioOS';
  document.title = item ? `${t(item.key)} · ${studio}` : studio;
}

async function renderRoute() {
  const token = ++renderToken;
  const { segments, query } = parseRoute();
  const target = routeTarget(segments);
  const container = document.getElementById('view');
  if (!container) return;
  updateActiveNav(target.navKey);

  // Keep the header search box in sync when landing on search results.
  const searchInput = document.getElementById('global-search');
  if (searchInput && target.name === 'search') {
    searchInput.value = query.get('q') || '';
  }

  refreshNotifications().catch(() => {});

  if (!target.view) {
    container.innerHTML = `
      <div class="empty-state">
        <div class="empty-icon">🧭</div>
        <h3>${esc(L('الصفحة غير موجودة', 'Page not found'))}</h3>
        <p>${esc(L('الرابط الذي فتحته لا يقود إلى أي قسم.', 'That link does not lead anywhere.'))}</p>
        <a class="btn btn-primary" href="#/">${esc(t('dashboard'))}</a>
      </div>`;
    return;
  }

  const spinnerTimer = setTimeout(() => {
    if (token === renderToken) container.innerHTML = '<div class="spinner" role="status"></div>';
  }, 150);

  try {
    const mod = await import(`./views/${target.view}.js`);
    if (token !== renderToken) return;
    clearTimeout(spinnerTimer);
    container.innerHTML = '';
    window.scrollTo({ top: 0 });
    await mod.render(container, {
      params: target.params,
      query,
      navigate,
      rerender,
      settings,
      type: target.type,
      route: target.name,
    });
  } catch (err) {
    if (token !== renderToken) return;
    clearTimeout(spinnerTimer);
    console.error(`[StudioOS] Failed to render ${target.name}:`, err);
    container.innerHTML = `
      <div class="error-card">
        <h3>${esc(L('حدث خطأ أثناء تحميل الصفحة', 'Something went wrong loading this page'))}</h3>
        <p class="muted">${esc(err && err.message ? err.message : String(err))}</p>
        <div class="row" style="justify-content:center">
          <button type="button" class="btn btn-primary" id="route-retry">${esc(L('إعادة المحاولة', 'Retry'))}</button>
          <a class="btn" href="#/">${esc(t('dashboard'))}</a>
        </div>
      </div>`;
    const retry = document.getElementById('route-retry');
    if (retry) retry.addEventListener('click', () => rerender());
  }
}

/* ---------------------------- notifications ---------------------------- */

function buildCandidates(clients, projects, invoices, payments) {
  const now = Date.now();
  const endOfToday = new Date();
  endOfToday.setHours(23, 59, 59, 999);
  const inThreeDays = now + 3 * 86400000;
  const candidates = [];

  for (const client of clients) {
    if (!client.nextFollowUpAt || client.stage === 'lost') continue;
    if (client.nextFollowUpAt > endOfToday.getTime()) continue;
    const overdue = client.nextFollowUpAt < now - 86400000;
    candidates.push({
      id: `n-follow-${client.id}-${dateInputValue(client.nextFollowUpAt)}`,
      type: 'follow-up',
      sourceId: client.id,
      title: overdue
        ? L(`متابعة متأخرة: ${client.name}`, `Overdue follow-up: ${client.name}`)
        : L(`متابعة مستحقة: ${client.name}`, `Follow-up due: ${client.name}`),
      body: [client.company, fmtDate(client.nextFollowUpAt)].filter(Boolean).join(' · '),
      link: '#/clients',
      dueAt: client.nextFollowUpAt,
    });
  }

  for (const project of projects) {
    if (!project.deadline || project.status === 'done') continue;
    if (project.deadline > inThreeDays) continue;
    const overdue = project.deadline < now;
    candidates.push({
      id: `n-project-${project.id}-${dateInputValue(project.deadline)}`,
      type: 'project-due',
      sourceId: project.id,
      title: overdue
        ? L(`مشروع متأخر: ${project.title}`, `Project overdue: ${project.title}`)
        : L(`موعد مشروع قريب: ${project.title}`, `Project due soon: ${project.title}`),
      body: fmtDate(project.deadline),
      link: `#/project/${encodeURIComponent(project.id)}`,
      dueAt: project.deadline,
    });
  }

  const paidByInvoice = new Map();
  for (const payment of payments) {
    paidByInvoice.set(
      payment.invoiceId,
      (paidByInvoice.get(payment.invoiceId) || 0) + (Number(payment.amountMinor) || 0),
    );
  }

  for (const invoice of invoices) {
    if (!invoice.dueAt || invoice.dueAt >= now) continue;
    if (['paid', 'cancelled', 'draft'].includes(invoice.status)) continue;
    const total =
      typeof invoice.total === 'number' ? invoice.total : calcDoc(invoice).total;
    const balance = total - (paidByInvoice.get(invoice.id) || 0);
    if (balance <= 0) continue;
    candidates.push({
      id: `n-invoice-${invoice.id}-${dateInputValue(invoice.dueAt)}`,
      type: 'invoice-overdue',
      sourceId: invoice.id,
      title: L(
        `فاتورة متأخرة ${invoice.number || ''}`.trim(),
        `Overdue invoice ${invoice.number || ''}`.trim(),
      ),
      body: `${fmtMoney(balance, invoice.currency || 'USD')} · ${fmtDate(invoice.dueAt)}`,
      link: '#/invoices',
      dueAt: invoice.dueAt,
    });
  }

  return candidates;
}

/**
 * Regenerate notifications from due follow-ups, project deadlines and
 * overdue invoices. Read state survives regeneration via deterministic ids;
 * stale generated notifications are removed.
 */
async function refreshNotifications() {
  const [clients, projects, invoices, payments, existing] = await Promise.all([
    db.all('clients'),
    db.all('projects'),
    db.all('invoices'),
    db.all('payments'),
    db.all('notifications'),
  ]);
  const candidates = buildCandidates(clients, projects, invoices, payments);
  const existingById = new Map(existing.map((n) => [n.id, n]));
  const candidateIds = new Set(candidates.map((c) => c.id));
  const now = Date.now();

  for (const candidate of candidates) {
    const prev = existingById.get(candidate.id);
    if (!prev) {
      await db.put('notifications', {
        ...candidate,
        generated: true,
        read: false,
        createdAt: now,
        updatedAt: now,
      });
    } else if (
      prev.title !== candidate.title ||
      prev.body !== candidate.body ||
      prev.link !== candidate.link
    ) {
      await db.put('notifications', { ...prev, ...candidate, updatedAt: now });
    }
  }

  for (const old of existing) {
    if (old.generated && !candidateIds.has(old.id)) {
      await db.del('notifications', old.id);
    }
  }

  notifications = (await db.all('notifications')).sort(
    (a, b) => (a.dueAt || a.createdAt || 0) - (b.dueAt || b.createdAt || 0),
  );
  updateBadge();
  return notifications;
}

function updateBadge() {
  const badge = document.getElementById('notif-badge');
  if (!badge) return;
  const unread = notifications.filter((n) => !n.read).length;
  badge.textContent = unread > 99 ? '99+' : String(unread);
  badge.hidden = unread === 0;
}

async function openNotifications() {
  await refreshNotifications().catch(() => {});
  const list = notifications.length
    ? notifications
        .map(
          (n) => `
          <button type="button" class="notif-item ${n.read ? 'read' : ''}" data-notif="${esc(n.id)}">
            <span class="notif-dot" aria-hidden="true"></span>
            <span style="flex:1;min-width:0">
              <span class="bold" style="display:block">${esc(n.title || '')}</span>
              <span class="muted small" style="display:block">${esc(n.body || '')}</span>
            </span>
          </button>`,
        )
        .join('')
    : `<div class="empty-state">
         <div class="empty-icon">🔔</div>
         <p>${esc(L('لا إشعارات حاليًا. كل شيء تحت السيطرة.', 'No notifications. Everything is under control.'))}</p>
       </div>`;

  const dialog = openModal(`
    <div class="modal-header">
      <h2>${esc(t('notifications'))}</h2>
      ${notifications.some((n) => !n.read)
        ? `<button type="button" class="btn btn-ghost btn-sm" id="notif-read-all">${esc(L('تحديد الكل كمقروء', 'Mark all read'))}</button>`
        : ''}
      <button type="button" class="icon-btn" data-close aria-label="${esc(t('close'))}">×</button>
    </div>
    <div class="modal-body">${list}</div>`);

  dialog.querySelectorAll('[data-notif]').forEach((el) => {
    el.addEventListener('click', async () => {
      const notif = notifications.find((n) => n.id === el.dataset.notif);
      if (!notif) return;
      if (!notif.read) {
        notif.read = true;
        await db.put('notifications', { ...notif, updatedAt: Date.now() }).catch(() => {});
        updateBadge();
      }
      closeModal();
      if (notif.link) navigate(notif.link);
    });
  });

  const readAll = dialog.querySelector('#notif-read-all');
  if (readAll) {
    readAll.addEventListener('click', async () => {
      for (const notif of notifications) {
        if (!notif.read) {
          notif.read = true;
          await db.put('notifications', { ...notif, updatedAt: Date.now() }).catch(() => {});
        }
      }
      updateBadge();
      openNotifications();
    });
  }
}

/* ------------------------------- shell ------------------------------- */

function brandHtml() {
  const name = settings.studioName || 'StudioOS';
  const initial = esc(String(name).trim().charAt(0).toUpperCase() || 'S');
  return `<a class="brand" href="#/" aria-label="${esc(name)}">
    <span class="brand-mark" aria-hidden="true">${initial}</span>
    <span class="brand-name">${esc(name)}</span>
  </a>`;
}

function buildShell() {
  const topbar = document.getElementById('topbar');
  const sidebar = document.getElementById('sidebar');
  const bottomNav = document.getElementById('bottom-nav');
  const lang = getLang();
  const theme = settings.theme === 'light' ? 'light' : 'dark';

  if (topbar) {
    topbar.innerHTML = `
      ${brandHtml()}
      <form class="search-box" id="global-search-form" role="search">
        ${ICONS.search}
        <input id="global-search" type="search" autocomplete="off"
          placeholder="${esc(L('ابحث عن عميل، مشروع، فاتورة…', 'Search clients, projects, invoices…'))}"
          aria-label="${esc(t('search'))}">
      </form>
      <button type="button" class="icon-btn" id="notif-btn" aria-label="${esc(t('notifications'))}">
        ${ICONS.bell}<span class="notif-badge" id="notif-badge" hidden>0</span>
      </button>
      <button type="button" class="icon-btn" id="lang-btn"
        aria-label="${esc(lang === 'ar' ? 'Switch to English' : 'التبديل إلى العربية')}"
        title="${esc(lang === 'ar' ? 'English' : 'العربية')}">${lang === 'ar' ? 'EN' : 'ع'}</button>
      <button type="button" class="icon-btn" id="theme-btn"
        aria-label="${esc(theme === 'dark' ? L('الوضع الفاتح', 'Light mode') : L('الوضع الداكن', 'Dark mode'))}">
        ${theme === 'dark' ? ICONS.sun : ICONS.moon}
      </button>`;

    document.getElementById('global-search-form').addEventListener('submit', (event) => {
      event.preventDefault();
      const q = document.getElementById('global-search').value.trim();
      navigate(q ? `#/search?q=${encodeURIComponent(q)}` : '#/search');
    });
    document.getElementById('notif-btn').addEventListener('click', openNotifications);
    document.getElementById('lang-btn').addEventListener('click', async () => {
      const next = getLang() === 'ar' ? 'en' : 'ar';
      await saveSettings({ lang: next });
      setLang(next);
      await rerender();
    });
    document.getElementById('theme-btn').addEventListener('click', async () => {
      const next = settings.theme === 'light' ? 'dark' : 'light';
      await saveSettings({ theme: next });
      applySettings();
      await rerender();
    });
  }

  if (sidebar) {
    sidebar.innerHTML = `
      ${brandHtml()}
      ${NAV.map(
        (item) => `
        <a class="nav-link" href="${item.hash}" data-nav-key="${item.key}">
          ${ICONS[item.key]}<span>${esc(t(item.key))}</span>
        </a>`,
      ).join('')}
      <div class="sidebar-footer">${esc(
        L('بياناتك محفوظة محليًا على جهازك', 'Your data stays on this device'),
      )}</div>`;
  }

  if (bottomNav) {
    const primary = NAV.filter((item) => BOTTOM_KEYS.includes(item.key));
    bottomNav.innerHTML = `
      ${primary
        .map(
          (item) => `
        <a href="${item.hash}" data-nav-key="${item.key}">
          ${ICONS[item.key]}<span>${esc(t(item.key))}</span>
        </a>`,
        )
        .join('')}
      <button type="button" id="more-btn" aria-label="${esc(L('المزيد', 'More'))}">
        ${ICONS.more}<span>${esc(L('المزيد', 'More'))}</span>
      </button>`;

    document.getElementById('more-btn').addEventListener('click', () => {
      const dialog = openModal(`
        <div class="modal-header">
          <h2>${esc(settings.studioName || 'StudioOS')}</h2>
          <button type="button" class="icon-btn" data-close aria-label="${esc(t('close'))}">×</button>
        </div>
        <div class="modal-body">
          <div class="more-grid">
            ${NAV.map(
              (item) => `
              <a href="${item.hash}">${ICONS[item.key]}<span>${esc(t(item.key))}</span></a>`,
            ).join('')}
          </div>
        </div>`);
      dialog.querySelectorAll('a').forEach((a) =>
        a.addEventListener('click', () => closeModal()),
      );
    });
  }

  updateBadge();
}

/* ----------------------------- bootstrap ----------------------------- */

async function bootstrap() {
  await initDB();
  await seedIfEmpty();
  await loadSettings();
  applySettings();
  buildShell();
  window.addEventListener('hashchange', renderRoute);
  await renderRoute();

  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    navigator.serviceWorker.register('./sw.js').catch((err) => {
      console.warn('[StudioOS] Service worker registration failed:', err);
    });
  }
}

bootstrap().catch((err) => {
  console.error('[StudioOS] Bootstrap failed:', err);
  const container = document.getElementById('view');
  if (container) {
    container.innerHTML = `
      <div class="error-card">
        <h3>${esc(L('تعذر بدء StudioOS', 'StudioOS could not start'))}</h3>
        <p class="muted">${esc(err && err.message ? err.message : String(err))}</p>
        <button type="button" class="btn btn-primary" onclick="location.reload()">
          ${esc(L('إعادة التحميل', 'Reload'))}
        </button>
      </div>`;
  }
  toast(L('تعذر بدء التطبيق', 'The app could not start'), 'error');
});
