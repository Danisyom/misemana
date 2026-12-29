// Almacenamiento local de Mi Semana (IndexedDB). Nada sale del teléfono.
const DB_NAME = 'mi-semana';
const DB_VERSION = 1;
const STORES = ['meta', 'cards', 'statements', 'events'];
let dbPromise = null;

function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (!('indexedDB' in window)) {
      reject(new Error('Este navegador no tiene IndexedDB. Prueba con Chrome o Edge actualizado.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const name of STORES) {
        if (!db.objectStoreNames.contains(name)) {
          db.createObjectStore(name, { keyPath: name === 'meta' ? 'key' : 'id' });
        }
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('No se pudo abrir la base local.'));
  });
  return dbPromise;
}

function requestToPromise(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Error de almacenamiento local.'));
  });
}

export async function dbGetAll(store) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, 'readonly');
    const req = tx.objectStore(store).getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error || new Error('Error leyendo datos locales.'));
  });
}

export async function dbGet(store, key) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, 'readonly');
    const req = tx.objectStore(store).get(key);
    req.onsuccess = () => resolve(req.result ?? null);
    req.onerror = () => reject(req.error || new Error('Error leyendo datos locales.'));
  });
}

export async function dbPut(store, value) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, 'readwrite');
    tx.objectStore(store).put(value);
    tx.oncomplete = () => resolve(value);
    tx.onerror = () => reject(tx.error || new Error('Error guardando datos locales.'));
    tx.onabort = () => reject(tx.error || new Error('Guardado cancelado.'));
  });
}

export async function dbDelete(store, key) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, 'readwrite');
    tx.objectStore(store).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Error borrando datos locales.'));
  });
}

export async function getMeta(key, fallback = null) {
  const row = await dbGet('meta', key);
  return row ? row.value : fallback;
}

export async function setMeta(key, value) {
  return dbPut('meta', { key, value });
}

export async function loadAll() {
  const [appMode, cards, statements, events] = await Promise.all([
    getMeta('appMode', 'empty'),
    dbGetAll('cards'),
    dbGetAll('statements'),
    dbGetAll('events'),
  ]);
  return {
    appMode: appMode || 'empty',
    cards: cards || [],
    statements: statements || [],
    events: (events || []).sort((a, b) => String(b.ts).localeCompare(String(a.ts)) || String(b.id).localeCompare(String(a.id))),
  };
}

/** Reemplaza por completo el contenido de la app (con una sola transacción). */
export async function replaceAll({ appMode = 'empty', cards = [], statements = [], events = [] } = {}) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORES, 'readwrite');
    for (const store of STORES) tx.objectStore(store).clear();
    tx.objectStore('meta').put({ key: 'appMode', value: appMode });
    tx.objectStore('meta').put({ key: 'schemaVersion', value: 1 });
    for (const card of cards) tx.objectStore('cards').put(card);
    for (const st of statements) tx.objectStore('statements').put(st);
    for (const ev of events) tx.objectStore('events').put(ev);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('No se pudo guardar el respaldo.'));
    tx.onabort = () => reject(tx.error || new Error('Guardado cancelado.'));
  });
}

export async function clearAll() {
  return replaceAll({ appMode: 'empty', cards: [], statements: [], events: [] });
}

/** Fusiona un respaldo con los datos actuales. Devuelve cuántos elementos agregó. */
export async function mergeBackup(backup) {
  const db = await openDB();
  const [cards, statements, events] = await Promise.all([dbGetAll('cards'), dbGetAll('statements'), dbGetAll('events')]);
  const current = { cards: [...cards], statements: [...statements], events: [...events] };
  const cardIdMap = new Map();
  const cardIdByKey = (bank, last4) => `${bank}|${last4 || 'sin-terminacion'}`;
  for (const c of current.cards) cardIdByKey(c.bank, c.last4);
  const existingCardKeys = new Map(current.cards.map((c) => [cardIdByKey(c.bank, c.last4), c]));
  let addedCards = 0; let addedStatements = 0; let addedEvents = 0;
  for (const incoming of backup.cards || []) {
    const key = cardIdByKey(incoming.bank, incoming.last4);
    const existing = existingCardKeys.get(key);
    if (existing) {
      cardIdMap.set(incoming.id, existing.id);
    } else {
      const newId = current.cards.some((c) => c.id === incoming.id) ? `card-${crypto.randomUUID()}` : incoming.id;
      const newCard = { ...incoming, id: newId };
      current.cards.push(newCard); existingCardKeys.set(key, newCard); cardIdMap.set(incoming.id, newId); addedCards++;
    }
  }
  const sig = (st) => `${st.bank}|${st.last4}|${getVal(st, 'cutDate')}|${getVal(st, 'periodStart')}|${getVal(st, 'periodEnd')}|${getVal(st, 'statementBalance')}|${getVal(st, 'minimumPayment') || ''}`;
  const existingSigs = new Set(current.statements.map(sig));
  const existingHashes = new Set(current.statements.map((s) => s?.source?.hash).filter(Boolean));
  for (const incoming of backup.statements || []) {
    const newCardId = cardIdMap.get(incoming.cardId) || incoming.cardId;
    const copy = { ...incoming, cardId: newCardId };
    if (existingHashes.has(copy?.source?.hash) || existingSigs.has(sig(copy))) continue;
    if (current.statements.some((s) => s.id === copy.id)) copy.id = `st-${crypto.randomUUID()}`;
    current.statements.push(copy);
    existingSigs.add(sig(copy));
    if (copy?.source?.hash) existingHashes.add(copy.source.hash);
    addedStatements++;
  }
  const eventIds = new Set(current.events.map((e) => e.id));
  for (const ev of backup.events || []) {
    if (eventIds.has(ev.id)) continue;
    current.events.push(ev); eventIds.add(ev.id); addedEvents++;
  }
  await replaceAll({
    appMode: 'real',
    cards: current.cards,
    statements: current.statements,
    events: current.events,
  });
  return { addedCards, addedStatements, addedEvents };
}

function getVal(st, key) {
  const f = st?.fields?.[key];
  if (f == null) return null;
  return typeof f === 'object' && 'value' in f ? f.value : f;
}
