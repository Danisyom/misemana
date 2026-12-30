// Mi Semana — Fase 1A + plan semanal de pagos (Fase 1B)
// PWA local-first: lee un estado de crédito PDF (Nu/BBVA) en el teléfono,
// arma "Mi situación" de deuda y guarda memoria + respaldo. Sin servidores,
// sin subir PDFs, sin pedir contraseñas bancarias.
import {
  parseStatementText, summarizeStatement, aggregateRecurring, computeIssues,
  getField, formatSpanishDate, msiSummary, parseAmount, parseDate,
  PARSER_VERSION, buildPaymentPlan, detectStatementKind, parseDebitStatementText,
  analyzeDebitActivity, DEBIT_CATEGORY_LABELS, buildWeeklyBudget, applyPaidCards, suggestCardPayments,
  detectDebitCommitments,
} from './parser.js';
import { buildDemoText, localISO } from './demo.js';
import {
  loadAll, dbPut, dbDelete, setMeta, getMeta, replaceAll, clearAll, mergeBackup,
} from './db.js';
import { extractPdfText, isPasswordError } from './pdf-text.js';

const PHASE = 'Fase 1B';
const APP_VERSION = '0.8.0';
const MONTHS_SHORT = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const MAX_PDF_BYTES = 25 * 1024 * 1024;

const EDIT_FIELDS = [
  { key: 'last4', label: 'Tarjeta (últimos 4)', type: 'last4', placeholder: '4821' },
  { key: 'periodStart', label: 'Inicio del periodo', type: 'date' },
  { key: 'periodEnd', label: 'Fin del periodo', type: 'date' },
  { key: 'cutDate', label: 'Fecha de corte', type: 'date' },
  { key: 'dueDate', label: 'Fecha límite de pago', type: 'date' },
  { key: 'statementBalance', label: 'Saldo al corte', type: 'money', placeholder: '0.00' },
  { key: 'noInterestPayment', label: 'Pago para no generar intereses', type: 'money', placeholder: '0.00' },
  { key: 'minimumPayment', label: 'Pago mínimo', type: 'money', placeholder: '0.00' },
  { key: 'minimumPlusDeferred', label: 'Pago mínimo + diferidos a meses', type: 'money', placeholder: '0.00' },
  { key: 'previousBalance', label: 'Saldo anterior', type: 'money', placeholder: '0.00' },
  { key: 'payments', label: 'Pagos y abonos', type: 'money', placeholder: '0.00' },
  { key: 'interest', label: 'Intereses', type: 'money', placeholder: '0.00' },
  { key: 'iva', label: 'IVA de intereses y comisiones', type: 'money', placeholder: '0.00' },
  { key: 'fees', label: 'Comisiones', type: 'money', placeholder: '0.00' },
  { key: 'creditLimit', label: 'Límite de crédito', type: 'money', placeholder: '0.00' },
  { key: 'creditAvailable', label: 'Crédito disponible', type: 'money', placeholder: '0.00' },
  { key: 'totalDebt', label: 'Saldo deudor total', type: 'money', placeholder: '0.00' },
  { key: 'msiBalance', label: 'Saldo a meses', type: 'money', placeholder: '0.00' },
  { key: 'rate', label: 'Tasa de interés anual (%)', type: 'rate', placeholder: '0.00' },
];
const FIELD_GROUPS = [
  { title: 'Tu tarjeta', keys: ['last4', 'periodStart', 'periodEnd', 'cutDate', 'dueDate'] },
  { title: 'Tu pago del periodo', keys: ['statementBalance', 'noInterestPayment', 'minimumPayment', 'minimumPlusDeferred', 'previousBalance', 'payments'] },
  { title: 'Intereses y costo', keys: ['interest', 'iva', 'fees', 'rate'] },
  { title: 'Tu crédito', keys: ['totalDebt', 'msiBalance', 'creditLimit', 'creditAvailable'] },
];
const FIELD_NAMES = Object.fromEntries(EDIT_FIELDS.map((f) => [f.key, f.label]));
FIELD_NAMES.rate = 'Tasa de interés anual';
FIELD_NAMES.bank = 'Banco';
FIELD_NAMES.previousBalance = 'Saldo anterior';
const MONEY_FIELD_KEYS = ['statementBalance', 'noInterestPayment', 'minimumPayment', 'minimumPlusDeferred', 'interest', 'iva', 'fees', 'payments', 'creditLimit', 'creditAvailable', 'totalDebt', 'msiBalance', 'previousBalance'];
// Campos nuevos u opcionales: si el estado no los trae, no se muestran como "No encontrado".
const OPTIONAL_FIELD_KEYS = new Set(['rate', 'previousBalance', 'minimumPlusDeferred', 'iva', 'creditAvailable', 'totalDebt', 'msiBalance']);
const CASH_CAT_LABELS = { supermercado: 'Supermercado', comida: 'Comida y cafeterías', transporte: 'Transporte y gasolina', servicios: 'Servicios y suscripciones', seguro: 'Seguros', gobierno: 'Gobierno y trámites', salud: 'Salud', gimnasio: 'Gimnasio', hogar: 'Hogar', otros: 'Otros' };

const ICONS = {
  situacion: '<path d="M3 12h4l2.5-7 4 14L16 12h5"/>',
  deudas: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M3 10h18M7 15h4"/>',
  memoria: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  ajustes: '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>',
  upload: '<path d="M12 15V4m0 0L8 8m4-4l4 4M5 20h14"/>',
  check: '<path d="M5 12l4 4L19 6"/>',
  alert: '<path d="M12 4l9 16H3L12 4z"/><path d="M12 10v4M12 17h.01"/>',
  chevronRight: '<path d="M9 5l7 7-7 7"/>',
  arrowLeft: '<path d="M19 12H5m0 0l6-6m-6 6l6 6"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  shield: '<path d="M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6l7-3z"/><path d="M9 12l2 2 4-4"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 018 0v3"/>',
  spark: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3z"/>',
  download: '<path d="M12 4v12m0 0l-4-4m4 4l4-4M5 20h14"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5"/>',
  pencil: '<path d="M4 20h4L18.5 9.5a2.1 2.1 0 00-3-3L5 17v3z"/><path d="M14 8l2 2"/>',
  archive: '<rect x="3" y="4" width="18" height="4" rx="1"/><path d="M5 8v11h14V8M10 12h4"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M8 3v4M16 3v4M3 10h18"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  home: '<path d="M4 11l8-7 8 7v9a1 1 0 01-1 1h-5v-6h-4v6H5a1 1 0 01-1-1v-9z"/>',
  file: '<path d="M7 3h7l4 4v14H7z"/><path d="M14 3v4h4M10 12h5M10 16h5"/>',
  wallet: '<path d="M4 7h15a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V6a2 2 0 012-2h11v3"/><path d="M16 13h.01"/>',
};

function icon(name, size = 20) {
  return `<svg class="ico" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ICONS.info}</svg>`;
}

function logo(size = 36) {
  return `<svg class="logo" width="${size}" height="${size}" viewBox="0 0 40 40" aria-hidden="true"><rect width="40" height="40" rx="12" fill="#115A45"/><path d="M10.5 27.5V13l9.5 8.2 9.5-8.2v14.5" fill="none" stroke="#FAF6EC" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/><circle cx="29.8" cy="10.8" r="2.3" fill="#DBA35B"/></svg>`;
}

