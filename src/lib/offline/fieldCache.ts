const DB_NAME = "farm-field-cache";
const DB_VERSION = 1;
const STORES = ["fields", "blocks", "stock", "applications", "soilSamples"] as const;

let opening: Promise<IDBDatabase> | null = null;

/** One connection. A second opener without an upgrade handler used to win the race and create the database with no stores. */
export function openFieldCache(): Promise<IDBDatabase> {
  if (opening) return opening;
  opening = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const name of STORES) {
        if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, { keyPath: "id" });
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => {
        db.close();
        opening = null;
      };
      resolve(db);
    };
    req.onerror = () => {
      opening = null;
      reject(req.error);
    };
    req.onblocked = () => {
      opening = null;
      reject(req.error ?? new Error("field cache blocked"));
    };
  });
  return opening;
}

export async function putAll(store: typeof STORES[number], items: { id: string }[]): Promise<void> {
  const db = await openFieldCache();
  const tx = db.transaction(store, "readwrite");
  const os = tx.objectStore(store);
  for (const item of items) os.put(item);
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
export async function getAll<T extends { id: string }>(store: typeof STORES[number]): Promise<T[]> {
  const db = await openFieldCache();
  return new Promise((resolve, reject) => {
    const req = db.transaction(store, "readonly").objectStore(store).getAll();
    req.onsuccess = () => resolve(req.result as T[]);
    req.onerror = () => reject(req.error);
  });
}
export async function getOne<T>(store: typeof STORES[number], id: string): Promise<T | undefined> {
  const db = await openFieldCache();
  return new Promise((resolve, reject) => {
    const req = db.transaction(store, "readonly").objectStore(store).get(id);
    req.onsuccess = () => resolve(req.result as T | undefined);
    req.onerror = () => reject(req.error);
  });
}

export async function clearFieldCache(): Promise<void> {
  if (typeof indexedDB === "undefined") return;
  try {
    const db = await openFieldCache();
    const tx = db.transaction(STORES, "readwrite");
    for (const store of STORES) tx.objectStore(store).clear();
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch { /* private */ }
}