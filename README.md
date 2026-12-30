# Mi Semana — Fase 1A + plan, caja, presupuesto, datos al día, conciliación, contratos y recordatorios (Fase 1B)

**Tu dinero, en claro.** App web instalable (PWA) para Android que lee estados de cuenta en PDF (crédito de Nu y BBVA; débito de BBVA, Banamex y Nu) directamente en tu teléfono y arma tu situación de deuda, tu plan semanal de pagos, tu caja (ingreso detectado, gastos, pagos a tarjetas y movimientos) y tu presupuesto semanal. Te dice **qué tan al día está tu información** (fechas de corte y antigüedad de cada dato), te permite actualizar el saldo de hoy de tus cuentas o marcar tarjetas como “ya pagué”, **te propone los pagos a tarjeta que detecta en tu débito**, te deja **confirmar o descartar contratos y suscripciones** y te muestra **recordatorios de pagos próximos o vencidos** al abrir la app. Sin capturar datos para importar, sin contraseñas bancarias y sin subir el PDF a internet.

**Enlace:** https://danisyom.github.io/misemana/
**Repositorio:** https://github.com/Danisyom/misemana

## Qué hace esta fase

- **Importa un PDF de crédito o de débito** en el teléfono. Crédito: Nu y BBVA. Débito: BBVA (Libretón / Cuenta Digital), Banamex (MiCuenta) y Nu (Cuenta Nu). Los PDFs con texto se procesan localmente con PDF.js; si el PDF está protegido, pide la contraseña solo para abrirlo y no la guarda. La app detecta sola si el estado es de crédito o de débito.
- **Extrae con fuente:** banco, tarjeta (últimos 4), periodo, corte, fecha límite, saldo al corte, pago para no generar intereses, pago mínimo, pago mínimo + diferidos a meses, intereses, IVA, comisiones, pagos, saldo anterior, límite de crédito, crédito disponible, saldo deudor total, saldo a meses y tasa de interés anual (sin IVA cuando el estado la publica así).
- **Reconstruye MSI:** detecta los cargos a meses sin intereses, el avance "X de Y", la cuota, el monto original y el saldo pendiente; calcula las cuotas futuras si el banco no publica el saldo.
- **Lee los escenarios de pago:** la tabla "Cuánto pagarías por tus compras regulares" (pago mínimo, 2 veces, 5 veces, pago para no generar intereses) con meses e intereses.
- **Detecta cargos recurrentes candidatos** (Smart Fit, seguros, suscripciones) y los confirma como recurrentes cuando aparecen en más de un estado.
- **"Tu situación":** deuda total estimada (saldo del estado + cuotas MSI por cargar), próximos pagos, intereses del periodo, MSI y cargos recurrentes. Cada cifra muestra su fuente, fecha y sello: Leído / Inferido / Estimado / Calculado / Corregido / Falta.
- **"Lo que debes saber" y "Entiende tu estado":** explicaciones locales y deterministas con tus cifras: opciones de pago, cuánto tardarías y cuánto pagarías de intereses si pagas solo el mínimo, desglose de intereses + IVA, uso de tu límite de crédito y glosario. Sin IA en la nube: no inventa datos.
- **Plan semanal de pagos (Fase 1B):** con tus últimos estados, calcula cuánto pagar esta semana y las siguientes hasta la fecha límite. Dos metas: **Al corriente** (pago mínimo + mensualidad MSI cuando el estado los separa) y **Sin intereses** (pago para no generar intereses + mensualidad MSI). Suma varias tarjetas, reparte el total en pagos parejos y muestra el desglose. Es una propuesta estimada: aún no registra pagos ni incluye compras posteriores al corte.
- **Caja (débito, Fase 1B):** nueva pestaña **Caja**. Con tus estados de débito detecta tu **ingreso semanal recurrente** (solo depósitos con patrón, p. ej. Banorte; si no hay patrón, no inventa), tus **gastos con débito/efectivo** por categoría, tus **pagos a tarjetas**, las **transferencias entre tus cuentas** (no cuentan como ingreso ni gasto) y las transferencias a terceros. Muestra cada cuenta con su saldo, periodo y todos sus movimientos clasificados.
- **Presupuesto semanal y compromisos (v0.5.0):** en **Caja** calcula cuánto te queda esta semana y la próxima: ingreso semanal − ahorro − plan de tarjetas − compromisos con débito − gastos variables estimados. Puedes elegir cuánto apartar (0%, 10%, 20% o 30% de tu ingreso; se guarda en tu teléfono). Verás el desglose de cada semana, un aviso si el plan y los gastos superan tu ingreso y la explicación de la fórmula. La sección **Compromisos y suscripciones** separa los cargos con débito (se apartan en el presupuesto) de los que se cobran con tarjeta (ya están dentro de tu deuda y tu plan; no se suman otra vez). Son candidatos detectados por patrón, no contratos confirmados. Sin ingreso recurrente no se inventa presupuesto. En **Situación** aparece un resumen de "esta semana".
- **Datos al día (v0.6.0):** la app no se conecta al banco, así que no presenta un dato al corte como si fuera de hoy. En Situación, Caja y Plan hay una tarjeta de frescura con las fechas de tus estados y cuántos días tienen (p. ej. “Tarjetas: cortes hasta el 21 dic 2026 (hace 8 días) · Débito: movimientos hasta el 11 dic 2026 (hace 18 días)”), y el botón **Importar estado nuevo**. Cada cuenta de débito muestra **saldo al corte** con su fecha y antigüedad (ya no dice “saldo final”); si quieres el de hoy, ábrela y toca **Actualizar saldo de hoy**: escribes el saldo que ves en tu banco y se guarda como **saldo actual (según ti)** con la fecha de hoy. Es opcional, se puede quitar y no cambia movimientos, presupuesto ni plan. En **Plan**, cada tarjeta tiene **Ya pagué esta tarjeta**: al confirmarlo, la tarjeta deja de contar en el plan semanal y en el presupuesto, con botón **Deshacer “ya pagué”**. En Situación, Plan y Deudas esa tarjeta aparece como **Pagado**.
- **Conciliación de pagos detectados (v0.7.0):** la app revisa los movimientos que tus estados de débito marcan como **pago a tarjeta** y, si son **posteriores al corte** de una tarjeta y el monto **coincide (±$1)** con el pago del periodo **según la meta elegida** (en Al corriente vale el mínimo o el total; en Sin intereses, solo el total), te lo propone en **Plan → Pagos detectados en tu débito**. Tú decides: **Aplicar a la tarjeta** (deja de contar en el plan y el presupuesto, con la fuente y la fecha del pago) o **No corresponde** (no se vuelve a proponer). Si varias tarjetas coinciden, eliges; si la descripción trae la terminación de la tarjeta, se usa. Un pago ya aplicado no se vuelve a proponer para otra tarjeta. Puedes **deshacer** el pago aplicado en la tarjeta; al deshacerlo, la propuesta vuelve a aparecer. Caja muestra un aviso cuando hay pagos por conciliar y Situación un aviso en el plan. No toma transferencias interbancarias a tu nombre, ni pagos anteriores al corte, ni montos distintos al del plan (esos se pueden marcar con “ya pagué” a mano).
- **Contratos y recordatorios (v0.8.0):** en **Caja → Compromisos y suscripciones** cada cargo detectado (débito o tarjeta) tiene **Confirmar** y **No es mío**. Confirmar lo marca **Confirmado**; “No es mío” lo oculta y lo guarda en **Descartados (N)** con **Restablecer**. En Situación, los recurrentes confirmados aparecen con “Confirmado por ti” y los descartados no se muestran. Si descartas un compromiso **con débito**, deja de apartarse como fijo y su cargo pasa a **gastos variables** (el dinero sigue en tu caja; el disponible total no cambia). Un compromiso con débito confirmado muestra su **próximo cargo estimado** (~un mes después del último cargo visto; es un cálculo, no una fecha del banco). En **Situación** hay una tarjeta **Recordatorios de pago** con las tarjetas que vencen en los próximos 14 días o ya vencieron, su monto según la meta (Al corriente o Sin intereses) y un enlace a Plan; al marcar una tarjeta como pagada, su recordatorio desaparece. Las decisiones se guardan en el teléfono y en el respaldo/fusión. Los recordatorios **se ven al abrir la app**; todavía no suenan con la app cerrada.
- **Memoria local:** registro de eventos (importaciones, correcciones, exportaciones, etc.).
- **Respaldo:** exportar e importar un JSON con tarjetas, estados, cuentas de débito, movimientos, saldo actual, tarjetas marcadas como pagadas, pagos detectados descartados, decisiones de contratos, preferencia de ahorro (0–30%), MSI y eventos. Se puede fusionar o reemplazar. No incluye PDFs. Al fusionar se conserva el saldo actual más reciente y se unen los pagos marcados, los descartados y las decisiones de contratos (gana la más reciente).
- **Datos de ejemplo** para conocer la app sin usar estados reales.
- **Funciona sin internet** después de la primera carga (service worker). La importación de PDFs también es local.
- **Se actualiza sola (desde v0.2.1):** con internet, el service worker sirve primero la versión más reciente y guarda copia para cuando no hay red. La app busca actualizaciones al abrir y al volver a primer plano.