// ---------- Utilidades ----------
function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function uid(prefix = 'id') {
  if (globalThis.crypto && typeof crypto.randomUUID === 'function') return `${prefix}-${crypto.randomUUID()}`;
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}
function todayISO() { return localISO(new Date()); }
function fmtMoney(n) {
  if (n == null || typeof n !== 'number' || !Number.isFinite(n)) return '—';
  try {
    return new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n).replace(/\u00a0/g, ' ');
  } catch { return `$${n.toFixed(2)}`; }
}
function fmtSigned(n) {
  if (n == null || typeof n !== 'number' || !Number.isFinite(n)) return '—';
  return `${n < 0 ? '−' : ''}${fmtMoney(Math.abs(n))}`;
}
function parseISODate(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0);
  return Number.isNaN(d.getTime()) ? null : d;
}
function fmtDate(iso, { year = true } = {}) {
  const d = parseISODate(iso);
  if (!d) return '—';
  return `${d.getDate()} ${MONTHS_SHORT[d.getMonth()]}${year ? ' ' + d.getFullYear() : ''}`;
}
function fmtDateLong(iso) { return formatSpanishDate(iso) || '—'; }
function fmtDateTime(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${d.getDate()} ${MONTHS_SHORT[d.getMonth()]} ${d.getFullYear()} · ${hh}:${mm}`;
}
function plural(n, one, many) { return `${n} ${n === 1 ? one : many}`; }
// Qué tan viejo es un dato: nunca presentamos un saldo al corte como si fuera de hoy.
const STALE_DAYS = 7;
function daysBetweenISO(fromISO, toISO = todayISO()) {
  const a = parseISODate(fromISO);
  const b = parseISODate(toISO);
  if (!a || !b) return null;
  return Math.round((b.getTime() - a.getTime()) / 86400000);
}
function ageLabel(iso, toISO = todayISO()) {
  const n = daysBetweenISO(iso, toISO);
  if (n == null) return '';
  if (n < 0) return `en ${plural(Math.abs(n), 'día', 'días')}`;
  if (n === 0) return 'hoy';
  return `hace ${plural(n, 'día', 'días')}`;
}
function freshnessOf(iso, toISO = todayISO()) {
  const days = daysBetweenISO(iso, toISO);
  return { iso, days, age: ageLabel(iso, toISO), stale: days != null && days > STALE_DAYS };
}
function latestISO(list) {
  const clean = (list || []).filter((x) => typeof x === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x)).sort();
  return clean.length ? clean[clean.length - 1] : null;
}
function daysLabel(sum) {
  if (sum.daysToDue == null) return { text: 'Sin fecha en el estado', cls: 'sin-fecha' };
  const n = sum.daysToDue;
  if (n < 0) return { text: `Venció hace ${plural(Math.abs(n), 'día', 'días')}`, cls: 'pasada' };
  if (n === 0) return { text: 'Vence hoy', cls: 'hoy' };
  if (n === 1) return { text: 'Vence mañana', cls: 'proxima' };
  return { text: `Vence en ${n} días`, cls: 'proxima' };
}
function bankName(code, fallback) {
  const map = { bbva: 'BBVA', nu: 'Nu', banamex: 'Banamex', revolut: 'Revolut' };
  return fallback || map[code] || 'Banco';
}
function bankMark(code, size = 'md') {
  const map = { bbva: ['B', '#143C7A'], nu: ['N', '#6B3FA0'], banamex: ['B', '#1B4F91'], revolut: ['R', '#1F2933'] };
  const [letter, bg] = map[code] || [(bankName(code)[0] || 'B'), '#115A45'];
  return `<span class="bank-mark bank-mark-${size}" style="background:${bg}" aria-hidden="true">${esc(letter)}</span>`;
}
function cardLabel(card) {
  if (!card) return 'Tarjeta';
  const name = bankName(card.bank, card.bankName);
  return card.last4 ? `${name} •••• ${card.last4}` : `${name} (sin terminación detectada)`;
}
function accountLabel(a) {
  if (!a) return 'Cuenta de débito';
  const name = bankName(a.bank, a.bankName);
  return `${name} débito ${a.last4 ? `•••• ${a.last4}` : '(sin terminación)'}`;
}
function tag(method) {
  const map = {
    leido: ['Leído', 'tag-leido', 'Dato leído directamente del estado de cuenta.'],
    inferido: ['Inferido', 'tag-inferido', 'La app lo dedujo de un patrón o de otro dato del estado.'],
    estimado: ['Estimado', 'tag-estimado', 'Es un cálculo o una estimación; no viene escrito en el estado.'],
    calculado: ['Calculado', 'tag-calculado', 'Calculado por la app a partir de los datos del estado.'],
    corregido: ['Corregido', 'tag-corregido', 'Dato corregido por ti.'],
    confirmado: ['Confirmado', 'tag-confirmado', 'Lo confirmaste tú; no es una verificación del banco.'],
    falta: ['Falta', 'tag-falta', 'No se encontró en el texto de este estado.'],
  };
  const [label, cls, title] = map[method] || map.inferido;
  return `<span class="tag ${cls}" title="${esc(title)}">${esc(label)}</span>`;
}
function freshnessCard({ stale = false, title, body, action = true }) {
  return `<section class="card freshness-card${stale ? ' is-stale' : ''}">
    <div class="freshness-head">${icon(stale ? 'alert' : 'clock', 18)}<strong>${title}</strong></div>
    <div class="freshness-body">${body}</div>
    ${action ? `<button type="button" class="btn btn-small btn-soft freshness-cta" data-action="import-pdf">${icon('upload', 15)} Importar estado nuevo</button>` : ''}
  </section>`;
}
function valueOf(field) {
  if (field == null) return null;
  return typeof field === 'object' && 'value' in field ? field.value : field;
}
function fieldValueText(key, field) {
  const v = valueOf(field);
  if (v == null || v === '') return null;
  if (key === 'last4') return `•••• ${v}`;
  if (key === 'periodStart' || key === 'periodEnd' || key === 'cutDate' || key === 'dueDate') return fmtDate(v);
  if (key === 'rate') return `${v}%`;
  if (MONEY_FIELD_KEYS.includes(key)) return fmtMoney(v);
  return String(v);
}

// ---------- Estado ----------
const state = {
  appMode: 'empty',
  cards: [],
  statements: [],
  accounts: [],
  transactions: [],
  cardPayments: [],
  paymentDismissals: [],
  contractDecisions: {},
  events: [],
  route: { tab: 'situacion' },
  pending: null,
  reviewEdit: false,
  reviewError: '',
  planGoal: 'current',
  savingsRate: 0,
  returnHash: '#situacion',
  toastTimer: null,
};

// ---------- Diálogos ----------
function modalBase(html) {
  const dlg = document.getElementById('modal');
  dlg.innerHTML = html;
  dlg.oncancel = null;
  dlg.onclick = null;
  if (!dlg.open) dlg.showModal();
  return dlg;
}
function closeModal() {
  const dlg = document.getElementById('modal');
  if (dlg.open) dlg.close();
}
function confirmModal({ title, body, confirmLabel = 'Aceptar', cancelLabel = 'Cancelar', danger = false }) {
  return new Promise((resolve) => {
    const dlg = modalBase(`
      <div class="modal-card">
        <h2 class="modal-title">${esc(title)}</h2>
        <div class="modal-body">${body}</div>
        <div class="modal-actions">
          <button type="button" class="btn ${danger ? 'btn-danger' : 'btn-primary'}" id="modalConfirm">${esc(confirmLabel)}</button>
          <button type="button" class="btn btn-secondary" id="modalCancel">${esc(cancelLabel)}</button>
        </div>
      </div>`);
    let done = false;
    const finish = (v) => { if (done) return; done = true; closeModal(); resolve(v); };
    dlg.querySelector('#modalConfirm').addEventListener('click', () => finish(true));
    dlg.querySelector('#modalCancel').addEventListener('click', () => finish(false));
    dlg.oncancel = (e) => { e.preventDefault(); finish(false); };
    dlg.onclick = (e) => { if (e.target === dlg) finish(false); };
    dlg.querySelector('#modalConfirm').focus();
  });
}
function infoModal({ title, body, actions = [] }) {
  return new Promise((resolve) => {
    const buttons = actions.map((a, i) => `<button type="button" class="btn ${a.style === 'primary' ? 'btn-primary' : a.style === 'danger' ? 'btn-danger' : 'btn-secondary'}" data-modal-value="${esc(a.value)}" data-modal-index="${i}">${esc(a.label)}</button>`).join('');
    const dlg = modalBase(`
      <div class="modal-card">
        <h2 class="modal-title">${esc(title)}</h2>
        <div class="modal-body">${body}</div>
        <div class="modal-actions">${buttons}</div>
      </div>`);
    let done = false;
    const finish = (v) => { if (done) return; done = true; closeModal(); resolve(v); };
    dlg.querySelectorAll('[data-modal-value]').forEach((b) => b.addEventListener('click', () => finish(b.getAttribute('data-modal-value'))));
    dlg.oncancel = (e) => { e.preventDefault(); finish(null); };
    dlg.onclick = (e) => { if (e.target === dlg) finish(null); };
    const first = dlg.querySelector('.modal-actions .btn');
    if (first) first.focus();
  });
}
function alertModal({ title, message, buttonLabel = 'Entendido' }) {
  return infoModal({
    title,
    body: `<p>${message}</p>`,
    actions: [{ label: buttonLabel, value: 'ok', style: 'primary' }],
  });
}
function passwordModal({ retry = false }) {
  return new Promise((resolve) => {
    const dlg = modalBase(`
      <form class="modal-card" id="pwdForm" novalidate>
        <h2 class="modal-title">${retry ? 'Esa contraseña no abrió el PDF' : 'Este PDF está protegido'}</h2>
        <div class="modal-body">
          <p>Escribe la contraseña del PDF solo para abrirlo. La app no la guarda ni la envía a ningún lado.</p>
          <label class="input-label" for="pdfPassword">Contraseña del PDF</label>
          <input class="input" id="pdfPassword" name="password" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" required>
          <p class="form-error" id="pwdError" hidden>Escribe la contraseña para continuar.</p>
        </div>
        <div class="modal-actions">
          <button type="submit" class="btn btn-primary">Abrir PDF</button>
          <button type="button" class="btn btn-secondary" id="pwdCancel">Cancelar</button>
        </div>
      </form>`);
    let done = false;
    const finish = (v) => { if (done) return; done = true; closeModal(); resolve(v); };
    const form = dlg.querySelector('#pwdForm');
    const input = dlg.querySelector('#pdfPassword');
    const err = dlg.querySelector('#pwdError');
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const v = input.value;
      if (!v) { err.hidden = false; input.focus(); return; }
      finish(v);
    });
    dlg.querySelector('#pwdCancel').addEventListener('click', () => finish(null));
    dlg.oncancel = (e) => { e.preventDefault(); finish(null); };
    dlg.onclick = (e) => { if (e.target === dlg) finish(null); };
    input.focus();
  });
}
function balanceModal({ account, existing = false }) {
  return new Promise((resolve) => {
    const cutTxt = account.cutDate ? `del ${fmtDate(account.cutDate)} (${ageLabel(account.cutDate)})` : 'de tu estado';
    const prefill = existing && Number.isFinite(account.currentBalance) ? String(account.currentBalance) : '';
    const dlg = modalBase(`
      <form class="modal-card" id="balanceForm" novalidate>
        <h2 class="modal-title">${existing ? 'Cambiar saldo actual' : 'Actualizar saldo de hoy'}</h2>
        <div class="modal-body">
          <p><strong>${esc(accountLabel(account))}</strong>${account.product ? ` · ${esc(account.product)}` : ''}</p>
          <p>Escribe el saldo que ves <strong>hoy</strong> en la app o el sitio de tu banco. Se guarda en tu teléfono con la fecha de hoy y se muestra como <strong>“saldo actual” (según ti)</strong>.</p>
          <p class="muted">No es una conexión con el banco y no cambia tus movimientos, tu presupuesto ni tu plan. El saldo al corte ${cutTxt} fue ${fmtMoney(account.closingBalance)} y se conserva como referencia.</p>
          <label class="input-label" for="currentBalanceInput">Saldo actual en tu cuenta</label>
          <input class="input" id="currentBalanceInput" name="currentBalance" type="number" inputmode="decimal" step="0.01" min="0" placeholder="0.00" value="${esc(prefill)}" autocomplete="off" required>
          <p class="form-error" id="balanceError" hidden></p>
        </div>
        <div class="modal-actions">
          <button type="submit" class="btn btn-primary">Guardar saldo</button>
          ${existing ? '<button type="button" class="btn btn-secondary" id="balanceClear">Quitar saldo actual</button>' : ''}
          <button type="button" class="btn btn-secondary" id="balanceCancel">Cancelar</button>
        </div>
      </form>`);
    let done = false;
    const finish = (v) => { if (done) return; done = true; closeModal(); resolve(v); };
    const form = dlg.querySelector('#balanceForm');
    const input = dlg.querySelector('#currentBalanceInput');
    const err = dlg.querySelector('#balanceError');
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const raw = String(input.value || '').trim();
      const n = Number(raw);
      if (raw === '' || !Number.isFinite(n) || n < 0) {
        err.textContent = 'Escribe un saldo válido, mayor o igual a 0.';
        err.hidden = false;
        input.focus();
        return;
      }
      finish({ action: 'save', amount: Math.round(n * 100) / 100 });
    });
    const clearBtn = dlg.querySelector('#balanceClear');
    if (clearBtn) clearBtn.addEventListener('click', () => finish({ action: 'clear' }));
    dlg.querySelector('#balanceCancel').addEventListener('click', () => finish(null));
    dlg.oncancel = (e) => { e.preventDefault(); finish(null); };
    dlg.onclick = (e) => { if (e.target === dlg) finish(null); };
    input.focus();
  });
}
function formModal({ title, intro = '', fieldsHtml, confirmLabel = 'Guardar', cancelLabel = 'Cancelar', danger = false, validate }) {
  return new Promise((resolve) => {
    const dlg = modalBase(`
      <form class="modal-card modal-card-wide" id="formModal" novalidate>
        <h2 class="modal-title">${esc(title)}</h2>
        <div class="modal-body">
          ${intro ? `<p>${intro}</p>` : ''}
          ${fieldsHtml}
          <p class="form-error" id="formModalError" hidden></p>
        </div>
        <div class="modal-actions">
          <button type="submit" class="btn ${danger ? 'btn-danger' : 'btn-primary'}">${esc(confirmLabel)}</button>
          <button type="button" class="btn btn-secondary" id="formModalCancel">${esc(cancelLabel)}</button>
        </div>
      </form>`);
    let done = false;
    const finish = (v) => { if (done) return; done = true; closeModal(); resolve(v); };
    const form = dlg.querySelector('#formModal');
    const err = dlg.querySelector('#formModalError');
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const res = validate(form);
      if (!res || !res.ok) {
        err.textContent = (res && res.error) || 'Revisa los datos e inténtalo de nuevo.';
        err.hidden = false;
        return;
      }
      finish(res.value);
    });
    dlg.querySelector('#formModalCancel').addEventListener('click', () => finish(null));
    dlg.oncancel = (e) => { e.preventDefault(); finish(null); };
    dlg.onclick = (e) => { if (e.target === dlg) finish(null); };
    const first = form.querySelector('input, select, textarea');
    if (first) first.focus();
  });
}

// ---------- Toast / Busy ----------
function showToast(msg) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.hidden = false;
  requestAnimationFrame(() => el.classList.add('show'));
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => {
    el.classList.remove('show');
    setTimeout(() => { el.hidden = true; }, 250);
  }, 3800);
}
function showBusy(title = 'Leyendo tu estado', detail = 'Se procesa en tu teléfono; no se sube a internet.') {
  const el = document.getElementById('busy');
  if (!el) return;
  el.querySelector('.busy-title').textContent = title;
  el.querySelector('.busy-detail').textContent = detail;
  el.hidden = false;
}
function hideBusy() {
  const el = document.getElementById('busy');
  if (el) el.hidden = true;
}

// ---------- Datos ----------
async function loadData() {
  const data = await loadAll();
  state.appMode = data.appMode || 'empty';
  state.cards = data.cards || [];
  state.statements = data.statements || [];
  state.accounts = data.accounts || [];
  state.transactions = data.transactions || [];
  state.events = data.events || [];
  const savedRate = Number(await getMeta('savingsRate', 0));
  state.savingsRate = [0, 10, 20, 30].includes(savedRate) ? savedRate : 0;
  const savedPayments = await getMeta('cardPayments', []);
  const validStatementIds = new Set(state.statements.map((s) => s.id));
  state.cardPayments = (Array.isArray(savedPayments) ? savedPayments : [])
    .filter((p) => p && typeof p === 'object' && typeof p.statementId === 'string' && validStatementIds.has(p.statementId));
  const savedDismissals = await getMeta('paymentDismissals', []);
  state.paymentDismissals = (Array.isArray(savedDismissals) ? savedDismissals : []).filter((k) => typeof k === 'string').slice(0, 500);
  const savedContracts = await getMeta('contractDecisions', {});
  state.contractDecisions = (savedContracts && typeof savedContracts === 'object' && !Array.isArray(savedContracts))
    ? Object.fromEntries(Object.entries(savedContracts).filter(([k, v]) => typeof k === 'string' && v && ['confirmed', 'dismissed'].includes(v.status)))
    : {};
}
async function addEvent(type, summary, detail = {}) {
  const ev = { id: uid('ev'), ts: new Date().toISOString(), type, summary, detail };
  await dbPut('events', ev);
  state.events.unshift(ev);
  return ev;
}
function statementsForCard(cardId) {
  return state.statements
    .filter((s) => s.cardId === cardId)
    .sort((a, b) => String(getVal(b, 'cutDate') || '').localeCompare(String(getVal(a, 'cutDate') || '')) || String(b.createdAt).localeCompare(String(a.createdAt)));
}
function getVal(st, key) { return getField(st, key); }
function latestStatementForCard(cardId) { return statementsForCard(cardId)[0] || null; }
function latestEntries() {
  return state.cards
    .map((card) => {
      const st = latestStatementForCard(card.id);
      if (!st) return null;
      return { card, statement: st, sum: summarizeStatement(st, todayISO()) };
    })
    .filter(Boolean)
    .sort((a, b) => cardLabel(a.card).localeCompare(cardLabel(b.card)));
}
function allPlans(entries) {
  const out = [];
  for (const e of entries) {
    for (const p of e.sum.msi.plans || []) out.push({ ...p, cardLabel: cardLabel(e.card), cardId: e.card.id });
  }
  return out;
}
function currentPlan(entries = latestEntries()) {
  const sts = entries.map(({ card, statement }) => ({ ...statement, label: cardLabel(card) }));
  return applyPaidCards(buildPaymentPlan(sts, todayISO()), state.cardPayments);
}
// Opciones para la conciliación: pagos ya aplicados (no se vuelven a proponer) y descartados.
function reconciliationOptions() {
  const appliedKeys = (state.cardPayments || []).filter((p) => p && p.source === 'debit' && p.debitKey).map((p) => p.debitKey);
  return {
    transactions: state.transactions || [],
    dismissals: [...(state.paymentDismissals || []), ...appliedKeys],
    goal: state.planGoal === 'noInterest' ? 'noInterest' : 'current',
  };
}
// Compromisos con débito que la persona descartó (“no es mío”): dejan de apartarse como fijos.
function excludedCommitmentKeys() {
  return Object.entries(state.contractDecisions || {})
    .filter(([k, v]) => k.startsWith('debit|') && v && v.status === 'dismissed')
    .map(([k]) => k);
}
function nextMonthISO(iso) {
  const d = parseISODate(iso);
  if (!d) return null;
  return localISO(new Date(d.getFullYear(), d.getMonth() + 1, d.getDate(), 12, 0, 0));
}

// ---------- Formularios de estado ----------
function inputValueFor(key, field) {
  const v = valueOf(field);
  return v == null ? '' : String(v);
}
function renderEditForm(fields) {
  return `<div class="edit-form">
    ${FIELD_GROUPS.map((g) => `
      <fieldset class="edit-group">
        <legend>${esc(g.title)}</legend>
        <div class="edit-grid">
          ${g.keys.map((key) => {
            const def = EDIT_FIELDS.find((f) => f.key === key);
            if (!def) return '';
            const val = inputValueFor(key, fields?.[key]);
            const type = def.type === 'money' || def.type === 'rate' ? 'number' : def.type === 'date' ? 'date' : 'text';
            const attrs = def.type === 'money' ? 'step="0.01" min="0" inputmode="decimal"' : def.type === 'rate' ? 'step="0.01" min="0" max="300" inputmode="decimal"' : def.type === 'last4' ? 'inputmode="numeric" maxlength="4" pattern="\\d{4}" autocomplete="off"' : '';
            const placeholder = def.placeholder ? `placeholder="${esc(def.placeholder)}"` : '';
            const cls = def.type === 'last4' || def.type === 'rate' ? ' input-short' : '';
            return `<div class="edit-field${key === 'last4' || key === 'rate' ? ' is-short' : ''}">
              <label class="input-label" for="edit-${key}">${esc(def.label)}</label>
              <input class="input${cls}" id="edit-${key}" name="${key}" type="${type}" value="${esc(val)}" ${attrs} ${placeholder}>
            </div>`;
          }).join('')}
        </div>
      </fieldset>`).join('')}
  </div>`;
}
function buildFieldsFromForm(form, originalFields) {
  const fields = JSON.parse(JSON.stringify(originalFields || {}));
  const corrections = [];
  for (const def of EDIT_FIELDS) {
    const input = form.elements[def.key];
    if (!input) continue;
    const raw = String(input.value ?? '').trim();
    const orig = originalFields?.[def.key] ?? null;
    const origVal = orig ? valueOf(orig) : null;
    let val = null;
    if (raw !== '') {
      if (def.type === 'last4') {
        const digits = raw.replace(/\D/g, '');
        if (!/^\d{4}$/.test(digits)) return { ok: false, error: 'La terminación de la tarjeta debe tener 4 dígitos.' };
        val = digits;
      } else if (def.type === 'date') {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(raw) || parseDate(raw) !== raw) return { ok: false, error: `${def.label}: fecha inválida.` };
        val = raw;
      } else if (def.type === 'money') {
        const n = parseAmount(raw);
        if (n == null || !Number.isFinite(n) || n < 0) return { ok: false, error: `${def.label}: escribe un monto válido (mayor o igual a 0).` };
        val = Math.round(n * 100) / 100;
      } else if (def.type === 'rate') {
        const n = parseAmount(raw);
        if (n == null || !Number.isFinite(n) || n < 0 || n > 300) return { ok: false, error: `${def.label}: escribe una tasa entre 0 y 300.` };
        val = n;
      }
    }
    const same = (origVal == null && val == null) || (typeof origVal === 'number' && typeof val === 'number' ? Math.abs(origVal - val) < 0.005 : String(origVal ?? '') === String(val ?? ''));
    if (raw === '' && origVal == null) continue;
    if (!same) {
      corrections.push({ field: def.key, label: def.label });
      if (val == null) delete fields[def.key];
      else fields[def.key] = { value: val, method: 'corregido', source: { label: 'Corregido por ti', line: 'Dato corregido manualmente.' } };
    }
  }
  const ps = valueOf(fields.periodStart); const pe = valueOf(fields.periodEnd);
  if (ps && pe && ps > pe) return { ok: false, error: 'El inicio del periodo no puede ser posterior a su fin.' };
  return { ok: true, fields, corrections };
}
function statusFromFields(fields) {
  const issues = computeIssues(fields);
  return { issues, status: issues.length ? 'parcial' : 'completo' };
}

// ---------- Render: piezas ----------
function topbarMain() {
  return `<header class="topbar">
    <a class="brand" href="#situacion" data-nav="#situacion" aria-label="Mi Semana, ir a situación">${logo(36)}<span class="brand-text"><span class="brand-name">Mi Semana</span><span class="brand-sub">Tu dinero, en claro</span></span></a>
    <span class="phase-pill">${PHASE}</span>
  </header>`;
}
function topbarBack(backHash, backLabel, { action = null } = {}) {
  return `<header class="topbar topbar-sub">
    <button type="button" class="back-btn" ${action ? `data-action="${esc(action)}"` : `data-nav="${esc(backHash)}"`}>${icon('arrowLeft', 18)}<span>${esc(backLabel)}</span></button>
    <span class="phase-pill">${PHASE}</span>
  </header>`;
}
function demoBanner() {
  if (state.appMode !== 'demo') return '';
  return `<div class="demo-banner" role="status">${icon('spark', 16)}<span><strong>Datos de ejemplo.</strong> No son tus finanzas reales.</span><button type="button" class="link-btn" data-action="exit-demo">Salir</button></div>`;
}
function bottomNav(active = 'situacion') {
  const items = [
    ['situacion', 'Situación', 'situacion'],
    ['caja', 'Caja', 'wallet'],
    ['plan', 'Plan', 'calendar'],
    ['deudas', 'Deudas', 'deudas'],
    ['memoria', 'Memoria', 'memoria'],
    ['ajustes', 'Ajustes', 'ajustes'],
  ];
  return `<nav class="bottom-nav" aria-label="Navegación principal">
    ${items.map(([tab, label, ic]) => `<a class="nav-item${active === tab ? ' active' : ''}" href="#${tab}" data-nav="#${tab}" ${active === tab ? 'aria-current="page"' : ''}>
      <span class="nav-ico">${icon(ic, 21)}</span><span>${label}</span>
    </a>`).join('')}
  </nav>`;
}
function fieldRow(key, field, { compact = false } = {}) {
  const val = fieldValueText(key, field);
  const missing = val == null;
  const method = field?.method || (missing ? 'falta' : 'leido');
  return `<div class="field-row${missing ? ' is-missing' : ''}">
    <div class="field-main"><span class="field-label">${esc(FIELD_NAMES[key] || key)}</span><span class="field-value">${missing ? 'No encontrado' : esc(val)}</span></div>
    <div class="field-side">${tag(method)}</div>
  </div>`;
}
function renderFields(fields) {
  const groups = FIELD_GROUPS.map((g) => {
    const keys = g.keys.filter((k) => !(OPTIONAL_FIELD_KEYS.has(k) && valueOf(fields?.[k]) == null));
    return `<div class="field-group">
      <div class="field-group-title">${esc(g.title)}</div>
      ${keys.map((k) => fieldRow(k, fields?.[k])).join('')}
    </div>`;
  }).join('');
  return `<div class="fields">${groups}</div>`;
}
function renderSources(fields, { title = 'Ver de dónde salió cada dato' } = {}) {
  const rows = [];
  for (const [key, label] of Object.entries(FIELD_NAMES)) {
    const f = fields?.[key];
    if (!f) continue;
    const line = f.source?.line;
    if (!line) continue;
    rows.push(`<div class="source-row"><div class="source-head"><span>${esc(label)}</span>${tag(f.method)}</div><code>${esc(line)}</code></div>`);
  }
  if (!rows.length) return '';
  return `<details class="sources"><summary>${icon('file', 16)}<span>${esc(title)}</span>${icon('chevronRight', 16)}</summary><div class="source-list">${rows.join('')}</div></details>`;
}
function renderMsiPlans(plans, { emptyText = 'No detecté cargos a meses sin intereses.' } = {}) {
  if (!plans || !plans.length) return `<div class="empty-note">${icon('info', 18)}<span>${esc(emptyText)}</span></div>`;
  return `<div class="msi-list">${plans.map((p) => {
    const pct = p.total ? Math.min(100, Math.round((p.current / p.total) * 100)) : 0;
    const footLeft = p.futureCharges != null ? `Faltan ${plural(p.futureCharges, 'cuota', 'cuotas')} por cargar` : 'Cuotas futuras por calcular';
    const footRight = p.futureDebt != null ? `${p.futureDebtMethod === 'leido' ? 'Saldo pendiente' : 'Deuda futura estimada'} ${fmtMoney(p.futureDebt)}` : 'Monto de cuota no detectado';
    return `<article class="msi-card">
      <div class="msi-top">
        <div class="msi-main">
          <div class="msi-merchant">${esc(p.merchant)}</div>
          <div class="msi-meta">${p.cardLabel ? esc(p.cardLabel) + ' · ' : ''}Cuota ${p.current} de ${p.total}${p.originalAmount != null ? ` · Original ${fmtMoney(p.originalAmount)}` : ''}</div>
        </div>
        <div class="msi-cuota">${p.cuota != null ? fmtMoney(p.cuota) : '—'}<span>/mes</span></div>
      </div>
      <div class="progress" aria-label="Avance del plan ${p.current} de ${p.total}" role="img"><span style="width:${pct}%"></span></div>
      <div class="msi-foot"><span>${esc(footLeft)}</span><span>${esc(footRight)}</span></div>
      <div class="msi-tags">${tag('leido')}${p.futureDebt != null ? tag(p.futureDebtMethod || 'estimado') : tag('falta')}</div>
    </article>`;
  }).join('')}</div>`;
}
function renderRecurring(items, { emptyText = 'No detecté cargos recurrentes conocidos en tus estados.' } = {}) {
  if (!items || !items.length) return `<div class="empty-note">${icon('info', 18)}<span>${esc(emptyText)}</span></div>`;
  return `<div class="recurring-list">${items.map((c) => {
    const isRec = c.status === 'recurrente';
    const sub = `${c.periodCount ? `${isRec ? 'Recurrente' : 'Candidato'} · visto en ${plural(c.periodCount, 'estado', 'estados')}` : 'Detectado en este estado'}${c.confirmed ? ' · Confirmado por ti' : ''}`;
    const ic = c.keyword === 'smartfit' ? 'situacion' : c.keyword === 'seguro' ? 'shield' : c.keyword === 'streaming' ? 'spark' : 'file';
    return `<div class="recurring-row">
      <span class="recurring-ico">${icon(ic, 18)}</span>
      <div class="recurring-main"><div class="recurring-name">${esc(c.merchant)}${c.cardLabel ? `<span class="recurring-card">${esc(c.cardLabel)}</span>` : ''}</div><div class="recurring-sub">${esc(sub)}</div></div>
      <div class="recurring-right"><span class="recurring-amount">${fmtMoney(c.amount)}</span>${c.confirmed ? tag('confirmado') : tag('inferido')}</div>
    </div>`;
  }).join('')}</div>`;
}
function renderScenarios(scenarios) {
  if (!scenarios || !scenarios.length) return '';
  return `<div class="scenario-list">${scenarios.map((s) => {
    const isTotal = s.months === 0 || /no\s+generar\s+intereses/i.test(s.label);
    return `<div class="scenario-row${isTotal ? ' is-total' : ''}">
      <div class="scenario-main"><span class="scenario-label">${esc(s.label)}</span><span class="scenario-pay">Pagas ${fmtMoney(s.payment)}</span></div>
      <div class="scenario-side"><span class="scenario-duration">${esc(s.duration)}</span><span class="scenario-interest">${s.interest > 0 ? `Intereses ${fmtMoney(s.interest)}` : 'Sin intereses'}</span></div>
    </div>`;
  }).join('')}</div>`;
}
/** Explicaciones locales y deterministas de lo más importante del estado. */
function renderUnderstand(statement, sum) {
  const scenarios = sum.paymentScenarios || [];
  const noInterest = sum.noInterest ?? sum.stateBalance;
  const options = [];
  if (noInterest != null) options.push({
    key: 'total', icon: 'shield', title: 'Pago para no generar intereses', amount: noInterest,
    text: 'Cubre tus compras regulares del periodo. Si pagas esto, no se generan intereses sobre ellas. Los MSI y cargos con intereses siguen su propio plan.',
  });
  if (sum.minimumPlusDeferred != null) options.push({
    key: 'min-plus', icon: 'calendar', title: 'Pago mínimo + diferidos a meses', amount: sum.minimumPlusDeferred,
    text: 'Suma tu pago mínimo y la mensualidad de tus compras o cargos diferidos a meses. Te mantiene al corriente y cubre lo que toca de tus MSI este periodo.',
  });
  if (sum.minimum != null) options.push({
    key: 'min', icon: 'alert', title: 'Pago mínimo', amount: sum.minimum,
    text: 'Es lo menos que puedes pagar para mantener tu crédito al corriente. Si pagas solo esto, el saldo que no cubras genera intereses.',
  });
  const optionsHtml = options.length ? `<section class="card understand-card">
      <div class="understand-head"><h3>¿Cuánto puedes pagar este periodo?</h3>${tag('leido')}</div>
      <div class="pay-options">${options.map((o) => `<div class="pay-option${o.key === 'total' ? ' is-recommended' : ''}">
        <span class="pay-option-ico">${icon(o.icon, 18)}</span>
        <div class="pay-option-main"><div class="pay-option-head"><strong>${esc(o.title)}</strong><span class="pay-option-amount">${fmtMoney(o.amount)}</span></div><p>${esc(o.text)}</p></div>
      </div>`).join('')}</div>
    </section>` : '';
  const minScenario = scenarios.find((s) => /^el\s+pago\s+m[ií]nimo$/i.test(s.label) && s.months > 0);
  const totalScenario = scenarios.find((s) => /no\s+generar\s+intereses/i.test(s.label));
  let scenarioSection = '';
  if (scenarios.length) {
    const callout = minScenario
      ? `<div class="insight-callout"><span class="insight-ico">${icon('clock', 18)}</span><div><strong>Si pagas solo el mínimo…</strong><p>Según la tabla de tu estado, tardarías <strong>${esc(minScenario.duration)}</strong> en terminar de pagar tus compras regulares y pagarías <strong>${fmtMoney(minScenario.interest)}</strong> de intereses.${totalScenario ? ` Si pagas <strong>${fmtMoney(totalScenario.payment)}</strong> este periodo, no generas intereses sobre esas compras.` : ''}</p></div></div>`
      : '';
    scenarioSection = `<section class="card understand-card">
      <div class="understand-head"><h3>Si pagas solo el mínimo</h3>${tag('leido')}</div>
      ${callout}
      ${renderScenarios(scenarios)}
      <p class="scenario-note">Datos leídos de la tabla de tu estado. Asumen que no haces más compras o disposiciones de efectivo, que pagas a tiempo y que la tasa no cambia.</p>
    </section>`;
  }
  let costSection = '';
  if (sum.interest != null) {
    costSection = `<section class="card understand-card">
      <div class="understand-head"><h3>¿Por qué hay intereses este periodo?</h3>${tag('leido')}</div>
      <div class="cost-breakdown">
        <div><span>Intereses</span><strong>${fmtMoney(sum.interest)}</strong></div>
        ${sum.iva != null ? `<div><span>IVA de intereses y comisiones</span><strong>${fmtMoney(sum.iva)}</strong></div>` : ''}
        ${sum.interestCost != null && sum.iva != null ? `<div class="cost-total"><span>Intereses + IVA</span><strong>${fmtMoney(sum.interestCost)}</strong></div>` : ''}
      </div>
      <p class="understand-note">Es el costo de financiar el saldo que no cubriste del periodo anterior con tu pago. Si pagas el <strong>pago para no generar intereses</strong>, en el siguiente periodo no se generan intereses sobre tus compras regulares.</p>
    </section>`;
  }
  let utilizationSection = '';
  if (sum.utilization != null && sum.creditLimit != null) {
    const used = sum.creditAvailable != null ? Math.round((sum.creditLimit - sum.creditAvailable) * 100) / 100 : sum.totalDebt;
    const pct = Math.max(0, Math.min(100, sum.utilization));
    utilizationSection = `<section class="card understand-card">
      <div class="understand-head"><h3>Uso de tu límite de crédito</h3>${tag('calculado')}</div>
      <div class="utilization-top"><strong>${sum.utilization.toFixed(2).replace('.', ',')}% usado</strong><span>${fmtMoney(used)} de ${fmtMoney(sum.creditLimit)}</span></div>
      <div class="usage-bar" role="img" aria-label="Uso del límite de crédito: ${pct}%"><span style="width:${pct}%"></span></div>
      <p class="understand-note">${sum.creditAvailable != null ? `Te quedan <strong>${fmtMoney(sum.creditAvailable)}</strong> disponibles. ` : ''}Este porcentaje solo dice cuánto de tu línea ya está comprometido; no es una calificación ni una recomendación.</p>
    </section>`;
  }
  const glossary = [
    ['Fecha de corte', 'El día en que el banco cierra tu estado de cuenta. Con el saldo de ese día se calculan los intereses y el pago del periodo.'],
    ['Fecha límite de pago', 'El día máximo para pagar sin caer en mora. Si pagas después, pueden cobrarte comisiones por pago tardío e intereses moratorios.'],
    ['Pago para no generar intereses', 'El monto que cubre tus compras regulares del periodo. Si pagas esto, no se generan intereses sobre ellas en el siguiente periodo. Los MSI y los cargos con intereses siguen su propio plan.'],
    ['Pago mínimo', 'Lo menos que debes pagar para que tu crédito se considere al corriente. No significa que con eso termines tu deuda: el saldo que no cubras genera intereses.'],
    ['Pago mínimo + diferidos a meses', 'La suma de tu pago mínimo y la mensualidad de tus compras o cargos diferidos a meses.'],
    ['Meses sin intereses (MSI)', 'Compras que divides en cuotas mensuales sin pagar intereses. El estado muestra cuántas cuotas llevas (por ejemplo, 10 de 12) y cuánto falta por pagar.'],
    ['Intereses e IVA', 'Los intereses son el costo de financiar el saldo que no pagaste. El IVA es el impuesto que corresponde a esos intereses y comisiones.'],
    ['Límite y crédito disponible', 'El límite es el crédito total que el banco te autorizó. El disponible es lo que aún puedes usar; la diferencia es lo que ya tienes comprometido.'],
    ['Tasa de interés anual', 'El porcentaje anual que se usa para calcular los intereses. En las tarjetas puede ser variable: cambia con el tiempo.'],
    ['CAT', 'Costo Anual Total: una medida que incluye la tasa y otros costos. Sirve para comparar tarjetas; no es lo que pagas cada mes.'],
  ];
  if (!optionsHtml && !scenarioSection && !costSection && !utilizationSection) return '';
  return `<div class="understand">
    ${optionsHtml}
    ${scenarioSection}
    ${costSection}
    ${utilizationSection}
    <details class="glossary card">
      <summary>${icon('info', 18)}<span>Glosario: qué significa cada término</span>${icon('chevronRight', 18)}</summary>
      <dl class="glossary-list">${glossary.map(([t, d]) => `<div><dt>${esc(t)}</dt><dd>${esc(d)}</dd></div>`).join('')}</dl>
    </details>
  </div>`;
}
function reviewNote() {
  return '';
}

// ---------- Vistas ----------
function renderEmpty() {
  return `<div class="onboarding">
    ${topbarMain()}
    <main class="page onboarding-page">
      <p class="eyebrow">Tu dinero, sin interrogatorios</p>
      <h1 class="display">Tu deuda,<br><em>en claro.</em></h1>
      <p class="lede">Comparte un estado de cuenta en PDF, de crédito o de débito. La app lo lee en tu teléfono y te muestra tu saldo real, tu próximo pago, tus MSI, lo que pagas de intereses, tu plan semanal de pagos y tu caja: ingreso, gastos y movimientos. Sin capturar nada.</p>
      <div class="onboard-card card">
        <div class="onboard-card-top"><span class="mini-label">Lo que la app va a leer por ti</span>${tag('leido')}</div>
        <div class="onboard-lines">
          <div><span>Saldo al corte</span><strong>de tu PDF</strong></div>
          <div><span>Próximo pago</span><strong>con fecha</strong></div>
          <div><span>MSI</span><strong>cuota X de Y</strong></div>
          <div><span>Intereses</span><strong>lo que pagas</strong></div>
          <div><span>Débito</span><strong>ingreso y gastos</strong></div>
          <div><span>Plan</span><strong>cuánto pagar</strong></div>
        </div>
        <div class="onboard-card-foot">${icon('spark', 16)} <span>Todo con su fuente, para que sepas de dónde salió cada cifra.</span></div>
      </div>
      <div class="btn-stack">
        <button type="button" class="btn btn-primary btn-lg" data-action="import-pdf">${icon('upload', 20)} Importar estado de cuenta (PDF)</button>
        <button type="button" class="btn btn-ghost" data-action="load-demo">Probar con datos de ejemplo</button>
      </div>
      <p class="onboard-restore"><button type="button" class="link-btn" data-action="import-backup">¿Ya tienes un respaldo? Impórtalo aquí</button></p>
      <ul class="trust-list">
        <li>${icon('lock', 19)}<span><strong>Se lee en tu teléfono.</strong> El PDF no se sube a internet ni se guarda.</span></li>
        <li>${icon('shield', 19)}<span><strong>Sin contraseñas bancarias.</strong> No nos conectamos a tu banco.</span></li>
        <li>${icon('spark', 19)}<span><strong>Cero formularios.</strong> No capturas presupuesto, gastos ni tarjetas.</span></li>
      </ul>
      <section class="phase-note card">
        <div class="eyebrow">${PHASE} · lo que ya hace</div>
        <p>Lee estados de crédito de <strong>Nu y BBVA</strong> y de débito de <strong>BBVA, Banamex y Nu</strong>. Arma tu situación de deuda, tu plan semanal de pagos, tu caja y tu presupuesto semanal: ingreso detectado, gastos, compromisos y movimientos.</p>
        <p class="muted">Lo siguiente: APK con recordatorios/notificaciones, más formatos de banco y la IA que entiende tu situación (Fase 4).</p>
      </section>
      <p class="fineprint">¿Cómo consigo mi estado? En la app de tu banco: <em>Estado de cuenta → Descargar PDF</em>. Guárdalo y compártelo aquí. Si está protegido, te pediremos su contraseña solo para abrirlo.</p>
    </main>
  </div>`;
}

function homeRemindersCard(plan, entries, paidMap) {
  const goalKey = state.planGoal === 'noInterest' ? 'noInterest' : 'current';
  const goalName = goalKey === 'noInterest' ? 'Sin intereses' : 'Al corriente';
  const rows = [];
  for (const { card, statement, sum } of entries) {
    if (paidMap.has(statement.id)) continue;
    const d = sum.daysToDue;
    if (d == null || d > 14) continue;
    const c = plan.cards.find((x) => x.statementId === statement.id);
    const target = c?.targets?.[goalKey]?.amount ?? null;
    const when = d < 0 ? `Venció hace ${plural(Math.abs(d), 'día', 'días')}` : d === 0 ? 'Vence hoy' : d === 1 ? 'Vence mañana' : `Vence en ${plural(d, 'día', 'días')}`;
    rows.push({ d, html: `<div class="reminder-row${d < 0 ? ' is-overdue' : ''}"><span class="reminder-ico">${icon('calendar', 16)}</span><div class="reminder-main"><strong>${esc(cardLabel(card))}</strong><span>${esc(when)}${target != null ? ` · ${fmtMoney(target)}` : ''} · ${goalName}</span></div><a class="text-link" href="#plan" data-nav="#plan">Ver plan ${icon('chevronRight', 14)}</a></div>` });
  }
  rows.sort((a, b) => a.d - b.d);
  if (!rows.length) return '';
  return `<section class="card reminder-card">
    <div class="freshness-head">${icon('clock', 18)}<strong>Recordatorios de pago</strong></div>
    <p class="reminder-sub">Lo que vence en los próximos 14 días (o ya venció), según tus últimos estados. Se ve al abrir la app; todavía no suena con la app cerrada.</p>
    <div class="reminder-list">${rows.map((r) => r.html).join('')}</div>
    <p class="reminder-note">Si ya pagaste, márcalo en Plan o importa tu estado más reciente. El monto es el de tu meta ${goalName}. La app no verifica el pago con el banco.</p>
  </section>`;
}

function renderHome() {
  const entries = latestEntries();
  if (!entries.length) return '';
  const incomplete = entries.some((e) => e.sum.estimatedDebt == null || e.sum.msi.incomplete);
  const knownDebt = entries.reduce((s, e) => s + (e.sum.estimatedDebt ?? 0), 0);
  const hasAnyDebt = entries.some((e) => e.sum.estimatedDebt != null);
  const totalBalance = entries.reduce((s, e) => s + (e.sum.stateBalance ?? 0), 0);
  const totalFutureMsi = entries.reduce((s, e) => s + (e.sum.msi.futureDebt ?? 0), 0);
  const anyBalance = entries.some((e) => e.sum.stateBalance != null);
  const interestValues = entries.map((e) => e.sum.interest).filter((v) => v != null);
  const feeValues = entries.map((e) => e.sum.fees).filter((v) => v != null);
  const minValues = entries.map((e) => e.sum.minimum).filter((v) => v != null);
  const ivaValues = entries.map((e) => e.sum.iva).filter((v) => v != null);
  const interestTotal = interestValues.length ? interestValues.reduce((a, b) => a + b, 0) : null;
  const feeTotal = feeValues.length ? feeValues.reduce((a, b) => a + b, 0) : null;
  const minTotal = minValues.length ? minValues.reduce((a, b) => a + b, 0) : null;
  const ivaTotal = ivaValues.length ? ivaValues.reduce((a, b) => a + b, 0) : null;
  const sourceBits = entries.map((e) => `${cardLabel(e.card)} (corte ${fmtDate(e.sum.cutDate)})`).join(' · ');
  const plans = allPlans(entries);
  const creditLatest = latestISO(entries.map((e) => e.sum.cutDate));
  const creditFresh = freshnessOf(creditLatest);
  const cfHome = state.accounts.length ? analyzeDebitActivity(state.transactions || [], state.accounts || [], { todayISO: todayISO() }) : null;
  const debitEnd = cfHome?.windowEnd || null;
  const debitFresh = debitEnd ? freshnessOf(debitEnd) : null;
  const homeStale = !!creditFresh.stale || !!(debitFresh && debitFresh.stale);
  const freshBits = [];
  if (creditLatest) freshBits.push(`Tarjetas: cortes hasta el ${fmtDate(creditLatest)} (${creditFresh.age})`);
  if (debitEnd) freshBits.push(`Débito: movimientos hasta el ${fmtDate(debitEnd)} (${debitFresh.age})`);
  // Recurrentes con tarjeta: los descartados no se muestran; los confirmados se marcan.
  const recurring = creditRecurringWithLabels()
    .filter((r) => state.contractDecisions?.[r.contractKey]?.status !== 'dismissed')
    .map((r) => ({ ...r, confirmed: state.contractDecisions?.[r.contractKey]?.status === 'confirmed' }));
  const issues = [];
  for (const e of entries) {
    if (e.statement.issues?.length) issues.push({ card: e.card, statement: e.statement, issues: e.statement.issues });
  }
  const paidMap = new Map(state.cardPayments.map((p) => [p.statementId, p]));
  const dueCards = entries.map(({ card, statement, sum }) => {
    const dl = daysLabel(sum);
    const payment = paidMap.get(statement.id);
    const noInterest = sum.noInterest ?? sum.stateBalance;
    const pastNote = payment
      ? `<div class="paid-note">${icon('check', 16)}<span>${payment.source === 'debit'
        ? `Se aplicó un pago de ${fmtMoney(payment.debitAmount ?? payment.amount ?? 0)} detectado en tu débito${payment.debitDate ? ` el ${fmtDate(payment.debitDate)}` : ''} a este periodo.`
        : `Marcaste este periodo como pagado${payment.paidAt ? ` el ${fmtDate(payment.paidAt)}` : ''}.`} El estado sigue mostrando el saldo al corte; el siguiente estado confirmará el pago.</span></div>`
      : (sum.dueStatus === 'pasada'
        ? `<div class="inline-warning">${icon('info', 16)}<span>Según este estado, la fecha límite ya pasó. La app aún no sabe si lo pagaste: todavía no concilia pagos con tarjeta. Si ya pagaste, márcalo en Plan o importa un estado más reciente.</span></div>`
        : '');
    const statusPill = payment ? `<span class="status-pill status-pagada">Pagado</span>` : `<span class="status-pill status-${dl.cls}">${esc(dl.text)}</span>`;
    return `<article class="card pay-card">
      <div class="pay-head">
        <div class="card-id">${bankMark(card.bank)}<div><strong>${esc(cardLabel(card))}</strong><span>Estado de crédito · corte ${fmtDate(sum.cutDate)} (${esc(ageLabel(sum.cutDate))})</span></div></div>
        ${statusPill}
      </div>
      <div class="pay-main">
        <div class="pay-date-block">
          <span class="mini-label">Fecha límite de pago</span>
          <div class="pay-date">${sum.dueDate ? esc(fmtDate(sum.dueDate)) : 'No encontrada'}</div>
        </div>
        <div class="pay-amounts">
          <div><span class="mini-label">Para no generar intereses</span><strong>${fmtMoney(noInterest)}</strong></div>
          <div><span class="mini-label">Pago mínimo</span><strong>${fmtMoney(sum.minimum)}</strong></div>
          ${sum.minimumPlusDeferred != null ? `<div><span class="mini-label">Pago mínimo + diferidos</span><strong>${fmtMoney(sum.minimumPlusDeferred)}</strong></div>` : ''}
        </div>
      </div>
      ${pastNote}
      <div class="pay-foot">
        <span class="pay-source">${tag('leido')} Del estado</span>
        <a class="text-link" href="#deudas/${esc(card.id)}" data-nav="#deudas/${esc(card.id)}">Ver tarjeta y fuentes ${icon('chevronRight', 16)}</a>
      </div>
    </article>`;
  }).join('');
  const insights = [];
  for (const { card, sum } of entries) {
    const sc = sum.paymentScenarios || [];
    const minScenario = sc.find((s) => /^el\s+pago\s+m[ií]nimo$/i.test(s.label) && s.months > 0);
    const totalScenario = sc.find((s) => /no\s+generar\s+intereses/i.test(s.label));
    if (!minScenario && sum.interest == null && sum.utilization == null) continue;
    const items = [];
    if (minScenario) items.push(`${icon('clock', 16)}<span>Si pagas solo el mínimo de <strong>${fmtMoney(minScenario.payment)}</strong>, tardarías <strong>${esc(minScenario.duration)}</strong> y pagarías <strong>${fmtMoney(minScenario.interest)}</strong> de intereses.</span>`);
    if (totalScenario) items.push(`${icon('check', 16)}<span>Si pagas <strong>${fmtMoney(totalScenario.payment)}</strong> este periodo, no generas intereses sobre tus compras regulares.</span>`);
    if (sum.interest != null) items.push(`${icon('file', 16)}<span>Este periodo te cobraron <strong>${fmtMoney(sum.interest)}</strong> de intereses${sum.iva != null ? ` + <strong>${fmtMoney(sum.iva)}</strong> de IVA` : ''}.</span>`);
    if (sum.utilization != null) items.push(`${icon('situacion', 16)}<span>Estás usando <strong>${sum.utilization.toFixed(2).replace('.', ',')}%</strong> de tu límite de crédito (${fmtMoney(sum.creditLimit)}).</span>`);
    insights.push(`<section class="card insight-card">
      <div class="insight-card-head">${bankMark(card.bank)}<div><strong>${esc(cardLabel(card))}</strong><span>Lo que debes saber de tu estado</span></div></div>
      <ul class="insight-list">${items.map((it) => `<li>${it}</li>`).join('')}</ul>
      <a class="text-link" href="#deudas/${esc(card.id)}" data-nav="#deudas/${esc(card.id)}">Entiende tu estado ${icon('chevronRight', 16)}</a>
    </section>`);
  }
  const plan = currentPlan(entries);
  const planCur = plan.goals.current;
  const planNo = plan.goals.noInterest;
  let planTeaser = '';
  if (planCur.weeks > 0 || planNo.weeks > 0) {
    planTeaser = `<section class="card plan-teaser">
      <div class="plan-teaser-head"><h3>Tu plan de pagos</h3><a class="text-link" href="#plan" data-nav="#plan">Ver plan ${icon('chevronRight', 16)}</a></div>
      ${planCur.weeks ? `<div class="plan-teaser-goal"><div class="plan-teaser-row"><span>Al corriente</span><strong>${fmtMoney(planCur.schedule[0].amount)} esta semana</strong></div><p class="plan-teaser-sub">${fmtMoney(planCur.total)} en ${plural(planCur.weeks, 'pago', 'pagos')} · antes de cada fecha límite</p></div>` : ''}
      ${planNo.weeks ? `<div class="plan-teaser-goal"><div class="plan-teaser-row"><span>Sin intereses</span><strong>${fmtMoney(planNo.schedule[0].amount)} esta semana</strong></div><p class="plan-teaser-sub">${fmtMoney(planNo.total)} en ${plural(planNo.weeks, 'pago', 'pagos')} · cubre compras regulares y MSI</p></div>` : ''}
    </section>`;
  } else if (plan.paidCount > 0 && plan.paidCount === plan.cards.length) {
    planTeaser = `<section class="card plan-teaser">
      <div class="plan-teaser-head"><h3>Tu plan de pagos</h3><a class="text-link" href="#plan" data-nav="#plan">Ver plan ${icon('chevronRight', 16)}</a></div>
      <p class="plan-teaser-sub">Marcaste como pagadas ${plural(plan.paidCount, 'tarjeta', 'tarjetas')} de este periodo. No te queda pago pendiente en el plan.</p>
    </section>`;
  }
  const homeSuggestions = suggestCardPayments(plan, reconciliationOptions());
  if (homeSuggestions.length) {
    const hint = `<p class="plan-recon-hint">${icon('info', 14)}<span>${plural(homeSuggestions.length, 'pago detectado en tu débito por conciliar', 'pagos detectados en tu débito por conciliar')}. <a class="text-link" href="#plan" data-nav="#plan">Revisar en Plan ${icon('chevronRight', 14)}</a></span></p>`;
    if (planTeaser) planTeaser = planTeaser.replace('</section>', `${hint}</section>`);
    else planTeaser = `<section class="card plan-teaser"><div class="plan-teaser-head"><h3>Tu plan de pagos</h3><a class="text-link" href="#plan" data-nav="#plan">Ver plan ${icon('chevronRight', 16)}</a></div>${hint}</section>`;
  }
  let budgetTeaser = '';
  if (cfHome) {
    const goalHome = state.planGoal === 'noInterest' ? 'noInterest' : 'current';
    const budgetHome = buildWeeklyBudget({ plan, cashflow: cfHome, savingsRate: state.savingsRate, goal: goalHome, todayISO: todayISO(), excludedCommitments: excludedCommitmentKeys() });
    if (budgetHome.hasIncome && budgetHome.weeks.length) {
      const w = budgetHome.weeks[0];
      const w2 = budgetHome.weeks[1];
      const goalTxt = goalHome === 'noInterest' ? 'Sin intereses' : 'Al corriente';
      budgetTeaser = `<section class="card plan-teaser budget-teaser">
        <div class="plan-teaser-head"><h3>Tu presupuesto semanal</h3><a class="text-link" href="#caja" data-nav="#caja">Ver presupuesto ${icon('chevronRight', 16)}</a></div>
        <div class="budget-teaser-row"><span>Esta semana te queda</span><strong class="${w.available < 0 ? 'is-negative' : ''}">${fmtSigned(w.available)}</strong></div>
        <p class="plan-teaser-sub">Ingreso ${fmtMoney(w.income)} − plan ${fmtMoney(w.cardPayment)} − compromisos ${fmtMoney(w.commitments)} − gastos ${fmtMoney(w.variableSpending)}${w.savings > 0 ? ` − ahorro ${fmtMoney(w.savings)}` : ''}</p>
        <div class="budget-teaser-row budget-teaser-next"><span>La próxima semana</span><strong class="${w2.available < 0 ? 'is-negative' : ''}">${fmtSigned(w2.available)}</strong></div>
        <p class="plan-teaser-sub">Meta ${goalTxt}${budgetHome.savingsRate > 0 ? ` · ahorro ${budgetHome.savingsRate}%` : ''} · es una estimación</p>
      </section>`;
    }
  }
  const issuesBlock = issues.length ? `<section class="card review-needed">
      <div class="review-needed-head">${icon('alert', 18)}<strong>Por revisar en tus estados</strong></div>
      ${issues.map(({ card, statement, issues: list }) => `<div class="review-needed-row"><div><strong>${esc(cardLabel(card))}</strong> <span class="muted">corte ${fmtDate(getVal(statement, 'cutDate'))}</span></div><button type="button" class="btn btn-small btn-secondary" data-action="edit-statement" data-statement-id="${esc(statement.id)}">${icon('pencil', 15)} Corregir</button><ul class="issue-list">${list.map((it) => `<li>${esc(it.label)}: no encontrado</li>`).join('')}</ul></div>`).join('')}
    </section>` : `<p class="fineprint fineprint-center ok-line">${icon('check', 16)} Lectura completa de los datos principales.</p>`;
  return `<div class="page-heading">
      <p class="eyebrow">Tu situación de deuda</p>
      <h1 class="page-title">Tu deuda,<br><em>en claro.</em></h1>
      <p class="page-sub">Según ${esc(sourceBits)}</p>
    </div>
    ${freshnessCard({
      stale: homeStale,
      title: 'Qué tan al día está tu información',
      body: `<p>${esc(freshBits.join(' · '))}. Hoy es ${fmtDate(todayISO())}.</p><p class="muted">La app no se conecta a tu banco: no es tiempo real. ${homeStale ? 'Lo que pasó después de esas fechas no está incluido, así que tu deuda, gastos y plan pueden cambiar.' : 'Lo que pasó después de esas fechas no está incluido.'}</p>`,
    })}
    ${homeRemindersCard(plan, entries, paidMap)}
    <section class="hero-card">
      <div class="hero-glow" aria-hidden="true"></div>
      <div class="hero-top"><span class="hero-label">Deuda estimada al corte</span><span class="hero-chip">${incomplete ? 'Estimado parcial' : 'Calculado'}</span></div>
      <div class="hero-amount">${hasAnyDebt ? fmtMoney(knownDebt) : '—'}</div>
      <div class="hero-breakdown">
        <div><span>Saldo de tus estados</span><strong>${anyBalance ? fmtMoney(totalBalance) : '—'}</strong></div>
        <div><span>Cuotas MSI por cargar</span><strong>${fmtMoney(totalFutureMsi)}</strong></div>
      </div>
      <p class="hero-note">${icon('info', 15)}<span>Calculado con tus estados importados. No incluye compras posteriores al corte ni bancos que aún no importas.</span></p>
    </section>
    <div class="stat-grid">
      <div class="stat-card"><span class="mini-label">Intereses del periodo</span><strong>${fmtMoney(interestTotal)}</strong><span class="stat-sub">${interestValues.length ? `Cobrados en tus estados${ivaTotal != null ? ` · IVA ${fmtMoney(ivaTotal)}` : ''}` : 'No detectados'}</span></div>
      <div class="stat-card"><span class="mini-label">Comisiones</span><strong>${fmtMoney(feeTotal)}</strong><span class="stat-sub">${feeValues.length ? 'Cobradas en tus estados' : 'No detectadas'}</span></div>
      <div class="stat-card"><span class="mini-label">Pago mínimo</span><strong>${fmtMoney(minTotal)}</strong><span class="stat-sub">${minValues.length ? 'Suma de tus estados' : 'No detectado'}</span></div>
    </div>
    ${insights.length ? `<div class="section-head"><h2 class="section-title">Lo que debes saber</h2><span class="section-count">De tu estado</span></div>${insights.join('')}` : ''}
    ${planTeaser}
    ${budgetTeaser}
    <div class="section-head"><h2 class="section-title">Próximos pagos</h2><span class="section-count">${plural(entries.length, 'tarjeta', 'tarjetas')}</span></div>
    ${dueCards}
    <div class="section-head"><h2 class="section-title">Meses sin intereses</h2><span class="section-count">${plans.length ? plural(plans.length, 'plan', 'planes') : 'Sin MSI'}</span></div>
    ${renderMsiPlans(plans, { emptyText: 'No detecté cargos a meses sin intereses en tus últimos estados. Cuando importes una tarjeta con MSI, aparecerán aquí con su avance.' })}
    <div class="section-head"><h2 class="section-title">Cargos recurrentes</h2><span class="section-count">${recurring.length ? plural(recurring.length, 'candidato', 'candidatos') : 'Ninguno'}</span></div>
    ${renderRecurring(recurring, { emptyText: 'No detecté cargos recurrentes conocidos (Smart Fit, seguro, suscripciones) en tus estados.' })}
    ${issuesBlock}
    <div class="phase-footer card">
      <div class="eyebrow">${PHASE} · siguiente paso</div>
      <p>Ya tienes plan, caja y presupuesto semanal, con las fechas de tus estados a la vista. La app revisa los pagos a tarjeta de tu débito, te recuerda los pagos próximos y te deja confirmar tus contratos. Siguen el APK con notificaciones, más formatos de banco y la IA que entiende tu situación (Fase 4).</p>
    </div>`;
}

const SAVINGS_OPTIONS = [
  [0, 'Sin apartar 0%', 'No aparto nada'],
  [10, 'Básico 10%', ''],
  [20, 'Intermedio 20%', ''],
  [30, 'Fuerte 30%', ''],
];

function renderWeeklyBudgetCard(budget) {
  if (!budget.hasIncome || !budget.weeks.length) {
    const detected = budget.commitments.count
      ? ` Sí detecté ${plural(budget.commitments.count, 'compromiso fijo', 'compromisos fijos')} con débito (${fmtMoney(budget.commitments.total)}); aparecerán en el presupuesto en cuanto haya un ingreso recurrente.`
      : '';
    return `<div class="section-head"><h2 class="section-title">Tu presupuesto semanal</h2><span class="section-count">Sin ingreso detectado</span></div>
    <section class="card budget-card">
      <div class="empty-note">${icon('info', 18)}<span>No detecté un ingreso recurrente (varias semanas con depósitos similares), así que <strong>no invento un presupuesto</strong>. Importa más estados de débito o uno de un periodo distinto para ver cuánto te queda cada semana.${detected}</span></div>
      <p class="budget-note">${icon('info', 15)}<span>El presupuesto se calcula como ingreso semanal − ahorro − plan de tarjetas − compromisos con débito − gastos variables.</span></p>
    </section>`;
  }
  const first = budget.weeks[0];
  const second = budget.weeks[1];
  const planName = budget.goal === 'noInterest' ? 'Sin intereses' : 'Al corriente';
  const anyNegative = budget.weeks.some((w) => w.available < 0);
  const negativeWeeks = budget.weeks.filter((w) => w.available < 0).length;
  const savingsHtml = `<div class="savings-block">
      <div class="savings-head"><span class="mini-label">¿Cuánto quieres apartar?</span><span class="savings-pct">${budget.savingsRate}% de tu ingreso</span></div>
      <div class="savings-chips" role="group" aria-label="Porcentaje de ahorro semanal">
        ${SAVINGS_OPTIONS.map(([rate, label, zeroNote]) => `<button type="button" class="saving-btn" data-action="set-savings-rate" data-rate="${rate}" aria-pressed="${budget.savingsRate === rate}"><strong>${label}</strong><span>${zeroNote || `${fmtMoney(first.income * rate / 100)} por semana`}</span></button>`).join('')}
      </div>
      <p class="savings-note">${budget.savingsRate > 0
        ? `Estás apartando <strong>${fmtMoney(first.savings)}</strong> por semana (${fmtMoney(budget.totals.savings)} en ${plural(budget.weeks.length, 'semana', 'semanas')}). Ese dinero no se suma a lo disponible.`
        : 'Por ahora no apartamos ahorro. Con deuda revolvente puede tener más sentido pagar primero la tarjeta; tú decides.'}</p>
    </div>`;
  const weeksHtml = budget.weeks.map((w) => `<div class="budget-week">
      <div class="budget-week-head"><strong>Semana ${w.index}${w.index === 1 ? ' · esta semana' : (w.index === 2 ? ' · próxima semana' : '')}</strong><span>${fmtDate(w.startISO, { year: false })} – ${fmtDate(w.endISO)}</span></div>
      <div class="budget-lines">
        <div class="budget-line"><span>Ingreso</span><strong>+${fmtMoney(w.income)}</strong></div>
        <div class="budget-line"><span>Ahorro (${budget.savingsRate}%)</span><strong>${w.savings > 0 ? `−${fmtMoney(w.savings)}` : fmtMoney(0)}</strong></div>
        <div class="budget-line"><span>Plan de tarjetas · ${planName}</span><strong>${w.cardPayment > 0 ? `−${fmtMoney(w.cardPayment)}` : fmtMoney(0)}</strong></div>
        <div class="budget-line"><span>Compromisos con débito</span><strong>${w.commitments > 0 ? `−${fmtMoney(w.commitments)}` : fmtMoney(0)}</strong></div>
        <div class="budget-line"><span>Gastos variables estimados</span><strong>${w.variableSpending > 0 ? `−${fmtMoney(w.variableSpending)}` : fmtMoney(0)}</strong></div>
        <div class="budget-line budget-line-total"><span>Disponible</span><strong class="${w.available < 0 ? 'is-negative' : ''}">${fmtSigned(w.available)}</strong></div>
      </div>
    </div>`).join('');
  const warning = anyNegative
    ? `<div class="inline-warning">${icon('alert', 16)}<span><strong>Tu plan y tus gastos superan tu ingreso</strong> ${negativeWeeks === 1 ? 'en una semana' : `en ${negativeWeeks} semanas`}. Si ya pagaste una tarjeta que aparece en el plan, importa el estado de débito más reciente para no contarla dos veces; si no, recorta gastos variables o cambia la meta en Plan.</span></div>`
    : '';
  return `<div class="section-head"><h2 class="section-title">Tu presupuesto semanal</h2><span class="section-count">Estimado</span></div>
    <section class="card budget-card">
      <div class="budget-hero">
        <div class="budget-hero-top"><span class="mini-label">Esta semana te queda</span>${tag('estimado')}</div>
        <div class="budget-amount${first.available < 0 ? ' is-negative' : ''}">${fmtSigned(first.available)}</div>
        <p class="budget-hero-sub">Semana del ${fmtDate(first.startISO, { year: false })} al ${fmtDate(first.endISO)} · después de tu plan, compromisos, gastos y ahorro</p>
      </div>
      <div class="budget-next"><span>La próxima semana</span><strong class="${second.available < 0 ? 'is-negative' : ''}">${fmtSigned(second.available)}</strong></div>
      ${savingsHtml}
      <div class="budget-weeks">${weeksHtml}</div>
      ${warning}
      <p class="budget-note">${icon('info', 15)}<span>${budget.windowEnd ? `Datos de tus estados hasta el ${fmtDate(budget.windowEnd)} (${ageLabel(budget.windowEnd)}). ` : ''}Es una estimación, no tu saldo bancario: el ingreso es el promedio de tus depósitos recurrentes; los gastos variables son tu gasto con débito/efectivo de los últimos 30 días sin los compromisos fijos; los compromisos se prorratean por semana (7/30). El plan de tarjetas sale de tus últimos estados de crédito y no registra pagos ya hechos.</span></p>
      <a class="text-link budget-plan-link" href="#plan" data-nav="#plan">Cambiar meta de pago en Plan ${icon('chevronRight', 16)}</a>
    </section>`;
}

function creditRecurringWithLabels() {
  const items = aggregateRecurring(state.statements || []);
  for (const r of items) {
    const ids = new Set(r.statements || []);
    const labels = [];
    const cardIds = [];
    for (const c of state.cards || []) {
      if ((state.statements || []).some((s) => s.id && ids.has(s.id) && s.cardId === c.id)) { labels.push(cardLabel(c)); cardIds.push(c.id); }
    }
    if (labels.length === 1) r.cardLabel = labels[0];
    else if (labels.length > 1) r.cardLabel = `${labels.length} tarjetas`;
    r.cardIds = [...new Set(cardIds)].sort();
    r.contractKey = `credit|${r.keyword}|${r.merchant}|${r.cardIds.join(',')}`;
  }
  return items;
}

function renderCommitmentsSection(budget, allDebitItems = null) {
  const decisions = state.contractDecisions || {};
  const debitAll = (allDebitItems || budget.commitments.items || []).map((it) => {
    const key = it.key || `debit|${it.label}|${it.bank || 'banco'}|${it.last4 || 'sin-terminacion'}`;
    const d = decisions[key]?.status || 'candidate';
    return { ...it, key, decision: d, confirmed: d === 'confirmed' };
  });
  const creditAll = creditRecurringWithLabels().map((c) => {
    const d = decisions[c.contractKey]?.status || 'candidate';
    return { ...c, key: c.contractKey, decision: d, confirmed: d === 'confirmed' };
  });
  const activeDebit = debitAll.filter((it) => it.decision !== 'dismissed');
  const dismissedDebit = debitAll.filter((it) => it.decision === 'dismissed');
  const activeCredit = creditAll.filter((c) => c.decision !== 'dismissed');
  const dismissedCredit = creditAll.filter((c) => c.decision === 'dismissed');
  const activeTotal = activeDebit.length + activeCredit.length;
  const confirmedCount = [...activeDebit, ...activeCredit].filter((x) => x.confirmed).length;
  const dismissedCount = dismissedDebit.length + dismissedCredit.length;
  const debitTotal = activeDebit.reduce((s, it) => s + it.amount, 0);
  const debitWeekly = debitTotal * 7 / 30;
  const creditTotal = activeCredit.reduce((s, c) => s + c.amount, 0);
  const actionsFor = (key, label, confirmed) => `<div class="commit-actions">
      ${confirmed
        ? `<button type="button" class="btn btn-small btn-ghost" data-action="set-contract-decision" data-key="${esc(key)}" data-status="candidate" data-label="${esc(label)}">Quitar confirmación</button>`
        : `<button type="button" class="btn btn-small btn-soft" data-action="set-contract-decision" data-key="${esc(key)}" data-status="confirmed" data-label="${esc(label)}">${icon('check', 14)} Confirmar</button>
           <button type="button" class="btn btn-small btn-secondary" data-action="set-contract-decision" data-key="${esc(key)}" data-status="dismissed" data-label="${esc(label)}">No es mío</button>`}
    </div>`;
  const debitRows = activeDebit.map((it) => {
    const nextDate = it.confirmed ? nextMonthISO(it.date) : null;
    const note = it.confirmed
      ? `Se aparta en tu presupuesto semanal.${nextDate ? ` Próximo cargo estimado: ~${fmtDate(nextDate)} (mensual; calculado con tu último cargo del ${fmtDate(it.date, { year: false })}).` : ''}`
      : 'Se aparta en tu presupuesto semanal. ¿Es un contrato fijo tuyo? Confírmalo o márcalo como “no es mío”.';
    return `<div class="commit-row${it.confirmed ? ' is-confirmed' : ''}">
        <div class="commit-main" style="min-width:0">
          <div class="commit-name">${esc(it.label)}${it.confirmed ? ` ${tag('confirmado')}` : ''}</div>
          <div class="commit-sub">${esc(bankName(it.bank))} débito${it.last4 ? ` •••• ${esc(it.last4)}` : ''} · último cargo ${fmtDate(it.date, { year: false })}</div>
          <div class="commit-note">${esc(note)}</div>
          ${actionsFor(it.key, it.label, it.confirmed)}
        </div>
        <div class="commit-right"><span class="commit-amount">${fmtMoney(it.amount)}</span></div>
      </div>`;
  }).join('');
  const creditRows = activeCredit.map((c) => `<div class="commit-row${c.confirmed ? ' is-confirmed' : ''}">
        <div class="commit-main" style="min-width:0">
          <div class="commit-name">${esc(c.merchant)}${c.confirmed ? ` ${tag('confirmado')}` : ''}</div>
          <div class="commit-sub">${esc(c.cardLabel || 'Tarjeta de crédito')} · ${c.status === 'recurrente' ? 'Recurrente' : 'Candidato'} · visto en ${plural(c.periodCount || 1, 'estado', 'estados')}</div>
          <div class="commit-note">Se cobra con tarjeta: ya está dentro de tu deuda y tu plan de pagos; no se suma otra vez a la caja.</div>
          ${actionsFor(c.key, c.merchant, c.confirmed)}
        </div>
        <div class="commit-right"><span class="commit-amount">${fmtMoney(c.amount)}</span></div>
      </div>`).join('');
  const debitHtml = activeDebit.length ? `<div class="commit-group">
      <div class="understand-head"><h3>Con débito</h3>${tag('calculado')}</div>
      <div class="commit-list">${debitRows}</div>
      <p class="commit-total">Total detectado: <strong>${fmtMoney(debitTotal)}</strong> · ${fmtMoney(debitWeekly)} por semana</p>
    </div>` : '';
  const creditHtml = activeCredit.length ? `<div class="commit-group">
      <div class="understand-head"><h3>Con tarjeta de crédito</h3>${tag('inferido')}</div>
      <div class="commit-list">${creditRows}</div>
      <p class="commit-total">Suma de cargos detectados: <strong>${fmtMoney(creditTotal)}</strong> · ya incluida en tu deuda y tu plan</p>
    </div>` : '';
  const dismissedRows = [
    ...dismissedDebit.map((it) => `<div class="commit-row is-dismissed">
        <div class="commit-main" style="min-width:0">
          <div class="commit-name">${esc(it.label)}</div>
          <div class="commit-sub">Con débito · ${esc(bankName(it.bank))}${it.last4 ? ` •••• ${esc(it.last4)}` : ''} · último cargo ${fmtDate(it.date, { year: false })}</div>
          <div class="commit-actions"><button type="button" class="btn btn-small btn-secondary" data-action="set-contract-decision" data-key="${esc(it.key)}" data-status="candidate" data-label="${esc(it.label)}">Restablecer</button></div>
        </div>
        <div class="commit-right"><span class="commit-amount">${fmtMoney(it.amount)}</span></div>
      </div>`),
    ...dismissedCredit.map((c) => `<div class="commit-row is-dismissed">
        <div class="commit-main" style="min-width:0">
          <div class="commit-name">${esc(c.merchant)}</div>
          <div class="commit-sub">Con tarjeta · ${esc(c.cardLabel || 'Tarjeta de crédito')}</div>
          <div class="commit-actions"><button type="button" class="btn btn-small btn-secondary" data-action="set-contract-decision" data-key="${esc(c.key)}" data-status="candidate" data-label="${esc(c.merchant)}">Restablecer</button></div>
        </div>
        <div class="commit-right"><span class="commit-amount">${fmtMoney(c.amount)}</span></div>
      </div>`),
  ].join('');
  const empty = !debitHtml && !creditHtml
    ? `<div class="empty-note">${icon('info', 18)}<span>${dismissedCount ? 'No tienes compromisos activos: descartaste todos los que detecté. Puedes restablecerlos abajo.' : 'No detecté compromisos fijos conocidos (seguros, Smart Fit, suscripciones) en tus estados. Si tienes alguno que no aparece, es porque el comercio no está en los patrones reconocidos; no lo inventamos.'}</span></div>`
    : '';
  const countLabel = activeTotal ? (confirmedCount ? `${confirmedCount} de ${activeTotal} confirmado${activeTotal === 1 ? '' : 's'}` : plural(activeTotal, 'detectado', 'detectados')) : 'Ninguno';
  return `<div class="section-head"><h2 class="section-title">Compromisos y suscripciones</h2><span class="section-count">${countLabel}</span></div>
    <section class="card commit-card">
      ${debitHtml}${creditHtml}${empty}
      ${dismissedCount ? `<details class="commit-dismissed"><summary>Descartados (${dismissedCount})</summary><div class="commit-list">${dismissedRows}</div></details>` : ''}
      <p class="commit-footnote">Confirma los que sí tienes; “No es mío” los oculta y, si son con débito, dejan de apartarse como fijos (su cargo sigue en tus gastos variables). Los confirmados son tu declaración: la app no verifica contratos con el banco. Los de tarjeta ya están dentro de tu deuda y tu plan y no se suman otra vez.</p>
    </section>`;
}

function renderCaja() {
  const accounts = state.accounts || [];
  const cf = analyzeDebitActivity(state.transactions || [], accounts, { todayISO: todayISO() });
  const plan = currentPlan();
  const goalKey = state.planGoal === 'noInterest' ? 'noInterest' : 'current';
  const budget = buildWeeklyBudget({ plan, cashflow: cf, savingsRate: state.savingsRate, goal: goalKey, todayISO: todayISO(), excludedCommitments: excludedCommitmentKeys() });
  const windowLabel = cf.windowStart && cf.windowEnd ? `${fmtDate(cf.windowStart)} – ${fmtDate(cf.windowEnd)}` : 'sin movimientos';
  const dataEnd = cf.windowEnd || latestISO(accounts.map((a) => a.cutDate));
  const dataFresh = freshnessOf(dataEnd);
  const cajaSuggestions = suggestCardPayments(plan, reconciliationOptions());
  const allDebitCommitments = detectDebitCommitments(cf.transactions || [], cf.windowStart || null, cf.windowEnd || null);
  if (!accounts.length) {
    return `<div class="page-heading">
        <p class="eyebrow">Tu caja · ${PHASE}</p>
        <h1 class="page-title">Tu dinero,<br><em>en claro.</em></h1>
        <p class="page-sub">Ingresos, gastos y cuentas de débito detectados en tus PDFs. Sin capturar nada.</p>
      </div>
      <div class="empty-note">${icon('info', 18)}<span>Aún no has importado un estado de débito. Importa uno de <strong>BBVA (Libretón / Cuenta Digital)</strong>, <strong>Banamex (MiCuenta)</strong> o <strong>Nu (Cuenta Nu)</strong> y aquí verás tu ingreso, tus gastos y tus movimientos.</span></div>
      <button type="button" class="btn btn-primary btn-block" data-action="import-pdf" style="margin-top:12px">${icon('upload', 18)} Importar estado de cuenta (PDF)</button>
      <p class="fineprint">Los estados de débito se leen en tu teléfono, igual que los de crédito. El PDF no se guarda ni se sube.</p>`;
  }
  const inc = cf.income;
  const incomeMain = inc ? fmtMoney(inc.amount) : 'No detectado';
  const incomeNote = inc
    ? `${inc.groups.map((g) => `${esc(g.label)}: ${fmtMoney(g.amount)} por semana en ${plural(g.weeks, 'semana', 'semanas')}`).join(' · ')}. Rango ${fmtMoney(inc.low)}–${fmtMoney(inc.high)}; último depósito ${fmtDate(inc.lastDate)} (${ageLabel(inc.lastDate)}). Solo cuento depósitos con patrón recurrente; si no lo hay, no invento ingreso.`
    : 'No detecté un ingreso recurrente (varias semanas con depósitos similares). No inventamos presupuesto: hace falta más de un estado de débito o un patrón más claro.';
  const bullets = [];
  if (inc) bullets.push(`${icon('wallet', 16)}<span>Tu ingreso fijo semanal es <strong>${fmtMoney(inc.amount)}</strong> (${inc.groups.map((g) => esc(g.label)).join(', ')}). Lo detecté en <strong>${plural(inc.weeks, 'semana', 'semanas')}</strong>; el rango fue ${fmtMoney(inc.low)}–${fmtMoney(inc.high)}.</span>`);
  if (cf.spending.total > 0) {
    const top = cf.spending.byCategory[0];
    bullets.push(`${icon('file', 16)}<span>En los últimos 30 días (${esc(windowLabel)}) gastaste <strong>${fmtMoney(cf.spending.total)}</strong> con débito/efectivo: ${fmtMoney(cf.spending.purchases)} en compras y ${fmtMoney(cf.spending.withdrawals)} en retiros.${top ? ` Lo mayor: <strong>${esc(CASH_CAT_LABELS[top.category] || top.category)}</strong> con ${fmtMoney(top.amount)}.` : ''}</span>`);
  } else {
    bullets.push(`${icon('file', 16)}<span>No detecté gastos con débito o efectivo en la ventana analizada.</span>`);
  }
  if (cf.cardPayments.total > 0) bullets.push(`${icon('check', 16)}<span>Pagaste <strong>${fmtMoney(cf.cardPayments.total)}</strong> a tarjetas desde tus cuentas (${plural(cf.cardPayments.count, 'pago', 'pagos')}). Eso baja tu deuda; no es un gasto nuevo.</span>`);
  if (cf.internalTransfers.total > 0) bullets.push(`${icon('situation', 16)}<span>Moviste <strong>${fmtMoney(cf.internalTransfers.total)}</strong> entre tus propias cuentas (${plural(cf.internalTransfers.count, 'transferencia', 'transferencias')}). No lo cuento como ingreso ni como gasto.</span>`);
  if (cf.otherTransfersOut.total > 0) bullets.push(`${icon('calendar', 16)}<span>Enviaste <strong>${fmtMoney(cf.otherTransfersOut.total)}</strong> a terceros en ${plural(cf.otherTransfersOut.count, 'transferencia', 'transferencias')}. Puede ser un pago a familia o a otra cuenta; no lo mezclo con tus gastos de consumo.</span>`);
  if (cf.otherIncome > 0) bullets.push(`${icon('info', 16)}<span>Recibiste <strong>${fmtMoney(cf.otherIncome)}</strong> en otras transferencias o ingresos (${plural(cf.otherIncomeCount, 'movimiento', 'movimientos')}). No los tomo como ingreso fijo.</span>`);
  const stats = `<div class="stat-grid">
      <div class="stat-card"><span class="mini-label">Gastos débito/efectivo</span><strong>${fmtMoney(cf.spending.total)}</strong><span class="stat-sub">${plural(cf.spending.count, 'movimiento', 'movimientos')} · 30 días al ${cf.windowEnd ? fmtDate(cf.windowEnd, { year: false }) : '—'}</span></div>
      <div class="stat-card"><span class="mini-label">Pagos a tarjetas</span><strong>${fmtMoney(cf.cardPayments.total)}</strong><span class="stat-sub">${cf.cardPayments.count ? plural(cf.cardPayments.count, 'pago detectado', 'pagos detectados') : 'Sin pagos detectados'}</span></div>
      <div class="stat-card"><span class="mini-label">Entre tus cuentas</span><strong>${fmtMoney(cf.internalTransfers.total)}</strong><span class="stat-sub">${cf.internalTransfers.count ? 'No cuenta como gasto' : 'Sin transferencias internas'}</span></div>
    </div>`;
  const catsHtml = cf.spending.byCategory.length
    ? `<div class="cash-cats">${cf.spending.byCategory.map((c) => {
        const pct = cf.spending.purchases > 0 ? Math.max(2, Math.round((c.amount / cf.spending.purchases) * 100)) : 0;
        return `<div class="cash-cat"><div class="cash-cat-row"><span>${esc(CASH_CAT_LABELS[c.category] || c.category)}</span><strong>${fmtMoney(c.amount)}</strong></div><div class="cash-bar"><span style="width:${pct}%"></span></div></div>`;
      }).join('')}</div>`
    : `<div class="empty-note">${icon('info', 18)}<span>No detecté compras con débito en la ventana analizada.</span></div>`;
  const accountsHtml = accounts.map((a) => {
    const atxs = cf.transactions.filter((t) => t.accountId === a.id).sort((x, y) => String(y.date).localeCompare(String(x.date)));
    const txHtml = atxs.map((t) => `<div class="tx-row${t.internal ? ' is-internal' : ''}">
        <div class="tx-main"><span class="tx-date">${fmtDate(t.date, { year: false })}</span><strong>${esc(t.description)}</strong><em>${esc(DEBIT_CATEGORY_LABELS[t.category] || 'Movimiento')}${t.internal ? ' · entre tus cuentas' : ''}${t.subcategory && t.category === 'purchase' && t.subcategory !== 'otros' ? ` · ${esc(CASH_CAT_LABELS[t.subcategory] || t.subcategory)}` : ''}</em></div>
        <span class="tx-amount ${t.amount < 0 ? 'is-out' : 'is-in'}">${t.amount < 0 ? '−' : '+'}${fmtMoney(Math.abs(t.amount))}</span>
      </div>`).join('');
    const cutAge = ageLabel(a.cutDate);
    const manualValid = Number.isFinite(a.currentBalance) && !!a.currentBalanceAt;
    const manualNewest = manualValid && String(a.currentBalanceAt) >= String(a.cutDate || '');
    const manualAge = manualValid ? ageLabel(a.currentBalanceAt) : '';
    const figure = manualNewest
      ? `<div class="account-figures is-current"><strong>${fmtMoney(a.currentBalance)}</strong><span>saldo actual · ${esc(manualAge)}</span><em>al corte ${fmtDate(a.cutDate, { year: false })}: ${fmtMoney(a.closingBalance)}</em></div>`
      : `<div class="account-figures"><strong>${fmtMoney(a.closingBalance)}</strong><span>saldo al corte</span><em>${fmtDate(a.cutDate, { year: false })} · ${esc(cutAge)}${manualValid ? ` · según ti ${fmtDate(a.currentBalanceAt, { year: false })}: ${fmtMoney(a.currentBalance)}` : ''}</em></div>`;
    const editor = `<div class="balance-editor">
        <div>
          <span class="mini-label">Saldo actual (según ti)</span>
          <strong>${manualValid ? fmtMoney(a.currentBalance) : 'Sin actualizar'}</strong>
          <em>${manualValid ? `${fmtDate(a.currentBalanceAt)} · ${esc(manualAge)} · ${manualNewest ? 'el saldo que ves en tu banco' : 'anterior al corte'}` : `Al corte del ${fmtDate(a.cutDate)}: ${fmtMoney(a.closingBalance)} (${esc(cutAge)})`}</em>
        </div>
        <button type="button" class="btn btn-small btn-soft" data-action="edit-current-balance" data-account-id="${esc(a.id)}">${manualValid ? 'Cambiar saldo' : 'Actualizar saldo de hoy'}</button>
      </div>
      <p class="fineprint fineprint-left balance-hint">Es tu referencia, no una conexión con el banco: no cambia tus movimientos, tu presupuesto ni tu plan. El saldo al corte del ${fmtDate(a.cutDate)} fue ${fmtMoney(a.closingBalance)} (${esc(cutAge)}).</p>`;
    return `<details class="card account-card">
      <summary class="account-summary">
        ${bankMark(a.bank)}
        <div class="account-main"><strong>${esc(accountLabel(a))}</strong><span>${esc(a.product || 'Cuenta de débito')} · corte ${fmtDate(a.cutDate)} (${esc(cutAge)})</span></div>
        ${figure}
        ${icon('chevronRight', 16)}
      </summary>
      <div class="account-body">
        ${editor}
        <div class="account-meta">
          <div><span>Periodo</span><strong>${fmtDate(a.periodStart, { year: false })} – ${fmtDate(a.periodEnd)}</strong></div>
          <div><span>Movimientos</span><strong>${atxs.length}</strong></div>
          <div><span>Abonos</span><strong>${fmtMoney(a.totalIn)}</strong></div>
          <div><span>Cargos</span><strong>${fmtMoney(a.totalOut)}</strong></div>
        </div>
        <div class="tx-list">${txHtml || `<div class="empty-note"><span>Sin movimientos guardados de esta cuenta.</span></div>`}</div>
      </div>
    </details>`;
  }).join('');
  return `<div class="caja-page">
    <div class="page-heading">
      <p class="eyebrow">Tu caja · ${PHASE}</p>
      <h1 class="page-title">Tu dinero,<br><em>en claro.</em></h1>
      <p class="page-sub">Con tus estados de débito · ${esc(windowLabel)}</p>
    </div>
    ${dataEnd ? freshnessCard({
      stale: dataFresh.stale,
      title: `Datos hasta el ${fmtDate(dataEnd)} · ${esc(dataFresh.age)}`,
      body: `<p>Hoy es ${fmtDate(todayISO())}. La app lee tus estados y no se conecta a tu banco: los movimientos, gastos e ingreso posteriores al ${fmtDate(dataEnd)} no están incluidos. Los saldos de cada cuenta son al día de corte, no de hoy; puedes actualizarlos tú más abajo.</p>`,
    }) : ''}
    ${cajaSuggestions.length ? `<section class="card recon-banner">
      <span class="recon-ico">${icon('deudas', 18)}</span>
      <div class="recon-banner-main"><strong>${plural(cajaSuggestions.length, 'pago a tarjeta detectado', 'pagos a tarjeta detectados')} en tu débito</strong><span>Coincide${cajaSuggestions.length === 1 ? '' : 'n'} con ${cajaSuggestions.length === 1 ? 'el pago' : 'pagos'} de tu plan. Revísalo${cajaSuggestions.length === 1 ? '' : 's'} en Plan y aplícalo${cajaSuggestions.length === 1 ? '' : 's'} para actualizar tu presupuesto.</span></div>
      <button type="button" class="btn btn-small btn-soft" data-nav="#plan">Revisar en Plan</button>
    </section>` : ''}
    <section class="hero-card">
      <div class="hero-glow" aria-hidden="true"></div>
      <div class="hero-top"><span class="hero-label">Ingreso semanal detectado</span><span class="hero-chip">${inc ? 'Calculado' : 'No detectado'}</span></div>
      <div class="hero-amount">${incomeMain}</div>
      <div class="hero-breakdown">
        <div><span>Rango semanal</span><strong>${inc ? `${fmtMoney(inc.low)} – ${fmtMoney(inc.high)}` : '—'}</strong></div>
        <div><span>Semanas con depósito</span><strong>${inc ? plural(inc.weeks, 'semana', 'semanas') : '—'}</strong></div>
      </div>
      <p class="hero-note">${icon('info', 15)}<span>${incomeNote}</span></p>
    </section>
    ${stats}
    ${renderWeeklyBudgetCard(budget)}
    <div class="section-head"><h2 class="section-title">Lo que debes saber</h2><span class="section-count">De tu caja</span></div>
    <section class="card insight-card">
      <ul class="insight-list">${bullets.map((b) => `<li>${b}</li>`).join('')}</ul>
      <p class="scenario-note">Ventana de análisis: últimos 30 días hasta tu movimiento más reciente (${esc(windowLabel)}; datos ${esc(ageLabel(cf.windowEnd))}). Es lo que muestran tus estados; no es tu saldo bancario en tiempo real.</p>
    </section>
    <div class="section-head"><h2 class="section-title">En qué se fue tu débito</h2><span class="section-count">Categorías automáticas</span></div>
    <section class="card cash-cat-card">
      <div class="understand-head"><h3>Compras con débito</h3>${tag('inferido')}</div>
      ${catsHtml}
      <p class="scenario-note">Categorías automáticas por el comercio. Los retiros de efectivo (${fmtMoney(cf.spending.withdrawals)}) van aparte porque no se puede saber en qué se gastaron. Las compras con tarjeta de crédito no salen de caja: se pagan con tu plan de pagos.</p>
    </section>
    ${renderCommitmentsSection(budget, allDebitCommitments.items)}
    <div class="section-head"><h2 class="section-title">Tus cuentas de débito</h2><span class="section-count">${plural(accounts.length, 'cuenta', 'cuentas')}</span></div>
    <p class="fineprint fineprint-left section-hint">Los saldos de cada cuenta son al día de corte de su estado, no los de hoy. Ábrela y toca <strong>“Actualizar saldo de hoy”</strong> para poner el que ves en tu banco; se guarda con la fecha de hoy y no cambia tus movimientos.</p>
    ${accountsHtml}
    <div class="phase-footer card">
      <div class="eyebrow">${PHASE} · siguiente paso</div>
      <p>Ya tienes tu ingreso, tus gastos, tu plan de pagos, tu presupuesto semanal y los pagos detectados en tu débito. Ahora puedes confirmar o descartar los compromisos y suscripciones que detecté. Lo siguiente es el APK con notificaciones y más formatos de banco.</p>
    </div>
  </div>`;
}

function renderDebitReconciliation({ suggestions = [], cardPayments = [], applied = [] } = {}) {
  if (!cardPayments.length && !applied.length) return '';
  const pending = suggestions.length;
  const rows = suggestions.map((s) => {
    const acct = `${bankName(s.bank)} débito${s.accountLast4 ? ` •••• ${s.accountLast4}` : ''}`;
    const one = s.candidates.length === 1;
    const c = s.candidates[0];
    const match = one
      ? `Coincide con el pago <strong>${esc(s.matchLabel.toLowerCase())}</strong> de <strong>${esc(c.label)}</strong> (corte ${fmtDate(c.cutDate)}): ${fmtMoney(c.targetAmount)}.`
      : `Coincide con ${plural(s.candidates.length, 'tarjeta', 'tarjetas')} de tu plan. Elige a cuál aplicarlo:`;
    return `<div class="recon-row">
      <span class="recon-ico">${icon('deudas', 18)}</span>
      <div class="recon-main">
        <div class="recon-title">Pago de ${fmtMoney(s.amount)} · ${fmtDate(s.date)}</div>
        <div class="recon-sub">${esc(s.description)} · ${esc(acct)}</div>
        <p class="recon-match">${match}</p>
        <div class="recon-actions">
          ${s.candidates.map((cand) => `<button type="button" class="btn btn-small btn-primary" data-action="apply-detected-payment" data-key="${esc(s.key)}" data-statement-id="${esc(cand.statementId)}">Aplicar a ${esc(cand.label)}</button>`).join('')}
          <button type="button" class="btn btn-small btn-secondary" data-action="dismiss-detected-payment" data-key="${esc(s.key)}">No corresponde</button>
        </div>
      </div>
    </div>`;
  }).join('');
  const appliedCount = applied.length;
  const emptyHtml = `<div class="empty-note">${icon('info', 18)}<span>${appliedCount
    ? `No hay pagos nuevos por conciliar. ${plural(appliedCount, 'pago ya aplicado', 'pagos ya aplicados')} aparece${appliedCount === 1 ? '' : 'n'} como Pagado en tus tarjetas; el resto de pagos que encontré son anteriores al corte o no coinciden con el monto del periodo.`
    : 'Revisé los pagos a tarjeta de tus estados de débito y <strong>no hay pagos nuevos por conciliar</strong>: son anteriores al corte de tu tarjeta (ya están reflejados en tu estado) o no coinciden con el monto del periodo.'}</span></div>`;
  return `<div class="section-head"><h2 class="section-title">Pagos detectados en tu débito</h2><span class="section-count">${pending ? `${pending} por conciliar` : 'Sin pendientes'}</span></div>
    <section class="card recon-card">
      ${pending ? rows : emptyHtml}
      <p class="recon-foot">Solo tomo movimientos que tu estado de débito marca como pago a tarjeta y que son posteriores al corte. Si aplicas uno, la tarjeta deja de contar en el plan y el presupuesto; puedes deshacerlo en la tarjeta. La app no verifica el pago con el banco.</p>
    </section>`;
}

function renderPlan() {
  const entries = latestEntries();
  if (!entries.length) {
    return `<div class="page-heading">
        <p class="eyebrow">Plan de pagos · ${PHASE}</p>
        <h1 class="page-title">Paga a tiempo,<br><em>sin adivinar.</em></h1>
        <p class="page-sub">Necesito un estado de crédito para calcular tu plan semanal.</p>
      </div>
      <div class="empty-note">${icon('info', 18)}<span>Aún no has importado una tarjeta de crédito. Importa un estado de BBVA o Nu y aquí verás cuánto pagar esta semana y la siguiente.</span></div>
      <button type="button" class="btn btn-primary btn-block" data-action="import-pdf" style="margin-top:12px">${icon('upload', 18)} Importar estado de cuenta (PDF)</button>`;
  }
  const plan = currentPlan(entries);
  const payMap = new Map(state.cardPayments.map((p) => [p.statementId, p]));
  const allPaid = plan.cards.length > 0 && plan.cards.every((c) => c.paid);
  const goalKey = state.planGoal === 'noInterest' ? 'noInterest' : 'current';
  const goal = plan.goals[goalKey];
  const planLatest = latestISO(plan.cards.map((c) => c.cutDate));
  const planFresh = freshnessOf(planLatest);
  const debitCardPayments = (state.transactions || []).filter((t) => t && t.category === 'card_payment' && t.amount < 0);
  const debitSuggestions = suggestCardPayments(plan, reconciliationOptions());
  const appliedDebitPayments = (state.cardPayments || []).filter((p) => p && p.source === 'debit');
  const names = { current: 'Al corriente', noInterest: 'Sin intereses' };
  const descriptions = {
    current: 'Cubre lo mínimo que pide tu estado para no caer en mora: el pago mínimo y la mensualidad de tus compras a meses (cuando el estado los separa, como BBVA).',
    noInterest: 'Cubre tus compras regulares del periodo y la mensualidad de tus MSI. Así no se generan intereses sobre tus compras regulares.',
  };
  const toggle = `<div class="goal-toggle" role="tablist" aria-label="Meta de pago">
      ${['current', 'noInterest'].map((k) => `<button type="button" role="tab" aria-selected="${goalKey === k}" class="goal-btn" data-action="set-plan-goal" data-goal="${k}">${names[k]}</button>`).join('')}
    </div>
    <p class="goal-desc">${esc(descriptions[goalKey])}</p>`;
  let weeksCard = '';
  if (goal.weeks > 0) {
    weeksCard = `<section class="card plan-weeks">
      <div class="understand-head"><h3>Semana a semana</h3>${tag('estimado')}</div>
      <div class="plan-total"><span>Total · ${esc(names[goalKey].toLowerCase())}</span><strong>${fmtMoney(goal.total)}</strong></div>
      <ol class="week-list">${goal.schedule.map((w) => `<li class="week-row">
        <div class="week-main"><strong>Semana ${w.index}${w.index === 1 ? ' · esta semana' : ''}</strong><span>${fmtDate(w.startISO, { year: false })} – ${fmtDate(w.endISO)}</span></div>
        <div class="week-amount"><strong>${fmtMoney(w.amount)}</strong><span>Acumulado ${fmtMoney(w.cumulative)}</span></div>
      </li>`).join('')}</ol>
      <p class="scenario-note">${plan.paidCount ? `No incluye ${plural(plan.paidCount, 'tarjeta que marcaste como pagada', 'tarjetas que marcaste como pagadas')}. ` : ''}${goal.cardCount > 1 ? `Suma de ${plural(goal.cardCount, 'tarjeta', 'tarjetas')}. ` : ''}Reparto parejo entre las semanas que quedan hasta cada fecha límite. Es una propuesta: puedes pagar más o menos.</p>
    </section>`;
  } else if (allPaid) {
    weeksCard = `<section class="card plan-weeks">
      <div class="understand-head"><h3>Semana a semana</h3>${tag('calculado')}</div>
      <div class="empty-note">${icon('check', 18)}<span>Ya marcaste como pagadas todas las tarjetas de este periodo. <strong>No te queda un pago pendiente en este plan.</strong> Cuando llegue tu próximo estado, impórtalo para recalcular.</span></div>
    </section>`;
  } else {
    weeksCard = `<div class="empty-note">${icon('info', 18)}<span>No pude armar un plan semanal: necesito una fecha límite vigente y un monto a pagar en tus estados.</span></div>`;
  }
  const cardsHtml = plan.cards.map((c) => {
    const dl = daysLabel(c);
    const target = c.targets[goalKey];
    const payment = payMap.get(c.statementId);
    const markBtn = `<button type="button" class="btn btn-small btn-soft btn-block plan-paid-btn" data-action="mark-card-paid" data-statement-id="${esc(c.statementId)}">${icon('check', 15)} Ya pagué esta tarjeta</button>`;
    const paidFromDebit = payment?.source === 'debit';
    const paidBlock = `<div class="paid-note">${icon('check', 16)}<span>${paidFromDebit
      ? `Detecté un pago de ${fmtMoney(payment.debitAmount ?? payment.amount ?? 0)} en tu débito${payment.debitDate ? ` el ${fmtDate(payment.debitDate)}` : ''} y lo apliqué a este periodo${payment.paidAt ? ` (${fmtDate(payment.paidAt)})` : ''}.`
      : `Marcaste este periodo como pagado${payment?.paidAt ? ` el ${fmtDate(payment.paidAt)}` : ''}.`} No se cuenta en tu plan semanal ni en tu presupuesto. El saldo al corte sigue siendo el del estado hasta el próximo corte.</span></div>
      <button type="button" class="btn btn-small btn-secondary btn-block plan-paid-btn" data-action="unmark-card-paid" data-statement-id="${esc(c.statementId)}">${paidFromDebit ? 'Deshacer pago aplicado' : 'Deshacer “ya pagué”'}</button>`;
    let body = '';
    if (c.paid) {
      body = paidBlock;
    } else if (c.status === 'programable' && target) {
      body = `<div class="plan-targets">
          <div class="plan-target${goalKey === 'current' ? ' is-active' : ''}"><span>Al corriente</span><strong>${c.targets.current ? fmtMoney(c.targets.current.amount) : '—'}</strong><small>${c.schedules.current ? `${plural(c.weeks, 'pago', 'pagos')} de ~${fmtMoney(c.schedules.current[0].amount)}` : 'No disponible'}</small></div>
          <div class="plan-target${goalKey === 'noInterest' ? ' is-active' : ''}"><span>Sin intereses</span><strong>${c.targets.noInterest ? fmtMoney(c.targets.noInterest.amount) : '—'}</strong><small>${c.schedules.noInterest ? `${plural(c.weeks, 'pago', 'pagos')} de ~${fmtMoney(c.schedules.noInterest[0].amount)}` : 'No disponible'}</small></div>
        </div>
        <ul class="plan-parts">${(target.parts || []).map((p) => `<li><span>${esc(p.label)}</span><strong>${fmtMoney(p.amount)}</strong></li>`).join('')}</ul>
        <p class="scenario-note">${c.separateMsi && c.msiMonthly > 0 ? `Tu estado separa el pago mínimo de la mensualidad de MSI (${fmtMoney(c.msiMonthly)}); la sumamos donde corresponde para no quedarnos cortos.` : (c.separateMsi ? 'Tu estado publica “Pago mínimo + diferidos”; este periodo no hay una mensualidad de MSI que sumar.' : 'Tu estado no separa el pago mínimo de los MSI; usamos los montos tal como aparecen, sin sumar dos veces la cuota.')}${c.status === 'programable' && goalKey === 'current' && c.targets.noInterest ? ` Si pagas solo lo mínimo, el saldo que no cubras genera intereses.` : ''}</p>
        ${markBtn}`;
    } else if (c.status === 'vencida') {
      body = `<div class="inline-warning">${icon('info', 16)}<span>La fecha límite de este estado ya pasó (${fmtDate(c.dueDate)}). No armo un plan semanal con una fecha vencida. Si ya pagaste, marca la tarjeta como pagada abajo; si no, ponte al corriente lo antes posible e importa tu estado más reciente.</span></div>
        ${markBtn}`;
    } else {
      body = `<div class="empty-note">${icon('info', 18)}<span>No pude armar el plan de esta tarjeta porque falta la fecha límite o el monto a pagar en el estado.</span></div>`;
    }
    return `<section class="card plan-card">
      <div class="plan-card-head">
        <div class="card-id">${bankMark(c.bank)}<div><strong>${esc(c.label || 'Tarjeta')}</strong><span>Corte ${fmtDate(c.cutDate)} (${esc(ageLabel(c.cutDate))}) · límite ${c.dueDate ? fmtDate(c.dueDate) : 'sin fecha'}</span></div></div>
        ${c.paid ? '<span class="status-pill status-pagada">Pagado</span>' : `<span class="status-pill status-${dl.cls}">${esc(dl.text)}</span>`}
      </div>
      ${body}
    </section>`;
  }).join('');
  return `<div class="plan-page">
    <div class="page-heading">
      <p class="eyebrow">Plan de pagos · ${PHASE}</p>
      <h1 class="page-title">Paga a tiempo,<br><em>sin adivinar.</em></h1>
      <p class="page-sub">Calculado con tus últimos estados. Sin capturar nada.</p>
    </div>
    ${freshnessCard({
      stale: planFresh.stale,
      title: `Plan con estados al ${fmtDate(planLatest)} · ${esc(planFresh.age)}`,
      body: `<p>Hoy es ${fmtDate(todayISO())}. El plan usa los montos de tus últimos estados: no incluye compras posteriores al corte. Si ya pagaste una tarjeta de este periodo, márcala abajo como pagada y dejará de contar en el plan y en tu presupuesto. Si hiciste compras nuevas, importa tu estado más reciente para recalcularlo.</p>`,
    })}
    ${renderDebitReconciliation({ suggestions: debitSuggestions, cardPayments: debitCardPayments, applied: appliedDebitPayments })}
    ${toggle}
    ${weeksCard}
    <div class="section-head"><h2 class="section-title">Tus tarjetas</h2><span class="section-count">${plural(plan.cards.length, 'tarjeta', 'tarjetas')}${plan.paidCount ? ` · ${plan.paidCount} ${plan.paidCount === 1 ? 'pagada' : 'pagadas'}` : ''}</span></div>
    ${cardsHtml}
    <section class="card plan-note">
      <div class="understand-head"><h3>¿Cómo se calcula?</h3>${tag('calculado')}</div>
      <ul class="plan-howto">
        <li><strong>Al corriente:</strong> pago mínimo + mensualidad de MSI cuando el estado los separa (BBVA lo hace con “Pago mínimo + diferidos a meses”).</li>
        <li><strong>Sin intereses:</strong> pago para no generar intereses + la mensualidad de MSI del periodo, cuando el estado separa el mínimo.</li>
        <li><strong>Semanas:</strong> repartimos el total en pagos parejos desde hoy hasta la fecha límite de cada tarjeta.</li>
        <li><strong>Pagos detectados:</strong> si tus estados de débito traen pagos a tarjeta posteriores al corte, te los propongo cuando el monto coincide con el pago del periodo (Al corriente o Sin intereses); tú decides si los aplicas.</li>
      </ul>
      <p class="scenario-note">Estimado con tus últimos estados${planLatest ? ` (cortes hasta el ${fmtDate(planLatest)}, ${esc(planFresh.age)})` : ''}. No incluye compras posteriores al corte. Si ya pagaste una tarjeta de este periodo, márcala como pagada para que deje de contar; si hiciste compras nuevas, importa tu estado más reciente para recalcular el plan. “Ya pagué” es una declaración tuya: la app no verifica el pago con el banco. Si pagas solo el mínimo, el saldo que no cubras genera intereses.</p>
    </section>
  </div>`;
}

function renderDeudas() {
  const entries = latestEntries();
  const cardsHtml = state.cards.map((card) => {
    const st = latestStatementForCard(card.id);
    const sum = st ? summarizeStatement(st, todayISO()) : null;
    const dl = sum ? daysLabel(sum) : null;
    const paid = !!(st && state.cardPayments.some((p) => p.statementId === st.id));
    return `<a class="card-tile" href="#deudas/${esc(card.id)}" data-nav="#deudas/${esc(card.id)}">
      <div class="tile-top">${bankMark(card.bank)}<div class="tile-name"><strong>${esc(cardLabel(card))}</strong><span>Tarjeta de crédito · ${plural(statementsForCard(card.id).length, 'estado', 'estados')} · corte ${sum?.cutDate ? fmtDate(sum.cutDate, { year: false }) : '—'}</span></div><span class="tile-chev">${icon('chevronRight', 18)}</span></div>
      <div class="tile-figures">
        <div><span class="mini-label">Saldo al corte</span><strong>${sum ? fmtMoney(sum.stateBalance) : '—'}</strong></div>
        <div><span class="mini-label">Próximo pago</span><strong>${sum?.dueDate ? fmtDate(sum.dueDate) : '—'}</strong>${paid ? '<span class="tile-due status-pagada">Pagado</span>' : dl ? `<span class="tile-due status-${dl.cls}">${esc(dl.text)}</span>` : ''}</div>
      </div>
    </a>`;
  }).join('');
  return `<div class="page-heading">
      <p class="eyebrow">Tus tarjetas</p>
      <h1 class="page-title">Detectadas en<br><em>tus estados.</em></h1>
      <p class="page-sub">No tuviste que dar de alta ninguna tarjeta. Salieron de tus PDFs.</p>
    </div>
    <div class="cards-list">${cardsHtml}</div>
    <button type="button" class="btn btn-soft btn-block" data-action="import-pdf">${icon('upload', 18)} Importar otro estado de cuenta</button>
    <p class="fineprint">Lee estados de crédito de Nu y BBVA y de débito de BBVA, Banamex y Nu. Los demás formatos llegan en lo que sigue de la Fase 1B.</p>`;
}

function renderCardDetail(card, statement) {
  const today = todayISO();
  const sum = summarizeStatement(statement, today);
  const dl = daysLabel(sum);
  const sts = statementsForCard(card.id);
  const isLatest = sts.length && sts[0].id === statement.id;
  const noInterest = sum.noInterest ?? sum.stateBalance;
  const plans = sum.msi.plans.map((p) => ({ ...p, cardLabel: cardLabel(card) }));
  const recurring = aggregateRecurring(state.statements.filter((s) => s.cardId === card.id))
    .map((r) => {
      const key = `credit|${r.keyword}|${r.merchant}|${card.id}`;
      return { ...r, cardLabel: cardLabel(card), confirmed: state.contractDecisions?.[key]?.status === 'confirmed', dismissed: state.contractDecisions?.[key]?.status === 'dismissed' };
    })
    .filter((r) => !r.dismissed);
  const fields = statement.fields || {};
  const parserNote = statement.parserVersion && statement.parserVersion !== PARSER_VERSION
    ? `<div class="banner banner-warn">${icon('info', 17)}<span>Este estado se leyó con una versión anterior del lector. Para aprovechar los datos nuevos (por ejemplo, escenarios de pago, saldo total o crédito disponible), elimina este estado y vuelve a importar el mismo PDF.</span></div>`
    : '';
  const historyRows = sts.map((st, i) => {
    const s = summarizeStatement(st, today);
    const active = st.id === statement.id;
    return `<a class="history-row${active ? ' active' : ''}" href="#deudas/${esc(card.id)}/${esc(st.id)}" data-nav="#deudas/${esc(card.id)}/${esc(st.id)}" ${active ? 'aria-current="true"' : ''}>
      <span class="history-dot">${icon(active ? 'check' : 'file', 15)}</span>
      <span class="history-main"><strong>Corte ${fmtDate(s.cutDate)}</strong><small>${i === 0 ? 'Estado más reciente' : (getVal(st, 'periodStart') ? `Periodo ${fmtDate(getVal(st, 'periodStart'))} – ${fmtDate(getVal(st, 'periodEnd'))}` : 'Estado importado')}${st.issues?.length ? ` · ${plural(st.issues.length, 'dato por revisar', 'datos por revisar')}` : ''}</small></span>
      <span class="history-amount">${fmtMoney(s.stateBalance)}</span>
    </a>`;
  }).join('');
  const pastNote = sum.dueStatus === 'pasada' ? `<div class="inline-warning">${icon('info', 16)}<span>Según este estado, la fecha límite ya pasó. La app aún no sabe si lo pagaste: todavía no concilia pagos con tarjeta. Si ya pagaste, importa un estado más reciente.</span></div>` : '';
  return `<div class="page-heading detail-heading">
      <div class="detail-title-row">${bankMark(card.bank, 'lg')}<div><p class="eyebrow">Tarjeta de crédito</p><h1 class="page-title page-title-sm">${esc(cardLabel(card))}</h1></div></div>
      <p class="page-sub">${isLatest ? 'Estado más reciente' : 'Estado anterior'} · corte ${fmtDate(sum.cutDate)} (${ageLabel(sum.cutDate)})${getVal(statement, 'periodStart') ? ` · periodo del ${fmtDate(getVal(statement, 'periodStart'))} al ${fmtDate(getVal(statement, 'periodEnd'))}` : ''}</p>
    </div>
    ${parserNote}
    <section class="statement-hero card">
      <div class="statement-top"><span class="mini-label">Saldo al corte</span>${tag(getVal(statement, 'statementBalance') != null ? (fields.statementBalance?.method || 'leido') : 'falta')}</div>
      <div class="statement-amount">${fmtMoney(sum.stateBalance)}</div>
      <div class="statement-meta"><span>${icon('calendar', 15)} Vence ${sum.dueDate ? fmtDate(sum.dueDate) : 'sin fecha'}</span><span class="status-pill status-${dl.cls}">${esc(dl.text)}</span></div>
      <div class="statement-pair${sum.minimumPlusDeferred != null ? ' three' : ''}">
        <div><span class="mini-label">Para no generar intereses</span><strong>${fmtMoney(noInterest)}</strong></div>
        <div><span class="mini-label">Pago mínimo</span><strong>${fmtMoney(sum.minimum)}</strong></div>
        ${sum.minimumPlusDeferred != null ? `<div><span class="mini-label">Pago mínimo + diferidos</span><strong>${fmtMoney(sum.minimumPlusDeferred)}</strong></div>` : ''}
      </div>
      ${pastNote}
      ${!isLatest ? `<a class="text-link text-link-inline" href="#deudas/${esc(card.id)}" data-nav="#deudas/${esc(card.id)}">${icon('arrowLeft', 15)} Ver estado más reciente</a>` : ''}
    </section>
    <div class="section-head"><h2 class="section-title">Entiende tu estado</h2><span class="section-count">En claro</span></div>
    ${renderUnderstand(statement, sum)}
    <div class="section-head"><h2 class="section-title">Datos del estado</h2><span class="section-count">${statement.status === 'completo' ? 'Lectura completa' : plural(statement.issues?.length || 0, 'dato por revisar', 'datos por revisar')}</span></div>
    <section class="card">
      ${renderFields(fields)}
      ${renderSources(fields)}
    </section>
    <div class="section-head"><h2 class="section-title">Meses sin intereses</h2><span class="section-count">${plans.length ? plural(plans.length, 'plan', 'planes') : 'Sin MSI'}</span></div>
    ${renderMsiPlans(plans, { emptyText: 'No detecté cargos a meses sin intereses en este estado.' })}
    <div class="section-head"><h2 class="section-title">Cargos recurrentes</h2><span class="section-count">${recurring.length ? plural(recurring.length, 'candidato', 'candidatos') : 'Ninguno'}</span></div>
    ${renderRecurring(recurring, { emptyText: 'No detecté cargos recurrentes conocidos en esta tarjeta.' })}
    <div class="section-head"><h2 class="section-title">Estados importados</h2><span class="section-count">${sts.length}</span></div>
    <section class="card history-card">${historyRows}</section>
    <div class="detail-actions">
      <button type="button" class="btn btn-secondary" data-action="edit-statement" data-statement-id="${esc(statement.id)}">${icon('pencil', 17)} Corregir datos</button>
      <button type="button" class="btn btn-danger-ghost" data-action="delete-statement" data-statement-id="${esc(statement.id)}">${icon('trash', 17)} Eliminar estado</button>
    </div>
    <p class="fineprint">El PDF original no se guarda. Solo se conservan los campos extraídos y las líneas de fuente que ves arriba.</p>`;
}

function renderMemoria() {
  const eventsHtml = state.events.length ? state.events.map((ev) => {
    const ic = ev.type === 'demo_load' ? 'spark' : ev.type === 'correction' || ev.type === 'balance_update' || ev.type === 'balance_clear' ? 'pencil' : ev.type === 'delete_statement' ? 'trash' : ev.type === 'payment_mark' || ev.type === 'payment_undo' || ev.type === 'contract_decision' ? 'check' : ev.type === 'export' ? 'download' : ev.type === 'backup_restore' || ev.type === 'backup_merge' ? 'archive' : ev.type === 'import' ? 'upload' : 'clock';
    return `<div class="event-row"><span class="event-ico">${icon(ic, 17)}</span><div class="event-main"><div class="event-summary">${esc(ev.summary)}</div><div class="event-time">${esc(fmtDateTime(ev.ts))}</div></div></div>`;
  }).join('') : `<div class="empty-note">${icon('info', 18)}<span>Aún no hay eventos. Importa un estado o prueba con datos de ejemplo.</span></div>`;
  const cardsHtml = state.cards.map((c) => {
    const count = statementsForCard(c.id).length;
    return `<div class="memory-card-row">${bankMark(c.bank)}<div><strong>${esc(cardLabel(c))}</strong><span>${plural(count, 'estado guardado', 'estados guardados')} · tipo crédito</span></div>${tag('leido')}</div>`;
  }).join('');
  const msiCount = state.statements.reduce((s, st) => s + (st.msi?.length || 0), 0);
  const recCount = state.statements.reduce((s, st) => s + (st.recurringCandidates?.length || 0), 0);
  return `<div class="page-heading">
      <p class="eyebrow">Memoria local</p>
      <h1 class="page-title">Lo que la app<br><em>recuerda.</em></h1>
      <p class="page-sub">Todo lo que sabes de tus finanzas aquí viene de tus PDFs y queda en tu teléfono. Cada dato tiene fuente.</p>
    </div>
    <div class="memory-stats">
      <div class="mem-stat"><strong>${state.cards.length}</strong><span>${state.cards.length === 1 ? 'tarjeta' : 'tarjetas'}</span></div>
      <div class="mem-stat"><strong>${state.statements.length}</strong><span>${state.statements.length === 1 ? 'estado' : 'estados'}</span></div>
      <div class="mem-stat"><strong>${msiCount}</strong><span>${msiCount === 1 ? 'plan MSI' : 'planes MSI'}</span></div>
      <div class="mem-stat"><strong>${recCount}</strong><span>${recCount === 1 ? 'cargo candidato' : 'cargos candidatos'}</span></div>
    </div>
    <section class="card">
      <div class="field-group-title">Tus tarjetas</div>
      ${cardsHtml || `<div class="empty-note">${icon('info', 18)}<span>Sin tarjetas todavía.</span></div>`}
    </section>
    <div class="section-head"><h2 class="section-title">Eventos</h2><span class="section-count">${plural(state.events.length, 'evento', 'eventos')}</span></div>
    <section class="card events-card">${eventsHtml}</section>
    <p class="fineprint">La app no guarda el PDF original ni el texto completo: solo los campos extraídos, los movimientos de débito, las líneas de fuente y este registro de lo que hiciste.</p>`;
}

function renderAjustes() {
  const hasData = state.cards.length > 0 || state.accounts.length > 0;
  const demoBtn = state.appMode === 'demo'
    ? `<button type="button" class="btn btn-secondary" data-action="exit-demo">${icon('spark', 17)} Salir de los datos de ejemplo</button>`
    : '';
  return `<div class="page-heading">
      <p class="eyebrow">Ajustes</p>
      <h1 class="page-title">Tus datos,<br><em>tus reglas.</em></h1>
    </div>
    <section class="card settings-card">
      <h2 class="card-title">Estados y respaldo</h2>
      <button type="button" class="btn btn-primary btn-block" data-action="import-pdf">${icon('upload', 18)} Importar estado de cuenta (PDF)</button>
      <button type="button" class="btn btn-secondary btn-block" data-action="export-backup" ${hasData ? '' : 'disabled'}>${icon('download', 18)} Exportar respaldo</button>
      <button type="button" class="btn btn-secondary btn-block" data-action="import-backup">${icon('archive', 18)} Importar respaldo</button>
      ${demoBtn}
      <p class="fineprint fineprint-left">El respaldo es un archivo JSON con tus tarjetas, estados, cuentas de débito, movimientos, MSI y eventos. No incluye PDFs originales. Puedes fusionarlo o reemplazar lo actual.</p>
    </section>
    <section class="card settings-card">
      <h2 class="card-title">Privacidad y seguridad</h2>
      <ul class="privacy-list">
        <li>${icon('lock', 18)}<span><strong>Todo se procesa en tu teléfono.</strong> En esta versión no hay servidores ni IA en la nube: tu PDF no se sube a ningún lado.</span></li>
        <li>${icon('shield', 18)}<span><strong>Sin contraseñas bancarias.</strong> No hay conexión automática con tu banco.</span></li>
        <li>${icon('file', 18)}<span><strong>El PDF original no se guarda.</strong> Solo los campos extraídos, los movimientos de débito y sus líneas de fuente.</span></li>
        <li>${icon('archive', 18)}<span><strong>El respaldo no incluye PDFs.</strong> Sí incluye tus cuentas y movimientos de débito. Guárdalo en un lugar seguro; no va cifrado en esta versión.</span></li>
        <li>${icon('spark', 18)}<span><strong>Sin publicidad ni venta de datos.</strong> Antes de cualquier cifrado en reposo o conexión futura (Fase 5), se avisará.</span></li>
      </ul>
    </section>
    <section class="card settings-card">
      <h2 class="card-title">Acerca de Mi Semana</h2>
      <p>Estás en la <strong>Fase 1B</strong> (versión ${APP_VERSION}). Lee estados de crédito de Nu y BBVA y de débito de BBVA, Banamex y Nu; arma tu situación de deuda, tu plan semanal de pagos, tu caja y tu presupuesto semanal (ingreso − ahorro − plan − compromisos − gastos), te propone los pagos a tarjeta que detecta en tu débito, te deja confirmar tus contratos y te recuerda los pagos próximos al abrir la app.</p>
      <p class="muted">Lo siguiente: APK con notificaciones con la app cerrada, más formatos y la IA que entiende tu situación (Fase 4).</p>
      <p class="fineprint fineprint-left">Para instalarla en tu teléfono: en Chrome o Edge, menú ⋮ → <em>Agregar a pantalla de inicio</em> o <em>Instalar app</em>.</p>
      <p class="fineprint fineprint-left">Lector local: ${PARSER_VERSION} · App: ${APP_VERSION} · Sin conexión con bancos.</p>
      <a class="btn btn-soft btn-block" href="./update.html">${icon('download', 18)} Forzar actualización de la app</a>
      <p class="fineprint fineprint-left">Si ya salió una versión nueva y todavía no la ves, esto limpia la caché de la app y la recarga. Tus tarjetas, estados y memoria se conservan.</p>
    </section>
    <section class="settings-danger">
      <button type="button" class="btn btn-danger-ghost btn-block" data-action="reset-all">${icon('trash', 17)} Borrar todos mis datos</button>
      <p class="fineprint">Se borran tarjetas, estados, MSI y memoria de este teléfono. No se puede deshacer.</p>
    </section>`;
}

function renderDebitReview(pending) {
  const p = pending.parsed;
  const bank = p.bank || { code: '?', name: 'Banco' };
  const acct = p.account || {};
  const issues = p.issues || [];
  const demoWarn = state.appMode === 'demo' ? `<div class="banner banner-warn">${icon('spark', 17)}<span>Estás en <strong>datos de ejemplo</strong>. Al guardar esta cuenta real, se reemplazarán por tus datos.</span></div>` : '';
  const statusBanner = issues.length
    ? `<div class="banner banner-warn">${icon('alert', 17)}<span>Leí los movimientos, pero hay <strong>${plural(issues.length, 'aviso', 'avisos')}</strong> de consistencia. Revisa los totales antes de guardar; nada se inventó.</span></div>`
    : `<div class="banner banner-ok">${icon('check', 17)}<span>Leí tu cuenta y sus movimientos. Los totales cuadran con el estado.</span></div>`;
  const movs = p.movements || [];
  const movHtml = movs.map((m) => `<div class="tx-row"><div class="tx-main"><span class="tx-date">${fmtDate(m.date, { year: false })}</span><strong>${esc(m.description)}</strong><em>${esc(DEBIT_CATEGORY_LABELS[m.category] || 'Movimiento')}${m.subcategory && m.category === 'purchase' && m.subcategory !== 'otros' ? ` · ${esc(CASH_CAT_LABELS[m.subcategory] || m.subcategory)}` : ''}</em></div><span class="tx-amount ${m.amount < 0 ? 'is-out' : 'is-in'}">${m.amount < 0 ? '−' : '+'}${fmtMoney(Math.abs(m.amount))}</span></div>`).join('');
  const issueHtml = issues.length ? `<ul class="issue-list" style="margin:8px 0 0 18px">${issues.map((i) => `<li>${esc(i.message || i.field)}</li>`).join('')}</ul>` : '';
  return `<div class="review-page">
    ${topbarBack('#situacion', 'Cancelar', { action: 'cancel-review' })}
    <main class="page">
      <p class="eyebrow">Lectura local · ${esc(bank.name)} débito${acct.last4 ? ` •••• ${esc(acct.last4)}` : ''}</p>
      <h1 class="page-title">Esto encontré<br><em>en tu cuenta.</em></h1>
      <p class="lede">Leí el PDF en tu teléfono. Aquí están el saldo, el periodo y los movimientos de tu cuenta. Nada se guarda hasta que toques “Guardar cuenta”.</p>
      ${demoWarn}
      ${statusBanner}
      <section class="card">
        <div class="plan-card-head">
          <div class="card-id">${bankMark(bank.code)}<div><strong>${esc(accountLabel({ bank: bank.code, bankName: bank.name, last4: acct.last4 }))}</strong><span>${esc(acct.product || 'Cuenta de débito')} · corte ${fmtDate(p.cutDate)}</span></div></div>
        </div>
        <div class="statement-pair three">
          <div><span class="mini-label">Saldo inicial</span><strong>${fmtMoney(p.openingBalance)}</strong></div>
          <div><span class="mini-label">Abonos</span><strong>${fmtMoney(p.totalIn)}</strong></div>
          <div><span class="mini-label">Cargos</span><strong>${fmtMoney(p.totalOut)}</strong></div>
        </div>
        <div class="statement-pair">
        <div><span class="mini-label">Saldo al corte</span><strong>${fmtMoney(p.closingBalance)}</strong></div>
          <div><span class="mini-label">Periodo</span><strong>${fmtDate(p.periodStart, { year: false })} – ${fmtDate(p.periodEnd)}</strong></div>
        </div>
        ${issueHtml}
      </section>
      <div class="section-head"><h2 class="section-title">Movimientos detectados</h2><span class="section-count">${plural(movs.length, 'movimiento', 'movimientos')}</span></div>
      <section class="card tx-card"><div class="tx-list">${movHtml}</div></section>
      <div class="review-actions">
        <button type="button" class="btn btn-primary btn-block" data-action="save-review">${icon('check', 19)} Guardar cuenta</button>
        <button type="button" class="btn btn-ghost btn-block" data-action="cancel-review">Descartar</button>
      </div>
      <p class="fineprint">Si descartas, no se guarda nada. El PDF original no se queda en la app; solo los movimientos y sus descripciones.</p>
    </main>
  </div>`;
}

function renderReview() {
  const pending = state.pending;
  if (!pending) return '';
  if (pending.kind === 'debit') return renderDebitReview(pending);
  const parsed = pending.parsed;
  const bank = parsed.bank || { code: '?', name: 'Banco' };
  const last4 = getField({ fields: parsed.fields }, 'last4');
  const isEditing = state.reviewEdit;
  const issues = parsed.issues || [];
  const demoWarn = state.appMode === 'demo' ? `<div class="banner banner-warn">${icon('spark', 17)}<span>Estás en <strong>datos de ejemplo</strong>. Al guardar este estado real, se reemplazarán por tus datos.</span></div>` : '';
  const statusBanner = issues.length
    ? `<div class="banner banner-warn">${icon('alert', 17)}<span>Leí lo principal, pero <strong>falta${issues.length === 1 ? '' : 'n'} ${plural(issues.length, 'dato', 'datos')} por encontrar</strong>. Puedes guardar y corregir después, o corregir ahora los campos. Nada se inventó.</span></div>`
    : `<div class="banner banner-ok">${icon('check', 17)}<span>Leí los datos principales. Revisa que todo coincida con tu estado; si algo no, puedes corregirlo.</span></div>`;
  const errorBanner = state.reviewError ? `<div class="banner banner-error">${icon('alert', 17)}<span>${esc(state.reviewError)}</span></div>` : '';
  const plans = msiSummary({ msi: parsed.msi || [] }).plans;
  const recurringPending = aggregateRecurring([{ id: 'pending', bank: bank.code, last4, fields: parsed.fields, recurringCandidates: parsed.recurringCandidates || [] }]);
  const summaryFields = renderFields(parsed.fields);
  const scenariosPending = parsed.paymentScenarios || [];
  return `<div class="review-page">
    ${topbarBack('#situacion', 'Cancelar', { action: 'cancel-review' })}
    <main class="page">
      <p class="eyebrow">Lectura local · ${esc(bank.name)}${last4 ? ` •••• ${esc(last4)}` : ''}</p>
      <h1 class="page-title">Esto encontré<br><em>en tu estado.</em></h1>
      <p class="lede">Leí el PDF en tu teléfono. Revisa los datos; si algo no coincide, corrígelo. Nada se guarda hasta que toques “Guardar estado”.</p>
      ${demoWarn}
      ${statusBanner}
      ${errorBanner}
      <div class="section-head"><h2 class="section-title">Datos detectados</h2><span class="section-count">${bank.name}</span></div>
      <section class="card">
        ${isEditing ? `<form id="reviewForm" novalidate>${renderEditForm(parsed.fields)}</form><p class="fineprint fineprint-left">Lo que cambies aquí quedará marcado como <strong>Corregido</strong>. Los MSI y cargos recurrentes se afinan en lo que sigue de la Fase 1B si hiciera falta.</p>` : summaryFields}
        ${!isEditing ? renderSources(parsed.fields) : ''}
      </section>
      <div class="section-head"><h2 class="section-title">Meses sin intereses</h2><span class="section-count">${plans.length ? plural(plans.length, 'plan', 'planes') : 'Sin MSI'}</span></div>
      ${renderMsiPlans(plans, { emptyText: 'No detecté cargos a meses sin intereses en este estado.' })}
      ${scenariosPending.length ? `<div class="section-head"><h2 class="section-title">Escenarios de pago</h2><span class="section-count">${plural(scenariosPending.length, 'opción', 'opciones')}</span></div>
      <section class="card">
        ${renderScenarios(scenariosPending)}
        <p class="scenario-note">Leídos de la tabla de tu estado: cuánto pagarías y en cuánto tiempo, según el pago mensual que elijas.</p>
      </section>` : ''}
      <div class="section-head"><h2 class="section-title">Cargos recurrentes candidatos</h2><span class="section-count">${recurringPending.length ? plural(recurringPending.length, 'candidato', 'candidatos') : 'Ninguno'}</span></div>
      ${renderRecurring(recurringPending, { emptyText: 'No detecté cargos recurrentes conocidos en este estado.' })}
      <div class="review-actions">
        ${isEditing
          ? `<button type="button" class="btn btn-primary btn-block" data-action="save-review">${icon('check', 19)} Guardar con correcciones</button>
             <button type="button" class="btn btn-secondary btn-block" data-action="toggle-review-edit">Cancelar correcciones</button>`
          : `<button type="button" class="btn btn-primary btn-block" data-action="save-review">${icon('check', 19)} Guardar estado</button>
             <button type="button" class="btn btn-secondary btn-block" data-action="toggle-review-edit">${icon('pencil', 17)} Corregir datos</button>`}
        <button type="button" class="btn btn-ghost btn-block" data-action="cancel-review">Descartar</button>
      </div>
      <p class="fineprint">Si descartas, no se guarda nada. El PDF original no se queda en la app.</p>
    </main>
  </div>`;
}

function renderAppView() {
  const tab = state.route.tab;
  let content = '';
  let activeTab = tab;
  let header = topbarMain();
  if (tab === 'situacion') {
    if (latestEntries().length) content = renderHome();
    else if (state.accounts.length) { content = renderCaja(); activeTab = 'caja'; }
    else content = renderHome();
  }
  else if (tab === 'caja') content = renderCaja();
  else if (tab === 'deudas') {
    const card = state.route.cardId ? state.cards.find((c) => c.id === state.route.cardId) : null;
    if (card) {
      const sts = statementsForCard(card.id);
      const st = state.route.statementId ? sts.find((s) => s.id === state.route.statementId) : sts[0];
      if (st) {
        content = renderCardDetail(card, st);
        header = topbarBack('#deudas', 'Tus tarjetas');
      } else content = renderDeudas();
    } else content = renderDeudas();
  } else if (tab === 'memoria') content = renderMemoria();
  else if (tab === 'plan') content = renderPlan();
  else if (tab === 'ajustes') content = renderAjustes();
  else content = renderHome();
  return `${demoBanner()}${header}<main class="page">${content}</main>${bottomNav(activeTab)}`;
}

function render({ keepScroll = false } = {}) {
  const root = document.getElementById('app');
  if (!root) return;
  const y = window.scrollY;
  let html = '';
  if (state.route.tab === 'revisar' && state.pending) {
    html = renderReview();
  } else if (state.route.tab === 'revisar' && !state.pending) {
    state.route = { tab: 'situacion' };
    html = state.appMode === 'empty' && state.cards.length === 0 && state.accounts.length === 0 ? renderEmpty() : renderAppView();
  } else if (state.appMode === 'empty' && state.cards.length === 0 && state.accounts.length === 0) {
    html = renderEmpty();
  } else {
    html = renderAppView();
  }
  root.innerHTML = html;
  if (keepScroll) window.scrollTo(0, y);
  else window.scrollTo(0, 0);
}

// ---------- Rutas ----------
function parseHash() {
  const raw = (location.hash || '#situacion').replace(/^#\/?/, '');
  const parts = raw.split('/').filter(Boolean).map((p) => { try { return decodeURIComponent(p); } catch { return p; } });
  const tab = ['situacion', 'caja', 'plan', 'deudas', 'memoria', 'ajustes', 'revisar'].includes(parts[0]) ? parts[0] : 'situacion';
  if (tab === 'deudas' && parts[1]) return { tab, cardId: parts[1], statementId: parts[2] || null };
  if (tab === 'revisar') return { tab: 'revisar' };
  return { tab };
}
function go(hash) {
  if (location.hash === hash) { state.route = parseHash(); render(); }
  else location.hash = hash;
}

// ---------- Importar PDF ----------
async function sha256Hex(buffer) {
  try {
    const digest = await crypto.subtle.digest('SHA-256', buffer);
    return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
  } catch { return null; }
}
function guardPdfFile(file) {
  if (!file) return 'No se eligió ningún archivo.';
  const nameOk = /\.pdf$/i.test(file.name || '');
  if (!nameOk && file.type !== 'application/pdf') return 'Ese archivo no parece un PDF. En esta versión solo leemos estados de cuenta en PDF.';
  if (file.size > MAX_PDF_BYTES) return 'El PDF pesa más de 25 MB. Prueba con el estado de cuenta de un solo mes.';
  return null;
}
async function onPdfSelected(file) {
  if (!file) return;
  const err = guardPdfFile(file);
  if (err) { await alertModal({ title: 'No se pudo importar', message: esc(err) }); return; }
  state.returnHash = location.hash && location.hash !== '#revisar' ? location.hash : '#situacion';
  const buffer = await file.arrayBuffer();
  const hash = await sha256Hex(buffer);
  if (hash && state.appMode === 'real') {
    const dup = state.statements.find((s) => s.source?.hash === hash);
    if (dup) {
      const card = state.cards.find((c) => c.id === dup.cardId);
      const choice = await infoModal({
        title: 'Este estado ya está importado',
        body: `<p>Ya tienes en la app este mismo PDF: <strong>${esc(card ? cardLabel(card) : bankName(dup.bank))}</strong>, corte ${fmtDate(getVal(dup, 'cutDate'))}.</p><p class="muted">No lo dupliqué. Puedes verlo o importar otro distinto.</p>`,
        actions: [{ label: 'Ver estado', value: 'view', style: 'primary' }, { label: 'Cerrar', value: 'close', style: 'secondary' }],
      });
      if (choice === 'view') go(`#deudas/${dup.cardId}/${dup.id}`);
      return;
    }
    const dupAcct = state.accounts.find((a) => a.source?.hash === hash);
    if (dupAcct) {
      const choice = await infoModal({
        title: 'Este estado ya está importado',
        body: `<p>Ya tienes en la app este mismo PDF: <strong>${esc(accountLabel(dupAcct))}</strong>, corte ${fmtDate(dupAcct.cutDate)}.</p><p class="muted">No lo dupliqué. Puedes ver tus cuentas o importar otro distinto.</p>`,
        actions: [{ label: 'Ver mi caja', value: 'view', style: 'primary' }, { label: 'Cerrar', value: 'close', style: 'secondary' }],
      });
      if (choice === 'view') go('#caja');
      return;
    }
  }
  let password;
  let extraction = null;
  let parseError = null;
  while (true) {
    showBusy('Leyendo tu estado', 'El PDF se procesa en tu teléfono; no se sube a internet.');
    try {
      extraction = await extractPdfText(buffer, { password });
      break;
    } catch (e) {
      hideBusy();
      if (isPasswordError(e)) {
        const pwd = await passwordModal({ retry: password !== undefined });
        if (pwd == null) return;
        password = pwd;
        continue;
      }
      console.error('PDF read error', e);
      parseError = 'No pude abrir este PDF. Puede estar dañado o no ser un estado de cuenta legible.';
      break;
    }
  }
  if (parseError) { await alertModal({ title: 'No pude leer el PDF', message: esc(parseError) }); return; }
  const kind = detectStatementKind(extraction.text);
  const pendingKind = kind === 'debit' ? 'debit' : 'credit';
  const parsed = pendingKind === 'debit'
    ? parseDebitStatementText(extraction.text, { layout: extraction.layout, referenceYear: new Date().getFullYear() })
    : parseStatementText(extraction.text, { referenceYear: new Date().getFullYear() });
  hideBusy();
  if (!parsed.ok) {
    const title = ['unsupported_bank', 'unsupported_debit'].includes(parsed.error?.code) ? 'Ese formato todavía no llega' : 'No pude leer este estado';
    await alertModal({ title, message: esc(parsed.error?.message || 'No pude interpretar este estado de cuenta.') });
    return;
  }
  state.pending = { kind: pendingKind, parsed, pdfHash: hash, pages: extraction.pages };
  state.reviewEdit = false;
  state.reviewError = '';
  state.route = { tab: 'revisar' };
  if (location.hash === '#revisar') render(); else location.hash = '#revisar';
}
function cancelReview() {
  const pending = state.pending;
  state.pending = null;
  state.reviewEdit = false;
  state.reviewError = '';
  go(state.returnHash || '#situacion');
  if (pending) showToast('Estado descartado. No se guardó nada.');
}
function setReviewEdit(on) {
  state.reviewEdit = on;
  state.reviewError = '';
  render({ keepScroll: true });
}
async function saveReview() {
  const pending = state.pending;
  if (!pending) return;
  if (pending.kind === 'debit') {
    try {
      showBusy('Guardando tu cuenta', 'Calculando tu caja en el teléfono.');
      await persistDebitParsed({ parsed: pending.parsed, pdfHash: pending.pdfHash });
      hideBusy();
      state.pending = null;
      state.reviewEdit = false;
      state.reviewError = '';
      await loadData();
      if (location.hash === '#caja') render(); else location.hash = '#caja';
      showToast('Cuenta guardada. Tu caja se actualizó.');
    } catch (e) {
      hideBusy();
      console.error('Save debit error', e);
      await alertModal({ title: 'No se pudo guardar', message: esc(e?.message || 'Inténtalo de nuevo.') });
    }
    return;
  }
  let parsed = pending.parsed;
  let corrections = [];
  if (state.reviewEdit) {
    const form = document.getElementById('reviewForm');
    if (!form) return;
    const res = buildFieldsFromForm(form, parsed.fields);
    if (!res.ok) { state.reviewError = res.error; render({ keepScroll: true }); return; }
    corrections = res.corrections;
    const st = statusFromFields(res.fields);
    parsed = { ...parsed, fields: res.fields, issues: st.issues, status: st.status };
  }
  try {
    showBusy('Guardando tu estado', 'Calculando tu situación de deuda en el teléfono.');
    const result = await persistParsed({ parsed, pdfHash: pending.pdfHash, isDemo: false, corrections });
    hideBusy();
    state.pending = null;
    state.reviewEdit = false;
    state.reviewError = '';
    await loadData();
    if (location.hash === '#situacion') render(); else location.hash = '#situacion';
    showToast('Estado guardado. Tu situación se actualizó.');
  } catch (e) {
    hideBusy();
    console.error('Save error', e);
    await alertModal({ title: 'No se pudo guardar', message: esc(e?.message || 'Inténtalo de nuevo.') });
  }
}

