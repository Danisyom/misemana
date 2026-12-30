// Extracción de texto de un PDF en el teléfono, con PDF.js local.
// No se sube el PDF a ningún servidor y no se guarda: solo devolvemos texto.
import * as pdfjsLib from '../vendor/pdfjs/pdf.min.mjs';

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL('../vendor/pdfjs/pdf.worker.min.mjs', import.meta.url).href;

const CMAP_URL = new URL('../vendor/pdfjs/cmaps/', import.meta.url).href;
const STANDARD_FONTS_URL = new URL('../vendor/pdfjs/standard_fonts/', import.meta.url).href;

export function isPasswordError(err) {
  return !!err && (err.name === 'PasswordException' || /password/i.test(String(err.message || '')));
}

function itemsToLines(items) {
  const rows = [];
  for (const it of items) {
    if (!it || typeof it.str !== 'string' || !it.str.trim()) continue;
    const tr = it.transform || [1, 0, 0, 1, 0, 0];
    const x = Number(tr[4]) || 0;
    const y = Number(tr[5]) || 0;
    const fontSize = Math.abs(Number(tr[3]) || it.height || 10) || 10;
    const tolerance = Math.max(2, Math.min(4.5, fontSize * 0.35));
    let row = rows.find((r) => Math.abs(r.y - y) <= tolerance);
    if (!row) { row = { y, items: [] }; rows.push(row); }
    row.items.push({ x, str: it.str });
  }
  rows.sort((a, b) => b.y - a.y);
  return rows.map((r) => {
    const parts = r.items.sort((a, b) => a.x - b.x);
    let line = '';
    let prevX = null;
    for (const p of parts) {
      let s = p.str;
      if (prevX != null) {
        const gap = p.x - prevX;
        if (gap > 18 && !/\s$/.test(line) && !/^\s/.test(s)) line += '  ';
        else if (!/\s$/.test(line) && !/^\s/.test(s)) line += ' ';
      }
      line += s;
      prevX = p.x + Math.max(1, s.length * 4);
    }
    return line.replace(/\s+/g, ' ').trim();
  }).filter(Boolean);
}

// Igual que itemsToLines, pero conserva la x de cada texto: los estados de
// débito de BBVA traen CARGOS, ABONOS y SALDOS en columnas y sin la x no se
// puede saber si un monto entró o salió.
function itemsToRows(items) {
  const rows = [];
  for (const it of items) {
    if (!it || typeof it.str !== 'string' || !it.str.trim()) continue;
    const tr = it.transform || [1, 0, 0, 1, 0, 0];
    const x = Number(tr[4]) || 0;
    const y = Number(tr[5]) || 0;
    const fontSize = Math.abs(Number(tr[3]) || it.height || 10) || 10;
    const tolerance = Math.max(2, Math.min(4.5, fontSize * 0.35));
    let row = rows.find((r) => Math.abs(r.y - y) <= tolerance);
    if (!row) { row = { y, items: [] }; rows.push(row); }
    row.items.push({ x, str: it.str });
  }
  rows.sort((a, b) => b.y - a.y);
  return rows.map((r) => ({ y: r.y, items: r.items.sort((a, b) => a.x - b.x) }));
}

/**
 * Extrae texto de un PDF en memoria. Si está protegido, lanza un error
 * con nombre PasswordException (pdf.js) para que la app pida la contraseña.
 * @param {ArrayBuffer} arrayBuffer
 * @param {{password?: string}} options
 */
export async function extractPdfText(arrayBuffer, { password } = {}) {
  // Copia: pdf.js puede transferir/detachar el buffer al intentar abrirlo.
  // Así se puede reintentar con contraseña sin quedarnos con un buffer muerto.
  const data = new Uint8Array(arrayBuffer.slice(0));
  const params = {
    data,
    cMapUrl: CMAP_URL,
    cMapPacked: true,
    standardFontDataUrl: STANDARD_FONTS_URL,
    useSystemFonts: true,
    isEvalSupported: false,
  };
  if (password) params.password = password;
  const loadingTask = pdfjsLib.getDocument(params);
  let pdf;
  try {
    pdf = await loadingTask.promise;
  } catch (err) {
    // Aseguramos que el nombre sea el esperado aunque el error venga del worker.
    if (isPasswordError(err)) {
      const e = new Error('El PDF está protegido con contraseña.');
      e.name = 'PasswordException';
      throw e;
    }
    throw err;
  }
  try {
    const pageTexts = [];
    const layout = [];
    for (let p = 1; p <= pdf.numPages; p++) {
      const page = await pdf.getPage(p);
      const content = await page.getTextContent();
      const items = content.items || [];
      const lines = itemsToLines(items);
      pageTexts.push(lines.join('\n'));
      layout.push(itemsToRows(items));
    }
    return { text: pageTexts.join('\n'), pages: pdf.numPages, layout };
  } finally {
    try { await pdf.destroy(); } catch { /* noop */ }
  }
}

export async function getPdfPageCount(arrayBuffer, options = {}) {
  const res = await extractPdfText(arrayBuffer, options);
  return res.pages;
}