## Qué no hace todavía

- No lee todavía estados de crédito de Banamex ni de Revolut (Banamex solo se lee en débito). El ingreso detectado, los gastos, el plan de pagos, el presupuesto semanal, los compromisos detectados y confirmados, la conciliación de pagos detectados, los recordatorios de pago dentro de la app y el enlace de transferencias internas ya están.
- **No se conecta al banco:** la deuda, los gastos, el ingreso y el plan se actualizan cuando importas un estado más reciente; lo que pasó después del corte no se conoce. **Saldo actual**, **“ya pagué”** y la **confirmación de contratos** son declaraciones tuyas, con fecha, que la app no verifica con el banco; “ya pagué” supone el periodo completo (si fue pago parcial, no marques la tarjeta). La conciliación propone solo pagos que el estado de débito marca como pago a tarjeta, posteriores al corte y con monto igual (±$1) al del periodo; no detecta pagos parciales ni combinados. Los contratos se detectan por patrón; la frecuencia se estima mensual y el próximo cargo de un compromiso con débito es un cálculo (~1 mes después del último cargo); las suscripciones con tarjeta no muestran fecha estimada. Los recordatorios **se ven al abrir la app**: no hay notificaciones con la app cerrada; el **APK con notificaciones locales** no se pudo compilar en este entorno (sin Java/Android SDK) y queda para un build en la nube o con el toolchain instalado. Tener saldos y movimientos en tiempo real automáticamente requeriría conexión bancaria (open banking), que quedó **en pausa por costo** (los agregadores suelen cobrar planes empresariales; no se agregará un gasto fijo mientras haya deuda).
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
3. Comprueba en **Ajustes → Acerca de Mi Semana** que diga **App 0.8.0 · Lector local 1a-0.2**.

