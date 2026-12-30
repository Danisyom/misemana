// Almacenamiento local de Mi Semana (IndexedDB). Nada sale del teléfono.
const DB_NAME = 'mi-semana';
const DB_VERSION = 2;
const STORES = ['meta', 'cards', 'statements', 'events', 'accounts', 'transactions'];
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
  const [appMode, cards, statements, events, accounts, transactions] = await Promise.all([
    getMeta('appMode', 'empty'),
    dbGetAll('cards'),
    dbGetAll('statements'),
    dbGetAll('events'),
    dbGetAll('accounts'),
    dbGetAll('transactions'),
  ]);
  return {
    appMode: appMode || 'empty',
    cards: cards || [],
    statements: statements || [],
    accounts: accounts || [],
    transactions: transactions || [],
    events: (events || []).sort((a, b) => String(b.ts).localeCompare(String(a.ts)) || String(b.id).localeCompare(String(a.id))),
  };
}

/** Reemplaza por completo el contenido de la app (con una sola transacción). */
export async function replaceAll({ appMode = 'empty', cards = [], statements = [], events = [], accounts = [], transactions = [], meta = {} } = {}) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORES, 'readwrite');
    for (const store of STORES) tx.objectStore(store).clear();
    tx.objectStore('meta').put({ key: 'appMode', value: appMode });
    tx.objectStore('meta').put({ key: 'schemaVersion', value: 1 });
    for (const [key, value] of Object.entries(meta || {})) {
      if (key === 'appMode' || key === 'schemaVersion') continue;
      tx.objectStore('meta').put({ key, value });
    }
    for (const card of cards) tx.objectStore('cards').put(card);
    for (const st of statements) tx.objectStore('statements').put(st);
    for (const ev of events) tx.objectStore('events').put(ev);
    for (const acct of accounts) tx.objectStore('accounts').put(acct);
    for (const t of transactions) tx.objectStore('transactions').put(t);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('No se pudo guardar el respaldo.'));
    tx.onabort = () => reject(tx.error || new Error('Guardado cancelado.'));
  });
}

export async function clearAll() {
  return replaceAll({ appMode: 'empty', cards: [], statements: [], events: [], accounts: [], transactions: [] });
}