// ---------- Persistencia de un estado ----------
async function persistParsed({ parsed, pdfHash = null, isDemo = false, corrections = [] }) {
  const today = new Date().toISOString();
  const bank = parsed.bank || { code: 'unknown', name: 'Banco' };
  const last4 = getField({ fields: parsed.fields }, 'last4');
  if (!isDemo && state.appMode === 'demo') {
    await clearAll();
    state.cards = []; state.statements = []; state.accounts = []; state.transactions = []; state.cardPayments = []; state.paymentDismissals = []; state.contractDecisions = {}; state.events = []; state.appMode = 'empty';
  }
  if (isDemo) {
    await clearAll();
    state.cards = []; state.statements = []; state.accounts = []; state.transactions = []; state.cardPayments = []; state.paymentDismissals = []; state.contractDecisions = {}; state.events = []; state.appMode = 'empty';
  }
  let card = state.cards.find((c) => c.bank === bank.code && (c.last4 || null) === (last4 || null));
  if (!card) {
    const baseId = `card-${bank.code}-${last4 || 'sin-terminacion'}`;
    card = {
      id: state.cards.some((c) => c.id === baseId) ? `card-${uid('x')}` : baseId,
      bank: bank.code, bankName: bank.name, last4: last4 || null, kind: 'credit',
      createdAt: today, updatedAt: today, source: isDemo ? 'demo' : 'pdf',
    };
    await dbPut('cards', card);
    state.cards.push(card);
  } else {
    card.updatedAt = today;
    await dbPut('cards', card);
  }
  const st = {
    id: uid('st'), cardId: card.id, bank: bank.code, bankName: bank.name, last4: last4 || null,
    fields: parsed.fields || {}, msi: parsed.msi || [], msiSectionFound: !!parsed.msiSectionFound,
    paymentScenarios: parsed.paymentScenarios || [],
    recurringCandidates: parsed.recurringCandidates || [], issues: parsed.issues || [],
    status: parsed.status || 'parcial', parserVersion: parsed.parserVersion || PARSER_VERSION,
    source: { kind: isDemo ? 'demo' : 'pdf', hash: pdfHash || null },
    corrections: corrections.map((c) => ({ field: c.field, label: c.label })),
    createdAt: today, updatedAt: today,
  };
  await dbPut('statements', st);
  state.statements.push(st);
  if (isDemo) {
    await setMeta('appMode', 'demo');
    state.appMode = 'demo';
    await addEvent('demo_load', 'Cargaste datos de ejemplo (no son tus finanzas reales)', { statementId: st.id, cardId: card.id });
  } else {
    await setMeta('appMode', 'real');
    state.appMode = 'real';
    const cut = getVal(st, 'cutDate');
    await addEvent('import', `Importaste un estado de ${bank.name}${last4 ? ` ••••${last4}` : ''}${cut ? ` · corte ${fmtDate(cut)}` : ''}`, { statementId: st.id, cardId: card.id, bank: bank.code, last4, pdfHash: pdfHash || null });
    if (corrections.length) {
      await addEvent('correction', `Corregiste ${plural(corrections.length, 'dato', 'datos')} antes de guardar`, { statementId: st.id, fields: corrections.map((c) => c.label) });
    }
  }
  return { cardId: card.id, statementId: st.id };
}

