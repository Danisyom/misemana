// Mi Semana — lector local de estados de cuenta de crédito.
// Fase 1A: BBVA y Nu (México). Sin dependencias, sin red, sin IA.
// El texto sale del PDF en el teléfono; aquí solo se interpretan campos,
// MSI y cargos recurrentes candidatos. Todo dato lleva su línea de origen.

export const PARSER_VERSION = '1a-0.2';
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
  january: 1, jan: 1, february: 2, march: 3, april: 4, june: 6, july: 7, august: 8, september: 9, october: 10, november: 11, december: 12,
};
const MONTH_NAMES = ['', 'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const MONTH_ALTERNATION = 'enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre|sept|ene|feb|mar|abr|may|jun|jul|ago|sep|oct|nov|dic|january|february|march|april|june|july|august|september|october|november|december|jan|apr|aug';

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
  creditAvailable: 'Crédito disponible',
  totalDebt: 'Saldo deudor total',
  msiBalance: 'Saldo a meses',
  minimumPlusDeferred: 'Pago mínimo + diferidos a meses',
  iva: 'IVA de intereses y comisiones',
  rate: 'Tasa de interés anual',
  previousBalance: 'Saldo anterior',
};
export const FIELD_LABEL_LIST = FIELD_LABELS;

const FIELD_PATTERNS = {
  cutDate: [/\bfecha\s+de\s+corte\b/i, /\bfecha\s+de\s+cierre\b/i, /\bcorte\b/i],
  dueDate: [/\bfecha\s+l[ií]mite\s+de\s+pago\b/i, /\bfecha\s+de\s+pago\b/i, /\bl[ií]mite\s+de\s+pago\b/i, /\bpaga\s+antes\s+del?\b/i],
  statementBalance: [/\bsaldo\s+al\s+corte\b/i, /\bsaldo\s+del\s+estado(?:\s+de\s+cuenta)?\b/i, /\badeudo\s+al\s+corte\b/i, /\bsaldo\s+cargos?\s+regulares?\b/i],
  noInterestPayment: [/\bpago\s+para\s+no\s+generar\s+inter[eé]s(?:es)?\b/i, /\bsaldo\s+para\s+no\s+generar\s+inter[eé]s(?:es)?\b/i],
  minimumPayment: [/\bpago\s+m[ií]nimo(?:\s+requerido)?\b/i],
  minimumPlusDeferred: [/\bpago\s+m[ií]nimo\s*\+\s*(?:compras?\s+y\s+cargos?\s+diferidos?\s+a\s+meses|compras?\s+y\s+cargos?\s+a\s+meses|meses\s+sin\s+intereses|diferidos?)\b/i],
  interest: [/\bmonto\s+de\s+inter[eé]s(?:es)?\b/i, /\btotal\s+de\s+inter[eé]s(?:es)?\b/i, /\bintereses\s+ordinarios\b/i, /\bintereses\b/i, /\binter[eé]s\b/i],
  fees: [/\bmonto\s+de\s+comisiones\b/i, /\btotal\s+de\s+comisiones\b/i, /\bcomisi[oó]n\s+por\s+manejo\s+de\s+cuenta\b/i, /\bcomisiones\b/i, /\bcomisi[oó]n\b/i, /\banualidad\b/i],
  payments: [/\bpagos\s+y\s+abonos\b/i, /\bpagos\s+recibidos\b/i, /\bpagos\s+y\s+cr[eé]ditos\b/i, /\babonos\b/i],
  creditLimit: [/\bl[ií]mite\s+de\s+cr[eé]dito\b/i],
  creditAvailable: [/\bcr[eé]dito\s+disponible\b/i, /\bdisponible\s+de\s+cr[eé]dito\b/i],
  totalDebt: [/\bsaldo\s+deudor\s+total\b/i, /\badeudo\s+total\b/i, /\bsaldo\s+total\b/i],
  msiBalance: [/\bsaldo\s+cargos?\s+a\s+meses\b/i, /\bsaldo\s+a\s+meses\b/i, /\bsaldo\s+de\s+compras\s+a\s+meses\b/i],
  iva: [/\biva\s+de\s+inter[eé]s(?:es)?\s+y\s+comisiones\b/i, /\biva\b/i],
  rate: [/\btasa\s+de\s+inter[eé]s\s+anual\b/i, /\btasa\s+anual\b/i, /\btasa\s+de\s+inter[eé]s\b/i],
  previousBalance: [/\bsaldo\s+anterior\b/i, /\badeudo\s+del\s+periodo\s+anterior\b/i],
};

