/* StudioOS UI primitives: toasts, modal dialogs, confirm, form reading. */
import { esc } from './utils.js';
import { L, t } from './i18n.js';

function ensureRoot(id) {
  let root = document.getElementById(id);
  if (!root) {
    root = document.createElement('div');
    root.id = id;
    document.body.appendChild(root);
  }
  return root;
}

/* ------------------------------- toast ------------------------------- */

/**
 * Show a transient message. msg is treated as plain text (never HTML).
 * Optional type: 'success' | 'error' | 'info' (default), or {type, duration}.
 */
export function toast(msg, options) {
  const opts = typeof options === 'string' ? { type: options } : options || {};
  const type = ['success', 'error', 'info'].includes(opts.type) ? opts.type : 'info';
  const duration = Number(opts.duration) > 0 ? Number(opts.duration) : 3500;

  const root = ensureRoot('toast-root');
  const el = document.createElement('div');
  el.className = `toast toast-${type}`;
  el.setAttribute('role', type === 'error' ? 'alert' : 'status');

  const text = document.createElement('span');
  text.className = 'toast-text';
  text.textContent = String(msg ?? '');

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'toast-close';
  closeBtn.setAttribute('aria-label', t('close'));
  closeBtn.textContent = '×';

  el.append(text, closeBtn);
  root.appendChild(el);
  requestAnimationFrame(() => el.classList.add('toast-show'));

  let timer = null;
  const dismiss = () => {
    clearTimeout(timer);
    el.classList.remove('toast-show');
    setTimeout(() => el.remove(), 250);
  };
  closeBtn.addEventListener('click', dismiss);
  timer = setTimeout(dismiss, duration);
  return el;
}

/* ------------------------------- modal ------------------------------- */

let lastFocused = null;
let escHandler = null;

/**
 * Open a modal with the given HTML (callers escape user data with esc()).
 * Returns the dialog element. Closes on backdrop click, Escape, or any
 * [data-close] element inside.
 */
export function openModal(html) {
  const root = ensureRoot('modal-root');
  lastFocused = document.activeElement;

  root.innerHTML = `
    <div class="modal-backdrop" data-backdrop>
      <div class="modal" role="dialog" aria-modal="true" tabindex="-1">${html}</div>
    </div>`;

  const backdrop = root.querySelector('[data-backdrop]');
  const dialog = root.querySelector('.modal');

  backdrop.addEventListener('mousedown', (event) => {
    if (event.target === backdrop) closeModal();
  });
  dialog.addEventListener('click', (event) => {
    if (event.target.closest('[data-close]')) closeModal();
  });

  if (escHandler) document.removeEventListener('keydown', escHandler);
  escHandler = (event) => {
    if (event.key === 'Escape') closeModal();
  };
  document.addEventListener('keydown', escHandler);

  document.body.classList.add('modal-open');
  const focusTarget =
    dialog.querySelector('[autofocus]') ||
    dialog.querySelector('input, select, textarea, button:not([data-close])') ||
    dialog;
  focusTarget.focus();
  return dialog;
}

export function closeModal() {
  const root = document.getElementById('modal-root');
  if (root) root.innerHTML = '';
  document.body.classList.remove('modal-open');
  if (escHandler) {
    document.removeEventListener('keydown', escHandler);
    escHandler = null;
  }
  if (lastFocused && typeof lastFocused.focus === 'function') {
    lastFocused.focus();
    lastFocused = null;
  }
}

/** Ask a yes/no question. Resolves true only when the user confirms. */
export function confirmDialog(msg, options = {}) {
  return new Promise((resolve) => {
    const confirmText = options.confirmText || L('تأكيد', 'Confirm');
    const cancelText = options.cancelText || t('cancel');
    const danger = options.danger !== false;
    const dialog = openModal(`
      <div class="modal-body">
        <p class="confirm-msg">${esc(msg)}</p>
      </div>
      <div class="modal-footer">
        <button type="button" class="btn btn-ghost" data-answer="no">${esc(cancelText)}</button>
        <button type="button" class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-answer="yes">${esc(confirmText)}</button>
      </div>`);

    let settled = false;
    const settle = (value) => {
      if (settled) return;
      settled = true;
      closeModal();
      resolve(value);
    };
    dialog.addEventListener('click', (event) => {
      const btn = event.target.closest('[data-answer]');
      if (btn) settle(btn.dataset.answer === 'yes');
    });
    // Backdrop / Escape dismissal counts as "no": watch the root emptying.
    const root = document.getElementById('modal-root');
    const observer = new MutationObserver(() => {
      if (!root.contains(dialog)) {
        observer.disconnect();
        if (!settled) {
          settled = true;
          resolve(false);
        }
      }
    });
    observer.observe(root, { childList: true });
    const yesBtn = dialog.querySelector('[data-answer="yes"]');
    if (yesBtn) yesBtn.focus();
  });
}

/* ------------------------------- forms ------------------------------- */

/**
 * Read a form into a plain object via FormData.
 * Repeated names become arrays; string values are trimmed.
 */
export function formValues(form) {
  const data = new FormData(form);
  const values = {};
  for (const [key, raw] of data.entries()) {
    const value = typeof raw === 'string' ? raw.trim() : raw;
    if (Object.prototype.hasOwnProperty.call(values, key)) {
      values[key] = Array.isArray(values[key]) ? [...values[key], value] : [values[key], value];
    } else {
      values[key] = value;
    }
  }
  return values;
}