async function persistDebitParsed({ parsed, pdfHash = null }) {
  const today = new Date().toISOString();
  const bank = parsed.bank || { code: 'unknown', name: 'Banco' };
  const acc = parsed.account || {};
  if (state.appMode === 'demo') {
    await clearAll();
    state.cards = []; state.statements = []; state.accounts = []; state.transactions = []; state.cardPayments = []; state.paymentDismissals = []; state.contractDecisions = {}; state.events = []; state.appMode = 'empty';
  }
  const baseId = `acct-${bank.code}-${acc.last4 || 'sin-terminacion'}`;
  let account = state.accounts.find((a) => a.id === baseId) || state.accounts.find((a) => a.bank === bank.code && a.kind === 'debit' && (a.last4 || null) === (acc.last4 || null));
  const source = { kind: 'pdf', hash: pdfHash || null };
  if (!account) {
    account = {
      id: state.accounts.some((a) => a.id === baseId) ? `acct-${uid('x')}` : baseId,
      bank: bank.code, bankName: bank.name, kind: 'debit', last4: acc.last4 || null, product: acc.product || 'Cuenta de débito',
      periodStart: parsed.periodStart || null, periodEnd: parsed.periodEnd || null, cutDate: parsed.cutDate || null,
      openingBalance: parsed.openingBalance ?? null, closingBalance: parsed.closingBalance ?? null,
      totalIn: parsed.totalIn ?? null, totalOut: parsed.totalOut ?? null,
      source, parserVersion: parsed.parserVersion || PARSER_VERSION, createdAt: today, updatedAt: today,
    };
    await dbPut('accounts', account);
    state.accounts.push(account);
  } else {
    const prevCut = account.cutDate || null;
    const isNewer = !prevCut || String(parsed.cutDate || '') >= String(prevCut);
    if (isNewer) {
      Object.assign(account, {
        bankName: bank.name, last4: acc.last4 || account.last4, product: acc.product || account.product,
        periodStart: parsed.periodStart || null, periodEnd: parsed.periodEnd || null, cutDate: parsed.cutDate || null,
        openingBalance: parsed.openingBalance ?? null, closingBalance: parsed.closingBalance ?? null,
        totalIn: parsed.totalIn ?? null, totalOut: parsed.totalOut ?? null,
        source, parserVersion: parsed.parserVersion || PARSER_VERSION,
      });
    }
    account.updatedAt = today;
    await dbPut('accounts', account);
  }
  // Movimientos: se agregan sin duplicar por cuenta + fecha + descripción + monto.
  const sig = (t) => `${t.accountId}|${t.date}|${t.description}|${t.amount}`;
  const existing = new Set(state.transactions.map(sig));
  const hashPart = (pdfHash || uid('x')).slice(0, 10);
  const toAdd = [];
  parsed.movements.forEach((m, idx) => {
    const tx = {
      id: `tx-${hashPart}-${idx}`, accountId: account.id, bank: bank.code, bankName: bank.name, last4: account.last4 || null,
      date: m.date, description: m.description, amount: m.amount, balance: m.balance ?? null,
      category: m.category, categoryLabel: m.categoryLabel || DEBIT_CATEGORY_LABELS[m.category] || 'Movimiento',
      subcategory: m.subcategory || null,
      ...(m.incomeKey ? { incomeKey: m.incomeKey, incomeLabel: m.incomeLabel } : {}),
      sourceLine: m.sourceLine || null, sourceHash: pdfHash || null, createdAt: today,
    };
    if (existing.has(sig(tx))) return;
    existing.add(sig(tx));
    toAdd.push(tx);
  });
  for (const tx of toAdd) {
    await dbPut('transactions', tx);
    state.transactions.push(tx);
  }
  await setMeta('appMode', 'real');
  state.appMode = 'real';
  const added = toAdd.length;
  await addEvent('import_debit', `Importaste un estado de débito de ${bank.name}${acc.last4 ? ` ••••${acc.last4}` : ''}${parsed.cutDate ? ` · corte ${fmtDate(parsed.cutDate)}` : ''} (${plural(added, 'movimiento nuevo', 'movimientos nuevos')})`, { accountId: account.id, bank: bank.code, last4: acc.last4 || null, pdfHash: pdfHash || null, added });
  return { accountId: account.id, added };
}

