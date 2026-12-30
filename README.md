# Mi Semana — Fase 1A + plan semanal (Fase 1B)

**Tu deuda, en claro.** App web instalable (PWA) para Android que lee un estado de cuenta de crédito en PDF (Nu o BBVA) directamente en tu teléfono y arma tu situación de deuda y tu plan semanal de pagos: saldo, corte, próximo pago, intereses, MSI, cargos recurrentes y cuánto pagar cada semana. Sin capturar datos, sin contraseñas bancarias y sin subir el PDF a internet.

**Enlace:** https://danisyom.github.io/misemana/
**Repositorio:** https://github.com/Danisyom/misemana

## Qué hace esta fase

- **Importa un PDF de crédito** (Nu o BBVA) en el teléfono. Los PDFs con texto se procesan localmente con PDF.js; si el PDF está protegido, pide la contraseña solo para abrirlo y no la guarda.
- **Extrae con fuente:** banco, tarjeta (últimos 4), periodo, corte, fecha límite, saldo al corte, pago para no generar intereses, pago mínimo, pago mínimo + diferidos a meses, intereses, IVA, comisiones, pagos, saldo anterior, límite de crédito, crédito disponible, saldo deudor total, saldo a meses y tasa de interés anual (sin IVA cuando el estado la publica así).
- **Reconstruye MSI:** detecta los cargos a meses sin intereses, el avance "X de Y", la cuota, el monto original y el saldo pendiente; calcula las cuotas futuras si el banco no publica el saldo.
- **Lee los escenarios de pago:** la tabla "Cuánto pagarías por tus compras regulares" (pago mínimo, 2 veces, 5 veces, pago para no generar intereses) con meses e intereses.
- **Detecta cargos recurrentes candidatos** (Smart Fit, seguros, suscripciones) y los confirma como recurrentes cuando aparecen en más de un estado.
- **"Tu situación":** deuda total estimada (saldo del estado + cuotas MSI por cargar), próximos pagos, intereses del periodo, MSI y cargos recurrentes. Cada cifra muestra su fuente, fecha y sello: Leído / Inferido / Estimado / Calculado / Corregido / Falta.
- **"Lo que debes saber" y "Entiende tu estado":** explicaciones locales y deterministas con tus cifras: opciones de pago, cuánto tardarías y cuánto pagarías de intereses si pagas solo el mínimo, desglose de intereses + IVA, uso de tu límite de crédito y glosario. Sin IA en la nube: no inventa datos.
- **Plan semanal de pagos (Fase 1B):** con tus últimos estados, calcula cuánto pagar esta semana y las siguientes hasta la fecha límite. Dos metas: **Al corriente** (pago mínimo + mensualidad MSI cuando el estado los separa) y **Sin intereses** (pago para no generar intereses + mensualidad MSI). Suma varias tarjetas, reparte el total en pagos parejos y muestra el desglose. Es una propuesta estimada: aún no registra pagos ni incluye compras posteriores al corte.
- **Memoria local:** registro de eventos (importaciones, correcciones, exportaciones, etc.).
- **Respaldo:** exportar e importar un JSON con tarjetas, estados, MSI y eventos. Se puede fusionar o reemplazar. No incluye PDFs.
- **Datos de ejemplo** para conocer la app sin usar estados reales.
- **Funciona sin internet** después de la primera carga (service worker). La importación de PDFs también es local.
- **Se actualiza sola (desde v0.2.1):** con internet, el service worker sirve primero la versión más reciente y guarda copia para cuando no hay red. La app busca actualizaciones al abrir y al volver a primer plano.

## Qué no hace todavía

- No lee todavía estados de **débito**, ni de Banamex o Revolut; eso es el siguiente bloque de la Fase 1B.
- No construye todavía el ingreso conservador ni el presupuesto automático de caja, ni concilia pagos entre débito y crédito. El plan semanal ya está, calculado con los estados de crédito.
- No hay IA conversacional en esta fase: las explicaciones son locales, deterministas y usan tus cifras; la IA que entiende tu situación llega en la Fase 4.
- No hay conexión automática con bancos ni se piden credenciales.
- No interpreta capturas o fotos: por ahora solo PDFs con texto. Si un PDF es una imagen escaneada, lo avisa y no inventa datos.

## Cómo usarla en el teléfono

1. Abre https://danisyom.github.io/misemana/ en Chrome (Android).
2. Menú ⋮ → **Agregar a pantalla de inicio** / **Instalar app**.
3. Entra y toca **Probar con datos de ejemplo** para conocerla, o **Importar estado de cuenta (PDF)** con un estado real de crédito de Nu o BBVA.
4. Revisa lo que encontró, corrige lo que haga falta y toca **Guardar estado**.

Puedes importar varios estados (de la misma tarjeta en meses distintos o de varias tarjetas). Los estados más recientes alimentan "Tu situación"; los anteriores quedan en el historial y ayudan a confirmar cargos recurrentes.

## Actualizaciones

La app se actualiza sola cuando hay internet: al abrirla o volver a ella descarga la versión más reciente y conserva una copia para funcionar sin conexión. Si ya tenías una versión anterior instalada y todavía ves la vieja:

1. Abre **https://danisyom.github.io/misemana/update.html** en el mismo navegador donde usas la app (Chrome o Edge).
2. La página dice “Actualizando Mi Semana…”, limpia la caché de la app y vuelve a abrirla. **No borra tus tarjetas, estados ni memoria.**
3. Comprueba en **Ajustes → Acerca de Mi Semana** que diga **App 0.3.0 · Lector local 1a-0.2**.

También puedes usar **Ajustes → Forzar actualización de la app** (hace lo mismo desde dentro de la app).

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

**Fase 1B (en curso):** ya está el plan semanal de pagos. Siguen estados de débito, ingreso conservador, presupuesto automático de caja, conciliación débito↔tarjeta, contratos detectados y el resto de bancos. Después: rutinas (Excel), APK con recordatorios y notificaciones, fotos, IA que entiende tu situación y, más adelante, evaluación de open banking.

Hecho para usarse en el teléfono, sin publicidad y sin venta de datos.
