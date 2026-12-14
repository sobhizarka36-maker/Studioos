// StudioOS — settings, backup/restore, storage stats, demo reset.
import { esc, downloadText } from '../utils.js';
import { parseRate, fmtRate } from '../money.js';
import { L, getLang, setLang } from '../i18n.js';
import { db, STORES } from '../db.js';
import { toast, openModal, closeModal, confirmDialog } from '../ui.js';
import { exportJSON, importJSON, encryptBackup, decryptBackup, BACKUP_STORES } from '../backup.js';
import { seedIfEmpty } from '../seed.js';

const CURRENCIES = ['USD', 'EUR', 'SYP'];

function storeList() {
  let names = [];
  if (Array.isArray(STORES)) names = STORES.filter(s => typeof s === 'string');
  else if (STORES && typeof STORES === 'object') {
    const values = Object.values(STORES).filter(s => typeof s === 'string');
    names = values.length ? values : Object.keys(STORES);
  }
  const union = [...new Set([...BACKUP_STORES, ...names])];
  return union.length ? union : BACKUP_STORES;
}
function rateStr(rateScaled) {
  const v = (rateScaled || 0) / 1e6;
  return v.toFixed(6).replace(/\.?0+$/, '') || '0';
}
const confirmModal = msg => confirmDialog(msg);
function stamp() {
  const d = new Date();
  const pad = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`;
}

export async function render(container, ctx) {
  const settings = ctx.settings || await db.get('settings', 'app') || {
    id: 'app', lang: getLang(), theme: 'dark', baseCurrency: 'USD',
    rates: { EUR: 1080000, SYP: 75 }, studioName: 'StudioOS', studioEmail: '',
    invoiceSeq: 1, quoteSeq: 1,
  };
  settings.rates = settings.rates || { EUR: 1080000, SYP: 75 };

  const counts = {};
  for (const store of storeList()) {
    try { counts[store] = (await db.all(store)).length; }
    catch { counts[store] = 0; }
  }
  let storageEstimate = '';
  try {
    if (navigator.storage?.estimate) {
      const est = await navigator.storage.estimate();
      if (est.usage != null) {
        storageEstimate = `${(est.usage / 1024 / 1024).toFixed(2)} MB` +
          (est.quota ? ` / ${(est.quota / 1024 / 1024).toFixed(0)} MB` : '');
      }
    }
  } catch { storageEstimate = ''; }

  container.innerHTML = `
    <h1>${L('الإعدادات', 'Settings')}</h1>

    <form data-settings-form class="card">
      <h2>${L('الاستوديو والتفضيلات', 'Studio & preferences')}</h2>
      <div class="grid">
        <label class="label">${L('اسم الاستوديو', 'Studio name')}
          <input class="input" name="studioName" value="${esc(settings.studioName || '')}"></label>
        <label class="label">${L('بريد الاستوديو', 'Studio email')}
          <input class="input" name="studioEmail" type="email" dir="ltr" value="${esc(settings.studioEmail || '')}"></label>
        <label class="label">${L('اللغة', 'Language')}
          <select class="select" name="lang">
            <option value="ar" ${getLang() === 'ar' ? 'selected' : ''}>العربية</option>
            <option value="en" ${getLang() === 'en' ? 'selected' : ''}>English</option>
          </select></label>
        <label class="label">${L('الثيم', 'Theme')}
          <select class="select" name="theme">
            <option value="dark" ${settings.theme === 'dark' ? 'selected' : ''}>${L('داكن', 'Dark')}</option>
            <option value="light" ${settings.theme === 'light' ? 'selected' : ''}>${L('فاتح', 'Light')}</option>
          </select></label>
        <label class="label">${L('العملة الأساسية', 'Base currency')}
          <select class="select" name="baseCurrency">
            ${CURRENCIES.map(c => `<option value="${c}" ${c === settings.baseCurrency ? 'selected' : ''}>${c}</option>`).join('')}
          </select></label>
        <label class="label">${L('رقم الفاتورة التالي', 'Next invoice number')}
          <input class="input" name="invoiceSeq" type="number" min="1" step="1" value="${settings.invoiceSeq || 1}"></label>
        <label class="label">${L('رقم عرض السعر التالي', 'Next quote number')}
          <input class="input" name="quoteSeq" type="number" min="1" step="1" value="${settings.quoteSeq || 1}"></label>
      </div>
      <h3>${L('أسعار الصرف اليدوية', 'Manual exchange rates')}</h3>
      <p class="muted">${L('قيمة وحدة واحدة من العملة بالعملة الأساسية. مثال: EUR = 1.08 تعني أن اليورو الواحد يساوي 1.08 من العملة الأساسية.',
        'Value of 1 unit in the base currency. E.g. EUR = 1.08 means one euro equals 1.08 base units.')}</p>
      <div class="grid">
        <label class="label">EUR
          <input class="input" name="rateEUR" inputmode="decimal" value="${rateStr(settings.rates.EUR ?? 1080000)}">
          <span class="muted">${esc(fmtRate(settings.rates.EUR ?? 1080000))}</span></label>
        <label class="label">SYP
          <input class="input" name="rateSYP" inputmode="decimal" value="${rateStr(settings.rates.SYP ?? 75)}">
          <span class="muted">${esc(fmtRate(settings.rates.SYP ?? 75))}</span></label>
      </div>
      <p data-settings-error style="color:var(--danger,#c0392b)"></p>
      <div class="row" style="justify-content:flex-end">
        <button type="submit" class="btn btn-primary">${L('حفظ الإعدادات', 'Save settings')}</button>
      </div>
    </form>

    <div class="card" style="margin-top:1rem">
      <h2>${L('النسخ الاحتياطي والاستيراد', 'Backup & restore')}</h2>
      <div class="row" style="gap:.5rem;flex-wrap:wrap">
        <button type="button" class="btn" data-export>${L('تصدير JSON', 'Export JSON')}</button>
      </div>
      <div class="grid" style="margin-top:1rem">
        <label class="label">${L('كلمة مرور التشفير (للتصدير المشفّر)', 'Encryption password (for encrypted export)')}
          <input class="input" type="password" data-export-password autocomplete="new-password"></label>
        <div class="label"><span>&nbsp;</span>
          <button type="button" class="btn" data-export-encrypted>${L('تصدير مشفّر', 'Export encrypted')}</button></div>
      </div>
      <hr>
      <div class="grid">
        <label class="label">${L('ملف النسخة الاحتياطية (JSON أو مشفّر)', 'Backup file (JSON or encrypted)')}
          <input class="input" type="file" accept=".json,application/json" data-import-file></label>
        <label class="label">${L('كلمة المرور (إن كان الملف مشفّرًا)', 'Password (if the file is encrypted)')}
          <input class="input" type="password" data-import-password autocomplete="current-password"></label>
      </div>
      <p class="muted">${L('الاستيراد يستبدل كل البيانات الحالية بمحتوى الملف بعد التحقق منه. خذ نسخة احتياطية أولًا إن احتجت.',
        'Import replaces all current data with the file contents after validation. Export a backup first if needed.')}</p>
      <p data-backup-status></p>
      <div class="row" style="justify-content:flex-end">
        <button type="button" class="btn btn-primary" data-import>${L('استيراد واستبدال البيانات', 'Import & replace data')}</button>
      </div>
    </div>

    <div class="card" style="margin-top:1rem">
      <h2>${L('إحصاءات التخزين', 'Storage statistics')}</h2>
      ${storageEstimate ? `<p class="muted">${L('المساحة المستخدمة تقريبًا', 'Approximate space used')}: ${esc(storageEstimate)}</p>` : ''}
      <table class="table"><thead><tr><th>${L('القسم', 'Store')}</th><th>${L('عدد السجلات', 'Records')}</th></tr></thead>
        <tbody>${Object.entries(counts).map(([store, n]) =>
          `<tr><td dir="ltr">${esc(store)}</td><td>${n}</td></tr>`).join('')}
        </tbody></table>
    </div>

    <div class="card" style="margin-top:1rem">
      <h2>${L('بيانات تجريبية', 'Demo data')}</h2>
      <p class="muted">${L('يمسح كل البيانات الحالية ثم يعيد زرع البيانات التجريبية ويعيد تحميل الصفحة.',
        'Clears all current data, re-seeds the demo data, and reloads the page.')}</p>
      <button type="button" class="btn btn-danger" data-reset-demo>${L('إعادة تعيين البيانات التجريبية', 'Reset demo data')}</button>
    </div>`;

  const form = container.querySelector('[data-settings-form]');
  const settingsError = container.querySelector('[data-settings-error]');
  const backupStatus = container.querySelector('[data-backup-status]');
  const setStatus = (msg, isError) => {
    backupStatus.textContent = msg;
    backupStatus.style.color = isError ? 'var(--danger,#c0392b)' : 'var(--success,#00b894)';
  };

  form.addEventListener('submit', async e => {
    e.preventDefault();
    settingsError.textContent = '';
    const rateEUR = parseRate(form.rateEUR.value);
    const rateSYP = parseRate(form.rateSYP.value);
    const invoiceSeq = parseInt(form.invoiceSeq.value, 10);
    const quoteSeq = parseInt(form.quoteSeq.value, 10);
    if (rateEUR === null || rateEUR <= 0) { settingsError.textContent = L('سعر صرف EUR غير صالح.', 'Invalid EUR rate.'); return; }
    if (rateSYP === null || rateSYP <= 0) { settingsError.textContent = L('سعر صرف SYP غير صالح.', 'Invalid SYP rate.'); return; }
    if (!Number.isInteger(invoiceSeq) || invoiceSeq < 1) { settingsError.textContent = L('رقم الفاتورة التالي يجب أن يكون عددًا صحيحًا موجبًا.', 'Next invoice number must be a positive integer.'); return; }
    if (!Number.isInteger(quoteSeq) || quoteSeq < 1) { settingsError.textContent = L('رقم عرض السعر التالي يجب أن يكون عددًا صحيحًا موجبًا.', 'Next quote number must be a positive integer.'); return; }
    if (form.studioEmail.value.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.studioEmail.value.trim())) {
      settingsError.textContent = L('بريد إلكتروني غير صالح.', 'Invalid email address.'); return;
    }
    const langChanged = form.lang.value !== getLang();
    Object.assign(settings, {
      id: 'app',
      studioName: form.studioName.value.trim() || 'StudioOS',
      studioEmail: form.studioEmail.value.trim(),
      lang: form.lang.value,
      theme: form.theme.value,
      baseCurrency: form.baseCurrency.value,
      rates: { EUR: rateEUR, SYP: rateSYP },
      invoiceSeq, quoteSeq,
    });
    await db.put('settings', settings);
    setLang(settings.lang);
    document.documentElement.setAttribute('data-theme', settings.theme);
    toast(L('تم حفظ الإعدادات', 'Settings saved'));
    if (langChanged && ctx.rerender) ctx.rerender();
    else if (ctx.rerender) ctx.rerender();
  });

  container.querySelector('[data-export]').addEventListener('click', async () => {
    try {
      const obj = await exportJSON();
      downloadText(`studioos-backup-${stamp()}.json`, JSON.stringify(obj, null, 2), 'application/json');
      setStatus(L('تم تصدير النسخة الاحتياطية.', 'Backup exported.'), false);
    } catch (err) {
      setStatus(L('فشل التصدير: ', 'Export failed: ') + (err?.message || err), true);
    }
  });

  container.querySelector('[data-export-encrypted]').addEventListener('click', async () => {
    const password = container.querySelector('[data-export-password]').value;
    if (!password) { setStatus(L('أدخل كلمة مرور للتشفير أولًا.', 'Enter an encryption password first.'), true); return; }
    try {
      const obj = await exportJSON();
      const encrypted = await encryptBackup(obj, password);
      downloadText(`studioos-backup-encrypted-${stamp()}.json`, encrypted, 'application/json');
      setStatus(L('تم تصدير النسخة المشفّرة. احفظ كلمة المرور — لا يمكن استرجاعها.', 'Encrypted backup exported. Keep the password safe — it cannot be recovered.'), false);
    } catch (err) {
      setStatus(L('فشل التصدير المشفّر: ', 'Encrypted export failed: ') + (err?.message || err), true);
    }
  });

  container.querySelector('[data-import]').addEventListener('click', async () => {
    const fileInput = container.querySelector('[data-import-file]');
    const file = fileInput.files?.[0];
    if (!file) { setStatus(L('اختر ملف النسخة الاحتياطية أولًا.', 'Choose a backup file first.'), true); return; }
    let text;
    try {
      text = await file.text();
    } catch {
      setStatus(L('تعذّرت قراءة الملف.', 'Could not read the file.'), true);
      return;
    }
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch {
      setStatus(L('الملف ليس JSON صالحًا.', 'The file is not valid JSON.'), true);
      return;
    }
    let obj = parsed;
    if (parsed?.encrypted) {
      const password = container.querySelector('[data-import-password]').value;
      if (!password) { setStatus(L('هذا الملف مشفّر — أدخل كلمة المرور أولًا.', 'This file is encrypted — enter the password first.'), true); return; }
      try {
        obj = await decryptBackup(text, password);
      } catch (err) {
        setStatus(err?.message || L('فشل فك التشفير.', 'Decryption failed.'), true);
        return;
      }
    }
    if (!await confirmModal(L(
      'سيتم استبدال كل البيانات الحالية بمحتوى هذه النسخة الاحتياطية. متابعة؟',
      'All current data will be replaced by this backup. Continue?'))) {
      setStatus(L('أُلغي الاستيراد.', 'Import cancelled.'), false);
      return;
    }
    try {
      const result = await importJSON(obj);
      const total = Object.values(result).reduce((s, n) => s + n, 0);
      setStatus(L(`تم الاستيراد بنجاح (${total} سجلًا). إعادة تحميل…`, `Import succeeded (${total} records). Reloading…`), false);
      toast(L('تم استيراد النسخة الاحتياطية', 'Backup imported'));
      setTimeout(() => location.reload(), 800);
    } catch (err) {
      setStatus(err?.message || L('فشل الاستيراد.', 'Import failed.'), true);
    }
  });

  container.querySelector('[data-reset-demo]').addEventListener('click', async () => {
    if (!await confirmModal(L(
      'سيتم مسح كل البيانات الحالية وزرع بيانات تجريبية جديدة. هذا لا يمكن التراجع عنه. متابعة؟',
      'All current data will be erased and fresh demo data seeded. This cannot be undone. Continue?'))) return;
    try {
      for (const store of storeList()) await db.clear(store);
      await seedIfEmpty();
      toast(L('تمت إعادة تعيين البيانات التجريبية', 'Demo data reset'));
      setTimeout(() => location.reload(), 600);
    } catch (err) {
      toast(L('فشلت إعادة التعيين: ', 'Reset failed: ') + (err?.message || err));
    }
  });
}
