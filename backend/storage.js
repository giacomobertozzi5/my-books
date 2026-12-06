// BACK END · livello di persistenza.
// Salva e legge lo stato (un unico oggetto JSON) in IndexedDB sul dispositivo.
// Per passare in futuro a un server o a iCloud basta riscrivere questo file
// mantenendo la stessa interfaccia: load(), save(state), requestPersistence().
const BookStorage = (() => {
  const DB_NAME = 'my-books';
  const STORE = 'kv';
  const KEY = 'state';

  function open() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function tx(mode, fn) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const t = db.transaction(STORE, mode);
      const store = t.objectStore(STORE);
      const req = fn(store);
      t.oncomplete = () => { db.close(); resolve(req && req.result); };
      t.onerror = () => { db.close(); reject(t.error); };
    });
  }

  return {
    load: () => tx('readonly', s => s.get(KEY)),
    save: state => tx('readwrite', s => s.put(state, KEY)),
    async requestPersistence() {
      try {
        if (navigator.storage && navigator.storage.persist) return await navigator.storage.persist();
      } catch (_) { /* non supportato */ }
      return false;
    },
  };
})();
