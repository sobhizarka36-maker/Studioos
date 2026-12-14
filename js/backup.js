// StudioOS — backup export / import / encryption.
// Plain backup:  { app:'StudioOS', version:1, exportedAt, data:{ <store>:[...records] } }
// Encrypted:     { app:'StudioOS', version:1, encrypted:true, salt, iv, data }  (base64 fields)
// Encryption: PBKDF2 (SHA-256, 150k iterations) -> AES-GCM 256.
import { db } from './db.js';

export const BACKUP_STORES = [
  'clients', 'projects', 'tasks', 'attachments', 'timeEntries', 'quotes',
  'invoices', 'payments', 'expenses', 'posts', 'templates', 'contracts',
  'notifications', 'settings', 'meta',
];

const PBKDF2_ITERATIONS = 150000;

function bytesToBase64(bytes) {
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}
function base64ToBytes(b64) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}
async function blobToBase64(blob) {
  const buf = new Uint8Array(await blob.arrayBuffer());
  return bytesToBase64(buf);
}

// Serialize one record: Blob values become base64 strings (mimeType preserved).
async function serializeRecord(record) {
  const out = {};
  for (const [key, value] of Object.entries(record)) {
    if (typeof Blob !== 'undefined' && value instanceof Blob) {
      out[key] = await blobToBase64(value);
      if (!out.mimeType && value.type) out.mimeType = value.type;
      out.__blobFields = [...(out.__blobFields || []), key];
    } else if (value instanceof ArrayBuffer) {
      out[key] = bytesToBase64(new Uint8Array(value));
      out.__blobFields = [...(out.__blobFields || []), key];
    } else {
      out[key] = value;
    }
  }
  return out;
}
function deserializeRecord(store, record) {
  const out = { ...record };
  const blobFields = new Set(Array.isArray(out.__blobFields) ? out.__blobFields : []);
  delete out.__blobFields;
  // Attachments: a string `blob` field is base64 content.
  if (store === 'attachments' && typeof out.blob === 'string') blobFields.add('blob');
  for (const key of blobFields) {
    if (typeof out[key] === 'string') {
      out[key] = new Blob([base64ToBytes(out[key])], { type: out.mimeType || 'application/octet-stream' });
    }
  }
  return out;
}

export async function exportJSON() {
  const data = {};
  for (const store of BACKUP_STORES) {
    const records = await db.all(store);
    data[store] = [];
    for (const record of records) data[store].push(await serializeRecord(record));
  }
  return { app: 'StudioOS', version: 1, exportedAt: Date.now(), data };
}

function validateBackup(obj) {
  const fail = msg => { throw new Error(msg); };
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
    fail('ملف النسخة الاحتياطية غير صالح: ليس كائن JSON. (Invalid backup: not a JSON object.)');
  }
  if (obj.app !== 'StudioOS') {
    fail('هذا الملف ليس نسخة احتياطية من StudioOS. (This file is not a StudioOS backup.)');
  }
  if (obj.version !== 1) {
    fail(`إصدار النسخة الاحتياطية غير مدعوم: ${obj.version}. (Unsupported backup version: ${obj.version}.)`);
  }
  if (obj.encrypted) {
    fail('هذا الملف مشفّر — فكّ تشفيره بكلمة المرور أولًا. (This backup is encrypted — decrypt it with the password first.)');
  }
  if (!obj.data || typeof obj.data !== 'object' || Array.isArray(obj.data)) {
    fail('ملف النسخة الاحتياطية لا يحتوي بيانات. (Backup contains no data section.)');
  }
  for (const key of Object.keys(obj.data)) {
    if (!BACKUP_STORES.includes(key)) {
      fail(`قسم بيانات غير معروف في النسخة الاحتياطية: ${key}. (Unknown data section in backup: ${key}.)`);
    }
  }
  const prepared = {};
  for (const store of BACKUP_STORES) {
    const records = obj.data[store] === undefined ? [] : obj.data[store];
    if (!Array.isArray(records)) {
      fail(`قسم «${store}» في النسخة الاحتياطية ليس قائمة. (Section "${store}" in the backup is not a list.)`);
    }
    const seen = new Set();
    prepared[store] = records.map((record, i) => {
      if (!record || typeof record !== 'object' || Array.isArray(record)) {
        fail(`سجل غير صالح في «${store}» عند الموضع ${i + 1}. (Invalid record in "${store}" at position ${i + 1}.)`);
      }
      if (record.id === undefined || record.id === null || record.id === '') {
        fail(`سجل بدون معرّف (id) في «${store}» عند الموضع ${i + 1}. (Record without an id in "${store}" at position ${i + 1}.)`);
      }
      const idKey = String(record.id);
      if (seen.has(idKey)) {
        fail(`معرّف مكرر «${idKey}» في «${store}». (Duplicate id "${idKey}" in "${store}".)`);
      }
      seen.add(idKey);
      try {
        return deserializeRecord(store, record);
      } catch {
        fail(`تعذّرت قراءة مرفق في «${store}» (base64 تالف). (Could not decode an attachment in "${store}" — corrupted base64.)`);
      }
    });
  }
  return prepared;
}

