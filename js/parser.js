// Mi Semana — lector local de estados de cuenta de crédito.
// Fase 1A: BBVA y Nu (México). Sin dependencias, sin red, sin IA.
// El texto sale del PDF en el teléfono; aquí solo se interpretan campos,
// MSI y cargos recurrentes candidatos. Todo dato lleva su línea de origen.

export const PARSER_VERSION = '1a-0.1';
export const SUPPORTED_BANKS = { bbva: 'BBVA', nu: 'Nu' };

const MONTHS = {
  enero: 1, ene: 1,
  febrero: 2, feb: 2,
  marzo: 3, mar: 3,
  abril: 4, abr: 4,
  mayo: 5, may: 5,
  junio: 6, jun: 6,
  julio: 7, jul: 7,
  agosto: 8, ago: 8,
  septiembre: 9, sep: 9, sept: 9, setiembre: 9,
  octubre: 10, oct: 10,
  noviembre: 11, nov: 11,
  diciembre: 12, dic: 12,
};
const MONTH_NAMES = ['', 'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const MONTH_ALTERNATION = 'enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre|sept|ene|feb|mar|abr|may|jun|jul|ago|sep|oct|nov|dic';

const FIELD_LABELS = {
  last4: 'Tarjeta',
  periodStart: 'Inicio del periodo',
  periodEnd: 'Fin del periodo',
  cutDate: 'Fecha de corte',
  dueDate: 'Fecha límite de pago',
  statementBalance: 'Saldo al corte',
  noInterestPayment: 'Pago para no generar intereses',
  minimumPayment: 'Pago mínimo',
  interest: 'Intereses',
  fees: 'Comisiones',
  payments: 'Pagos y abonos',
  creditLimit: 'Límite de crédito',
  rate: 'Tasa de interés anual',
  previousBalance: 'Saldo anterior',
};
export const FIELD_LABEL_LIST = FIELD_LABELS;

const FIELD_PATTERNS = {
  cutDate: [/\bfecha\s+de\s+corte\b/i, /\bfecha\s+de\s+cierre\b/i, /\bcorte\b/i],
  dueDate: [/\bfecha\s+l[ií]mite\s+de\s+pago\b/i, /\bfecha\s+de\s+pago\b/i, /\bl[ií]mite\s+de\s+pago\b/i, /\bpaga\s+antes\s+del?\b/i],
  statementBalance: [/\bsaldo\s+al\s+corte\b/i, /\bsaldo\s+del\s+estado(?:\s+de\s+cuenta)?\b/i, /\badeudo\s+al\s+corte\b/i],
  noInterestPayment: [/\bpago\s+para\s+no\s+generar\s+inter[eé]s(?:es)?\b/i, /\bsaldo\s+para\s+no\s+generar\s+inter[eé]s(?:es)?\b/i],
  minimumPayment: [/\bpago\s+m[ií]nimo(?:\s+requerido)?\b/i],
  interest: [/\btotal\s+de\s+inter[eé]s(?:es)?\b/i, /\bintereses\s+ordinarios\b/i, /\bintereses\b/i, /\binter[eé]s\b/i],
  fees: [/\btotal\s+de\s+comisiones\b/i, /\bcomisi[oó]n\s+por\s+manejo\s+de\s+cuenta\b/i, /\bcomisiones\b/i, /\bcomisi[oó]n\b/i, /\banualidad\b/i],
  payments: [/\bpagos\s+y\s+abonos\b/i, /\bpagos\s+recibidos\b/i, /\bpagos\s+y\s+cr[eé]ditos\b/i, /\babonos\b/i],
  creditLimit: [/\bl[ií]mite\s+de\s+cr[eé]dito\b/i],
  rate: [/\btasa\s+de\s+inter[eé]s\s+anual\b/i, /\btasa\s+anual\b/i, /\btasa\s+de\s+inter[eé]s\b/i],
  previousBalance: [/\bsaldo\s+anterior\b/i],
};

const SERVICE_PATTERNS = [
  { kind: 'smartfit', re: /smart\s*fit|smartfit/i, name: () => 'Smart Fit' },
  { kind: 'seguro', re: /\bseguros?\b|\bgnp\b|\bhdi\b|qu[aá]litas|\baxa\b|\bmapfre\b|\bzurich\b/i, name: (line) => (/moto/i.test(line) ? 'Seguro de moto' : 'Seguro') },
  { kind: 'streaming', re: /netflix|spotify|disney\+|hbo|prime\s+video|apple\.com\/bill|icloud|google\s+one/i, name: (line) => {
    const known = [/netflix/i, /spotify/i, /disney/i, /hbo/i, /prime/i, /apple/i, /icloud/i, /google/i];
    const names = ['Streaming', 'Streaming', 'Streaming', 'Streaming', 'Streaming', 'Apple', 'iCloud', 'Google One'];
    const i = known.findIndex((r) => r.test(line));
    return i >= 0 ? names[i] : 'Suscripción';
  } },
  { kind: 'suscripcion', re: /suscripci[oó]n|subscription|membres[ií]a/i, name: () => 'Suscripción' },
  { kind: 'servicio', re: /telmex|izzi|totalplay|megacable|internet\s+hogar|telefon[ií]a/i, name: () => 'Servicio' },
];

export function normalizeText(text) {
  return String(text ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/[\u00a0\u202f\u2007]/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .trim();
}

export function linesFromText(text) {
  return normalizeText(text).split('\n').map((l) => l.trim()).filter(Boolean);
}

export function redactLine(line) {
  return String(line ?? '')
    .replace(/\b\d{10,}\b/g, (m) => '••••' + m.slice(-4))
    .replace(/\b\d{4}[\s-]?\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/g, (m) => '••••' + m.replace(/\D/g, '').slice(-4));
}

export function stripAccents(s) {
  return String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

export function parseAmount(raw) {
  if (raw == null) return null;
  let s = String(raw).replace(/MXN/gi, '').replace(/\$/g, '').replace(/\s/g, '');
  if (!s) return null;
  let neg = false;
  if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
  if (s.startsWith('-')) { neg = true; s = s.slice(1); }
  if (s.startsWith('+')) s = s.slice(1);
  if (!/\d/.test(s)) return null;
  const lastComma = s.lastIndexOf(',');
  const lastDot = s.lastIndexOf('.');
  if (lastComma > -1 && lastDot > -1) {
    if (lastComma > lastDot) s = s.replace(/\./g, '').replace(/,/g, '.');
    else s = s.replace(/,/g, '');
  } else if (lastComma > -1) {
    const parts = s.split(',');
    if (parts.length === 2 && parts[1].length <= 2) s = parts.join('.');
    else s = s.replace(/,/g, '');
  } else if (lastDot > -1) {
    const parts = s.split('.');
    if (parts.length > 2) s = parts.join('');
    else if (parts[1].length === 3 && parts[0].length >= 1) s = parts.join('');
  }
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const n = Number(s);
  if (!Number.isFinite(n)) return null;
  return neg ? -n : n;
}

export function parsePercent(raw) {
  if (raw == null) return null;
  const s = String(raw);
  const m = s.match(/(\d+(?:[.,]\d+)?)\s*%/);
  if (m) return parseAmount(m[1]);
  return null;
}

function makeISO(y, m, d) {
  const yy = y < 100 ? 2000 + y : y;
  if (!yy || !m || !d) return null;
  const dt = new Date(Date.UTC(yy, m - 1, d));
  if (dt.getUTCFullYear() !== yy || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return `${String(yy).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function dateFromMatch(m, referenceYear) {
  // m: [full, ...]; detect shape
  let y, mo, d;
  if (m.length === 4 && /^\d{4}$/.test(m[1])) {
    y = Number(m[1]); mo = Number(m[2]); d = Number(m[3]);
    return makeISO(y, mo, d);
  }
  if (m.length === 4 && MONTHS[stripAccents(m[2].toLowerCase())]) {
    d = Number(m[1]);
    mo = MONTHS[stripAccents(m[2].toLowerCase())];
    y = m[3] ? Number(m[3]) : Number(referenceYear);
    return makeISO(y, mo, d);
  }
  if (m.length === 4 && MONTHS[stripAccents(m[3].toLowerCase())]) {
    // month day, year
    mo = MONTHS[stripAccents(m[3].toLowerCase())];
    d = Number(m[2]);
    y = m[4] !== undefined ? Number(m[4]) : Number(referenceYear);
    return makeISO(y, mo, d);
  }
  if (m.length >= 4) {
    let a = Number(m[1]); let b = Number(m[2]); y = Number(m[3]);
    if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
    let iso = makeISO(y, b, a); // dd/mm
    if (iso) return iso;
    if (a <= 12) {
      iso = makeISO(y, a, b); // mm/dd fallback
      if (iso) return iso;
    }
  }
  return null;
}

const DATE_PATTERNS = [
  /\b(\d{1,2})\s*(?:de\s+)?(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre|ene|feb|mar|abr|may|jun|jul|ago|sept|sep|oct|nov|dic)\.?\s*(?:de\s+)?(\d{2,4})\b/i,
  /\b(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})\b/,
  /\b(\d{4})-(\d{1,2})-(\d{1,2})\b/,
];

export function findAllDates(raw, { referenceYear } = {}) {
  const s = normalizeText(raw);
  const out = [];
  const patterns = [
    { re: /\b(\d{1,2})\s*(?:de\s+)?(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre|ene|feb|mar|abr|may|jun|jul|ago|sept|sep|oct|nov|dic)\.?\s*(?:de\s+)?(\d{2,4})\b/gi, type: 'long' },
    { re: /\b(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})\b/g, type: 'num' },
    { re: /\b(\d{4})-(\d{1,2})-(\d{1,2})\b/g, type: 'iso' },
  ];
  const matches = [];
  for (const { re, type } of patterns) {
    let m;
    while ((m = re.exec(s)) !== null) {
      matches.push({ index: m.index, end: m.index + m[0].length, text: m[0], type });
    }
  }
  matches.sort((a, b) => a.index - b.index || b.end - a.end);
  let lastEnd = -1;
  for (const mm of matches) {
    if (mm.index < lastEnd) continue;
    let iso = null;
    if (mm.type === 'long') {
      const m = /^(\d{1,2})\s*(?:de\s+)?(\S+?)\.?\s*(?:de\s+)?(\d{2,4})$/.exec(mm.text);
      if (m) iso = makeISO(Number(m[3]), MONTHS[stripAccents(m[2].toLowerCase())], Number(m[1]));
    } else if (mm.type === 'num') {
      const m = /^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})$/.exec(mm.text);
      if (m) {
        iso = makeISO(Number(m[3]), Number(m[2]), Number(m[1]));
        if (!iso && Number(m[1]) <= 12) iso = makeISO(Number(m[3]), Number(m[1]), Number(m[2]));
      }
    } else {
      const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(mm.text);
      if (m) iso = makeISO(Number(m[1]), Number(m[2]), Number(m[3]));
    }
    if (iso) { out.push(iso); lastEnd = mm.end; }
  }
  return out;
}

export function parseDate(raw, opts = {}) {
  const ds = findAllDates(raw, opts);
  return ds.length ? ds[0] : null;
}

export function formatSpanishDate(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
  if (!m) return '';
  return `${Number(m[3])} de ${MONTH_NAMES[Number(m[2])]} de ${m[1]}`;
}

export function detectBank(text) {
  const t = normalizeText(text);
  const head = t.slice(0, 1800);
  const find = (s) => {
    if (/BBVA/i.test(s)) return { code: 'bbva', name: 'BBVA' };
    if (/BANAMEX|CITIBANAMEX/i.test(s)) return { code: 'banamex', name: 'Banamex' };
    if (/REVOLUT/i.test(s)) return { code: 'revolut', name: 'Revolut' };
    if (/NUBANK|\bNu\b|Nu\s+M[eé]xico|Tarjeta\s+Nu/i.test(s)) return { code: 'nu', name: 'Nu' };
    return null;
  };
  return find(head) || find(t);
}

export function extractLast4(text) {
  const t = normalizeText(text);
  const patterns = [
    /(?:terminaci[oó]n|terminacion|tarjeta(?:\s+nu)?(?:\s+de\s+cr[eé]dito)?|cuenta|n[úu]mero|no\.?)\s*[:\-]?\s*(?:[*xX•·]{2,}\s*)?(\d{4})(?!\d)/i,
    /(?:[*xX•·]{2,}\s*)(\d{4})(?!\d)/,
  ];
  for (const re of patterns) {
    const m = re.exec(t);
    if (m) {
      const line = linesFromText(t).find((l) => re.test(l)) || m[0];
      return { value: m[1], line };
    }
  }
  return null;
}

function extractAmountFromRest(rest) {
  if (!rest) return null;
  const tokens = [...String(rest).matchAll(/(?:MXN\s*)?\$?\s*\(?-?\d[\d.,]*\)?/gi)].map((m) => m[0]);
  if (!tokens.length) return null;
  // Prefer amounts with $, MXN, decimals or thousands; then plain integers.
  const ranked = tokens.map((tok, i) => {
    const hasCurrency = /\$|MXN/i.test(tok);
    const hasDecimals = /\d[.,]\d{1,2}\b/.test(tok);
    const hasThousands = /\d[.,]\d{3}/.test(tok);
    const value = parseAmount(tok);
    return { tok, i, value, score: (hasCurrency ? 4 : 0) + (hasDecimals ? 3 : 0) + (hasThousands ? 2 : 0) };
  }).filter((x) => x.value != null);
  if (!ranked.length) return null;
  const best = ranked.filter((x) => x.score > 0).sort((a, b) => b.score - a.score || a.i - b.i)[0] || ranked[0];
  return best.value;
}

function extractPercentFromRest(rest) {
  const m = String(rest || '').match(/(\d+(?:[.,]\d+)?)\s*%/);
  return m ? parseAmount(m[1]) : null;
}

function looksLikeAmountOnly(line) {
  const t = String(line || '').trim();
  return /^\$?\s*\(?-?\d[\d.,]*\)?\s*(?:MXN)?$/i.test(t) && parseAmount(t) != null;
}

function looksLikeDateOnly(line, opts) {
  const t = String(line || '').trim();
  return t.length <= 40 && parseDate(t, opts) != null;
}

function findLabeled(lines, patterns, kind, { referenceYear, skip } = {}) {
  for (const re of patterns) {
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (skip && skip(line)) continue;
      const m = re.exec(line);
      if (!m) continue;
      const rest = line.slice(m.index + m[0].length);
      let val = null;
      let sourceLine = line;
      if (kind === 'date') {
        val = parseDate(rest, { referenceYear });
        if (val == null && i + 1 < lines.length && looksLikeDateOnly(lines[i + 1], { referenceYear })) {
          val = parseDate(lines[i + 1], { referenceYear });
          if (val != null) sourceLine = `${line} ${lines[i + 1]}`;
        }
      } else if (kind === 'amount') {
        val = extractAmountFromRest(rest);
        if (val == null && i + 1 < lines.length && looksLikeAmountOnly(lines[i + 1])) {
          val = parseAmount(lines[i + 1]);
          if (val != null) sourceLine = `${line} ${lines[i + 1]}`;
        }
      } else if (kind === 'percent') {
        val = extractPercentFromRest(rest);
        if (val == null && i + 1 < lines.length && /%/.test(lines[i + 1])) {
          val = extractPercentFromRest(lines[i + 1]);
          if (val != null) sourceLine = `${line} ${lines[i + 1]}`;
        }
      }
      if (val != null) return { value: val, line: sourceLine, label: m[0].trim() };
    }
  }
  return null;
}

function field(value, method, label, line) {
  return { value, method, source: { label, line: redactLine(line) } };
}

function extractPeriod(lines, referenceYear) {
  const idx = lines.findIndex((l) => /\bperiodo\b/i.test(l) || /\bdel\b.+\bal\b/i.test(l));
  if (idx < 0) return {};
  const combined = `${lines[idx]}${lines[idx + 1] ? ' ' + lines[idx + 1] : ''}`;
  const ds = findAllDates(combined, { referenceYear });
  if (ds.length >= 2) {
    return {
      periodStart: field(ds[0], 'leido', 'Periodo', lines[idx]),
      periodEnd: field(ds[1], 'leido', 'Periodo', lines[idx]),
    };
  }
  return {};
}

function extractCurrencyAmounts(str) {
  const s = String(str || '');
  const out = [];
  const re = /(?:MXN\s*)?\$?\s*\(?-?\d{1,3}(?:[.,]\d{3})*(?:[.,]\d{1,2})?\)?/g;
  let m;
  while ((m = re.exec(s)) !== null) {
    const tok = m[0];
    if (!tok || !/\d/.test(tok)) continue;
    // Require $, MXN, decimal or thousands; plain integers like "12" or "2026" are ignored.
    const strong = /\$|MXN/i.test(tok) || /\d[.,]\d{1,2}\b/.test(tok) || /\d[.,]\d{3}/.test(tok);
    if (!strong) continue;
    const v = parseAmount(tok);
    if (v != null) out.push(v);
  }
  return out;
}

function extractMsi(lines) {
  const headingIdx = lines.findIndex((l) => /meses\s+sin\s+intereses|cargos\s+a\s+meses|compras?\s+a\s+meses|pago\s+diferido|cargos\s+diferidos/i.test(l));
  const plans = [];
  const usedIdx = new Set();
  let sectionFound = false;
  let sectionEnd = -1;
  let start = headingIdx;
  if (start !== -1) {
    sectionFound = true;
    for (let i = start + 1; i < lines.length && i <= start + 45; i++) {
      const line = lines[i];
      if (/^(movimientos|detalle\s+de\s+movimientos|total\s+de\s+movimientos|resumen|pagos\s+y\s+abonos|informaci[oó]n|notas|glosario|estado\s+de\s+cuenta|comisiones|intereses)\b/i.test(line)) { sectionEnd = i; break; }
      if (/^(descripci[oó]n|comercio|concepto|avance|mes\s+actual|cuota|meses|monto|plan)\b/i.test(line)) continue;
      const m = /(?<![\d\/])(\d{1,2})\s*(?:de|\/)\s*(\d{1,2})(?![\d\/])/.exec(line);
      if (!m) continue;
      const current = Number(m[1]);
      const total = Number(m[2]);
      if (!(current >= 1 && total >= current && total <= 60)) continue;
      const amounts = extractCurrencyAmounts(line);
      let installmentAmount = null;
      if (amounts.length) {
        const after = line.slice(m.index + m[0].length);
        const afterAmounts = extractCurrencyAmounts(after);
        installmentAmount = afterAmounts.length ? afterAmounts[0] : amounts[amounts.length - 1];
      }
      const merchantRaw = line.slice(0, m.index).trim();
      let merchant = merchantRaw
        .replace(/^[•*\-–—\s]+|[•*\-–—\s]+$/g, '')
        .replace(/\s{2,}/g, ' ')
        .replace(/\s+\d{5,}\s*$/, '')
        .trim();
      merchant = merchant.replace(/\s{2,}.*$/, (m) => (m.trim() ? m : '')).trim();
      if (!merchant || merchant.length < 2) merchant = 'Compra a MSI';
      plans.push({
        id: `msi-${plans.length + 1}-${current}-${total}`,
        merchant,
        current,
        total,
        installmentAmount,
        method: 'leido',
        source: { label: 'Cargos a meses sin intereses', line: redactLine(line) },
      });
      usedIdx.add(i);
    }
  }
  if (sectionEnd === -1) sectionEnd = Math.min(lines.length, start + 45);
  return { plans, sectionFound, usedIdx };
}

function extractRecurring(lines, skipIdx) {
  const out = [];
  const seen = new Set();
  for (let i = 0; i < lines.length; i++) {
    if (skipIdx.has(i)) continue;
    const line = lines[i];
    if (/^(total|subtotal|resumen|periodo|fecha|pago\s+para|pago\s+m[ií]nimo|saldo|l[ií]mite|tasa|intereses|comisiones|pagos\s+y|descripci[oó]n|concepto)\b/i.test(line)) continue;
    if (/meses\s+sin\s+intereses/i.test(line)) continue;
    for (const p of SERVICE_PATTERNS) {
      if (!p.re.test(line)) continue;
      const amounts = extractCurrencyAmounts(line);
      if (!amounts.length) continue;
      const amount = amounts[0];
      const merchant = p.name(line);
      const key = `${p.kind}|${amount}|${i}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const date = findAllDates(line)[0] || null;
      out.push({
        merchant,
        keyword: p.kind,
        amount,
        date,
        method: 'inferido',
        note: 'Detectado por el texto del estado. Se confirma como recurrente cuando aparece en más de un estado.',
        source: { label: 'Cargo candidato', line: redactLine(line) },
      });
      break;
    }
  }
  return out;
}

function fail(code, message, extra = {}) {
  return { ok: false, error: { code, message }, parserVersion: PARSER_VERSION, ...extra };
}

/** Campos que consideramos imprescindibles para una lectura completa. */
export function computeIssues(fields = {}) {
  const important = [
    ['last4', 'Tarjeta (terminación)'],
    ['cutDate', 'Fecha de corte'],
    ['dueDate', 'Fecha límite de pago'],
    ['statementBalance', 'Saldo al corte'],
    ['minimumPayment', 'Pago mínimo'],
    ['noInterestPayment', 'Pago para no generar intereses'],
  ];
  const valueOf = (key) => {
    const f = fields?.[key];
    if (f == null) return null;
    return typeof f === 'object' && 'value' in f ? f.value : f;
  };
  const issues = [];
  for (const [key, label] of important) {
    const v = valueOf(key);
    if (v == null || v === '') {
      issues.push({ field: key, label, message: `No encontré ${label.toLowerCase()} en el texto de este estado.` });
    }
  }
  return issues;
}

/**
 * Parsea el texto de un estado de cuenta de crédito.
 * @param {string} rawText
 * @param {{referenceYear?: number}} opts
 */
export function parseStatementText(rawText, opts = {}) {
  const text = normalizeText(rawText);
  const lines = linesFromText(text);
  const referenceYear = opts.referenceYear || new Date().getFullYear();
  if (!text || lines.length < 4) {
    return fail('insufficient_text', 'El PDF no contiene texto suficiente para leerlo. Puede ser una imagen escaneada o un PDF vacío.');
  }
  const bankInfo = detectBank(text);
  if (!bankInfo) {
    return fail('unsupported_bank', 'No reconocí el banco de este estado. En la Fase 1A leemos Nu y BBVA de crédito.', { bank: null });
  }
  if (!SUPPORTED_BANKS[bankInfo.code]) {
    return fail('unsupported_bank', `Detecté ${bankInfo.name}. En la Fase 1A leemos Nu y BBVA de crédito; ${bankInfo.name} llega en la Fase 1B.`, { bank: bankInfo });
  }

  const fields = {};
  const last4 = extractLast4(text);
  if (last4) fields.last4 = field(last4.value, 'leido', 'Tarjeta', last4.line);

  Object.assign(fields, extractPeriod(lines, referenceYear));

  const dateFields = [
    ['cutDate', 'date'],
    ['dueDate', 'date'],
  ];
  for (const [key, kind] of dateFields) {
    const r = findLabeled(lines, FIELD_PATTERNS[key], kind, { referenceYear });
    if (r) fields[key] = field(r.value, 'leido', r.label, r.line);
  }

  const amountFields = ['statementBalance', 'noInterestPayment', 'minimumPayment', 'interest', 'fees', 'payments', 'creditLimit', 'previousBalance'];
  for (const key of amountFields) {
    // "Pago para no generar intereses" también contiene la palabra "intereses":
    // al buscar el interés cobrado, no debe tomarse esa línea.
    const skip = key === 'interest' ? (line) => /no\s+generar\s+inter[eé]s/i.test(line) : undefined;
    const r = findLabeled(lines, FIELD_PATTERNS[key], 'amount', { skip });
    if (r) fields[key] = field(r.value, 'leido', r.label, r.line);
  }
  // "Total a pagar" fallback for statement balance.
  if (!fields.statementBalance) {
    const r = findLabeled(lines, [/\btotal\s+a\s+pagar\b/i], 'amount');
    if (r) fields.statementBalance = field(r.value, 'inferido', r.label, r.line);
  }
  const rateRes = findLabeled(lines, FIELD_PATTERNS.rate, 'percent');
  if (rateRes) fields.rate = field(rateRes.value, 'leido', rateRes.label, rateRes.line);

  // Infer the pair only when one of the two is present and the other is absent.
  if (!fields.statementBalance && fields.noInterestPayment) {
    fields.statementBalance = field(fields.noInterestPayment.value, 'inferido', 'Saldo al corte (inferido)', 'El estado no trae un saldo al corte separado; se usa el pago para no generar intereses.');
  }
  if (!fields.noInterestPayment && fields.statementBalance) {
    fields.noInterestPayment = field(fields.statementBalance.value, 'inferido', 'Pago para no generar intereses (inferido)', 'El estado no trae "pago para no generar intereses" separado; se usa el saldo al corte.');
  }

  const msiResult = extractMsi(lines);
  const recurring = extractRecurring(lines, msiResult.usedIdx);

  const issues = computeIssues(fields);
  const foundCore = ['last4', 'cutDate', 'dueDate', 'statementBalance', 'minimumPayment', 'noInterestPayment'].filter((k) => fields[k] && fields[k].value != null).length;
  if (foundCore < 2) {
    return fail('parse_failed', 'Leí el PDF, pero no pude reconocer los datos principales del estado. Puede ser un formato nuevo o un PDF sin texto seleccionable.', { bank: bankInfo });
  }

  return {
    ok: true,
    parserVersion: PARSER_VERSION,
    bank: bankInfo,
    fields,
    msi: msiResult.plans,
    msiSectionFound: msiResult.sectionFound,
    recurringCandidates: recurring,
    issues,
    status: issues.length === 0 ? 'completo' : 'parcial',
    meta: { lines: lines.length, chars: text.length },
  };
}

// ---------- Cálculos derivados de Fase 1A (puros, testeables) ----------

export function getField(statement, key) {
  const f = statement?.fields?.[key];
  if (f == null) return null;
  if (typeof f === 'object' && 'value' in f) return f.value;
  return f;
}

export function msiSummary(statement) {
  const plans = (statement?.msi || []).map((p) => {
    const cuota = p.installmentAmount != null ? p.installmentAmount : null;
    const futureCharges = p.current != null && p.total != null ? Math.max(0, p.total - p.current) : null;
    const futureDebt = cuota != null && futureCharges != null ? Math.round(cuota * futureCharges * 100) / 100 : null;
    const estimatedPlanTotal = cuota != null && p.total != null ? Math.round(cuota * p.total * 100) / 100 : null;
    const paidSoFar = cuota != null && p.total != null && p.current != null ? Math.round(cuota * (p.current - 1) * 100) / 100 : null;
    return {
      ...p,
      cuota,
      futureCharges,
      futureDebt,
      estimatedPlanTotal,
      paidSoFar,
      confidence: cuota != null && futureCharges != null ? 'estimado' : 'incompleto',
    };
  });
  const completePlans = plans.filter((p) => p.futureDebt != null);
  const futureDebt = completePlans.length ? Math.round(completePlans.reduce((s, p) => s + p.futureDebt, 0) * 100) / 100 : (plans.length ? null : 0);
  const incomplete = plans.some((p) => p.futureDebt == null);
  return { plans, futureDebt, incomplete };
}

export function summarizeStatement(statement, todayISO) {
  const stateBalance = getField(statement, 'statementBalance');
  const noInterest = getField(statement, 'noInterestPayment');
  const minimum = getField(statement, 'minimumPayment');
  const dueDate = getField(statement, 'dueDate');
  const cutDate = getField(statement, 'cutDate');
  const msi = msiSummary(statement);
  const baseForDebt = stateBalance != null ? stateBalance : noInterest;
  let estimatedDebt = null;
  if (baseForDebt != null) {
    if (msi.futureDebt != null) estimatedDebt = Math.round((baseForDebt + msi.futureDebt) * 100) / 100;
    else if (msi.plans.length === 0) estimatedDebt = baseForDebt;
  }
  let daysToDue = null;
  if (dueDate && todayISO) {
    const a = Date.parse(`${dueDate}T00:00:00Z`);
    const b = Date.parse(`${todayISO}T00:00:00Z`);
    if (Number.isFinite(a) && Number.isFinite(b)) daysToDue = Math.round((a - b) / 86400000);
  }
  let dueStatus = 'sin-fecha';
  if (daysToDue != null) dueStatus = daysToDue < 0 ? 'pasada' : daysToDue === 0 ? 'hoy' : 'proxima';
  // Próximo corte estimado a partir del día de corte del estado.
  let nextCutoffISO = null;
  if (cutDate && todayISO) {
    const cutDay = Number(cutDate.slice(8, 10));
    const [y, m] = todayISO.split('-').map(Number);
    if (cutDay >= 1 && cutDay <= 31) {
      for (let add = 0; add <= 2; add++) {
        const d = new Date(Date.UTC(y, m - 1 + add, 1));
        const yy = d.getUTCFullYear(); const mm = d.getUTCMonth() + 1;
        const dim = new Date(Date.UTC(yy, mm, 0)).getUTCDate();
        const day = Math.min(cutDay, dim);
        const iso = `${yy}-${String(mm).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
        if (iso >= todayISO) { nextCutoffISO = iso; break; }
      }
    }
  }
  return {
    stateBalance,
    noInterest,
    minimum,
    dueDate,
    cutDate,
    daysToDue,
    dueStatus,
    nextCutoffISO,
    msi,
    estimatedDebt,
    interest: getField(statement, 'interest'),
    fees: getField(statement, 'fees'),
    payments: getField(statement, 'payments'),
    creditLimit: getField(statement, 'creditLimit'),
    rate: getField(statement, 'rate'),
  };
}

/** Devuelve la lista de cargos recurrentes agrupados entre todos los estados. */
export function aggregateRecurring(statements) {
  const groups = new Map();
  for (const st of statements || []) {
    const periodKey = `${st.bank}|${st.last4}|${getField(st, 'periodStart') || getField(st, 'cutDate') || 's/f'}`;
    for (const c of st.recurringCandidates || []) {
      const key = `${c.keyword}|${c.merchant}|${c.amount}`;
      if (!groups.has(key)) {
        groups.set(key, {
          key, merchant: c.merchant, keyword: c.keyword, amount: c.amount,
          periods: new Set(), statements: [], sources: [], inferred: true,
        });
      }
      const g = groups.get(key);
      g.periods.add(periodKey);
      g.statements.push(st.id);
      g.sources.push(c.source);
    }
  }
  return [...groups.values()].map((g) => ({
    ...g,
    periodCount: g.periods.size,
    status: g.periods.size >= 2 ? 'recurrente' : 'candidato',
    method: g.periods.size >= 2 ? 'inferido' : 'inferido',
  })).sort((a, b) => b.periodCount - a.periodCount || b.amount - a.amount);
}

export function daysFromISO(dateISO) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateISO || ''));
  if (!m) return null;
  return Math.round(Date.parse(`${dateISO}T00:00:00Z`) / 86400000);
}