// ---------- Demo / respaldo / borrado ----------
async function loadDemo() {
  if (state.appMode === 'real' && (state.cards.length || state.accounts.length)) {
    await alertModal({ title: 'Ya tienes datos reales', message: 'Para probar con datos de ejemplo, primero borra tus datos actuales desde Ajustes. Así no se mezclan.' });
    return;
  }
  try {
    showBusy('Preparando el ejemplo', 'Son datos ficticios para que conozcas la app.');
    const today = new Date();
    const text = buildDemoText(today);
    const parsed = parseStatementText(text, { referenceYear: today.getFullYear() });
    if (!parsed.ok) throw new Error(parsed.error?.message || 'No se pudo preparar el ejemplo.');
    await persistParsed({ parsed, isDemo: true, pdfHash: null });
    hideBusy();
    await loadData();
    if (location.hash === '#situacion') render(); else location.hash = '#situacion';
    showToast('Datos de ejemplo cargados. No son tus finanzas reales.');
  } catch (e) {
    hideBusy();
    console.error('Demo error', e);
    await alertModal({ title: 'No se pudo cargar el ejemplo', message: esc(e?.message || 'Inténtalo de nuevo.') });
  }
}
async function exitDemo() {
  const ok = await confirmModal({ title: 'Salir de los datos de ejemplo', body: '<p>Se borrarán los datos ficticios y volverás a la pantalla inicial.</p>', confirmLabel: 'Salir del ejemplo', danger: true });
  if (!ok) return;
  await clearAll();
  state.pending = null;
  state.appMode = 'empty';
  await loadData();
  go('#situacion');
  showToast('Datos de ejemplo eliminados.');
}
async function resetAll() {
  const ok = await confirmModal({ title: '¿Borrar todos mis datos?', body: '<p>Se borrarán tus tarjetas, estados, cuentas de débito, movimientos, MSI, cargos recurrentes y la memoria de este teléfono. <strong>No se puede deshacer.</strong></p><p class="muted">Si quieres conservar una copia, exporta un respaldo antes.</p>', confirmLabel: 'Sí, borrar todo', danger: true });
  if (!ok) return;
  await clearAll();
  state.pending = null;
  state.reviewEdit = false;
  state.appMode = 'empty';
  await loadData();
  go('#situacion');
  showToast('Tus datos fueron borrados.');
}
async function exportBackup() {
  if (!state.cards.length && !state.accounts.length) { showToast('No hay datos para exportar.'); return; }
  try {
    await addEvent('export', 'Exportaste un respaldo de tus datos', {});
    const backup = {
      app: 'mi-semana', backupVersion: 2, exportedAt: new Date().toISOString(),
      appMode: state.appMode === 'demo' ? 'demo' : 'real',
      cards: state.cards, statements: state.statements, accounts: state.accounts, transactions: state.transactions, events: state.events,
      savingsRate: state.savingsRate, cardPayments: state.cardPayments, paymentDismissals: state.paymentDismissals, contractDecisions: state.contractDecisions,
    };
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = `mi-semana-respaldo-${todayISO()}.json`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    showToast('Respaldo exportado. Guárdalo en un lugar seguro.');
  } catch (e) {
    console.error('Export error', e);
    await alertModal({ title: 'No se pudo exportar', message: 'Inténtalo de nuevo desde el navegador.' });
  }
}
function normalizeBackup(backup) {
  if (!backup || typeof backup !== 'object') return { ok: false, error: 'El archivo no es un respaldo válido.' };
  if (backup.app !== 'mi-semana' || ![1, 2].includes(backup.backupVersion)) return { ok: false, error: 'Este archivo no parece un respaldo de Mi Semana (versión 1 o 2).' };
  if (!Array.isArray(backup.cards) || !Array.isArray(backup.statements) || !Array.isArray(backup.events)) return { ok: false, error: 'El respaldo está incompleto o dañado.' };
  const cards = backup.cards.filter((c) => c && typeof c === 'object' && c.id && c.bank).map((c) => ({ ...c, bank: String(c.bank), last4: c.last4 ? String(c.last4).slice(0, 4) : null, bankName: c.bankName || bankName(c.bank) }));
  const validCardIds = new Set(cards.map((c) => c.id));
  const statements = backup.statements.filter((s) => s && typeof s === 'object' && s.id && validCardIds.has(s.cardId) && s.fields && typeof s.fields === 'object');
  const events = backup.events.filter((e) => e && typeof e === 'object' && e.id && e.summary);
  const accounts = (Array.isArray(backup.accounts) ? backup.accounts : [])
    .filter((a) => a && typeof a === 'object' && a.id && a.bank && a.kind !== 'credit')
    .map((a) => {
      const out = { ...a };
      // El saldo actual es opcional y lo declara la persona; si viene dañado, se ignora.
      if (!(typeof out.currentBalance === 'number' && Number.isFinite(out.currentBalance) && out.currentBalance >= 0 && /^\d{4}-\d{2}-\d{2}$/.test(String(out.currentBalanceAt || '')))) {
        delete out.currentBalance;
        delete out.currentBalanceAt;
      }
      return out;
    });
  const validAccountIds = new Set(accounts.map((a) => a.id));
  const transactions = (Array.isArray(backup.transactions) ? backup.transactions : []).filter((t) => t && typeof t === 'object' && t.id && validAccountIds.has(t.accountId) && t.date && Number.isFinite(t.amount));
  const validStatementIds = new Set(statements.map((s) => s.id));
  const cardPayments = (Array.isArray(backup.cardPayments) ? backup.cardPayments : [])
    .filter((p) => p && typeof p === 'object' && typeof p.statementId === 'string' && validStatementIds.has(p.statementId))
    .map((p) => {
      const out = { statementId: p.statementId, cardId: typeof p.cardId === 'string' ? p.cardId : null, label: typeof p.label === 'string' ? p.label : null, cutDate: typeof p.cutDate === 'string' ? p.cutDate : null, dueDate: typeof p.dueDate === 'string' ? p.dueDate : null, paidAt: /^\d{4}-\d{2}-\d{2}$/.test(String(p.paidAt || '')) ? p.paidAt : null, amount: Number.isFinite(p.amount) ? p.amount : null, source: p.source === 'debit' ? 'debit' : 'manual' };
      if (out.source === 'debit') {
        out.debitKey = typeof p.debitKey === 'string' ? p.debitKey : null;
        out.debitDate = /^\d{4}-\d{2}-\d{2}$/.test(String(p.debitDate || '')) ? p.debitDate : null;
        out.debitAmount = Number.isFinite(p.debitAmount) ? p.debitAmount : null;
        out.debitBank = typeof p.debitBank === 'string' ? p.debitBank : null;
        out.debitAccountLast4 = typeof p.debitAccountLast4 === 'string' ? p.debitAccountLast4 : null;
      }
      return out;
    });
  const paymentDismissals = (Array.isArray(backup.paymentDismissals) ? backup.paymentDismissals : []).filter((k) => typeof k === 'string').slice(0, 500);
  const rawContracts = backup.contractDecisions;
  const contractDecisions = (rawContracts && typeof rawContracts === 'object' && !Array.isArray(rawContracts))
    ? Object.fromEntries(Object.entries(rawContracts).filter(([k, v]) => typeof k === 'string' && v && ['confirmed', 'dismissed'].includes(v.status)).slice(0, 500).map(([k, v]) => [k, { status: v.status, decidedAt: typeof v.decidedAt === 'string' ? v.decidedAt : null }]))
    : {};
  const sr = Number(backup.savingsRate);
  const savingsRate = [0, 10, 20, 30].includes(sr) ? sr : null;
  const appMode = backup.appMode === 'demo' ? 'demo' : ((cards.length || accounts.length) ? 'real' : 'empty');
  return { ok: true, data: { appMode, cards, statements, accounts, transactions, events, cardPayments, paymentDismissals, contractDecisions, savingsRate, exportedAt: typeof backup.exportedAt === 'string' ? backup.exportedAt : null } };
}
async function onBackupSelected(file) {
  if (!file) return;
  if (file.size > 10 * 1024 * 1024) { await alertModal({ title: 'Respaldo demasiado grande', message: 'El archivo supera 10 MB; revisa que sea un respaldo de Mi Semana.' }); return; }
  let backup;
  try {
    backup = JSON.parse(await file.text());
  } catch {
    await alertModal({ title: 'Respaldo inválido', message: 'El archivo no es un JSON legible.' });
    return;
  }
  const norm = normalizeBackup(backup);
  if (!norm.ok) { await alertModal({ title: 'Respaldo inválido', message: esc(norm.error) }); return; }
  const d = norm.data;
  const currentReal = state.appMode === 'real' && (state.cards.length > 0 || state.accounts.length > 0);
  const canMerge = currentReal && d.appMode === 'real' && (d.statements.length > 0 || d.accounts.length > 0);
  const body = `<p>El respaldo tiene:</p><ul class="modal-list"><li>${plural(d.cards.length, 'tarjeta', 'tarjetas')}</li><li>${plural(d.statements.length, 'estado', 'estados')}</li><li>${plural(d.accounts.length, 'cuenta de débito', 'cuentas de débito')} y ${plural(d.transactions.length, 'movimiento', 'movimientos')}</li>${d.cardPayments.length ? `<li>${plural(d.cardPayments.length, 'tarjeta marcada como pagada', 'tarjetas marcadas como pagadas')}</li>` : ''}<li>${plural(d.events.length, 'evento', 'eventos')}</li></ul><p class="muted">${d.appMode === 'demo' ? 'Es un respaldo de datos de ejemplo.' : d.exportedAt ? `Exportado el ${esc(fmtDateTime(d.exportedAt))}.` : ''}${canMerge ? '' : ' La fusión solo está disponible cuando ambos lados tienen datos reales; si no, reemplaza lo actual.'}</p>`;
  const choice = await infoModal({
    title: 'Importar respaldo',
    body,
    actions: [
      ...(canMerge ? [{ label: 'Fusionar con lo actual', value: 'merge', style: 'primary' }] : [{ label: 'Reemplazar mis datos', value: 'replace', style: 'primary' }]),
      ...(canMerge ? [{ label: 'Reemplazar mis datos', value: 'replace', style: 'secondary' }] : []),
      { label: 'Cancelar', value: 'cancel', style: 'secondary' },
    ],
  });
  if (!choice || choice === 'cancel') return;
  try {
    if (choice === 'merge') {
      showBusy('Fusionando respaldo', 'Combinando lo que ya tienes con el respaldo…');
      const result = await mergeBackup(d);
      await addEvent('backup_merge', `Fusionaste un respaldo (${result.addedStatements} estados nuevos, ${result.addedCards} tarjetas nuevas, ${result.addedAccounts} cuentas y ${result.addedTransactions} movimientos nuevos)`, result);
      hideBusy();
      await loadData();
      go('#situacion');
      showToast('Respaldo fusionado sin duplicar lo que ya tenías.');
    } else {
      showBusy('Restaurando respaldo', 'Reemplazando tus datos actuales…');
      await replaceAll({ appMode: d.appMode, cards: d.cards, statements: d.statements, accounts: d.accounts, transactions: d.transactions, events: d.events, meta: { savingsRate: d.savingsRate != null ? d.savingsRate : state.savingsRate, cardPayments: d.appMode === 'demo' ? [] : d.cardPayments, paymentDismissals: d.appMode === 'demo' ? [] : d.paymentDismissals, contractDecisions: d.appMode === 'demo' ? {} : d.contractDecisions } });
      if (d.appMode !== 'empty') await addEvent('backup_restore', 'Restauraste un respaldo (reemplazando lo anterior)', { cards: d.cards.length, statements: d.statements.length, accounts: d.accounts.length, transactions: d.transactions.length });
      hideBusy();
      await loadData();
      go(d.appMode === 'empty' ? '#situacion' : '#situacion');
      showToast(d.appMode === 'demo' ? 'Respaldo de ejemplo restaurado.' : 'Respaldo restaurado.');
    }
  } catch (e) {
    hideBusy();
    console.error('Backup restore error', e);
    await alertModal({ title: 'No se pudo importar el respaldo', message: esc(e?.message || 'Inténtalo de nuevo.') });
  }
}

