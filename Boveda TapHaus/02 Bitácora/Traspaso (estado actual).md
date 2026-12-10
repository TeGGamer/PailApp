---
tags: [bitacora, traspaso]
actualizado: 2026-11-24
copia_de: claude/TRASPASO-calculadora-2026-11-23.md (proyecto) y Paila/docs/TRASPASO-siguiente-chat.md
---
> [!info] La nota que lee cada chat nuevo
> Se actualiza al cerrar cada lote. Ver también [[Plan paso 1 global]], [[Registro de decisiones]] y [[Pendientes]].

# Traspaso: Bitácora de Olla (para el siguiente chat)

Fecha: 23-nov-2026, actualizado el 24-nov a las 15:30 (lote 1 del paso global). Léelo completo antes de tocar código.

**Dónde viven los documentos:** desde el 24-nov, este traspaso y [[Plan paso 1 global]] están en el proyecto «TapHause Mobil» (se recuperaron del proyecto anterior). Hay copia en `Paila\docs\TRASPASO-siguiente-chat.md`.

## Proyecto
- **Qué es:** «Bitácora de Olla», la calculadora cervecera de TapHaus. Su dueño es Deivis, de Medellín.
- **Carpeta en el PC:** `D:\Claude\Taphaus Proyect\taphause organizado\Paila`.
- **Stack:**
  - Next.js 16 con exportación estática (`out/`).
  - Motor de referencia en TypeScript: `lib/brewing/*.ts`.
  - Motor en Rust compilado a WASM (`motor/`). Se usa cuando carga; si no, se usa el de TS.
  - App Tauri 2 en `src-tauri/`.
- **Dos páginas:** `/` es Sencillo y `/pro/` es Pro. Comparten las recetas en localStorage.
- **Verificar todo:** `npm run verificar` corre typecheck, lint, 204 pruebas TS, 17 pruebas Rust y build.
  - Si cambias un cálculo, cámbialo en TS **y** en Rust.
  - Regenera los vectores con `npx tsx scripts/vectores/todos.ts` (también exporta `motor/datos/*.json`).
  - Recompila el WASM con `node scripts/compilar-motor.mjs`.
  - **Ojo:** el motor Rust no conoce los campos que solo usa la interfaz y no los devuelve al escalar. Por eso `escalarReceta` (en `calculos.ts`) los copia de vuelta: lista `CAMPOS_SOLO_INTERFAZ`. Si agregas otro campo así, súmalo ahí.
- **Probar en el celular:** `npm run dev` (puerto 3002). Deivis abre `http://<ip-del-PC>:3002` desde el teléfono.
- **Cómo le gusta trabajar a Deivis:**
  - Explicaciones cortas y escaneables, pensadas para alguien con TDA.
  - En los cambios grandes, primero una propuesta por lotes que él aprueba con «sí 1, 2… no 3».
  - Pasos numerados.
  - Respuestas en español.
- **Antes de pisar archivos:** respaldar lo reemplazado en `Paila\respaldo-<fecha>`.

## Hecho el 24-nov: lote 1 del paso global, región y moneda (respaldo en `respaldo-2026-11-24b`)
- **«¿Dónde cocinas?»:** la primera vez (o si no hay región guardada) sale un diálogo con 13 países, la moneda y la casilla «Vendo mi cerveza». Marca el país según el idioma del navegador. Se cambia desde el botón del pie («Colombia · COP · cambiar»).
  - Código: `components/bitacora/region.tsx` (`ProveedorRegion`, `useRegion`, `RegionFija` para pruebas, `BotonRegion`).
  - Se guarda en `taphaus_bitacora_region_v1` (una por dispositivo; la comparten Sencillo y Pro; entra en el respaldo completo).
- **`lib/regiones/`:**
  - `monedas.ts`: 11 monedas con `Intl.NumberFormat` y el formato del país (`formatearDinero`).
  - `paises.ts`: países, moneda y locale por defecto. Solo Colombia tiene paquete.
  - `colombia.ts`: el paquete Colombia. Reúne precios de planta, tarifas, zonas y aguas de acueducto. Los datos siguen en sus archivos de siempre porque el motor Rust y los vectores los leen de ahí.
  - `region.ts`: `usaPreciosCatalogo` (solo Colombia **y** COP), `defectosPlantaRegion`, `sinPreciosCatalogo` y `quitarPreciosNuevos`.
  - `costeo-moneda.ts`: `costearLoteEnMoneda`.
