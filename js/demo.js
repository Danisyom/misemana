// Datos de ejemplo para la Fase 1A. Son ficticios: sirven para conocer la app
// antes de importar un estado real. Se generan con fechas relativas a hoy para
// que "vence en N días" tenga sentido en cualquier momento.
import { formatSpanishDate } from './parser.js';

function pad(n) { return String(n).padStart(2, '0'); }

export function localISO(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function addDaysISO(iso, n) {
  const d = new Date(`${iso}T12:00:00`);
  d.setDate(d.getDate() + n);
  return localISO(d);
}

export const DEMO_CARD = { bank: 'bbva', last4: '4821' };

export function buildDemoText(today = new Date()) {
  const todayISO = localISO(today);
  const cut = addDaysISO(todayISO, -14);
  const due = addDaysISO(todayISO, 12);
  const periodStart = addDaysISO(cut, -29);
  const duePayment = addDaysISO(todayISO, -8); // un pago reciente, dentro del ciclo
  const dayLabel = (iso) => {
    const d = new Date(`${iso}T12:00:00`);
    const months = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
    return `${pad(d.getDate())} ${months[d.getMonth()]}`;
  };
  return [
    'BBVA México',
    'Estado de cuenta — Tarjeta de crédito',
    'BBVA Azul',
    'Titular: USUARIO DE EJEMPLO',
    'Tarjeta terminación: •••• 4821',
    `Periodo: del ${formatSpanishDate(periodStart)} al ${formatSpanishDate(cut)}`,
    `Fecha de corte: ${formatSpanishDate(cut)}`,
    `Fecha límite de pago: ${formatSpanishDate(due)}`,
    '',
    'RESUMEN DEL ESTADO DE CUENTA',
    'Saldo anterior: $17,850.00',
    'Pagos y abonos: $1,500.00',
    'Compras y cargos: $2,600.00',
    'Intereses ordinarios: $412.40',
    'Comisión por manejo de cuenta: $0.00',
    'Saldo al corte: $19,362.40',
    'Pago mínimo: $1,800.00',
    'Pago para no generar intereses: $19,362.40',
    'Límite de crédito: $32,000.00',
    'Tasa de interés anual: 72.50%',
    '',
    'CARGOS A MESES SIN INTERESES',
    'Descripción                 Avance       Cuota          Meses',
    'LAPTOP LENOVO IDEAPAD      08 de 12     $700.00        12',
    '',
    'MOVIMIENTOS DEL PERIODO',
    `${dayLabel(duePayment)}  PAGO RECIBIDO GRACIAS          $1,500.00`,
    '15 nov  SMART FIT BLACK                $749.00',
    '18 nov  SEGURO MOTO GNP                $416.67',
    '22 nov  SUPERMERCADO DEL VALLE         $1,238.40',
    '28 nov  RESTAURANTE EL CAMINO          $482.00',
    '',
    'Este es un estado de cuenta de ejemplo con fines de demostración.',
    'Los datos, montos y comercios son ficticios.',
  ].join('\n');
}

/** Un segundo ejemplo (Nu) para pruebas del lector. */
export function buildDemoNuText(today = new Date()) {
  const todayISO = localISO(today);
  const cut = addDaysISO(todayISO, -9);
  const due = addDaysISO(todayISO, 16);
  const start = addDaysISO(cut, -30);
  return [
    'Nu México',
    'Estado de cuenta de tarjeta de crédito Nu',
    'Tarjeta Nu terminación 7712',
    `Periodo: del ${formatSpanishDate(start)} al ${formatSpanishDate(cut)}`,
    `Fecha de corte: ${formatSpanishDate(cut)}`,
    `Fecha límite de pago: ${formatSpanishDate(due)}`,
    '',
    'RESUMEN',
    'Saldo anterior: $7,120.50',
    'Pagos y abonos: $600.00',
    'Compras y cargos: $1,900.00',
    'Intereses: $0.00',
    'Comisiones: $0.00',
    'Saldo al corte: $8,420.50',
    'Pago mínimo: $420.00',
    'Pago para no generar intereses: $8,420.50',
    'Límite de crédito: $15,000.00',
    '',
    'CARGOS A MESES SIN INTERESES',
    'AUDÍFONOS JBL               03 de 06     $450.00        06',
    '',
    'MOVIMIENTOS DEL PERIODO',
    '05 dic  PAGO RECIBIDO                   $600.00',
    '12 dic  SMART FIT BLACK                $749.00',
  ].join('\n');
}