// ---------- Editar / eliminar estado ----------
async function editStatement(statementId) {
  const st = state.statements.find((s) => s.id === statementId);
  if (!st) return;
  const card = state.cards.find((c) => c.id === st.cardId);
  let errorBox = null;
  const result = await formModal({
    title: 'Corregir datos del estado',
    intro: 'Cambia solo lo que haga falta. Los campos que modifiques quedarán marcados como <strong>Corregido</strong>.',
    fieldsHtml: renderEditForm(st.fields || {}),
    confirmLabel: 'Guardar correcciones',
    validate: (form) => {
      const res = buildFieldsFromForm(form, st.fields || {});
      if (!res.ok) return res;
      const newLast4 = valueOf(res.fields.last4) || null;
      if (card && newLast4 !== (card.last4 || null)) {
        const clash = state.cards.find((c) => c.id !== card.id && c.bank === card.bank && (c.last4 || null) === newLast4);
        if (clash) return { ok: false, error: `Ya tienes otra tarjeta ${cardLabel(clash)}. No puedo fusionar tarjetas automáticamente; usa una terminación distinta.` };
      }
      return { ok: true, value: res };
    },
  });
  if (!result) return;
  try {
    const changed = result.corrections || [];
    const newFields = result.fields;
    const stt = statusFromFields(newFields);
    const updated = { ...st, fields: newFields, issues: stt.issues, status: stt.status, updatedAt: new Date().toISOString(), corrections: [...(st.corrections || []), ...changed.map((c) => ({ field: c.field, label: c.label }))] };
    await dbPut('statements', updated);
    const idx = state.statements.findIndex((s) => s.id === st.id);
    if (idx >= 0) state.statements[idx] = updated;
    const newLast4 = valueOf(newFields.last4) || null;
    if (card && newLast4 !== (card.last4 || null)) {
      card.last4 = newLast4; card.updatedAt = new Date().toISOString();
      await dbPut('cards', card);
    }
    if (changed.length) await addEvent('correction', `Corregiste ${plural(changed.length, 'dato', 'datos')} en un estado de ${bankName(st.bank, st.bankName)}${newLast4 ? ` ••••${newLast4}` : ''}`, { statementId: st.id, fields: changed.map((c) => c.label) });
    render({ keepScroll: true });
    showToast(changed.length ? 'Correcciones guardadas.' : 'Sin cambios que guardar.');
  } catch (e) {
    console.error('Edit error', e);
    await alertModal({ title: 'No se pudo guardar', message: 'Inténtalo de nuevo.' });
  }
}
async function deleteStatement(statementId) {
  const st = state.statements.find((s) => s.id === statementId);
  if (!st) return;
  const card = state.cards.find((c) => c.id === st.cardId);
  const remaining = state.statements.filter((s) => s.cardId === st.cardId && s.id !== st.id);
  const ok = await confirmModal({
    title: '¿Eliminar este estado?',
    body: `<p>Se borrará el estado de <strong>${esc(card ? cardLabel(card) : bankName(st.bank))}</strong> con corte ${fmtDate(getVal(st, 'cutDate'))}${remaining.length === 0 ? ' y su tarjeta' : ''}.</p><p class="muted">Los eventos de la memoria se conservan. Esta acción no se puede deshacer.</p>`,
    confirmLabel: 'Sí, eliminar', danger: true,
  });
  if (!ok) return;
  try {
    await dbDelete('statements', st.id);
    state.statements = state.statements.filter((s) => s.id !== st.id);
    if (card && remaining.length === 0) {
      await dbDelete('cards', card.id);
      state.cards = state.cards.filter((c) => c.id !== card.id);
    }
    if (state.cards.length === 0) {
      if (state.accounts.length === 0) {
        // Sin tarjetas ni cuentas no hay nada que mostrar: volvemos al inicio y
        // limpiamos la memoria para no dejar eventos huérfanos.
        await clearAll();
        state.cards = []; state.statements = []; state.accounts = []; state.transactions = []; state.cardPayments = []; state.paymentDismissals = []; state.contractDecisions = {}; state.events = []; state.appMode = 'empty';
        go('#situacion');
        showToast('Estado eliminado. No quedan más datos.');
      } else {
        await setMeta('contractDecisions', {});
        await addEvent('delete_statement', `Eliminaste un estado de ${bankName(st.bank, st.bankName)}${st.last4 ? ` ••••${st.last4}` : ''} con corte ${fmtDate(getVal(st, 'cutDate'))}`, { statementId: st.id, cardId: st.cardId });
        go('#situacion');
        showToast('Estado eliminado. Quedan tus cuentas de débito.');
      }
      return;
    }
    await addEvent('delete_statement', `Eliminaste un estado de ${bankName(st.bank, st.bankName)}${st.last4 ? ` ••••${st.last4}` : ''} con corte ${fmtDate(getVal(st, 'cutDate'))}`, { statementId: st.id, cardId: st.cardId });
    if (card && remaining.length > 0) go(`#deudas/${card.id}`);
    else go('#deudas');
    showToast('Estado eliminado.');
  } catch (e) {
    console.error('Delete error', e);
    await alertModal({ title: 'No se pudo eliminar', message: 'Inténtalo de nuevo.' });
  }
}