/** Fusiona un respaldo con los datos actuales. Devuelve cuántos elementos agregó. */
export async function mergeBackup(backup) {
  const db = await openDB();
  const [cards, statements, events, accounts, transactions] = await Promise.all([dbGetAll('cards'), dbGetAll('statements'), dbGetAll('events'), dbGetAll('accounts'), dbGetAll('transactions')]);
  // Preferencias locales que no deben perderse al fusionar (replaceAll limpia meta).
  const savingsRate = await getMeta('savingsRate', 0);
  const currentPayments = await getMeta('cardPayments', []);
  const currentDismissals = await getMeta('paymentDismissals', []);
  const currentContracts = await getMeta('contractDecisions', {});
  const current = { cards: [...cards], statements: [...statements], events: [...events], accounts: [...accounts], transactions: [...transactions] };
  const cardIdMap = new Map();
  const cardIdByKey = (bank, last4) => `${bank}|${last4 || 'sin-terminacion'}`;
  for (const c of current.cards) cardIdByKey(c.bank, c.last4);
  const existingCardKeys = new Map(current.cards.map((c) => [cardIdByKey(c.bank, c.last4), c]));
  let addedCards = 0; let addedStatements = 0; let addedEvents = 0;
  let addedAccounts = 0; let addedTransactions = 0;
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
  // Cuentas de débito: una por banco + últimos 4. Se conserva la más reciente.
  const acctKey = (a) => `${a.bank}|${a.kind || 'debit'}|${a.last4 || 'sin-terminacion'}`;
  const acctIdMap = new Map();
  const existingAccounts = new Map(current.accounts.map((a) => [acctKey(a), a]));
  for (const incoming of backup.accounts || []) {
    if (!incoming || !incoming.id || !incoming.bank) continue;
    const key = acctKey(incoming);
    const existing = existingAccounts.get(key);
    if (existing) {
      acctIdMap.set(incoming.id, existing.id);
      const prevManual = (Number.isFinite(existing.currentBalance) && existing.currentBalanceAt)
        ? { currentBalance: existing.currentBalance, currentBalanceAt: existing.currentBalanceAt } : null;
      if (String(incoming.cutDate || '') > String(existing.cutDate || '')) {
        Object.assign(existing, { ...incoming, id: existing.id });
      }
      // El saldo actual lo declara la persona: conserva el más reciente de ambos lados.
      const incomingManual = Number.isFinite(incoming.currentBalance) && incoming.currentBalanceAt
        ? { currentBalance: incoming.currentBalance, currentBalanceAt: incoming.currentBalanceAt } : null;
      const candidates = [prevManual, incomingManual].filter(Boolean);
      if (candidates.length) {
        candidates.sort((x, y) => String(y.currentBalanceAt).localeCompare(String(x.currentBalanceAt)));
        existing.currentBalance = candidates[0].currentBalance;
        existing.currentBalanceAt = candidates[0].currentBalanceAt;
      }
    } else {
      const newId = current.accounts.some((a) => a.id === incoming.id) ? `acct-${crypto.randomUUID()}` : incoming.id;
      const copy = { ...incoming, id: newId };
      current.accounts.push(copy); existingAccounts.set(key, copy); acctIdMap.set(incoming.id, newId); addedAccounts++;
    }
  }
  // Movimientos: se enlazan a la cuenta fusionada y se deduplican por cuenta+fecha+descripción+monto.
  const txSig = (t) => `${t.accountId}|${t.date}|${t.description}|${t.amount}`;
  const existingTx = new Set(current.transactions.map(txSig));
  for (const incoming of backup.transactions || []) {
    if (!incoming || !incoming.accountId || !incoming.date || !Number.isFinite(incoming.amount)) continue;
    const newAccountId = acctIdMap.get(incoming.accountId) || incoming.accountId;
    const copy = { ...incoming, accountId: newAccountId };
    if (!current.accounts.some((a) => a.id === copy.accountId)) continue;
    if (existingTx.has(txSig(copy))) continue;
    if (current.transactions.some((t) => t.id === copy.id)) copy.id = `tx-${crypto.randomUUID()}`;
    current.transactions.push(copy); existingTx.add(txSig(copy)); addedTransactions++;
  }
  // Pagos declarados (“ya pagué”): se unen por estado; si ambos lados tienen el mismo, gana el más reciente.
  const paymentsByStatement = new Map();
  for (const p of [...(Array.isArray(currentPayments) ? currentPayments : []), ...(Array.isArray(backup.cardPayments) ? backup.cardPayments : [])]) {
    if (!p || typeof p !== 'object' || typeof p.statementId !== 'string') continue;
    const prev = paymentsByStatement.get(p.statementId);
    if (!prev || String(p.paidAt || '') >= String(prev.paidAt || '')) paymentsByStatement.set(p.statementId, p);
  }
  const mergedPayments = [...paymentsByStatement.values()].filter((p) => current.statements.some((s) => s.id === p.statementId));
  const mergedDismissals = [...new Set([...(Array.isArray(currentDismissals) ? currentDismissals : []), ...(Array.isArray(backup.paymentDismissals) ? backup.paymentDismissals : [])].filter((k) => typeof k === 'string'))].slice(0, 500);
  // Decisiones de contratos: se unen por clave; si ambos lados tienen la misma, gana la más reciente.
  const contractsByKey = new Map();
  for (const src of [currentContracts, backup.contractDecisions]) {
    if (!src || typeof src !== 'object' || Array.isArray(src)) continue;
    for (const [k, v] of Object.entries(src)) {
      if (typeof k !== 'string' || !v || !['confirmed', 'dismissed'].includes(v.status)) continue;
      const prev = contractsByKey.get(k);
      if (!prev || String(v.decidedAt || '') >= String(prev.decidedAt || '')) contractsByKey.set(k, { status: v.status, decidedAt: v.decidedAt || null });
    }
  }
  const mergedContracts = Object.fromEntries([...contractsByKey.entries()].slice(0, 500));
  await replaceAll({
    appMode: 'real',
    cards: current.cards,
    statements: current.statements,
    events: current.events,
    accounts: current.accounts,
    transactions: current.transactions,
    meta: { savingsRate, cardPayments: mergedPayments, paymentDismissals: mergedDismissals, contractDecisions: mergedContracts },
  });
  return { addedCards, addedStatements, addedEvents, addedAccounts, addedTransactions };
}

function getVal(st, key) {
  const f = st?.fields?.[key];
  if (f == null) return null;
  return typeof f === 'object' && 'value' in f ? f.value : f;
}