const SERVICE_PATTERNS = [
  { kind: 'smartfit', re: /smart\s*fit|smartfit/i, name: () => 'Smart Fit' },
  { kind: 'seguro', re: /\bseguros?\b|\bgnp\b|\bhdi\b|qu[aá]litas|\baxa\b|\bmapfre\b|\bzurich\b|segbbva|autoseguro/i, name: (line) => (/moto/i.test(line) ? 'Seguro de moto' : (/auto|segbbva/i.test(line) ? 'Seguro de auto (BBVA)' : 'Seguro')) },
  { kind: 'streaming', re: /netflix|spotify|disney\+|hbo|prime\s+video|amazon\s*prime|amazonprimesub|apple\.com\/bill|icloud|google\s*\*?\s*one|elevenlabs/i, name: (line) => {
    const known = [/netflix/i, /spotify/i, /disney/i, /hbo/i, /prime|amazon/i, /apple/i, /icloud/i, /google/i, /elevenlabs/i];
    const names = ['Streaming', 'Streaming', 'Streaming', 'Streaming', 'Amazon Prime', 'Apple', 'iCloud', 'Google One', 'ElevenLabs'];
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
    // PDF.js a veces separa con espacios la letra acentuada: "m í nimo", "ú ltimos",
    // "inter é s". Se unen solo fragmentos que parecen una sola palabra; no se tocan
    // palabras completas ya acentuadas ("información de").
    .replace(/\b([A-Za-z]+)\s+([áéíóúüñÁÉÍÓÚÜÑ])\s+([A-Za-z]+)\b/g, (full, a, acc, b) => {
      const first = a.length;
      const last = b.length;
      const stop = /^(?:de|la|el|en|un|una|unos|unas|los|las|del|al|mi|mis|tu|tus|su|sus|lo|es|son|se|no|si|ya|ni|da|ve|con|por|para|que|como|mas|menos|este|esta|estos|estas|ese|esa|esos|esas|entre|sobre|sin|hasta|desde|cuando|donde)$/i.test(a);
      const safeShort = first === 1 ? !/^[aeouy]$/i.test(a) : first === 2 && !stop;
      // El acento va dentro de una palabra cuya continuación empieza como sílaba
      // ("Dep ó sitos" → "Depósitos", "metodolog í as" → "metodologías").
      const suffixLooksLikeWord = /^[bcdfghjklmnpqrstvwxyz][aeiouáéíóú]/i.test(b) || /^[aeiouáéíóú]/i.test(b);
      if (last === 1 || (safeShort && last >= 2) || (!stop && suffixLooksLikeWord)) return a + acc + b;
      return full;
    })
    .replace(/(^|\s)([áéíóúüñÁÉÍÓÚÜÑ])\s+([A-Za-z]+)/g, '$1$2$3')
    .replace(/([A-Za-z]+)\s+([áéíóúüñÁÉÍÓÚÜÑ])(?=[\s).,;:]|$)/g, '$1$2')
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
  const matches = [];
  // 1) "21 de diciembre de 2026", "21-dic-2026", "21/dic/2026", "21 dic 2026".
  const longRe = new RegExp(`\\b(\\d{1,2})\\s*(?:de\\s+|[-/.]\\s*)?(${MONTH_ALTERNATION})\\.?\\s*(?:de\\s+|[-/.]\\s*)?(\\d{2,4})\\b`, 'gi');
  let m;
  while ((m = longRe.exec(s)) !== null) {
    const mo = MONTHS[stripAccents(m[2].toLowerCase())];
    const iso = mo ? makeISO(Number(m[3]), mo, Number(m[1])) : null;
    if (iso) matches.push({ index: m.index, end: m.index + m[0].length, iso });
  }
  // 2) dd/mm/aaaa (también con guiones o puntos).
  const numRe = /\b(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})\b/g;
  while ((m = numRe.exec(s)) !== null) {
    let iso = makeISO(Number(m[3]), Number(m[2]), Number(m[1]));
    if (!iso && Number(m[1]) <= 12) iso = makeISO(Number(m[3]), Number(m[1]), Number(m[2]));
    if (iso) matches.push({ index: m.index, end: m.index + m[0].length, iso });
  }
  // 3) ISO aaaa-mm-dd.
  const isoRe = /\b(\d{4})-(\d{1,2})-(\d{1,2})\b/g;
  while ((m = isoRe.exec(s)) !== null) {
    const iso = makeISO(Number(m[1]), Number(m[2]), Number(m[3]));
    if (iso) matches.push({ index: m.index, end: m.index + m[0].length, iso });
  }
  matches.sort((a, b) => a.index - b.index || b.end - a.end);
  let lastEnd = -1;
  for (const mm of matches) {
    if (mm.index < lastEnd) continue;
    out.push(mm.iso);
    lastEnd = mm.end;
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
  const lines = linesFromText(t);
  const patterns = [
    // "Número de tarjeta: 5555444433333905" (se toman los últimos 4) o
    // "Tarjeta titular: XXXXXXXXXXXX3905".
    /(?:n[uú]mero\s+de\s+tarjeta|tarjeta\s+titular|tarjeta(?:\s+nu)?(?:\s+de\s+cr[eé]dito)?|terminaci[oó]n)\s*[:\-]?\s*(?:[*xX•·]{2,}\s*)?(\d{4,19})(?!\d)/i,
    // "Número de tarjeta: XXXX-XXXX-XXXX-7777" (Nu enmascara con guiones).
    /(?:[xX*•·]{2,}[\s-]*){2,}(\d{4})(?!\d)/,
    /(?:[*xX•·]{2,}\s*)(\d{4})(?!\d)/,
    /(?:n[uú]mero\s+de\s+cuenta|cuenta)\s*[:\-]?\s*(?:[*xX•·]{2,}\s*)?(\d{4,19})(?!\d)/i,
  ];
  for (const re of patterns) {
    for (const line of lines) {
      const m = re.exec(line);
      if (!m) continue;
      const value = m[1].length > 4 ? m[1].slice(-4) : m[1];
      return { value, line };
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
      const m = re.exec(line);
      if (!m) continue;
      const rest = line.slice(m.index + m[0].length);
      // skip recibe la línea y lo que sigue a la etiqueta: en estados a dos
      // columnas, una misma línea puede traer la etiqueta de 12 meses pegada
      // al importe del periodo ("Monto de comisiones + $0.00 ... 12 meses").
      if (skip && skip(line, rest)) continue;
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
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!/\bperiodo\b/i.test(line)) continue;
    const combined = `${line}${lines[i + 1] ? ' ' + lines[i + 1] : ''}`;
    const ds = findAllDates(combined, { referenceYear });
    if (ds.length >= 2) {
      return {
        periodStart: field(ds[0], 'leido', 'Periodo', line),
        periodEnd: field(ds[1], 'leido', 'Periodo', line),
      };
    }
  }
  // Algunos estados usan etiquetas separadas: "Inicio del periodo" / "Fin del periodo".
  const start = findLabeled(lines, [/\binicio\s+del\s+periodo\b/i], 'date', { referenceYear });
  const end = findLabeled(lines, [/\bfin\s+del\s+periodo\b/i, /\bfin\s+de\s+periodo\b/i], 'date', { referenceYear });
  const out = {};
  if (start) out.periodStart = field(start.value, 'leido', start.label, start.line);
  if (end) out.periodEnd = field(end.value, 'leido', end.label, end.line);
  return out;
}

function extractCurrencyAmounts(str) {
  // Los porcentajes ("0.00%", "58.28%") no son montos.
  const s = String(str || '').replace(/\d+(?:[.,]\d+)?\s*%/g, ' ');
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

const MSI_HEADING_RE = /^(?:compras?\s+y\s+cargos?\s+diferidos?\s+a\s+meses\s+sin\s+intereses|cargos?\s+a\s+meses\s+sin\s+intereses|compras?\s+a\s+meses\s+sin\s+intereses|meses\s+sin\s+intereses)\b/i;
const MSI_STOP_RE = /^(?:cargos?\s*,?\s*compras?\s+y\s+abonos?\s+regulares|detalle\s+de\s+movimientos|movimientos|resumen|notas|atenci[oó]n|total\s+de\s+movimientos|pagos\s+y\s+abonos|estado\s+de\s+cuenta|comisiones|intereses)\b/i;

/** Deja solo el nombre del comercio en el texto que va antes del "X de Y". */
function cleanMsiMerchant(raw) {
  return String(raw || '')
    .replace(/\b\d{1,2}\s*[-/.]\s*[A-Za-z]{3,10}\.?\s*[-/.]\s*\d{2,4}\b/g, ' ')
    .replace(/\b\d{1,2}\s+(?:de\s+)?[A-Za-z]{3,10}\.?\s+(?:de\s+)?\d{2,4}\b/g, ' ')
    .replace(/\b\d{1,2}[\/\-.]\d{1,2}[\/\-.]\d{2,4}\b/g, ' ')
    .replace(/(?:MXN\s*)?\$\s*\(?-?\d[\d.,]*\)?/gi, ' ')
    .replace(/(?:^|\s)\(?-?\d{1,3}(?:[.,]\d{3})*[.,]\d{1,2}\)?(?=\s|$)/g, ' ')
    .replace(/[•*]+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s\-–—]+|[\s\-–—]+$/g, '')
    .trim();
}

function extractMsi(lines) {
  const headingIdxs = [];
  for (let i = 0; i < lines.length; i++) {
    if (MSI_HEADING_RE.test(lines[i])) headingIdxs.push(i);
  }
  const plans = [];
  const usedIdx = new Set();
  let sectionFound = false;
  for (const headingIdx of headingIdxs) {
    const localPlans = [];
    let end = -1;
    for (let i = headingIdx + 1; i < lines.length && i <= headingIdx + 60; i++) {
      const line = lines[i];
      if (MSI_STOP_RE.test(line)) { end = i; break; }
      const m = /(?<![\d\/])(\d{1,2})\s*(?:de|\/)\s*(\d{1,2})(?![\d\/])/.exec(line);
      if (!m) continue;
      const current = Number(m[1]);
      const total = Number(m[2]);
      if (!(current >= 1 && total >= current && total <= 60)) continue;
      const before = line.slice(0, m.index);
      const after = line.slice(m.index + m[0].length);
      const beforeAmounts = extractCurrencyAmounts(before);
      const afterAmounts = extractCurrencyAmounts(after);
      if (!beforeAmounts.length && !afterAmounts.length) continue;
      // Formato BBVA: fecha comercio monto_original saldo_pendiente pago_requerido X de Y tasa%.
      // Formato de ejemplo: comercio X de Y cuota [meses].
      let originalAmount = null;
      let outstandingBalance = null;
      let installmentAmount = null;
      if (beforeAmounts.length >= 3) {
        originalAmount = beforeAmounts[0];
        outstandingBalance = beforeAmounts[1];
        installmentAmount = beforeAmounts[2];
      }
      if (afterAmounts.length) installmentAmount = afterAmounts[0];
      else if (installmentAmount == null && beforeAmounts.length) installmentAmount = beforeAmounts[beforeAmounts.length - 1];
      let merchant = cleanMsiMerchant(before);
      if (!merchant || merchant.length < 2) merchant = 'Compra a MSI';
      localPlans.push({
        id: `msi-${plans.length + localPlans.length + 1}-${current}-${total}`,
        merchant,
        current,
        total,
        installmentAmount,
        originalAmount,
        outstandingBalance,
        method: 'leido',
        source: { label: 'Cargos a meses sin intereses', line: redactLine(line) },
      });
    }
    if (localPlans.length) {
      plans.push(...localPlans);
      sectionFound = true;
      const stop = end === -1 ? Math.min(lines.length, headingIdx + 61) : end;
      for (let k = headingIdx; k < stop; k++) usedIdx.add(k);
      break;
    }
  }
  return { plans, sectionFound, usedIdx };
}

/** Escenarios de pago ("El pago mínimo $748.34 103 meses $26,577.90"). */
function extractPaymentScenarios(lines) {
  const start = lines.findIndex((l) => /cu[aá]nto\s+pagar[ií]as\s+por\s+tus\s+compras\s+regulares/i.test(l) || /^si\s+pagas\s+mensualmente\b/i.test(l));
  if (start < 0) return [];
  const out = [];
  for (let i = start + 1; i < lines.length && i <= start + 45; i++) {
    const line = lines[i];
    if (/^resumen\s+de\s+cargos/i.test(line) || /^distribuci[oó]n\s+de\s+tu/i.test(line) || /^saldo\s+sobre\s+el\s+que/i.test(line)) break;
    const m = /^(el\s+pago\s+m[ií]nimo|\d+\s+veces\s+el\s+pago\s+m[ií]nimo|el\s+pago\s+para\s+no\s+generar\s+inter[eé]s(?:es)?)\s+(?:MXN\s*)?\$?\s*([\d.,]+)\s+(.+?)\s+(?:MXN\s*)?\$?\s*([\d.,]+)\s*$/i.exec(line);
    if (!m) continue;
    const rawLabel = m[1].replace(/\s+/g, ' ').trim();
    const label = rawLabel.charAt(0).toUpperCase() + rawLabel.slice(1).toLowerCase();
    const payment = parseAmount(m[2]);
    const duration = m[3].replace(/\s+/g, ' ').trim();
    const interest = parseAmount(m[4]);
    if (payment == null || interest == null) continue;
    const monthsMatch = /(\d+)\s*mes(?:es)?/i.exec(duration);
    const months = monthsMatch ? Number(monthsMatch[1]) : (/este\s+periodo/i.test(duration) ? 0 : null);
    out.push({
      label, payment, duration, months, interest,
      method: 'leido',
      source: { label: 'Escenarios de pago', line: redactLine(line) },
    });
  }
  return out;
}

/** Tasa de interés anual real: fila "Ordinarios" o etiqueta "Tasa de interés anual". */
function extractRate(lines) {
  for (const line of lines) {
    if (!/ordinarios/i.test(line) || !/%/.test(line)) continue;
    const pcts = [...line.matchAll(/(\d+(?:[.,]\d+)?)\s*%/g)].map((m) => parseAmount(m[1])).filter((n) => n != null);
    if (pcts.length) return { value: pcts[0], line, label: 'Tasa de interés anual (intereses ordinarios)' };
  }
  for (let i = 0; i < lines.length; i++) {
    if (!/tasa\s+de\s+inter[eé]s\s+anual/i.test(lines[i])) continue;
    const windowText = lines.slice(i, i + 4).join(' ');
    const sinIva = /sin\s+iva[^%]{0,40}?(\d+(?:[.,]\d+)?)\s*%/i.exec(windowText);
    if (sinIva) return { value: parseAmount(sinIva[1]), line: lines[i], label: 'Tasa de interés anual (sin IVA)' };
    const direct = /(\d+(?:[.,]\d+)?)\s*%/.exec(windowText);
    if (direct) return { value: parseAmount(direct[1]), line: lines[i], label: 'Tasa de interés anual' };
  }
  for (const line of lines) {
    if (!/tasa/i.test(line) || !/%/.test(line)) continue;
    const m = /(\d+(?:[.,]\d+)?)\s*%/.exec(line);
    if (m) return { value: parseAmount(m[1]), line, label: 'Tasa' };
  }
  return null;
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
    return fail('unsupported_bank', 'No reconocí el banco de este estado. Por ahora leo crédito de Nu y BBVA, y débito de BBVA, Banamex y Nu.', { bank: null });
  }
  if (!SUPPORTED_BANKS[bankInfo.code]) {
    return fail('unsupported_bank', `Detecté ${bankInfo.name}. Por ahora leo crédito de Nu y BBVA, y débito de BBVA, Banamex y Nu.`, { bank: bankInfo });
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

  const amountFields = [
    'statementBalance', 'noInterestPayment', 'minimumPayment', 'minimumPlusDeferred',
    'interest', 'iva', 'fees', 'payments', 'creditLimit', 'creditAvailable',
    'totalDebt', 'msiBalance', 'previousBalance',
  ];
  const skipByField = {
    // La tabla de "intereses pagados en los últimos 12 meses" no es el interés del periodo.
    interest: (line, rest) => /no\s+generar\s+inter[eé]s|pago\s+para\s+no\s+generar|tasa\s+de\s+inter[eé]s|inter[eé]s\s+anual|moratori|puede\s+generar|pueden\s+aumentar|calculados?\s+con|saldo\s+sobre\s+el\s+que/i.test(line)
      || /^\s*(?:pagad[oa]s?\b|en\s+los\s+[uú]ltimos|totales?\s+pagad)/i.test(rest),
    // "Monto de comisiones totales pagadas en los últimos 12 meses" no es la comisión del periodo.
    fees: (line, rest) => /^\s*(?:totales?\s+pagad|pagad[oa]s?\b|en\s+los\s+[uú]ltimos)/i.test(rest),
    // "Pago mínimo + compras y cargos diferidos a meses" no es el pago mínimo.
    minimumPayment: (line) => /pago\s+m[ií]nimo\s*\+/i.test(line),
  };
  for (const key of amountFields) {
    const r = findLabeled(lines, FIELD_PATTERNS[key], 'amount', { skip: skipByField[key] });
    if (r) fields[key] = field(r.value, 'leido', r.label, r.line);
  }
  // Nu parte la etiqueta "Pago mínimo + compras y cargos diferidos a meses" en
  // varias líneas (con una nota al pie en medio). Recuperamos su monto si hace falta.
  if (!fields.minimumPlusDeferred) {
    const idx = lines.findIndex((l) => /pago\s+m[ií]nimo\s*\+\s*(?:compras\s+y|cargos?\s+a\s+meses|diferidos?)/i.test(l));
    if (idx >= 0) {
      const windowText = lines.slice(idx, idx + 4).join(' ');
      const m = /pago\s+m[ií]nimo\s*\+[\s\S]*?\$\s*([\d,]+\.\d{2})/i.exec(windowText);
      if (m) fields.minimumPlusDeferred = field(parseAmount(m[1]), 'leido', 'Pago mínimo + diferidos a meses', `${lines[idx]} …`);
    }
  }
  // El "Saldo deudor total" impreso por Nu puede venir en $0.00 aunque el
  // desglose (saldo de cargos regulares + saldo a meses) no sea cero. Si no
  // coincide, usamos la suma del propio estado y lo marcamos como calculado.
  if (fields.totalDebt && fields.statementBalance) {
    const printed = fields.totalDebt.value;
    const computed = round2((fields.statementBalance.value || 0) + (fields.msiBalance?.value || 0));
    if (typeof printed === 'number' && Math.abs(printed - computed) > 0.01) {
      fields.totalDebt = field(computed, 'calculado', 'Saldo deudor total (calculado)', `El estado muestra ${printed.toFixed(2)}; la suma de saldo de cargos regulares + saldo a meses es ${computed.toFixed(2)}.`);
    }
  }
  // "Total a pagar" fallback for statement balance.
  if (!fields.statementBalance) {
    const r = findLabeled(lines, [/\btotal\s+a\s+pagar\b/i], 'amount');
    if (r) fields.statementBalance = field(r.value, 'inferido', r.label, r.line);
  }
  const rateRes = extractRate(lines);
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
  const paymentScenarios = extractPaymentScenarios(lines);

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
    paymentScenarios,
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
    // BBVA publica el saldo pendiente y el monto original del plan: son más
    // exactos que multiplicar la cuota por los meses restantes.
    const futureDebt = p.outstandingBalance != null
      ? p.outstandingBalance
      : (cuota != null && futureCharges != null ? Math.round(cuota * futureCharges * 100) / 100 : null);
    const estimatedPlanTotal = p.originalAmount != null
      ? p.originalAmount
      : (cuota != null && p.total != null ? Math.round(cuota * p.total * 100) / 100 : null);
    const paidSoFar = cuota != null && p.total != null && p.current != null ? Math.round(cuota * (p.current - 1) * 100) / 100 : null;
    return {
      ...p,
      cuota,
      futureCharges,
      futureDebt,
      futureDebtMethod: p.outstandingBalance != null ? 'leido' : 'estimado',
      estimatedPlanTotal,
      planTotalMethod: p.originalAmount != null ? 'leido' : 'estimado',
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
    minimumPlusDeferred: getField(statement, 'minimumPlusDeferred'),
    dueDate,
    cutDate,
    daysToDue,
    dueStatus,
    nextCutoffISO,
    msi,
    estimatedDebt,
    interest: getField(statement, 'interest'),
    iva: getField(statement, 'iva'),
    fees: getField(statement, 'fees'),
    payments: getField(statement, 'payments'),
    creditLimit: getField(statement, 'creditLimit'),
    creditAvailable: getField(statement, 'creditAvailable'),
    totalDebt: getField(statement, 'totalDebt'),
    msiBalance: getField(statement, 'msiBalance'),
    rate: getField(statement, 'rate'),
    interestCost: (() => {
      const i = getField(statement, 'interest');
      if (i == null) return null;
      return Math.round((i + (getField(statement, 'iva') || 0)) * 100) / 100;
    })(),
    paymentScenarios: statement?.paymentScenarios || [],
    utilization: (() => {
      const limit = getField(statement, 'creditLimit');
      if (limit == null || limit <= 0) return null;
      const available = getField(statement, 'creditAvailable');
      const debt = getField(statement, 'totalDebt');
      const used = available != null ? limit - available : debt;
      if (used == null) return null;
      return Math.round((used / limit) * 10000) / 100;
    })(),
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

// ---------- Plan semanal de pagos (Fase 1B) ----------

function round2(n) { return Math.round((Number(n) + Number.EPSILON) * 100) / 100; }

function addDaysISO(iso, days) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
  if (!m) return null;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + days));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

/**
 * Arma el plan semanal de pagos a tarjetas con los últimos estados (uno por tarjeta).
 * Dos metas:
 *  - current ("Al corriente"): pago mínimo + mensualidad MSI cuando el estado los separa
 *    ("Pago mínimo + diferidos a meses" en BBVA); si no, el pago mínimo tal como aparece.
 *  - noInterest ("Sin intereses"): pago para no generar intereses + mensualidad MSI del periodo
 *    cuando el estado separa el mínimo; si no, el pago para no generar intereses tal cual.
 * El total se reparte parejo en semanas desde todayISO hasta la fecha límite de cada tarjeta.
 * Es una propuesta: no registra pagos ni incluye compras posteriores al corte.
 */
export function buildPaymentPlan(statements, todayISO) {
  const cards = (statements || []).map((st) => {
    const sum = summarizeStatement(st, todayISO);
    const plans = sum.msi.plans || [];
    const msiMonthly = round2(plans.reduce((acc, p) => acc + (p.cuota != null ? p.cuota : 0), 0));
    const hasMsi = plans.length > 0 && msiMonthly > 0;
    // BBVA separa el mínimo de la mensualidad MSI: "Pago mínimo + diferidos a meses".
    const separateMsi = sum.minimumPlusDeferred != null;
    const minimumRaw = sum.minimum;
    const noInterestRaw = sum.noInterest ?? sum.stateBalance;
    let minimumTarget = null;
    let noInterestTarget = null;
    const minimumParts = [];
    const noInterestParts = [];
    if (separateMsi) {
      minimumTarget = sum.minimumPlusDeferred;
      if (minimumRaw != null) minimumParts.push({ label: 'Pago mínimo', amount: minimumRaw });
      if (hasMsi) minimumParts.push({ label: 'Mensualidad MSI', amount: msiMonthly });
      if (!minimumParts.length) minimumParts.push({ label: 'Pago mínimo + diferidos a meses', amount: minimumTarget });
      if (noInterestRaw != null) {
        noInterestTarget = round2(noInterestRaw + (hasMsi ? msiMonthly : 0));
        noInterestParts.push({ label: 'Pago para no generar intereses', amount: noInterestRaw });
        if (hasMsi) noInterestParts.push({ label: 'Mensualidad MSI', amount: msiMonthly });
      }
    } else {
      minimumTarget = minimumRaw;
      noInterestTarget = noInterestRaw;
      if (minimumRaw != null) minimumParts.push({ label: 'Pago mínimo (según el estado)', amount: minimumRaw });
      if (noInterestTarget != null) noInterestParts.push({ label: 'Pago para no generar intereses', amount: noInterestTarget });
    }
    if (minimumTarget != null && noInterestTarget != null && noInterestTarget < minimumTarget) noInterestTarget = minimumTarget;

    const daysToDue = sum.daysToDue;
    const status = sum.dueDate == null || daysToDue == null ? 'sin-fecha' : daysToDue < 0 ? 'vencida' : 'programable';
    const weeks = status === 'programable' ? Math.max(1, Math.min(12, Math.ceil((daysToDue + 1) / 7))) : null;
    const makeSchedule = (amount) => {
      if (weeks == null || amount == null) return null;
      const base = Math.floor((amount / weeks) * 100) / 100;
      const out = [];
      let acc = 0;
      for (let i = 0; i < weeks; i++) {
        const value = i === weeks - 1 ? round2(amount - acc) : base;
        acc = round2(acc + value);
        out.push({
          index: i + 1,
          startISO: addDaysISO(todayISO, i * 7),
          endISO: addDaysISO(todayISO, i * 7 + 6),
          amount: value,
          cumulative: acc,
        });
      }
      return out;
    };
    return {
      id: st.id || null, cardId: st.cardId || null, statementId: st.id || null,
      label: st.label || null, bank: st.bank || null, last4: st.last4 || null,
      cutDate: sum.cutDate, dueDate: sum.dueDate, daysToDue, dueStatus: sum.dueStatus, status, weeks,
      msiMonthly: hasMsi ? msiMonthly : 0, separateMsi,
      minimum: minimumRaw, noInterest: noInterestRaw, minimumPlusDeferred: sum.minimumPlusDeferred,
      targets: {
        current: minimumTarget == null ? null : { amount: round2(minimumTarget), parts: minimumParts },
        noInterest: noInterestTarget == null ? null : { amount: round2(noInterestTarget), parts: noInterestParts },
      },
      schedules: {
        current: status === 'programable' ? makeSchedule(minimumTarget) : null,
        noInterest: status === 'programable' ? makeSchedule(noInterestTarget) : null,
      },
    };
  });

  const buildGoal = (key) => {
    const active = cards.filter((c) => c.schedules[key] && c.schedules[key].length);
    const total = round2(active.reduce((s, c) => s + c.targets[key].amount, 0));
    const maxWeeks = active.reduce((m, c) => Math.max(m, c.schedules[key].length), 0);
    const schedule = [];
    let cumulative = 0;
    for (let i = 0; i < maxWeeks; i++) {
      const amount = round2(active.reduce((s, c) => s + (c.schedules[key][i]?.amount || 0), 0));
      cumulative = round2(cumulative + amount);
      schedule.push({ index: i + 1, startISO: addDaysISO(todayISO, i * 7), endISO: addDaysISO(todayISO, i * 7 + 6), amount, cumulative });
    }
    return { key, total, weeks: maxWeeks, schedule, cardCount: active.length };
  };

  return {
    updatedAt: todayISO,
    cards,
    goals: { current: buildGoal('current'), noInterest: buildGoal('noInterest') },
  };
}

/**
 * Ajusta un plan cuando la persona marcó como pagadas tarjetas de su periodo actual.
 * La tarjeta pagada deja de contar en las metas semanales (y por tanto en el
 * presupuesto), pero su saldo al corte sigue siendo el del estado hasta el
 * siguiente corte. Es una declaración de la persona, no una conciliación bancaria.
 */
export function applyPaidCards(plan, payments = []) {
  if (!plan || !Array.isArray(plan.cards)) return plan;
  const paidIds = new Set((payments || []).filter((p) => p && p.statementId).map((p) => p.statementId));
  const cards = plan.cards.map((c) => ({ ...c, paid: paidIds.has(c.statementId) || paidIds.has(c.id) }));
  const buildGoal = (key) => {
    const active = cards.filter((c) => !c.paid && c.schedules && c.schedules[key] && c.schedules[key].length);
    const total = round2(active.reduce((s, c) => s + (c.targets?.[key]?.amount || 0), 0));
    const maxWeeks = active.reduce((m, c) => Math.max(m, c.schedules[key].length), 0);
    const schedule = [];
    let cumulative = 0;
    for (let i = 0; i < maxWeeks; i++) {
      const amount = round2(active.reduce((s, c) => s + (c.schedules[key][i]?.amount || 0), 0));
      cumulative = round2(cumulative + amount);
      schedule.push({ index: i + 1, startISO: addDaysISO(plan.updatedAt, i * 7), endISO: addDaysISO(plan.updatedAt, i * 7 + 6), amount, cumulative });
    }
    return { key, total, weeks: maxWeeks, schedule, cardCount: active.length };
  };
  return {
    ...plan,
    cards,
    goals: { current: buildGoal('current'), noInterest: buildGoal('noInterest') },
    paidCount: cards.filter((c) => c.paid).length,
  };
}

// ---------- Conciliación de pagos a tarjeta desde débito (Fase 1B) ----------

function cardBankInDescription(description) {
  const d = stripAccents(String(description || '')).toUpperCase();
  if (/NUBANK|\bNU\b/.test(d)) return 'nu';
  if (/BBVA/.test(d)) return 'bbva';
  if (/BANAMEX|CITIBANAMEX/.test(d)) return 'banamex';
  if (/REVOLUT/.test(d)) return 'revolut';
  return null;
}

/** Firma estable de un movimiento de débito para no volver a proponerlo si se descartó. */
export function debitPaymentKey(t) {
  const d = stripAccents(String(t?.description || '')).toUpperCase().replace(/\s+/g, ' ').trim();
  return `${t?.accountId || t?.bank || '?'}|${t?.date || ''}|${d}|${t?.amount ?? ''}`;
}

/**
 * Propone pagos a tarjeta detectados en los estados de débito que coinciden con
 * el pago del periodo actual de una tarjeta. Es una propuesta: la persona decide
 * si lo aplica. Reglas conservadoras:
 *  - solo movimientos que el estado clasifica como pago a tarjeta (no transferencias);
 *  - el pago debe ser posterior al corte del estado de la tarjeta (si no, ya está
 *    reflejado en el estado y no se aplica dos veces);
 *  - el monto debe coincidir (±$1) con el pago Al corriente o Sin intereses de
 *    la tarjeta; si no coincide, no se propone (se puede marcar a mano);
 *  - se excluyen tarjetas ya pagadas y pagos descartados.
 * Devuelve una propuesta por pago; si varias tarjetas coinciden, se listan todas
 * para que la persona elija.
 */
export function suggestCardPayments(plan, { transactions = [], dismissals = [], appliedKeys = [], goal = 'current' } = {}) {
  const cards = (plan?.cards || []).filter((c) => c && !c.paid);
  const skipped = new Set([
    ...(dismissals || []).filter((k) => typeof k === 'string'),
    ...(appliedKeys || []).filter((k) => typeof k === 'string'),
  ]);
  const txs = (transactions || [])
    .filter((t) => t && t.category === 'card_payment' && t.amount < 0)
    .sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const out = [];
  const seen = new Set();
  for (const t of txs) {
    const key = debitPaymentKey(t);
    if (seen.has(key) || skipped.has(key)) continue;
    const amount = round2(Math.abs(t.amount));
    const desc = stripAccents(String(t.description || '')).toUpperCase();
    const bank = cardBankInDescription(t.description) || t.bank || null;
    let cand = cards.filter((c) => !bank || c.bank === bank);
    // Si la descripción trae la terminación de una tarjeta, nos quedamos con esa.
    const byLast4 = cand.filter((c) => {
      const l4 = String(c.last4 || '').replace(/\D/g, '');
      return l4.length === 4 && new RegExp(`(?:^|\\D)${l4}(?:\\D|$)`).test(desc);
    });
    if (byLast4.length === 1) cand = byLast4;
    const matches = [];
    for (const c of cand) {
      if (!c.cutDate || !(String(t.date) > String(c.cutDate))) continue;
      // Si la meta es Sin intereses, solo un pago que cubra ese monto la cumple;
      // un pago del mínimo no debe quitar la tarjeta del plan.
      const order = goal === 'noInterest' ? ['noInterest'] : ['current', 'noInterest'];
      const targets = [];
      for (const k of order) {
        const a = c.targets?.[k]?.amount;
        if (a != null && Number.isFinite(a)) targets.push({ key: k, label: k === 'noInterest' ? 'Sin intereses' : 'Al corriente', amount: round2(a) });
      }
      const exact = targets.find((x) => Math.abs(amount - x.amount) <= 1);
      if (!exact) continue;
      matches.push({
        statementId: c.statementId, cardId: c.cardId, label: c.label, bank: c.bank, last4: c.last4,
        cutDate: c.cutDate, dueDate: c.dueDate, targetKey: exact.key, targetLabel: exact.label, targetAmount: exact.amount,
        status: c.status,
      });
    }
    if (!matches.length) continue;
    matches.sort((a, b) => (a.targetKey === goal ? 0 : 1) - (b.targetKey === goal ? 0 : 1) || String(a.dueDate || '').localeCompare(String(b.dueDate || '')));
    seen.add(key);
    out.push({
      key, txId: t.id, date: t.date, amount, bank: t.bank || null, accountLast4: t.last4 || null,
      description: t.description || 'Pago a tarjeta', matchLabel: matches[0].targetLabel,
      candidates: matches,
    });
  }
  return out;
}

// ---------- Estados de débito y actividad de caja (Fase 1B) ----------

export const DEBIT_PARSER_VERSION = '1b-0.1';
const DEBIT_BANKS = { bbva: 'BBVA', banamex: 'Banamex', nu: 'Nu' };
const MONTHS_UPPER = { ENE: 1, FEB: 2, MAR: 3, ABR: 4, MAY: 5, JUN: 6, JUL: 7, AGO: 8, SEP: 9, OCT: 10, NOV: 11, DIC: 12 };

export const DEBIT_CATEGORY_LABELS = {
  income: 'Ingreso',
  transfer_in: 'Transferencia recibida',
  transfer_out: 'Transferencia enviada',
  card_payment: 'Pago a tarjeta',
  purchase: 'Compra',
  withdrawal: 'Retiro de efectivo',
  fee: 'Comisión',
  other_income: 'Otro ingreso',
  other: 'Movimiento',
};

/** ¿El PDF es un estado de crédito o de débito? Se decide por su formato. */
export function detectStatementKind(rawText) {
  const t = normalizeText(rawText);
  if (/Cuenta Nu\s*:/i.test(t) && /Detalle de movimientos en tu cuenta/i.test(t)) return 'debit';
  if (/Libret[oó]n\s+B[aá]sico\s+Cuenta\s+Digital/i.test(t) && /Detalle de Movimientos Realizados/i.test(t)) return 'debit';
  if (/DETALLE DE OPERACIONES/i.test(t) && /RESUMEN GENERAL/i.test(t) && /(?:MiCuenta|Banamex)/i.test(t)) return 'debit';
  if (/Tarjeta de Cr[eé]dito Nu/i.test(t) || (/Nubank/i.test(t) && /Pago para no generar intereses/i.test(t))) return 'credit';
  if (/BBVA/i.test(t) && /(?:Pago para no generar intereses|TARJETA AZUL BBVA|L[ií]mite de cr[eé]dito)/i.test(t)) return 'credit';
  return null;
}

function inferYearForMonth(month, cutISO) {
  const cy = Number(String(cutISO || '').slice(0, 4)) || new Date().getFullYear();
  const cm = Number(String(cutISO || '').slice(5, 7)) || 12;
  if (month - cm > 6) return cy - 1;
  if (cm - month > 6) return cy + 1;
  return cy;
}

function incomeMetaFor(description, amount) {
  if (!(amount > 0)) return null;
  const d = stripAccents(String(description || '')).toUpperCase();
  if (/PAGO RECIBIDO DE BANORTE POR ORDEN/.test(d)) return { key: 'banorte-nomina', label: 'Pago recibido de Banorte' };
  if (/\bNOMINA\b|PAGO DE NOMINA/.test(d)) return { key: 'nomina', label: 'Nómina' };
  return null;
}

/** Clasifica un movimiento de débito por su descripción y su signo. */
export function classifyDebitMovement(description, amount, bank) {
  const d = stripAccents(String(description || '')).toUpperCase();
  if (/PAGO (?:A TU )?TARJETA DE CREDITO|PAGO TDC/.test(d)) return 'card_payment';
  if (amount > 0 && /(?:PAGO RECIBIDO DE BANORTE|NOMINA|PAGO DE NOMINA)/.test(d)) return 'income';
  if (amount < 0 && /GOBIERNO|TESORERIA|PREDIAL|TENENCIA/.test(d)) return 'purchase'; // pago a gobierno: gasto, no transferencia
  if (amount < 0 && /(?:PAGO INTERBANCARIO A|SPEI ENVIADO|PAGO CUENTA DE TERCERO|TRANSFERENCIA)/.test(d)) return 'transfer_out';
  if (amount > 0 && /(?:SPEI RECIBIDO|TRANSFERENCIA INTERBANCARIA|PAGO RECIBIDO|DEPOSITO|ABONO|PAGO CUENTA DE TERCERO|TRANSFERENCIA)/.test(d)) return 'transfer_in';
  if (amount < 0 && /(?:RETIRO|DISP(?:OSICION)?.*(?:EFVO|EFECTIVO|CAJERO)|CAJERO)/.test(d)) return 'withdrawal';
  if (amount < 0 && /(?:COMISION|ANUALIDAD)/.test(d)) return 'fee';
  if (amount < 0) return 'purchase';
  if (amount > 0) return 'other_income';
  return 'other';
}

/** Categoría automática de un gasto (para el resumen de caja). */
export function categoryForMovement(description) {
  const d = stripAccents(String(description || '')).toUpperCase();
  if (/OXXO|WAL\s*MART|WALMART|BODEGA|SUPER|LEY|SORIANA|CHEDRAUI|RAPPI|DIDI|MERCADO|TIENDA|TDA|LA COMER|COSTCO|SAMS/.test(d)) return 'supermercado';
  if (/CAFE|TAQUER|REST|COMIDA|PIZZA|BURGER|POLLO|SUSHI|STARBUCKS|LUNARIV/.test(d)) return 'comida';
  if (/GAS|GASOLIN|UBER|TAXI|ESTACION|CASETA|AUTOBUS|METRO|TRANSPORTE/.test(d)) return 'transporte';
  if (/APPLE|GOOGLE|ELEVENLABS|NETFLIX|SPOTIFY|TELMEX|IZZI|TOTALPLAY|INTERNET|TELEFON|CLARO|AT&T|AMAZON|PRIME/.test(d)) return 'servicios';
  if (/SEGURO|SEGBBVA|GNP|QUAILITAS|AXA|MAPFRE|ZURICH|HDI/.test(d)) return 'seguro';
  if (/GOBIERNO|TESORERIA|PREDIAL|TENENCIA/.test(d)) return 'gobierno';
  if (/FARMACIA|SIMILARES|SALUD|HOSPITAL|DOCTOR|CONSULTORIO/.test(d)) return 'salud';
  if (/SMART\s*FIT|SMARTFIT|GIMNASIO/.test(d)) return 'gimnasio';
  if (/HOGAR|MUEBLE|FERRETERIA|HOMEDEPOT|IKEA/.test(d)) return 'hogar';
  return 'otros';
}

function decorateMovement(m) {
  const incomeMeta = incomeMetaFor(m.description, m.amount);
  return {
    ...m,
    categoryLabel: DEBIT_CATEGORY_LABELS[m.category] || 'Movimiento',
    subcategory: ['purchase', 'withdrawal'].includes(m.category) ? categoryForMovement(m.description) : null,
    ...(incomeMeta ? { incomeKey: incomeMeta.key, incomeLabel: incomeMeta.label } : {}),
  };
}

function buildDebitResult({ bankCode, product, last4, periodStart, periodEnd, cutDate, openingBalance, closingBalance, totalIn, totalOut, movements, issues = [] }) {
  const clean = (movements || []).filter((m) => m && m.date && Number.isFinite(m.amount));
  // Más recientes primero para mostrar; las sumas no dependen del orden.
  const ordered = clean.map((m, i) => ({ ...m, _i: i }))
    .sort((a, b) => String(b.date).localeCompare(String(a.date)) || b._i - a._i)
    .map(({ _i, ...m }) => decorateMovement(m));
  const sumIn = round2(ordered.filter((m) => m.amount > 0).reduce((s, m) => s + m.amount, 0));
  const sumOut = round2(ordered.filter((m) => m.amount < 0).reduce((s, m) => s + Math.abs(m.amount), 0));
  if (totalIn != null && Math.abs(sumIn - totalIn) > 0.05) issues.push({ field: 'totalIn', message: `La suma de abonos detectados (${sumIn.toFixed(2)}) no coincide con el total del estado (${totalIn.toFixed(2)}).` });
  if (totalOut != null && Math.abs(sumOut - totalOut) > 0.05) issues.push({ field: 'totalOut', message: `La suma de cargos detectados (${sumOut.toFixed(2)}) no coincide con el total del estado (${totalOut.toFixed(2)}).` });
  return {
    ok: true, kind: 'debit', parserVersion: DEBIT_PARSER_VERSION,
    bank: { code: bankCode, name: DEBIT_BANKS[bankCode] || bankCode },
    account: { kind: 'debit', bank: bankCode, last4: last4 || null, product: product || 'Cuenta de débito' },
    periodStart, periodEnd, cutDate,
    openingBalance, closingBalance, totalIn, totalOut,
    movements: ordered,
    summary: { count: ordered.length, inCount: ordered.filter((m) => m.amount > 0).length, outCount: ordered.filter((m) => m.amount < 0).length, sumIn, sumOut },
    issues,
  };
}

// --- BBVA: Libretón / Cuenta Digital. CARGOS y ABONOS vienen en columnas; usamos la x del texto. ---
function parseBbvaDebit(text, layout, referenceYear) {
  const flat = normalizeText(text);
  const cutM = /Fecha de Corte\s+(\d{2}\/\d{2}\/\d{4})/i.exec(flat);
  const perM = /Periodo\s+DEL\s+(\d{2}\/\d{2}\/\d{4})\s+AL\s+(\d{2}\/\d{2}\/\d{4})/i.exec(flat);
  const cutDate = cutM ? parseDate(cutM[1], { referenceYear }) : (perM ? parseDate(perM[2], { referenceYear }) : null);
  const periodStart = perM ? parseDate(perM[1], { referenceYear }) : null;
  const periodEnd = perM ? parseDate(perM[2], { referenceYear }) : null;
  const acctM = /No\.\s*de\s*Cuenta\s+(\d{6,})/i.exec(flat);
  const last4 = acctM ? acctM[1].slice(-4) : null;
  const openingM = /Saldo Anterior\s+([\d,]+\.\d{2})/i.exec(flat);
  const closingM = /Saldo Final\s+([\d,]+\.\d{2})/i.exec(flat);
  const inM = /Dep[oó]sitos\s*\/\s*Abonos\s*\(\+\)\s+(?:\d+\s+)?([\d,]+\.\d{2})/i.exec(flat);
  const outM = /Retiros\s*\/\s*Cargos\s*\(-\)\s+(?:\d+\s+)?([\d,]+\.\d{2})/i.exec(flat);
  const issues = [];
  const movements = [];
  const dateCellRe = /^(\d{1,2})\/([A-Z]{3})$/;
  if (!layout || !layout.length) issues.push({ field: 'layout', message: 'No pude leer las columnas de cargos y abonos de este estado de BBVA.' });
  for (const pageRows of layout || []) {
    for (const row of pageRows || []) {
      const cells = (row.items || []).map((it) => ({ x: it.x, s: String(it.str || '').trim() })).filter((c) => c.s);
      if (!cells.length) continue;
      const d0 = dateCellRe.exec(cells.find((c) => c.x < 40)?.s || '');
      if (!d0) continue;
      const d1 = cells.find((c) => c.x >= 40 && c.x < 100 && dateCellRe.test(c.s));
      if (!d1) continue;
      const mo = MONTHS_UPPER[d0[2]];
      if (!mo) continue;
      const desc = cells.filter((c) => c.x >= 100 && c.x < 360).map((c) => c.s).join(' ').replace(/\s+/g, ' ').trim();
      if (!desc) continue;
      let amount = null;
      let balance = null;
      for (const c of cells) {
        if (!/^-?[\d,]+\.\d{2}$/.test(c.s)) continue;
        if (c.x >= 360 && c.x < 422 && amount == null) amount = -Math.abs(parseAmount(c.s)); // CARGOS
        else if (c.x >= 422 && c.x < 476 && amount == null) amount = Math.abs(parseAmount(c.s)); // ABONOS
        else if (c.x >= 476 && c.x < 540 && balance == null) balance = parseAmount(c.s); // SALDO OPERACIÓN
      }
      if (amount == null || !Number.isFinite(amount)) continue;
      const year = inferYearForMonth(mo, cutDate || periodEnd || `${referenceYear}-12-31`);
      const date = makeISO(year, mo, Number(d0[1]));
      if (!date) continue;
      const category = classifyDebitMovement(desc, amount, 'bbva');
      movements.push({
        date, description: desc, amount: round2(amount), balance,
        category,
        sourceLine: redactLine(`${d0[1]}/${d0[2]} ${desc} ${amount < 0 ? '-' : '+'}$${Math.abs(amount).toFixed(2)}`),
      });
    }
  }
  return buildDebitResult({
    bankCode: 'bbva', product: 'Libretón Básico Cuenta Digital', last4,
    periodStart, periodEnd, cutDate,
    openingBalance: openingM ? parseAmount(openingM[1]) : null,
    closingBalance: closingM ? parseAmount(closingM[1]) : null,
    totalIn: inM ? parseAmount(inM[1]) : null,
    totalOut: outM ? parseAmount(outM[1]) : null,
    movements, issues,
  });
}

// --- Banamex: MiCuenta. Concepto en varias líneas y al final "monto saldo". ---
function cleanBanamexDescription(raw) {
  let s = String(raw || '').replace(/\s+/g, ' ');
  s = s.replace(/\s*[\d,]+\.\d{2}\s+[\d,]+\.\d{2}\s*$/, '').trim();
  s = s.replace(/\s+(?:CTA\.|CLAVE|RASTREO|REF\.|SU REF|MISMO DIA).*$/i, '').trim();
  s = s.replace(/\s+\d{5,}.*$/, '').trim();
  s = s.replace(/\(DATO NO VERIFICADO POR ESTA INSTITUCION\)/ig, '').replace(/\s+/g, ' ').trim();
  return s.slice(0, 180);
}

function parseBanamexDebit(text, referenceYear) {
  const flat = normalizeText(text);
  const lines = linesFromText(flat);
  const cutM = /ESTADO DE CUENTA AL\s+(\d{1,2})\s+DE\s+([A-ZÁÉÍÓÚ]+)\s+DE\s+(\d{4})/i.exec(flat);
  let cutDate = null;
  if (cutM) {
    const mo = MONTHS[stripAccents(cutM[2]).toLowerCase()];
    if (mo) cutDate = makeISO(Number(cutM[3]), mo, Number(cutM[1]));
  }
  const perM = /RESUMEN DEL\s+(\d{2}\/[A-Z]{3}\/\d{4})\s+AL\s+(\d{2}\/[A-Z]{3}\/\d{4})/i.exec(flat);
  const periodStart = perM ? parseDate(perM[1], { referenceYear }) : null;
  const periodEnd = perM ? parseDate(perM[2], { referenceYear }) : null;
  const clabeM = /CLABE Interbancaria\s+(\d{18})/i.exec(flat);
  const last4 = clabeM ? clabeM[1].slice(-4) : null;
  const openingM = /Saldo Anterior\s+\$([\d,]+\.\d{2})/i.exec(flat);
  const depositsM = /\(\+\)\s*\d+\s*Dep[oó]sitos\s+\$([\d,]+\.\d{2})/i.exec(flat);
  const withdrawalsM = /\(\s*-\s*\)\s*\d+\s*Retiros\s+\$([\d,]+\.\d{2})/i.exec(flat);
  const closingM = /SALDO AL\s+\d{1,2}\s+DE\s+[A-Z]+\s+DE\s+\d{4}\s+\$([\d,]+\.\d{2})/i.exec(flat);
  const opening = openingM ? parseAmount(openingM[1]) : null;
  let prevBalance = opening;
  const startIdx = lines.findIndex((l) => /^DETALLE DE OPERACIONES/i.test(l));
  const endIdx = startIdx >= 0 ? lines.findIndex((l, i) => i > startIdx && /^GRAFICO TRANSACCIONAL/i.test(l)) : -1;
  const slice = startIdx >= 0 ? lines.slice(startIdx + 1, endIdx > -1 ? endIdx : lines.length) : [];
  const skipRe = /^(?:ESTADO DE CUENTA AL|CLIENTE:|Registro Federal|Página:|Centro de Atenci|Ciudad de México:|Resto del país:|000191\.|DETALLE DE OPERACIONES|FECHA CONCEPTO|GRAFICO TRANSACCIONAL|\(Saldo Inicial|“Este documento)/i;
  const monthRe = /^(\d{2})\s+([A-Z]{3})\s+(.*)$/;
  const issues = [];
  const movements = [];
  let current = null;
  for (const line of slice) {
    if (!line || skipRe.test(line)) continue;
    const dm = monthRe.exec(line);
    const mo = dm ? MONTHS_UPPER[dm[2]] : null;
    if (dm && mo) {
      current = { day: Number(dm[1]), month: mo, parts: [dm[3]] };
    } else if (current) {
      current.parts.push(line);
    } else continue;
    if (/^\d{2}\s+[A-Z]{3}\s+SALDO ANTERIOR/i.test(line)) { current = null; continue; }
    const am = /([\d,]+\.\d{2})\s+([\d,]+\.\d{2})\s*$/.exec(line);
    if (!am) continue;
    const rawParts = current.parts.slice();
    const desc = cleanBanamexDescription(rawParts.join(' '));
    // Si la línea de cierre solo trae importes, no la usamos como descripción;
    // si trae texto (p. ej. "interbancaria MISMO DIA 300.00 502.00"), se conserva.
    let amount = parseAmount(am[1]);
    let newBal = parseAmount(am[2]);
    if (amount == null || newBal == null) { current = null; continue; }
    let signed = null;
    if (prevBalance != null) {
      const delta = round2(newBal - prevBalance);
      if (Math.abs(delta - amount) <= 0.011) signed = amount;
      else if (Math.abs(delta + amount) <= 0.011) signed = -amount;
      else if (Math.abs(delta) <= 0.005) { prevBalance = newBal; current = null; continue; } // exención / sin cambio real
    }
    if (signed == null) {
      const txt = rawParts.join(' ');
      signed = /PAGO RECIBIDO|DEP[OÓ]SITO|ABONO|TRANSFERENCIA RECIBIDA/i.test(txt) ? amount : -amount;
      issues.push({ field: 'movement', message: `No pude verificar el saldo de un movimiento del ${current.day}/${String(current.month).padStart(2, '0')}; lo clasifiqué por su descripción.` });
    }
    const year = inferYearForMonth(current.month, cutDate || periodEnd || `${referenceYear}-12-31`);
    const date = makeISO(year, current.month, current.day);
    if (date) {
      movements.push({
        date, description: desc, amount: round2(signed), balance: newBal,
        category: classifyDebitMovement(desc, signed, 'banamex'),
        sourceLine: redactLine(`${current.day}/${String(current.month).padStart(2, '0')} ${desc} ${signed < 0 ? '-' : '+'}$${Math.abs(signed).toFixed(2)}`),
      });
    }
    prevBalance = newBal;
    current = null;
  }
  return buildDebitResult({
    bankCode: 'banamex', product: 'MiCuenta', last4,
    periodStart, periodEnd, cutDate,
    openingBalance: opening,
    closingBalance: closingM ? parseAmount(closingM[1]) : null,
    totalIn: depositsM ? parseAmount(depositsM[1]) : null,
    totalOut: withdrawalsM ? parseAmount(withdrawalsM[1]) : null,
    movements, issues,
  });
}

// --- Nu: Cuenta Nu. Movimientos de una línea con signo explícito. ---
function parseNuDebit(text, referenceYear) {
  const flat = normalizeText(text);
  const lines = linesFromText(flat);
  const acctM = /Cuenta Nu:\s*(\d{6,})/i.exec(flat);
  const last4 = acctM ? acctM[1].slice(-4) : null;
  const perM = /Periodo:\s*del\s+(\d{1,2})\s+al\s+(\d{1,2})\s+([A-Za-zÁÉÍÓÚáéíóú]+)\s+(\d{4})/i.exec(flat);
  let periodStart = null; let periodEnd = null;
  if (perM) {
    const mo = MONTHS[stripAccents(perM[3]).toLowerCase()];
    if (mo) { periodStart = makeISO(Number(perM[4]), mo, Number(perM[1])); periodEnd = makeISO(Number(perM[4]), mo, Number(perM[2])); }
  }
  const openingM = /Saldo inicial\s+\$([\d,]+\.\d{2})/i.exec(flat);
  const closingM = /Saldo al generar este estado de cuenta\s+\$([\d,]+\.\d{2})/i.exec(flat) || /Saldo final\s+\$?([\d,]+\.\d{2})/i.exec(flat);
  const inM = /Dep[oó]sitos\s*\+\s*\$([\d,]+\.\d{2})/i.exec(flat);
  const outM = /Gastos\s*-\s*\$([\d,]+\.\d{2})/i.exec(flat);
  const movements = [];
  for (const line of lines) {
    const m = /^(\d{2})\s+([A-Z]{3})\s+(\d{4})\s+(.+?)\s+([+-])\s*\$\s*([\d,]+\.\d{2})\s*$/.exec(line);
    if (!m) continue;
    const mo = MONTHS_UPPER[m[2]];
    if (!mo) continue;
    const date = makeISO(Number(m[3]), mo, Number(m[1]));
    const amount = (m[5] === '-' ? -1 : 1) * parseAmount(m[6]);
    if (!date || amount == null) continue;
    const desc = m[4].replace(/\s+/g, ' ').trim();
    movements.push({
      date, description: desc, amount: round2(amount), balance: null,
      category: classifyDebitMovement(desc, amount, 'nu'),
      sourceLine: redactLine(line),
    });
  }
  return buildDebitResult({
    bankCode: 'nu', product: 'Cuenta Nu', last4,
    periodStart, periodEnd, cutDate: periodEnd,
    openingBalance: openingM ? parseAmount(openingM[1]) : null,
    closingBalance: closingM ? parseAmount(closingM[1]) : null,
    totalIn: inM ? parseAmount(inM[1]) : null,
    totalOut: outM ? parseAmount(outM[1]) : null,
    movements, issues: [],
  });
}

/** Parsea un estado de débito (BBVA Libretón/Cuenta Digital, Banamex MiCuenta o Cuenta Nu). */
export function parseDebitStatementText(rawText, opts = {}) {
  const text = normalizeText(rawText);
  const referenceYear = opts.referenceYear || new Date().getFullYear();
  if (!text || text.length < 20) {
    return { ok: false, error: { code: 'insufficient_text', message: 'El PDF no contiene texto suficiente para leerlo. Puede ser una imagen escaneada o un PDF vacío.' }, parserVersion: DEBIT_PARSER_VERSION };
  }
  let res = null;
  if (/Cuenta Nu\s*:/i.test(text) && /Detalle de movimientos en tu cuenta/i.test(text)) res = parseNuDebit(text, referenceYear);
  else if (/Libret[oó]n\s+B[aá]sico\s+Cuenta\s+Digital/i.test(text) && /Detalle de Movimientos Realizados/i.test(text)) res = parseBbvaDebit(text, opts.layout, referenceYear);
  else if (/DETALLE DE OPERACIONES/i.test(text) && /RESUMEN GENERAL/i.test(text)) res = parseBanamexDebit(text, referenceYear);
  if (!res) {
    return { ok: false, error: { code: 'unsupported_debit', message: 'No reconocí este formato de estado de débito. Por ahora leo BBVA (Libretón/Cuenta Digital), Banamex (MiCuenta) y Nu (Cuenta Nu).' }, parserVersion: DEBIT_PARSER_VERSION };
  }
  if (!res.movements || !res.movements.length) {
    return { ok: false, error: { code: 'debit_no_movements', message: 'Leí el estado, pero no encontré movimientos. Puede ser un formato nuevo o un PDF sin texto seleccionable.' }, parserVersion: DEBIT_PARSER_VERSION, bank: res.bank, account: res.account };
  }
  return res;
}

function startOfWeekISO(iso) {
  const d = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return iso;
  const dow = (d.getUTCDay() + 6) % 7; // lunes = 0
  return addDaysISO(iso, -dow);
}

/**
 * Analiza la actividad de las cuentas de débito importadas:
 *  - enlaza transferencias internas (salida de una cuenta + entrada de otra);
 *  - detecta ingreso semanal recurrente (solo depósitos con patrón, p. ej. Banorte);
 *  - separa gastos con débito/efectivo, pagos a tarjetas y transferencias;
 *  - trabaja con los últimos 30 días hasta el movimiento más reciente.
 */
export function analyzeDebitActivity(transactions, accounts, { todayISO = null } = {}) {
  const txs = (transactions || []).map((t) => ({ ...t, internal: false, transferGroup: null }));
  const outs = txs.filter((t) => t.amount < -0.005 && t.category === 'transfer_out');
  const ins = txs.filter((t) => t.amount > 0.005 && t.category === 'transfer_in');
  const used = new Set();
  for (const o of outs) {
    let best = null;
    for (const i of ins) {
      if (used.has(i.id) || i.accountId === o.accountId) continue;
      if (Math.abs(Math.abs(o.amount) - i.amount) > 0.01) continue;
      const dd = Math.abs(Date.parse(`${o.date}T00:00:00Z`) - Date.parse(`${i.date}T00:00:00Z`)) / 86400000;
      if (!Number.isFinite(dd) || dd > 3) continue;
      if (!best || dd < best.dd) best = { i, dd };
    }
    if (best) {
      const gid = `tr-${o.id}`;
      o.internal = true; o.transferGroup = gid;
      best.i.internal = true; best.i.transferGroup = gid;
      used.add(best.i.id); used.add(o.id);
    }
  }
  const dates = txs.map((t) => t.date).filter(Boolean).sort();
  const windowEnd = dates.length ? dates[dates.length - 1] : todayISO;
  const windowStart = windowEnd ? addDaysISO(windowEnd, -29) : null;
  const win = txs.filter((t) => !windowEnd || (t.date >= windowStart && t.date <= windowEnd));
  // Ingreso recurrente: solo movimientos categoría "income" (patrón Banorte/nómina).
  const incomeMap = new Map();
  for (const t of win) {
    if (t.category !== 'income' || t.amount <= 0) continue;
    const key = t.incomeKey || 'ingreso';
    if (!incomeMap.has(key)) incomeMap.set(key, { key, label: t.incomeLabel || 'Ingreso recurrente', weeks: new Map(), lastDate: null, count: 0 });
    const g = incomeMap.get(key);
    const wk = startOfWeekISO(t.date);
    g.weeks.set(wk, round2((g.weeks.get(wk) || 0) + t.amount));
    g.count += 1;
    if (!g.lastDate || t.date > g.lastDate) g.lastDate = t.date;
  }
  const incomeGroups = [];
  for (const g of incomeMap.values()) {
    const vals = [...g.weeks.values()];
    if (g.weeks.size < 2) continue; // un solo depósito no es patrón
    const low = Math.min(...vals); const high = Math.max(...vals);
    if (high > low * 1.35) continue; // monto demasiado variable: no lo usamos como ingreso fijo
    incomeGroups.push({ key: g.key, label: g.label, weeks: g.weeks.size, low: round2(low), high: round2(high), amount: round2(low), lastDate: g.lastDate, count: g.count });
  }
  incomeGroups.sort((a, b) => b.amount - a.amount);
  const income = incomeGroups.length ? {
    amount: round2(incomeGroups.reduce((s, g) => s + g.amount, 0)),
    low: round2(incomeGroups.reduce((s, g) => s + g.low, 0)),
    high: round2(incomeGroups.reduce((s, g) => s + g.high, 0)),
    weeks: Math.max(...incomeGroups.map((g) => g.weeks)),
    groups: incomeGroups,
    lastDate: incomeGroups.map((g) => g.lastDate).sort().pop(),
    label: incomeGroups[0].label,
  } : null;
  const sumBy = (pred) => round2(win.filter(pred).reduce((s, t) => s + Math.abs(t.amount), 0));
  const countBy = (pred) => win.filter(pred).length;
  const byCatMap = new Map();
  for (const t of win) {
    if (t.category !== 'purchase') continue;
    const c = t.subcategory || 'otros';
    byCatMap.set(c, round2((byCatMap.get(c) || 0) + Math.abs(t.amount)));
  }
  const byCategory = [...byCatMap.entries()].map(([category, amount]) => ({ category, amount })).sort((a, b) => b.amount - a.amount);
  const internalOut = win.filter((t) => t.internal && t.amount < 0);
  return {
    windowStart, windowEnd,
    incomeGroups, income,
    otherIncome: round2(win.filter((t) => t.amount > 0 && !t.internal && t.category !== 'income').reduce((s, t) => s + t.amount, 0)),
    otherIncomeCount: countBy((t) => t.amount > 0 && !t.internal && t.category !== 'income'),
    spending: {
      total: round2(sumBy((t) => t.category === 'purchase') + sumBy((t) => t.category === 'withdrawal') + sumBy((t) => t.category === 'fee')),
      purchases: sumBy((t) => t.category === 'purchase'),
      withdrawals: sumBy((t) => t.category === 'withdrawal'),
      fees: sumBy((t) => t.category === 'fee'),
      count: countBy((t) => ['purchase', 'withdrawal', 'fee'].includes(t.category)),
      byCategory,
    },
    cardPayments: { total: sumBy((t) => t.category === 'card_payment'), count: countBy((t) => t.category === 'card_payment') },
    internalTransfers: { total: round2(internalOut.reduce((s, t) => s + Math.abs(t.amount), 0)), count: internalOut.length },
    otherTransfersOut: { total: sumBy((t) => t.category === 'transfer_out' && !t.internal), count: countBy((t) => t.category === 'transfer_out' && !t.internal) },
    transactions: txs,
    accountsCount: (accounts || []).length,
  };
}

// ---------- Presupuesto semanal (Fase 1B) ----------

const DEBIT_COMMITMENT_SERVICES = /APPLE\.COM\/BILL|APPLE\s+ONE|GOOGLE\s*\*?\s*ONE|ELEVENLABS|NETFLIX|SPOTIFY|DISNEY\+?|HBO|PRIME\s+VIDEO|ICLOUD|YOUTUBE\s+PREMIUM|CHATGPT|OPENAI/i;
const DEBIT_COMMITMENT_INSURANCE = /SEGUROS?\s+BANAMEX|VIDAC|SEGURO\s+DE\s+MOTO|\bGNP\b|QUAILITAS|\bAXA\b|MAPFRE|ZURICH/i;

function commitmentLabelFor(description) {
  const d = stripAccents(String(description || '')).toUpperCase();
  if (/APPLE/.test(d)) return 'Apple.com/Bill';
  if (/GOOGLE/.test(d)) return 'Google One';
  if (/ELEVENLABS/.test(d)) return 'ElevenLabs';
  if (/NETFLIX/.test(d)) return 'Netflix';
  if (/SPOTIFY/.test(d)) return 'Spotify';
  if (/ICLOUD/.test(d)) return 'iCloud';
  if (/BANAMEX|VIDAC/.test(d)) return 'Seguros Banamex';
  if (/MOTO/.test(d)) return 'Seguro de moto';
  if (/AUTO|SEGBBVA/.test(d)) return 'Seguro de auto';
  return 'Suscripción';
}

/** Cargos recurrentes que sí salen de débito/efectivo: van en C del presupuesto. */
export function detectDebitCommitments(transactions, windowStart = null, windowEnd = null) {
  const items = [];
  for (const t of transactions || []) {
    if (!t || t.internal || t.amount >= 0) continue;
    if (windowStart && t.date < windowStart) continue;
    if (windowEnd && t.date > windowEnd) continue;
    const desc = stripAccents(String(t.description || '')).toUpperCase();
    let matched = false;
    if (t.subcategory === 'seguro' && DEBIT_COMMITMENT_INSURANCE.test(desc)) matched = true;
    else if (t.subcategory === 'servicios' && DEBIT_COMMITMENT_SERVICES.test(desc)) matched = true;
    if (!matched) continue;
    const label = commitmentLabelFor(t.description);
    items.push({
      key: `debit|${label}|${t.bank || 'banco'}|${t.last4 || 'sin-terminacion'}`,
      label, description: t.description, amount: round2(Math.abs(t.amount)), date: t.date,
      bank: t.bank || null, last4: t.last4 || null, source: 'debito',
    });
  }
  return { total: round2(items.reduce((s, x) => s + x.amount, 0)), count: items.length, items };
}

/**
 * Presupuesto semanal automático:
 *   Disponible = ingreso semanal − ahorro − plan de tarjetas − compromisos de débito − gastos variables.
 * El ingreso y los gastos salen de analyzeDebitActivity; el plan, de buildPaymentPlan.
 * Los compromisos de débito detectados se sacan de los gastos variables para no contarlos dos veces.
 * Sin ingreso recurrente no se inventa presupuesto (hasIncome=false, weeks=[]).
 */
export function buildWeeklyBudget({ plan, cashflow, savingsRate = 0, goal = 'current', todayISO = null, excludedCommitments = [] } = {}) {
  const rate = [0, 10, 20, 30].includes(Number(savingsRate)) ? Number(savingsRate) : 0;
  const g = plan?.goals?.[goal] || plan?.goals?.current || { total: 0, weeks: 0, schedule: [] };
  const cf = cashflow || {};
  const hasIncome = !!(cf.income && cf.income.amount > 0);
  const allCommitments = detectDebitCommitments(cf.transactions || [], cf.windowStart || null, cf.windowEnd || null);
  // Compromisos que la persona descartó (“no es mío”): dejan de apartarse como fijos,
  // pero su cargo sigue dentro de los gastos variables (no desaparece de la caja).
  const excluded = new Set((excludedCommitments || []).filter((k) => typeof k === 'string'));
  const keptItems = allCommitments.items.filter((it) => !excluded.has(it.key));
  const commitments = {
    total: round2(keptItems.reduce((s, x) => s + x.amount, 0)),
    count: keptItems.length,
    items: keptItems,
  };
  const spendingTotal = cf.spending?.total ?? 0;
  const variableTotal = round2(Math.max(0, spendingTotal - commitments.total));
  // La ventana de caja son 30 días: paso a promedio semanal.
  const commitmentsWeekly = round2(commitments.total * 7 / 30);
  const variableWeekly = round2(variableTotal * 7 / 30);
  const planWeeks = g.weeks || 0;
  const weekCount = Math.max(2, Math.min(4, planWeeks));
  const baseISO = todayISO || plan?.updatedAt || new Date().toISOString().slice(0, 10);
  const weeks = [];
  if (hasIncome) {
    for (let i = 0; i < weekCount; i++) {
      const sched = g.schedule?.[i] || null;
      const startISO = sched?.startISO || addDaysISO(baseISO, i * 7);
      const endISO = sched?.endISO || addDaysISO(baseISO, i * 7 + 6);
      const income = round2(cf.income.amount);
      const savings = round2(income * rate / 100);
      const cardPayment = round2(sched?.amount || 0);
      const available = round2(income - savings - cardPayment - commitmentsWeekly - variableWeekly);
      weeks.push({ index: i + 1, startISO, endISO, income, savings, cardPayment, commitments: commitmentsWeekly, variableSpending: variableWeekly, available });
    }
  }
  const totals = {
    income: round2(weeks.reduce((s, w) => s + w.income, 0)),
    savings: round2(weeks.reduce((s, w) => s + w.savings, 0)),
    cardPayment: round2(weeks.reduce((s, w) => s + w.cardPayment, 0)),
    commitments: round2(weeks.reduce((s, w) => s + w.commitments, 0)),
    variableSpending: round2(weeks.reduce((s, w) => s + w.variableSpending, 0)),
    available: round2(weeks.reduce((s, w) => s + w.available, 0)),
  };
  return {
    goal, savingsRate: rate, hasIncome, weeks, weekCount,
    commitments: { ...commitments, weekly: commitmentsWeekly },
    variableSpending: { total: variableTotal, weekly: variableWeekly },
    plan: { goal, total: g.total || 0, weeks: planWeeks, cardCount: g.cardCount || 0, schedule: g.schedule || [] },
    totals,
    income: cf.income || null,
    windowStart: cf.windowStart || null,
    windowEnd: cf.windowEnd || null,
  };
}