// Replace all data with the backup's. Validates fully before touching the DB;
// on a mid-write failure it attempts to restore the previous snapshot.
export async function importJSON(obj) {
  const prepared = validateBackup(obj);

  const snapshot = {};
  for (const store of BACKUP_STORES) snapshot[store] = await db.all(store);

  try {
    for (const store of BACKUP_STORES) {
      await db.clear(store);
      for (const record of prepared[store]) await db.put(store, record);
    }
  } catch (err) {
    try {
      for (const store of BACKUP_STORES) {
        await db.clear(store);
        for (const record of snapshot[store]) await db.put(store, record);
      }
    } catch { /* rollback best-effort */ }
    throw new Error(
      'فشل الاستيراد أثناء الكتابة وتمت استعادة البيانات السابقة. ' +
      `(Import failed while writing; previous data was restored. ${err?.message || err})`);
  }
  const counts = {};
  for (const store of BACKUP_STORES) counts[store] = prepared[store].length;
  return counts;
}

async function deriveKey(password, salt) {
  const material = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: PBKDF2_ITERATIONS, hash: 'SHA-256' },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']);
}

export async function encryptBackup(obj, password) {
  if (!password) throw new Error('كلمة المرور مطلوبة للتشفير. (A password is required for encryption.)');
  validateBackup(obj); // never encrypt something we could not import back
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(password, salt);
  const plaintext = new TextEncoder().encode(JSON.stringify(obj));
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plaintext));
  return JSON.stringify({
    app: 'StudioOS', version: 1, encrypted: true,
    salt: bytesToBase64(salt), iv: bytesToBase64(iv), data: bytesToBase64(ciphertext),
  }, null, 2);
}

export async function decryptBackup(str, password) {
  if (!password) throw new Error('كلمة المرور مطلوبة لفك التشفير. (A password is required for decryption.)');
  let parsed;
  try {
    parsed = typeof str === 'string' ? JSON.parse(str) : str;
  } catch {
    throw new Error('الملف ليس JSON صالحًا. (The file is not valid JSON.)');
  }
  if (!parsed || parsed.app !== 'StudioOS' || !parsed.encrypted ||
      typeof parsed.salt !== 'string' || typeof parsed.iv !== 'string' || typeof parsed.data !== 'string') {
    throw new Error('هذا الملف ليس نسخة احتياطية مشفّرة من StudioOS. (This file is not an encrypted StudioOS backup.)');
  }
  let plaintext;
  try {
    const key = await deriveKey(password, base64ToBytes(parsed.salt));
    plaintext = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: base64ToBytes(parsed.iv) }, key, base64ToBytes(parsed.data));
  } catch {
    throw new Error('كلمة المرور خاطئة أو الملف تالف. (Wrong password or corrupted file.)');
  }
  let obj;
  try {
    obj = JSON.parse(new TextDecoder().decode(plaintext));
  } catch {
    throw new Error('محتوى النسخة الاحتياطية تالف. (Backup content is corrupted.)');
  }
  validateBackup(obj);
  return obj;
}