También puedes usar **Ajustes → Forzar actualización de la app** (hace lo mismo desde dentro de la app).

## Privacidad

- El PDF se procesa en tu teléfono; **no se sube a ningún servidor** y **no se guarda**.
- **No hay servidor central ni cuentas de usuario.** Cada persona importa sus propios estados dentro de su app; los datos no se envían al desarrollador ni a terceros.
- Solo se conservan los campos extraídos, los MSI, los cargos recurrentes, las líneas de fuente (redactadas) y, si importas estados de débito, los movimientos (fecha, descripción, monto y categoría) para tu caja.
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

**Fase 1B (en curso):** ya están el plan semanal de pagos, la caja (débito, ingreso detectado, gastos y movimientos), el presupuesto semanal con compromisos detectados, los datos al día (frescura, saldo actual y “ya pagué”), la conciliación de pagos detectados en el débito y la confirmación de contratos con recordatorios de pago dentro de la app. Sigue el APK con notificaciones locales (Fase 2; requiere un entorno con Java/Android SDK o un build en la nube), más formatos de banco y el manejo de pagos parciales. Después: rutinas (Excel), fotos, IA que entiende tu situación y, más adelante, open banking si aparece un plan de costo accesible (hoy queda en pausa).

Hecho para usarse en el teléfono, sin publicidad y sin venta de datos.