- **Decisión de Deivis: se mantiene `costoKgCop`** y todos los campos «…Cop». Ahora significan «en la moneda elegida». No hubo migración, y Rust, los vectores y lo guardado quedan iguales. Cambiar de moneda **no** convierte precios: el diálogo lo avisa.
- **El motor no se tocó (ni TS ni Rust ni WASM).** `costearLoteEnMoneda` hace tres cosas:
  1. Multiplica los campos «…Cop» por `factorMotor` (= 500 / redondeo del precio de la moneda; COP 1, USD 1000, MXN 100…) y divide la respuesta. En COP da idéntico (hay prueba).
  2. Si el sobre de levadura tiene precio escrito, o no hay paquete Colombia, costea como ladrillo con el precio por gramo equivalente.
  3. Sin «Vendo», los impuestos van en 0 %.
- **Precios fuera de Colombia (o con otra moneda):** el catálogo no trae precios.
  - Ejemplos, plantilla Pale Ale y BeerXML llegan con precio 0.
  - Toda malta o lúpulo que entra a la receta (agregar, consejo, Alquimista) queda en 0. Lo hace `quitarPreciosNuevos` en `actualizarRecetaActiva`.
  - Los valores de ejemplo de planta (gas, limpieza, empaque, CO₂, azúcar, ladrillo) arrancan en 0.
- **Campo nuevo `planta.precioSobreLevaduraCop`** (null = catálogo en Colombia, 0 fuera). Va en Costos, junto a Sobre/Ladrillo.
- **Impuestos apagados por defecto,** también en Colombia. «Vendo mi cerveza» los prende:
  - En Colombia, con 48/19/8 %, Bar propio, la nota legal y «Volver a las tarifas de Colombia».
  - En los demás países, con «Impuesto a la cerveza (si hay)» y «IVA o impuesto a la venta» en 0 %, y una nota genérica.
- **Decimales y etiquetas de plata** según la moneda: Costos y Receta («Precio (MXN/kg)»).
- **Pruebas nuevas:** `pruebas/region.test.ts` (16). `planta-2.test.ts` pinta Costos con Colombia y «Vendo».
- **Probado a 390×844** con Playwright: primera vez, México, sobre en MXN con decimales, Vendo, cambio a Colombia, botón del pie y malta nueva sin precio en MX. No hubo errores de consola ni scroll lateral.

## Ojo: trabajo del 24-nov de madrugada sin anotar
Existe `respaldo-2026-11-24` (bitacora-app, calculadora-maceracion, constructor-receta, dia-olla, normalizar, receta-nueva y pruebas), hecho hacia las 04:30. Ese cambio no quedó en este traspaso. El plan menciona «momento» en las adiciones, que puede ser eso.

## Hecho el 23-nov por la tarde (respaldo en `respaldo-2026-11-23e`)

### Día de olla con avisos (macerado + hervor)
- **Lógica pura nueva:** `lib/brewing/dia-olla.ts`.
  - Macerado: medir el pH a los 15 min y fin del macerado.
  - Si se corrige antes de los 30 min, vuelve a pedir medir 10 min después. Pasado el minuto 30 ya no se corrige: se anota para el próximo lote.
  - Pasos del lavado: acidificar el agua de lavado solo si hace falta, parar de recoger por encima de pH 5.8 o por debajo de 1.010, y litros y densidad antes de hervir.
  - Medir el pH en la olla solo en estilos agriados en olla (Gose, Berliner, Lichtenhainer, Straight Sour, Catharina).
  - `fmtDosis`: una sola regla de decimales para las dosis en toda la app.
- **Química del agua compartida:** `lib/brewing/quimica-receta.ts`. Hace lo mismo que la pestaña Agua.
- **Tarjeta y motor del macerado:** `components/bitacora/reloj-macerado.tsx`.
  - Botón «Empasté» y la lista de sales y ácido para el agua del empaste (en Pro, o si hay sales fijadas).
  - Panel para medir el pH con − y +: corrige la temperatura de la muestra y da la dosis en dos tandas usando `corregirPhMedido`.
  - Lo que se mide y se echa queda en `correccionesLote`, con la hora.
  - Estado en localStorage: `taphaus_bitacora_macerado_v1`. Se cierra solo al arrancar el hervor de la misma receta.
- **Cronómetro del hervor:** `cronometro-hervor.tsx`.
  - Cada evento trae `cuando` («minuto 60 de 90»).
  - El FWH es un evento («Primer mosto», a los 0 segundos) que se confirma con «Echado».
  - Las otras adiciones (`receta.adicionesHervor`) suenan en su minuto.
  - Aviso previo 2 min antes, con un pitido suave.
  - Repetición cada minuto, hasta 3 veces, si no se confirma.
  - Sonidos distintos por tipo (`sonarAlarma(conSonido, tipo)`).
- **Franja común arriba:** `FranjaAvisos`, en `cronometro-hervor.tsx`.
  - Recibe tareas de los dos motores con `publicarTareas`.
  - Botón grande, «En 2 min» para posponer y «+N más».
  - Ya no tapa toda la cabecera.
