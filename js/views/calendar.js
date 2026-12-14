// StudioOS — content calendar (social posts).
import { esc, uid, fmtDateTime } from '../utils.js';
import { L, getLang } from '../i18n.js';
import { db } from '../db.js';
import { toast, openModal, closeModal, confirmDialog } from '../ui.js';

const PLATFORMS = ['instagram', 'facebook', 'x', 'linkedin', 'tiktok'];
const PLATFORM_META = {
  instagram: { label: 'Instagram', color: '#e84393' },
  facebook: { label: 'Facebook', color: '#0984e3' },
  x: { label: 'X', color: '#636e72' },
  linkedin: { label: 'LinkedIn', color: '#0652dd' },
  tiktok: { label: 'TikTok', color: '#00cec9' },
};
const STATUSES = ['idea', 'draft', 'scheduled', 'published'];

function statusLabel(s) {
  const map = {
    idea: L('فكرة', 'Idea'), draft: L('مسودة', 'Draft'),
    scheduled: L('مجدول', 'Scheduled'), published: L('منشور', 'Published'),
  };
  return map[s] || s;
}
function platformLabel(p) { return PLATFORM_META[p]?.label || p; }
function pad(n) { return String(n).padStart(2, '0'); }
function dateTimeInputValue(ts) {
  const d = new Date(ts);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
const confirmModal = msg => confirmDialog(msg);

export async function render(container, ctx) {
  let posts = [], projects = [];
  const today = new Date();
  let viewYear = today.getFullYear(), viewMonth = today.getMonth();
  let platformFilter = 'all', statusFilter = 'all';

  async function load() {
    [posts, projects] = await Promise.all([db.all('posts'), db.all('projects')]);
  }
  await load();
  const projectTitle = id => projects.find(p => p.id === id)?.title || '';
  const filtered = () => posts.filter(p =>
    (platformFilter === 'all' || p.platform === platformFilter) &&
    (statusFilter === 'all' || p.status === statusFilter));

  container.innerHTML = `
    <div class="row" style="justify-content:space-between;align-items:center;flex-wrap:wrap;gap:.5rem">
      <h1>${L('تقويم المحتوى', 'Content Calendar')}</h1>
      <button type="button" class="btn btn-primary" data-new>+ ${L('منشور جديد', 'New post')}</button>
    </div>
    <div class="row" style="gap:.5rem;flex-wrap:wrap;align-items:center;margin:.75rem 0">
      <button type="button" class="btn" data-prev aria-label="${L('الشهر السابق', 'Previous month')}">‹</button>
      <strong data-month-title style="min-width:160px;text-align:center"></strong>
      <button type="button" class="btn" data-next aria-label="${L('الشهر التالي', 'Next month')}">›</button>
      <button type="button" class="btn btn-ghost" data-today>${L('اليوم', 'Today')}</button>
      <span style="flex:1"></span>
      <select class="select" data-platform-filter>
        <option value="all">${L('كل المنصات', 'All platforms')}</option>
        ${PLATFORMS.map(p => `<option value="${p}">${esc(platformLabel(p))}</option>`).join('')}
      </select>
      <select class="select" data-status-filter>
        <option value="all">${L('كل الحالات', 'All statuses')}</option>
        ${STATUSES.map(s => `<option value="${s}">${esc(statusLabel(s))}</option>`).join('')}
      </select>
    </div>
    <div data-grid></div>
    <div class="card" style="margin-top:1rem">
      <h3>${L('القادم', 'Upcoming')}</h3>
      <div data-upcoming></div>
    </div>`;

  function draw() {
    const locale = getLang() === 'ar' ? 'ar' : 'en';
    container.querySelector('[data-month-title]').textContent =
      new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' })
        .format(new Date(viewYear, viewMonth, 1));

    const weekdayFmt = new Intl.DateTimeFormat(locale, { weekday: 'short' });
    const headers = Array.from({ length: 7 }, (_, i) =>
      `<div class="muted" style="text-align:center;font-weight:600;padding:.35rem 0">${esc(weekdayFmt.format(new Date(2024, 0, 7 + i)))}</div>`).join('');

    const first = new Date(viewYear, viewMonth, 1);
    const startOffset = first.getDay(); // Sunday-first
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const byDay = new Map();
    for (const p of filtered()) {
      if (!p.scheduledAt) continue;
      const d = new Date(p.scheduledAt);
      if (d.getFullYear() === viewYear && d.getMonth() === viewMonth) {
        if (!byDay.has(d.getDate())) byDay.set(d.getDate(), []);
        byDay.get(d.getDate()).push(p);
      }
    }
    for (const list of byDay.values()) list.sort((a, b) => a.scheduledAt - b.scheduledAt);

    let cells = '';
    for (let i = 0; i < startOffset; i++) cells += '<div class="calendar-day muted" style="opacity:.35"></div>';
    for (let day = 1; day <= daysInMonth; day++) {
      const isToday = day === today.getDate() && viewMonth === today.getMonth() && viewYear === today.getFullYear();
      const dayPosts = byDay.get(day) || [];
      const chips = dayPosts.slice(0, 3).map(p => `
        <button type="button" class="badge" data-post="${esc(p.id)}"
          title="${esc(p.title)} — ${esc(platformLabel(p.platform))} · ${esc(statusLabel(p.status))}"
          style="display:block;width:100%;text-align:start;margin-top:.2rem;cursor:pointer;
                 border-inline-start:3px solid ${PLATFORM_META[p.platform]?.color || '#888'};
                 ${p.status === 'published' ? 'opacity:.65' : ''}">
          ${esc(p.title)}</button>`).join('');
      const more = dayPosts.length > 3
        ? `<div class="muted" style="font-size:.8em">+${dayPosts.length - 3} ${L('أخرى', 'more')}</div>` : '';
      cells += `<div class="calendar-day${isToday ? ' today' : ''}" data-day="${day}"
        style="min-height:92px;padding:.35rem;cursor:pointer;${isToday ? 'outline:2px solid var(--accent,#6c5ce7);border-radius:8px' : ''}"
        title="${L('انقر لإضافة منشور', 'Click to add a post')}">
        <strong>${day}</strong>${chips}${more}</div>`;
    }
    const gridEl = container.querySelector('[data-grid]');
    gridEl.innerHTML = `<div class="calendar-grid" style="display:grid;grid-template-columns:repeat(7,1fr);gap:.35rem">
      ${headers}${cells}</div>`;
    gridEl.querySelectorAll('[data-post]').forEach(btn => {
      btn.addEventListener('click', ev => {
        ev.stopPropagation();
        const post = posts.find(p => p.id === btn.dataset.post);
        if (post) openEditor(post);
      });
    });
    gridEl.querySelectorAll('[data-day]').forEach(cell => {
      cell.addEventListener('click', () => {
        const d = new Date(viewYear, viewMonth, Number(cell.dataset.day), 10, 0);
        openEditor(null, d.getTime());
      });
    });

    const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
    const upcoming = filtered()
      .filter(p => p.scheduledAt >= startOfToday && p.status !== 'published')
      .sort((a, b) => a.scheduledAt - b.scheduledAt)
      .slice(0, 20);
    const upEl = container.querySelector('[data-upcoming]');
    upEl.innerHTML = upcoming.length ? `<table class="table"><thead><tr>
      <th>${L('العنوان', 'Title')}</th><th>${L('المنصة', 'Platform')}</th>
      <th>${L('الحالة', 'Status')}</th><th>${L('الموعد', 'When')}</th><th></th></tr></thead>
      <tbody>${upcoming.map(p => `<tr>
        <td><strong>${esc(p.title)}</strong>${p.projectId ? `<div class="muted">${esc(projectTitle(p.projectId))}</div>` : ''}</td>
        <td><span class="badge" style="border-inline-start:3px solid ${PLATFORM_META[p.platform]?.color || '#888'}">${esc(platformLabel(p.platform))}</span></td>
        <td><span class="badge badge-${esc(p.status)}">${esc(statusLabel(p.status))}</span></td>
        <td>${esc(fmtDateTime(p.scheduledAt))}</td>
        <td><button type="button" class="btn btn-ghost" data-up-edit="${esc(p.id)}">${L('تعديل', 'Edit')}</button></td>
      </tr>`).join('')}</tbody></table>`
      : `<p class="muted">${L('لا منشورات قادمة. انقر أي يوم في التقويم لإضافة منشور.', 'No upcoming posts. Click any day in the calendar to add one.')}</p>`;
    upEl.querySelectorAll('[data-up-edit]').forEach(btn => {
      btn.addEventListener('click', () => {
        const post = posts.find(p => p.id === btn.dataset.upEdit);
        if (post) openEditor(post);
      });
    });
  }

  function openEditor(existing, presetTs) {
    const p = existing || {
      id: uid(), title: '', platform: 'instagram', status: 'idea',
      scheduledAt: presetTs || Date.now(), caption: '', projectId: null,
    };
    const el = openModal(`
    <form data-form class="card" style="max-width:640px">
      <h2>${existing ? L('تعديل منشور', 'Edit post') : L('منشور جديد', 'New post')}</h2>
      <div class="grid">
        <label class="label">${L('العنوان', 'Title')} *
          <input class="input" name="title" value="${esc(p.title || '')}" required></label>
        <label class="label">${L('المنصة', 'Platform')}
          <select class="select" name="platform">
            ${PLATFORMS.map(x => `<option value="${x}" ${x === p.platform ? 'selected' : ''}>${esc(platformLabel(x))}</option>`).join('')}
          </select></label>
        <label class="label">${L('الحالة', 'Status')}
          <select class="select" name="status">
            ${STATUSES.map(s => `<option value="${s}" ${s === p.status ? 'selected' : ''}>${esc(statusLabel(s))}</option>`).join('')}
          </select></label>
        <label class="label">${L('موعد النشر', 'Scheduled at')}
          <input class="input" type="datetime-local" name="scheduledAt"
            value="${p.scheduledAt ? dateTimeInputValue(p.scheduledAt) : ''}"></label>
        <label class="label">${L('المشروع', 'Project')}
          <select class="select" name="projectId">
            <option value="">${L('بدون مشروع', 'No project')}</option>
            ${projects.map(pr => `<option value="${esc(pr.id)}" ${pr.id === p.projectId ? 'selected' : ''}>${esc(pr.title)}</option>`).join('')}
          </select></label>
      </div>
      <label class="label" style="margin-top:.75rem">${L('نص المنشور', 'Caption')}
        <textarea class="textarea" name="caption" rows="5">${esc(p.caption || p.content || '')}</textarea></label>
      <p data-error style="color:var(--danger,#c0392b)"></p>
      <div class="row" style="gap:.5rem;justify-content:space-between">
        <span>${existing ? `<button type="button" class="btn btn-danger" data-delete>${L('حذف', 'Delete')}</button>` : ''}</span>
        <span class="row" style="gap:.5rem">
          <button type="button" class="btn btn-ghost" data-cancel>${L('إلغاء', 'Cancel')}</button>
          <button type="submit" class="btn btn-primary">${L('حفظ', 'Save')}</button>
        </span>
      </div>
    </form>`);
    const form = el.querySelector('[data-form]');
    const errorEl = el.querySelector('[data-error]');
    el.querySelector('[data-cancel]').addEventListener('click', closeModal);
    const delBtn = el.querySelector('[data-delete]');
    if (delBtn) delBtn.addEventListener('click', async () => {
      if (!await confirmModal(L('حذف هذا المنشور نهائيًا؟', 'Permanently delete this post?'))) return;
      await db.del('posts', p.id);
      await load();
      draw();
      toast(L('تم الحذف', 'Deleted'));
    });
    form.addEventListener('submit', async ev => {
      ev.preventDefault();
      if (!form.title.value.trim()) { errorEl.textContent = L('العنوان مطلوب.', 'Title is required.'); return; }
      const ts = form.scheduledAt.value ? new Date(form.scheduledAt.value).getTime() : null;
      if (form.scheduledAt.value && !Number.isFinite(ts)) {
        errorEl.textContent = L('موعد غير صالح.', 'Invalid date/time.'); return;
      }
      await db.put('posts', {
        ...p,
        title: form.title.value.trim(),
        platform: form.platform.value,
        status: form.status.value,
        scheduledAt: ts,
        caption: form.caption.value, content: form.caption.value,
        projectId: form.projectId.value || null,
        createdAt: p.createdAt || Date.now(), updatedAt: Date.now(),
      });
      await load();
      closeModal();
      draw();
      toast(L('تم الحفظ', 'Saved'));
    });
  }

  container.querySelector('[data-new]').addEventListener('click', () => openEditor(null));
  container.querySelector('[data-prev]').addEventListener('click', () => {
    viewMonth--; if (viewMonth < 0) { viewMonth = 11; viewYear--; } draw();
  });
  container.querySelector('[data-next]').addEventListener('click', () => {
    viewMonth++; if (viewMonth > 11) { viewMonth = 0; viewYear++; } draw();
  });
  container.querySelector('[data-today]').addEventListener('click', () => {
    viewYear = today.getFullYear(); viewMonth = today.getMonth(); draw();
  });
  container.querySelector('[data-platform-filter]').addEventListener('change', e => { platformFilter = e.target.value; draw(); });
  container.querySelector('[data-status-filter]').addEventListener('change', e => { statusFilter = e.target.value; draw(); });

  draw();
}
