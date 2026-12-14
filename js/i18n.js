/* StudioOS i18n — Arabic (RTL) default, English (LTR) toggle. */

const LANG_KEY = 'studioos-lang';

const DICT = {
  dashboard: { ar: 'لوحة التحكم', en: 'Dashboard' },
  clients: { ar: 'العملاء', en: 'Clients' },
  projects: { ar: 'المشاريع', en: 'Projects' },
  time: { ar: 'تتبع الوقت', en: 'Time Tracking' },
  quotes: { ar: 'عروض الأسعار', en: 'Quotes' },
  invoices: { ar: 'الفواتير', en: 'Invoices' },
  expenses: { ar: 'المصاريف', en: 'Expenses' },
  calendar: { ar: 'تقويم المحتوى', en: 'Content Calendar' },
  contracts: { ar: 'العقود', en: 'Contracts' },
  settings: { ar: 'الإعدادات', en: 'Settings' },
  search: { ar: 'بحث', en: 'Search' },
  notifications: { ar: 'الإشعارات', en: 'Notifications' },
  add: { ar: 'إضافة', en: 'Add' },
  save: { ar: 'حفظ', en: 'Save' },
  cancel: { ar: 'إلغاء', en: 'Cancel' },
  delete: { ar: 'حذف', en: 'Delete' },
  edit: { ar: 'تعديل', en: 'Edit' },
  close: { ar: 'إغلاق', en: 'Close' },
};

export function getLang() {
  try {
    const stored = localStorage.getItem(LANG_KEY);
    if (stored === 'ar' || stored === 'en') return stored;
  } catch {
    /* storage unavailable */
  }
  return 'ar';
}

export function setLang(lang) {
  const next = lang === 'en' ? 'en' : 'ar';
  try {
    localStorage.setItem(LANG_KEY, next);
  } catch {
    /* storage unavailable */
  }
  if (typeof document !== 'undefined') {
    document.documentElement.lang = next;
    document.documentElement.dir = next === 'ar' ? 'rtl' : 'ltr';
  }
  return next;
}

/** Pick a string by current language: L('حفظ', 'Save'). */
export function L(ar, en) {
  return getLang() === 'en' ? en : ar;
}

/** Dictionary lookup for common keys; unknown keys return the key itself. */
export function t(key) {
  const entry = DICT[key];
  if (!entry) return key;
  return entry[getLang()] || entry.ar || key;
}