// “Ya pagué”: la persona declara que pagó el periodo actual de una tarjeta.
// No se verifica con el banco; la tarjeta deja de contar en el plan y el
// presupuesto, y el saldo al corte sigue siendo el del estado hasta el próximo.
function planPaymentInfo(statementId) {
  const entries = latestEntries();
  const entry = entries.find((e) => e.statement.id === statementId);
  if (!entry) return null;
  const plan = currentPlan(entries);
  const card = plan.cards.find((x) => x.statementId === statementId);
  if (!card) return null;
  const goalKey = state.planGoal === 'noInterest' ? 'noInterest' : 'current';
  const amount = card.targets?.[goalKey]?.amount ?? card.targets?.current?.amount ?? null;
  return { entry, card, amount };
}
async function markCardPaid(statementId) {
  const info = planPaymentInfo(statementId);
  if (!info) return;
  const { entry, card, amount } = info;
  const goalName = state.planGoal === 'noInterest' ? 'Sin intereses' : 'Al corriente';
  const ok = await confirmModal({
    title: '¿Ya pagaste esta tarjeta?',
    body: `<p>Marca como pagado el periodo de <strong>${esc(cardLabel(entry.card))}</strong> con corte ${fmtDate(entry.sum.cutDate)}${amount != null ? ` (${goalName}: <strong>${fmtMoney(amount)}</strong>)` : ''}.</p><p class="muted">Dejará de contar en tu plan semanal y en tu presupuesto. Hazlo solo si ya pagaste este periodo completo; si fue un pago parcial, todavía no la marques. El saldo al corte seguirá siendo el del estado hasta el próximo corte.</p>`,
    confirmLabel: 'Sí, ya pagué',
  });
  if (!ok) return;
  state.cardPayments = state.cardPayments.filter((p) => p.statementId !== statementId);
  state.cardPayments.push({ statementId, cardId: card.cardId, label: card.label, amount, cutDate: card.cutDate, dueDate: card.dueDate, paidAt: todayISO(), source: 'manual' });
  await setMeta('cardPayments', state.cardPayments);
  await addEvent('payment_mark', `Marcaste como pagada ${cardLabel(entry.card)} (corte ${fmtDate(card.cutDate)})${amount != null ? ` · ${fmtMoney(amount)}` : ''}. Ya no cuenta en tu plan semanal.`, { statementId, cardId: card.cardId, amount });
  render({ keepScroll: true });
  showToast('Pago marcado. Dejó de contar en tu plan semanal.');
}
async function unmarkCardPaid(statementId) {
  const payment = state.cardPayments.find((p) => p.statementId === statementId);
  if (!payment) return;
  const entry = latestEntries().find((e) => e.statement.id === statementId);
  state.cardPayments = state.cardPayments.filter((p) => p.statementId !== statementId);
  await setMeta('cardPayments', state.cardPayments);
  await addEvent('payment_undo', `Deshiciste “ya pagué” de ${entry ? cardLabel(entry.card) : (payment.label || 'una tarjeta')} (corte ${fmtDate(payment.cutDate)}). Vuelve a contar en tu plan semanal.`, { statementId, cardId: payment.cardId });
  render({ keepScroll: true });
  showToast('Pago deshecho. La tarjeta vuelve a contar en tu plan.');
}

