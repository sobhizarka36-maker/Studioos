/* StudioOS shared utilities. */
import { getLang } from './i18n.js';

const HTML_ESCAPES = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

/** Escape any user-supplied value before interpolating it into HTML. */
export function esc(value) {
  if (value === null || value === undefined) return '';
  return String(value).replace(/[&<>"']/g, (ch) => HTML_ESCAPES[ch]);
}

export function uid() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return (
    'id-' +
    Date.now().toString(36) +
    '-' +
    Math.random().toString(36).slice(2, 10) +
    Math.random().toString(36).slice(2, 6)
  );
}

function locale() {
  // Latin digits in both languages: amounts/dates stay scannable in Arabic UI.
  return getLang() === 'en' ? 'en-US' : 'ar-SY-u-nu-latn';
}

function toDate(ts) {
  if (ts === null || ts === undefined || ts === '') return null;
  const d = ts instanceof Date ? ts : new Date(ts);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function fmtDate(ts) {
  const d = toDate(ts);
  if (!d) return '—';
  return new Intl.DateTimeFormat(locale(), {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  }).format(d);
}

export function fmtDateTime(ts) {
  const d = toDate(ts);
  if (!d) return '—';
  return new Intl.DateTimeFormat(locale(), {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(d);
}

const pad2 = (n) => String(n).padStart(2, '0');

/** Timestamp -> 'YYYY-MM-DD' in local time, for <input type="date">. */
export function dateInputValue(ts) {
  const d = toDate(ts);
  if (!d) return '';
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

/**
 * 'YYYY-MM-DD' (from a date input) -> local timestamp, or null.
 * Also accepts 'YYYY-MM-DDTHH:mm' from datetime-local inputs.
 */
export function parseDateInput(str) {
  if (!str || typeof str !== 'string') return null;
  const m = str.trim().match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?$/);
  if (!m) return null;
  const [, y, mo, da, hh = '0', mm = '0', ss = '0'] = m;
  const d = new Date(+y, +mo - 1, +da, +hh, +mm, +ss, 0);
  // Reject overflow dates such as 2026-02-30.
  if (
    d.getFullYear() !== +y ||
    d.getMonth() !== +mo - 1 ||
    d.getDate() !== +da ||
    d.getHours() !== +hh ||
    d.getMinutes() !== +mm
  ) {
    return null;
  }
  return d.getTime();
}

export function daysFromNow(n) {
  return Date.now() + Number(n || 0) * 86400000;
}

export function debounce(fn, ms = 250) {
  let timer = null;
  return function debounced(...args) {
    clearTimeout(timer);
    timer = setTimeout(() => fn.apply(this, args), ms);
  };
}

export function downloadBlob(name, blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name || 'download';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadText(name, text, type = 'text/plain;charset=utf-8') {
  downloadBlob(name, new Blob([text], { type }));
}
