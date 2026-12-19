const storeName = "scores";
let database;

function openDatabase() {
  return database ??= new Promise((resolve, reject) => {
    const request = indexedDB.open("kiseki-library", 1);
    request.onupgradeneeded = () => request.result.createObjectStore(storeName, { keyPath: "id" });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function run(mode, action) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(storeName, mode);
    const request = action(transaction.objectStore(storeName));
    transaction.oncomplete = () => resolve(request.result);
    transaction.onabort = () => reject(transaction.error);
    transaction.onerror = () => reject(transaction.error);
  });
}

export const loadScores = () => run("readonly", store => store.getAll());
export const saveScore = score => run("readwrite", store => store.put(score));
export const deleteScore = id => run("readwrite", store => store.delete(id));