// Pagos detectados en débito: la app propone y la persona decide. Aplicar un pago
// es como “ya pagué” pero con la fuente (movimiento de débito) y su fecha.
async function applyDetectedPayment(key, statementId) {
  const goalKey = state.planGoal === 'noInterest' ? 'noInterest' : 'current';
  const suggestions = suggestCardPayments(currentPlan(), reconciliationOptions());
  const s = suggestions.find((x) => x.key === key);
  const cand = s?.candidates.find((c) => c.statementId === statementId);
  if (!s || !cand) { render({ keepScroll: true }); return; }
  state.cardPayments = state.cardPayments.filter((p) => p.statementId !== cand.statementId);
  state.cardPayments.push({
    statementId: cand.statementId, cardId: cand.cardId, label: cand.label, amount: cand.targetAmount,
    cutDate: cand.cutDate, dueDate: cand.dueDate, paidAt: todayISO(),
    source: 'debit', debitKey: s.key, debitDate: s.date, debitAmount: s.amount, debitBank: s.bank, debitAccountLast4: s.accountLast4,
    appliedAt: new Date().toISOString(),
  });
  await setMeta('cardPayments', state.cardPayments);
  await addEvent('payment_mark', `Aplicaste un pago de ${fmtMoney(s.amount)} detectado en tu débito (${fmtDate(s.date)}) a ${cand.label} (corte ${fmtDate(cand.cutDate)}). Ya no cuenta en tu plan semanal.`, { statementId: cand.statementId, cardId: cand.cardId, amount: s.amount, source: 'debit', debitKey: s.key });
  render({ keepScroll: true });
  showToast(`Pago aplicado a ${cand.label}. Ya no cuenta en tu plan.`);
}
async function dismissDetectedPayment(key) {
  if (!key || state.paymentDismissals.includes(key)) return;
  const goalKey = state.planGoal === 'noInterest' ? 'noInterest' : 'current';
  const s = suggestCardPayments(currentPlan(), reconciliationOptions()).find((x) => x.key === key);
  state.paymentDismissals = [...state.paymentDismissals, key].slice(-500);
  await setMeta('paymentDismissals', state.paymentDismissals);
  await addEvent('payment_dismiss', `Descartaste un pago detectado en tu débito${s ? ` (${fmtMoney(s.amount)} · ${fmtDate(s.date)})` : ''}. No se volverá a proponer.`, { debitKey: key });
  render({ keepScroll: true });
  showToast('Pago descartado. No se volverá a proponer.');
}

// Confirmar / descartar un compromiso o suscripción detectado. Es una declaración
// de la persona: la app no verifica el contrato con el banco. Descartar un
// compromiso con débito lo saca de fijos; su cargo sigue en los gastos variables.
async function setContractDecision(key, status, label) {
  if (!key || !['confirmed', 'dismissed', 'candidate'].includes(status)) return;
  const next = { ...(state.contractDecisions || {}) };
  if (status === 'candidate') delete next[key];
  else next[key] = { status, decidedAt: new Date().toISOString() };
  state.contractDecisions = next;
  await setMeta('contractDecisions', state.contractDecisions);
  const name = label || 'un compromiso';
  const summary = status === 'confirmed'
    ? `Confirmaste “${name}” como contrato o suscripción.`
    : status === 'dismissed'
      ? `Descartaste “${name}” (no es mío).${key.startsWith('debit|') ? ' Deja de apartarse como fijo; su cargo sigue en tus gastos variables.' : ''}`
      : `Quitaste la decisión de “${name}”.`;
  await addEvent('contract_decision', summary, { key, status });
  render({ keepScroll: true });
  showToast(status === 'confirmed' ? 'Contrato confirmado.' : status === 'dismissed' ? 'Descartado. Ya no se muestra como compromiso.' : 'Decisión quitada.');
}

// Saldo actual declarado por la persona (opcional). No es una conexión bancaria:
// solo se guarda el número que ella ve hoy en su banco, con su fecha, para que
// la app no presente el saldo al corte como si fuera el de hoy.
async function editCurrentBalance(accountId) {
  const account = state.accounts.find((a) => a.id === accountId);
  if (!account) return;
  const existing = Number.isFinite(account.currentBalance) && !!account.currentBalanceAt;
  const res = await balanceModal({ account, existing });
  if (!res) return;
  try {
    if (res.action === 'clear') {
      delete account.currentBalance;
      delete account.currentBalanceAt;
      await addEvent('balance_clear', `Quitaste el saldo actual de ${accountLabel(account)}; se vuelve a mostrar el saldo al corte ${fmtDate(account.cutDate)}`, { accountId: account.id });
    } else {
      account.currentBalance = res.amount;
      account.currentBalanceAt = todayISO();
      await addEvent('balance_update', `Actualizaste el saldo actual de ${accountLabel(account)} a ${fmtMoney(res.amount)} (según ti, ${fmtDate(account.currentBalanceAt)})`, { accountId: account.id, amount: res.amount });
    }
    account.updatedAt = new Date().toISOString();
    await dbPut('accounts', account);
    render({ keepScroll: true });
    showToast(res.action === 'clear' ? 'Saldo actual quitado. Se muestra el saldo al corte.' : 'Saldo actual guardado. Es el que tú viste hoy.');
  } catch (e) {
    console.error('Balance update error', e);
    await alertModal({ title: 'No se pudo guardar el saldo', message: 'Inténtalo de nuevo.' });
  }
}

// ---------- Acciones globales ----------
async function handleAction(action, el) {
  switch (action) {
    case 'import-pdf': document.getElementById('pdfInput')?.click(); break;
    case 'load-demo': await loadDemo(); break;
    case 'exit-demo': await exitDemo(); break;
    case 'reset-all': await resetAll(); break;
    case 'export-backup': await exportBackup(); break;
    case 'import-backup': document.getElementById('backupInput')?.click(); break;
    case 'cancel-review': cancelReview(); break;
    case 'toggle-review-edit': setReviewEdit(!state.reviewEdit); break;
    case 'save-review': await saveReview(); break;
    case 'set-plan-goal':
      state.planGoal = el.getAttribute('data-goal') === 'noInterest' ? 'noInterest' : 'current';
      render({ keepScroll: true });
      break;
    case 'set-savings-rate': {
      const n = Number(el.getAttribute('data-rate'));
      state.savingsRate = [0, 10, 20, 30].includes(n) ? n : 0;
      await setMeta('savingsRate', state.savingsRate);
      render({ keepScroll: true });
      break;
    }
    case 'edit-statement': await editStatement(el.getAttribute('data-statement-id')); break;
    case 'delete-statement': await deleteStatement(el.getAttribute('data-statement-id')); break;
    case 'edit-current-balance': await editCurrentBalance(el.getAttribute('data-account-id')); break;
    case 'mark-card-paid': await markCardPaid(el.getAttribute('data-statement-id')); break;
    case 'unmark-card-paid': await unmarkCardPaid(el.getAttribute('data-statement-id')); break;
    case 'apply-detected-payment': await applyDetectedPayment(el.getAttribute('data-key'), el.getAttribute('data-statement-id')); break;
    case 'dismiss-detected-payment': await dismissDetectedPayment(el.getAttribute('data-key')); break;
    case 'set-contract-decision': await setContractDecision(el.getAttribute('data-key'), el.getAttribute('data-status'), el.getAttribute('data-label')); break;
    default: break;
  }
}
function bindGlobalEvents() {
  document.addEventListener('click', async (e) => {
    if (e.target.closest('#modal')) return;
    const nav = e.target.closest('[data-nav]');
    if (nav) {
      e.preventDefault();
      const hash = nav.getAttribute('data-nav');
      go(hash);
      return;
    }
    const actionEl = e.target.closest('[data-action]');
    if (actionEl) {
      e.preventDefault();
      if (actionEl.disabled) return;
      try { await handleAction(actionEl.getAttribute('data-action'), actionEl); }
      catch (err) { console.error('Action error', err); await alertModal({ title: 'Algo salió mal', message: esc(err?.message || 'Inténtalo de nuevo.') }); }
    }
  });
  const pdfInput = document.getElementById('pdfInput');
  if (pdfInput) pdfInput.addEventListener('change', async () => {
    const file = pdfInput.files && pdfInput.files[0];
    pdfInput.value = '';
    if (file) { try { await onPdfSelected(file); } catch (err) { hideBusy(); console.error('Import error', err); await alertModal({ title: 'No se pudo importar', message: esc(err?.message || 'Inténtalo de nuevo.') }); } }
  });
  const backupInput = document.getElementById('backupInput');
  if (backupInput) backupInput.addEventListener('change', async () => {
    const file = backupInput.files && backupInput.files[0];
    backupInput.value = '';
    if (file) { try { await onBackupSelected(file); } catch (err) { hideBusy(); console.error('Backup input error', err); await alertModal({ title: 'No se pudo importar el respaldo', message: esc(err?.message || 'Inténtalo de nuevo.') }); } }
  });
  window.addEventListener('hashchange', () => {
    const r = parseHash();
    if (r.tab === 'revisar' && !state.pending) { state.route = { tab: 'situacion' }; location.replace('#situacion'); return; }
    state.route = r;
    render();
  });
  window.addEventListener('online', () => {});
}

// ---------- Arranque ----------
async function registerSW() {
  if (!('serviceWorker' in navigator)) return;
  if (!/^https?:$/.test(location.protocol)) return;
  try {
    // Si ya había un service worker controlando la página, al activarse uno
    // nuevo recargamos una sola vez para mostrar la versión recién publicada.
    const hadController = !!navigator.serviceWorker.controller;
    let reloading = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController || reloading) return;
      reloading = true;
      location.reload();
    });
    const reg = await navigator.serviceWorker.register('./sw.js', { scope: './', updateViaCache: 'none' });
    // Buscar actualización al arrancar y cada vez que la app vuelve a primer plano.
    reg.update().catch(() => {});
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') reg.update().catch(() => {});
    });
  } catch (e) {
    console.warn('Service worker no registrado:', e?.message || e);
  }
}
async function init() {
  bindGlobalEvents();
  try {
    await loadData();
  } catch (e) {
    console.error('Init error', e);
    const root = document.getElementById('app');
    if (root) root.innerHTML = `<div class="fatal"><h1>No pude abrir tus datos</h1><p>${esc(e?.message || 'Revisa que el navegador permita almacenamiento local.')}</p><button class="btn btn-primary" onclick="location.reload()">Reintentar</button></div>`;
    return;
  }
  state.route = parseHash();
  if (state.route.tab === 'revisar' && !state.pending) state.route = { tab: 'situacion' };
  render();
  registerSW();
}

init();
