/* StudioOS IndexedDB wrapper — one object store per entity, keyPath 'id'. */

export const STORES = [
  'clients',
  'projects',
  'tasks',
  'attachments',
  'timeEntries',
  'quotes',
  'invoices',
  'payments',
  'expenses',
  'posts',
  'templates',
  'contracts',
  'notifications',
  'settings',
  'meta',
];

const DB_NAME = 'studioos';
const DB_VERSION = 1;

let dbPromise = null;

export function initDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is not available in this browser'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const idb = request.result;
      for (const store of STORES) {
        if (!idb.objectStoreNames.contains(store)) {
          idb.createObjectStore(store, { keyPath: 'id' });
        }
      }
    };
    request.onsuccess = () => {
      const idb = request.result;
      // If another tab upgrades the DB, close so it is not blocked.
      idb.onversionchange = () => {
        idb.close();
        dbPromise = null;
      };
      resolve(idb);
    };
    request.onerror = () => {
      dbPromise = null;
      reject(request.error || new Error('Failed to open IndexedDB'));
    };
    request.onblocked = () => {
      reject(new Error('IndexedDB upgrade blocked by another open tab'));
    };
  });
  return dbPromise;
}

function assertStore(store) {
  if (!STORES.includes(store)) {
    throw new Error(`Unknown store: ${store}`);
  }
}

async function run(store, mode, operation) {
  assertStore(store);
  const idb = await initDB();
  return new Promise((resolve, reject) => {
    const tx = idb.transaction(store, mode);
    const objectStore = tx.objectStore(store);
    let result;
    let request;
    try {
      request = operation(objectStore);
    } catch (err) {
      reject(err);
      return;
    }
    if (request) {
      request.onsuccess = () => {
        result = request.result;
      };
      request.onerror = () => reject(request.error);
    }
    tx.oncomplete = () => resolve(result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('Transaction aborted'));
  });
}

export const db = {
  /** All records in a store. */
  all(store) {
    return run(store, 'readonly', (os) => os.getAll()).then((rows) => rows || []);
  },
  /** One record by id, or undefined. */
  get(store, id) {
    return run(store, 'readonly', (os) => os.get(id));
  },
  /** Insert or update a record (must have an id). Resolves with the record. */
  put(store, obj) {
    if (!obj || obj.id === undefined || obj.id === null || obj.id === '') {
      return Promise.reject(new Error(`db.put(${store}): record needs an id`));
    }
    return run(store, 'readwrite', (os) => os.put(obj)).then(() => obj);
  },
  /** Delete a record by id. */
  del(store, id) {
    return run(store, 'readwrite', (os) => os.delete(id)).then(() => undefined);
  },
  /** Remove every record in a store. */
  clear(store) {
    return run(store, 'readwrite', (os) => os.clear()).then(() => undefined);
  },
};