- **Montaje:** `MotorHervorAislado`, en `bitacora-app.tsx`, monta el motor del macerado, el del hervor y la franja.
- **Receta, campos nuevos opcionales:** `minutosMacerado` (60), `midePh` (true) y `adicionesHervor`. Los normaliza `normalizar.ts`.
- **Editor de otras adiciones:** `components/bitacora/adiciones-hervor.tsx`, debajo de los lúpulos. Es un plegable.
- **Pruebas nuevas:** `pruebas/dia-olla.test.ts`.

### Arreglos y diseño (los que Deivis aprobó)
- **Lúpulos:** el catálogo tiene `rol` (amargor, aroma o doble). El Magnum es el único de amargor y entra al arranque del hervor.
- **Campo numérico (QA 25):** si escribes algo fuera de rango dice «El mínimo es 5 L: quedó en ese valor».
- **Decimales (QA 23):** las dosis usan `fmtDosis` en Agua, Corrector y Día de olla. Los kg del Rescate van sin ceros de sobra. Los °C calculados van con 1 decimal («a 76.0 °C»).
- **Casilla en escritorio (QA 27):** `color-scheme: light` en las casillas sobre papel (`estampa.css`).
- **Maltas oscuras:** `colorMuestraMalta`, en `lib/carta/color.ts`, usa escala logarítmica. El Crystal 120, la chocolate y la tostada ya se distinguen.
- **Precios:** «COP» en las cifras grandes de costos y precios (`calculos-planta.tsx`).
- **Pie de página:** sin «Motor de cálculo: Rust». Solo habla si el motor falló. El detalle técnico va en los atributos `data-motor*`.
- **Receta en blanco:** se quita sola al cargar los ejemplos si nadie la tocó (`esRecetaInicialSinTocar`).
- **Título:** «Macerado y agua» en Pro, igual que la pestaña.
- **Cabecera:** compacta a 400 px o menos, de 123 a 87 px. Nombre y Sencillo/Pro van en una línea.

## Siguiente paso exacto (actualizado el 24-nov, 23:00)
1. **Deivis todavía no ha probado el lote 1 en el celular.** Antes de programar el lote 2, pregúntale si lo probó y corrige lo que reporte.
2. **Lote 2 (altitud y clima):** ya está decidido. Hay botón «Usar mi ubicación» (GPS → ciudad más cercana sin internet → metros a mano) y lista ampliada de ciudades. Todo está en el PLAN.
   - Ojo: las zonas también viven en Rust (`motor/datos/zonas.json` y `ajustes.rs`). Si cambia cómo se resuelve la altitud, hay que mantener la paridad, regenerar los vectores y recordar que el WASM no se puede recompilar aquí (sin wasm32 ni rust-src). Lo más seguro es que la interfaz escriba `zonaId: "manual"` y `altitudManualM` (campos que ya existen en `types.ts`), sin tocar Rust. Ojo con el error de base: la zona «manual» usa el agua de EPM, y eso se arregla en el lote 3.
3. Luego los lotes 3 a 6, y después el módulo Cervecerías (ver el PLAN y [[Estrategia de ingresos]]).

## Pendiente
- **Paso global, lotes 2 a 6** (ver el PLAN). El lote 3 (Tu agua) arregla el agua EPM fuera de Colombia: hoy la zona y el agua siguen siendo las colombianas en cualquier país.
- **Si un día se recompila el WASM**, no hace falta nada por el lote 1: el motor no cambió.
- **Levadura lager poco atenuante:** falta saber cuál consigue Deivis en Medellín y el precio del sobre. Destraba Czech Pale, Amber y Dark.
- **Opcional:** enzima y Brett en el catálogo (Brut, Gueuze y sours). Falta preguntar.
- **Probar la app Tauri** pasando de Sencillo a Pro, con macerado y hervor.
- **Con la app instalada:** confirmar que las alarmas nativas del macerado suenan con la pantalla bloqueada. Usan ids `idNativo("<receta>|macerado|<evento>")`.
- **Opcional:** correr `npx tsx scripts/exportar-datos.ts` para que `motor/datos/lupulos.json` tenga `rol`. Rust lo ignora, así que no es urgente.
- **Pruebas Rust:** en este chat no se corrieron porque no se tocó Rust. Correr `npm run verificar` completo en el PC.
- **Si `npm run dev` falla en el PC:** `cmd /c rmdir node_modules` y luego `npm.cmd install`.

## Cómo probar lo visual
- Playwright para Python con Chrome: `p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])`, con viewport de 390×844 y de 360×640.
- Sirve `out/` con `python3 -m http.server 3077 -d out`.
- Para simular el tiempo, mueve `inicioMs` en `taphaus_bitacora_macerado_v1` o en `taphaus_bitacora_hervor_v2` y recarga.

