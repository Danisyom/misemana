# Mi Semana — Fase 1A

**Tu deuda, en claro.** App web instalable (PWA) para Android que lee un estado de cuenta de crédito en PDF (Nu o BBVA) directamente en tu teléfono y arma tu situación de deuda: saldo, corte, próximo pago, intereses, MSI y cargos recurrentes. Sin capturar datos, sin contraseñas bancarias y sin subir el PDF a internet.

**Enlace:** https://danisyom.github.io/misemana/
**Repositorio:** https://github.com/Danisyom/misemana

## Qué hace esta fase

- **Importa un PDF de crédito** (Nu o BBVA) en el teléfono. Los PDFs con texto se procesan localmente con PDF.js; si el PDF está protegido, pide la contraseña solo para abrirlo y no la guarda.
- **Extrae con fuente:** banco, tarjeta (últimos 4), periodo, corte, fecha límite, saldo al corte, pago para no generar intereses, pago mínimo, intereses, comisiones, pagos, límite de crédito, tasa, saldo anterior.
- **Reconstruye MSI:** detecta los cargos a meses sin intereses, el avance "X de Y", la cuota y calcula las cuotas futuras.
- **Detecta cargos recurrentes candidatos** (Smart Fit, seguros, suscripciones) y los confirma como recurrentes cuando aparecen en más de un estado.
- **"Tu situación":** deuda total estimada (saldo del estado + cuotas MSI por cargar), próximos pagos, intereses del periodo, MSI y cargos recurrentes. Cada cifra muestra su fuente, fecha y sello: Leído / Inferido / Estimado / Calculado / Corregido / Falta.
- **Memoria local:** registro de eventos (importaciones, correcciones, exportaciones, etc.).
- **Respaldo:** exportar e importar un JSON con tarjetas, estados, MSI y eventos. Se puede fusionar o reemplazar. No incluye PDFs.
- **Datos de ejemplo** para conocer la app sin usar estados reales.
- **Funciona sin internet** después de la primera carga (service worker). La importación de PDFs también es local.

## Qué no hace todavía

- No lee estados de **débito**, ni de Banamex o Revolut. Eso llega en la Fase 1B.
- No construye todavía el presupuesto automático de caja, el plan semanal de pagos ni la conciliación entre débito y crédito.
- No hay IA en la nube en esta fase: la lectura es local y determinista.
- No hay conexión automática con bancos ni se piden credenciales.
- No interpreta capturas o fotos: por ahora solo PDFs con texto. Si un PDF es una imagen escaneada, lo avisa y no inventa datos.

## Cómo usarla en el teléfono

1. Abre https://danisyom.github.io/misemana/ en Chrome (Android).
2. Menú ⋮ → **Agregar a pantalla de inicio** / **Instalar app**.
3. Entra y toca **Probar con datos de ejemplo** para conocerla, o **Importar estado de cuenta (PDF)** con un estado real de crédito de Nu o BBVA.
4. Revisa lo que encontró, corrige lo que haga falta y toca **Guardar estado**.

Puedes importar varios estados (de la misma tarjeta en meses distintos o de varias tarjetas). Los estados más recientes alimentan "Tu situación"; los anteriores quedan en el historial y ayudan a confirmar cargos recurrentes.

## Privacidad

- El PDF se procesa en tu teléfono; **no se sube a ningún servidor** y **no se guarda**.
- Solo se conservan los campos extraídos, los MSI, los cargos recurrentes y las líneas de fuente (redactadas).
- No se piden credenciales bancarias ni número completo de tarjeta.
- El respaldo no incluye los PDFs originales. En esta versión no va cifrado; guárdalo en un lugar seguro.
- Puedes borrar todos tus datos desde **Ajustes**. Los datos de ejemplo se pueden quitar desde el aviso superior.

## Estructura

- `index.html`, `styles.css` — interfaz.
- `js/app.js` — estado, vistas, importación, respaldo y acciones.
- `js/parser.js` — lector local de estados de cuenta y cálculos (probado con pruebas unitarias).
- `js/pdf-text.js` — extracción de texto con PDF.js local.
- `js/db.js` — IndexedDB (tarjetas, estados, eventos).
- `js/demo.js` — generador de estados ficticios.
- `vendor/pdfjs/` — PDF.js 4.10.38 (Apache 2.0, ver `vendor/pdfjs/LICENSE`).
- `sw.js`, `manifest.webmanifest`, `icons/` — PWA instalable y offline.

## Lo que sigue

**Fase 1B:** estados de débito, resto de bancos, presupuesto automático de caja, conciliación, plan semanal de pagos, MSI reconstruidos y contratos detectados. Después: rutinas (Excel), APK con recordatorios y notificaciones, fotos, IA que entiende tu situación y, más adelante, evaluación de open banking.

Hecho para usarse en el teléfono, sin publicidad y sin venta de datos.
