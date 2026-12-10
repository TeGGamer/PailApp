# Plan de Ejecución Multi-Agente para Claude Code — `Paila` (`Bitácora de Olla`)

> **Proyecto:** `Paila` (`bitacora-cervecera` v0.3.0) — `D:\Claude\Taphaus Proyect\taphause organizado\Paila`
> **Objetivo:** Preparar `Paila` para captar tráfico masivo (homebrewers desde 1 galón en estufa hasta Grainfather 30–70 L+ y nanocervecerías de EE. UU. + LATAM) con opción de donación/apoyo y luego liberar dos membresías: **Plan Pro ($10–$15/mes)** y **Plan Maestro IA ($25–$35/mes)**.
> **Base actual verificada:** Lote 1 del paso global (`lib/regiones/`, `components/bitacora/region.tsx`, multimoneda) ya implementado; QA `E`, `23`, `25`, `27` ya resueltos según `docs/TRASPASO-siguiente-chat.md`.

---

## 0. Reglas Innegociables para el Coordinador y Todos los Subagentes

1. **Leer primero:** `docs/TRASPASO-siguiente-chat.md` antes de modificar archivos.
2. **Exportación estática obligatoria:** `next.config.ts` mantiene `output: "export"` y `trailingSlash: true`. **Prohibido** crear `app/api/**`, Server Actions o guardar secretos/API keys en el frontend. Todo backend de nube, webhooks de cobro o proxy LLM vive en la carpeta externa `supabase/`.
3. **Motor dual TS ↔ Rust/WASM (`lib/brewing/*.ts` ↔ `motor/src/*.rs`):**
   - Si una tarea cambia fórmulas físicas, límites del motor o costeo, se edita en **TS y Rust**, y al cerrar la Ola se corre:
     ```bash
     npx tsx scripts/vectores/todos.ts && node scripts/compilar-motor.mjs && npm run verificar
     ```
   - Todo campo nuevo en `RecetaCervecera` que solo use la interfaz/metadatos (y Rust no conozca) **debe agregarse a `CAMPOS_SOLO_INTERFAZ`** en `lib/brewing/calculos.ts` para que `escalarReceta` no lo pierda.
   - **No traducir frases largas dentro de Rust:** el motor devuelve códigos/estados/números; la UI traduce en TypeScript (`lib/i18n/`).
4. **Propiedad exclusiva de archivos (anti-colisiones):**
   - Ningún par de subagentes en paralelo puede editar el mismo archivo.
   - Los archivos compartidos (`lib/brewing/types.ts`, `lib/regiones/region.ts`, `lib/regiones/paises.ts`, `components/bitacora/bitacora-app.tsx`, `public/sw.js`, `package.json`) los edita **solo el Coordinador** antes o al cerrar cada Ola.
5. **Respaldo, diseño y tiendas móviles:**
   - Respaldar archivos modificados antes de cada Ola en `respaldo-YYYY-MM-DD-<ola>`.
   - Respetar el sistema visual *Estampa* (`components/estampa/estampa.css`, sin shadcn/ui).
   - Mantener `/` (Sencillo) limpio y sin recargar la cabecera; lo avanzado va en `/pro/` y en `DialogoRegion`.
   - En Tauri móvil (`esAppMovil() === true` en `lib/plataforma.ts`), ocultar botones de compra web externa y donación externa (políticas Apple App Store 3.1.1 y Google Play Billing).
6. **Ritmo de ejecución con Deivis:**
   - Ejecutar **una Ola a la vez**. Al cerrar cada Ola, correr `npm run verificar` y entregar un resumen corto y numerado en español para aprobar la siguiente Ola.

---

## 1. Matriz de Propiedad Exclusiva (Archivos del Coordinador)

| Archivo compartido | Quién lo edita | Cuándo |
| :--- | :--- | :--- |
| `lib/brewing/types.ts` | Coordinador | Inicio de Ola 1A (contratos congelados) |
| `lib/regiones/region.ts` y `lib/regiones/paises.ts` | Coordinador | Inicio de Ola 1A |
| `components/bitacora/bitacora-app.tsx` | Coordinador | Integración de cierre de Olas 2, 3, 4 |
| `public/sw.js` y `package.json` | Coordinador | Cierre de Olas 3 y 4 |

---

## 2. Desglose por Olas y Briefs de Subagentes

---

### OLA 1 — Contratos Base, Motor (Estufa 1 gal + Grainfather AIO + Impuesto US), Unidades y Perfiles de Equipo

#### Paso 1A (Secuencial — Coordinador antes de desplegar subagentes)
1. Verificar estado de los cambios no documentados en `respaldo-2026-11-24`, correr `npx tsx scripts/exportar-datos.ts` (añade `rol` a `motor/datos/lupulos.json`) y ejecutar `npm run verificar` como línea base.
2. Congelar contratos en `lib/brewing/types.ts`:
   - En `RecetaCervecera`, añadir opcionales:
     - `espacioMuertoRecuperableLitros?: number` *(agua bajo la canasta/malt pipe en Grainfather/BrewZilla/Anvil: se suma al agua de empaste para mantener el espesor del grano, pero NO se pierde en primer mosto)*.
     - `aguaReposicionFermentadorLitros?: number` *(hervor parcial + top-up water en estufa)*.
     - `capacidadOllaLitros?: number`, `capacidadMaceradorLitros?: number`, `maxGranoCanastaKg?: number`.
     - `perfilEquipoId?: string`.
     - `escalonesMacerado?: EscalonMacerado[]` *(step mash / mash-out opcional)*.
   - En `CategoriaFermentable`: soportar `"extracto-liquido"` y `"steeping"` (retrocompatible).
   - En `ItemFermentableReceta`: añadir opcional `adicionTardiaHervor?: boolean`.
   - En `AjustesPlanta`: añadir opcionales `impuestoFijoPorLitroCop?: number` (excise específico `$/L`, convertido desde `$/BBL` o `$/gal` en la moneda elegida) e `impuestoExcluidoDePrecio?: boolean` (*sales tax* de taproom en EE. UU.).
   - En `lib/brewing/calculos.ts`: añadir `perfilEquipoId`, `capacidadOllaLitros`, `capacidadMaceradorLitros`, `maxGranoCanastaKg` a `CAMPOS_SOLO_INTERFAZ`.
3. Extender `lib/regiones/region.ts` y `lib/regiones/paises.ts`:
   - En `AjustesRegion`: añadir `unidades: "metric" | "imperial" | "mixed"` e `idioma: "es" | "en"` (con defaults retrocompatibles en `normalizarRegion`: `CO` → `"metric"/"es"`, `US` → `"imperial"/"en"`).
   - Añadir `IdPaquete = "colombia" | "usa"`, asignar `paquete: "usa"` y `locale: "en-US"` a `US`, y añadir `CA/CAD`, `GB/GBP`, `AU/AUD` si aplica.

#### Paso 1B — 3 Subagentes en PARALELO

##### Agente 1B-1 · Motor Dual TS + Rust/WASM (Estufa 1 gal, Grainfather AIO, Impuesto US)
- **Archivos exclusivos:** `lib/brewing/normalizar.ts`, `lib/brewing/calculos.ts`, `lib/brewing/planta.ts`, `lib/brewing/receta-nueva.ts`, `motor/src/tipos.rs`, `motor/src/receta.rs`, `motor/src/planta.rs`, `motor/src/despacho.rs`, `scripts/vectores/*.ts`, `pruebas/receta*.test.ts`, `pruebas/planta*.test.ts`.
- **Tareas:**
  1. **Desbloqueo estufa (1 gal / 3.785 L):**
     - Bajar `RANGOS_RECETA.volumenFinalLitros` de `[5, 5000]` a `[2, 5000]`.
     - Bajar `RANGOS_RECETA.sobresLevadura` de `[1, 400]` a `[0.25, 400]` y quitar `Math.max(1, sobresLevadura)` en `planta.ts` y `planta.rs`.
     - Bajar `RANGOS_RECETA.tiempoHervorMin` a `[0, 180]` y alinear `eficienciaBrewhousePct` a `[35, 95]`.
     - En lotes `< 10 L`, usar precisión `0.01 L` y `0.005 kg` en resultados hídricos/grano.
  2. **Física All-in-One (`espacioMuertoRecuperableLitros`):**
     - En `calcularTermodinamicaAgua` (`calculos.ts` + `receta.rs`), sumar `espacioMuertoRecuperableLitros` al `aguaEmpasteLitros` para mantener la relación agua/grano dentro de la canasta, pero **no** restarlo de `primerMostoLitros` (solo se resta `espacioMuertoLitros` irrecuperable). En `sin-lavado` (volumen completo), evitar doble conteo.
  3. **Hervor parcial + Extracto/Steeping:**
     - Si `aguaReposicionFermentadorLitros > 0`, calcular volumen de hervor real sin el agua de reposición (ajustando gravedad de hervor e IBU Tinseth) y diluir al volumen final.
     - Si `categoria === "steeping"`, aplicar rendimiento de remojado (~0.5) sin exigir maceración; si `adicionTardiaHervor === true`, calcular IBU con la gravedad previa a la adición tardía.
  4. **Impuesto específico EE. UU. (`planta.ts` + `planta.rs`):**
     - Soportar `impuestoFijoPorLitroCop` (sumado al costo/litro envasado antes de margen, ej. TTB CBMA `$3.50/BBL`) e `impuestoExcluidoDePrecio` (sales tax fuera del precio de carta).
     - Mantener resultados 100 % idénticos cuando ambos son `0`/`false`.
  5. **Vectores y WASM:** añadir vectores de prueba para 1 gal (3.785 L), Grainfather G30 (3.5 L recuperable), Grainfather G70 (5.5 L recuperable), hervor parcial 3→5 gal e impuesto US; regenerar vectores y compilar WASM.
- **Aceptación:** paridad 100 % TS ↔ Rust/WASM, `cargo test` y `npm test` en verde, cero regresiones en vectores previos.

##### Agente 1B-2 · Capa de Sistemas de Unidades (`lib/unidades/`)
- **Archivos exclusivos:** crear `lib/unidades/tipos.ts`, `lib/unidades/conversor.ts`, `lib/unidades/formato.ts`, `lib/unidades/index.ts`, `pruebas/unidades.test.ts`.
- **Tareas:**
  1. Implementar los 3 sistemas sobre almacenamiento SI canónico:
     - `metric`: `L`, `kg`, `g`, `°C`, `m`, `L/kg`, `L/h`, `kPa/bar/PSI`, `SG/°P`, `SRM/EBC`.
     - `imperial`: `gal` (US), `bbl` (`1 bbl = 31 US gal = 117.347765 L`), `lb`, `oz`, `°F`, `ft`, `qt/lb`, `gal/h`, `PSI`, `SG`, `SRM`.
     - `mixed`: `gal`, `lb`, `°F`, `ft`, `qt/lb`, `gal/h`, `PSI`, `SG`, `SRM` + **`g`** para lúpulos, sales y levadura.
  2. Funciones puras reversibles `aMostrar(valorSI, magnitud, sistema)` y `aInternoSI(valorUsuario, magnitud, sistema)` con protección anti-deriva al enfocar/salir sin editar.
  3. Formateadores dependientes de `locale` y escala.
  4. Suite `pruebas/unidades.test.ts` cubriendo ida y vuelta de todas las magnitudes.
- **Aceptación:** `pruebas/unidades.test.ts` 100 % verde, código puro sin DOM.

##### Agente 1B-3 · Paquete USA + Biblioteca de Perfiles de Equipo (Estufa → Grainfather → BBL)
- **Archivos exclusivos:** crear `lib/regiones/usa.ts`, `lib/equipos/perfiles.ts`, `lib/equipos/almacen-equipos.ts`, `lib/brewing/catalogo-global.ts`, `pruebas/equipos-usa.test.ts`.
- **Tareas:**
  1. **`lib/regiones/usa.ts` (`PAQUETE_USA`):**
     - Zonas de altitud US/globales: Sea Level (`0 m` / `0 ft`, 20 °C), Asheville NC (`650 m`), Salt Lake City (`1288 m`), Denver CO (`1609 m`), Manual.
     - Perfiles de agua no-Colombia: RO/Distilled (0 ppm), Neutral/Custom (Ward Labs), Burton-on-Trent, Pilsen, Munich, Dublin, NEIPA, West Coast IPA.
     - Envases estándar EE. UU.: `5 gal Corny (18.93 L)`, `1/6 BBL (19.55 L)`, `1/4 BBL (29.34 L)`, `1/2 BBL (58.67 L)`, `12 oz can (0.355 L)`, `16 oz can/pint (0.473 L)`.
     - Guía fiscal TTB CBMA: `$3.50/BBL` (primeros 60.000 BBL), editable y apagada hasta marcar `vendo`.
  2. **`lib/brewing/catalogo-global.ts`:** extensión aditiva (sin alterar los 19/8/6 base de Rust) con maltas/extractos US (US 2-Row, Maris Otter, Golden Promise, LME Light/Amber, Corn Sugar, Crystal 20/40/80, Flaked Oats/Corn/Wheat, Lactose), lúpulos US top, levaduras comunes y sustituciones globales (sin "Stock Medellín" ni panela).
  3. **`lib/equipos/perfiles.ts` y `almacen-equipos.ts`:**
     - Store reactivo (`taphaus_bitacora_equipos_v1` + `equipoDefectoId`) con perfiles de fábrica en 3 niveles:
       - **Estufa en casa:** Olla 1 gal BIAB (3.8 L, olla 8 L) · Olla 2.5 gal BIAB (9.5 L, olla 19 L) · Olla 5 gal Extracto + Top-Up (19 L, hervor 11 L) · Olla 5 gal BIAB (19 L, olla 32 L) · Cooler 10 gal Lavado (19 L).
       - **All-in-One Eléctricos:** **Grainfather G30** (23 L, cap 30 L, recuperable 3.5 L, máx grano 9 kg, evap 2.5 L/h) · **Grainfather G40** (38 L, cap 46 L, recuperable 4.5 L, máx grano 13 kg) · **Grainfather G70** (60 L, cap 70 L, recuperable 5.5 L, máx grano 17 kg) · **BrewZilla 35 L** (recuperable 5 L) · **BrewZilla 65 L** (recuperable 6 L) · **Anvil Foundry 10.5 gal** (recuperable 3.5 L).
       - **Nano / Micro:** Planta 100 L · 1 BBL (117 L) · 3 BBL (352 L) · 5 BBL (587 L).
     - Helpers `aplicarPerfilEquipoAReceta(receta, perfil, conservarVolumen?)` y `verificarLimitesEquipo(receta, agua, perfil)` (alertas de desborde de olla y límite de canasta de malta).
- **Aceptación:** `pruebas/equipos-usa.test.ts` en verde.

#### Gate de Cierre Ola 1 (Coordinador)
```bash
npx tsx scripts/vectores/todos.ts && node scripts/compilar-motor.mjs && npm run verificar
```

---

### OLA 2 — Interfaz: Selector de Unidades, Perfiles de Equipo, Apartado USA e i18n ES/EN

#### Paso 2A — 3 Subagentes en PARALELO

##### Agente 2-1 · Sistema i18n ES/EN (`lib/i18n/`)
- **Archivos exclusivos:** crear `lib/i18n/es.ts`, `lib/i18n/en.ts`, `lib/i18n/index.ts`, `lib/i18n/diagnosticos.ts`, `pruebas/i18n.test.ts`.
- **Tareas:**
  1. Diccionarios tipados `es` y `en` + hook `useT()` conectado al idioma de `useRegion()`.
  2. `lib/i18n/diagnosticos.ts`: traducir al idioma activo los diagnósticos/avisos/balances del motor leyendo campos estructurados (`estado`, `causa`, `bugu`, consejos de estilo, alertas de pH/agua) sin depender de prosa española en Rust.
  3. Test de paridad 100 % de claves entre `es.ts` y `en.ts`.

##### Agente 2-2 · Región, Zonas Globales y Campo Numérico Adaptable
- **Archivos exclusivos:** `components/bitacora/region.tsx`, `components/bitacora/selector-zona.tsx`, `components/bitacora/campo-numero.tsx`.
- **Tareas:**
  1. **`region.tsx`:** Añadir en `DialogoRegion`: selector de **Idioma** (`Español | English`), selector de **Unidades** (`Métrico | US Imperial | US Mixto`), y paso rápido opcional **"¿En qué cocinas?"** (4 tarjetas: Estufa / All-in-One Grainfather / Ollas+Macerador / Planta comercial). Actualizar `<BotonRegion />` en el pie (`US · USD · Gal/°F · EN`).
  2. **`selector-zona.tsx`:** Mostrar `ZONAS_COLOMBIA` solo con `esColombia(region)`; para `US`/global mostrar `PAQUETE_USA` + manual en `ft`/`m` y `°F`/`°C`, ocultando la nota andina cuando no aplique.
  3. **`campo-numero.tsx`:** Quitar `new Intl.NumberFormat("es-CO")` fijo (L116); usar `locale` de `useRegion()`; ajustar `interpretarNumero` para que en `en-US` `"1.500"` sea `1.5`; añadir soporte opcional de conversión transparente `unidadInterna ↔ unidadMostrada`.

##### Agente 2-3 · UI de Receta, Maceración/Equipos, Agua, Planta y Alquimista
- **Archivos exclusivos:** `components/bitacora/constructor-receta.tsx`, `components/bitacora/calculadora-maceracion.tsx`, `components/bitacora/quimica-agua.tsx`, `components/bitacora/calculos-planta.tsx`, `components/bitacora/alquimista-ia.tsx`, `components/bitacora/reloj-macerado.tsx`, `components/bitacora/cronometro-hervor.tsx`, `components/bitacora/mediciones-lote.tsx`, `components/bitacora/corrector-ph.tsx`.
- **Tareas:**
  1. Conectar entradas/salidas a `lib/unidades/` y `useT()`.
  2. En `calculadora-maceracion.tsx` (`/pro/` → Perfil de equipo): selector de presets de 1 clic + guardar perfil propio + campos `espacioMuertoRecuperableLitros`, `aguaReposicionFermentadorLitros`, `capacidadOllaLitros` + alertas inline de desborde/canasta. En `/` (`constructor-receta.tsx`): línea resumen compacta del equipo y soporte desde `1 gal` / `2 L`.
  3. En `quimica-agua.tsx`: mostrar perfiles de `usa.ts` (RO/Neutral/Clásicos) cuando `pais !== "CO"`.
  4. En `calculos-planta.tsx`: eliminar `unidad="$"` y `"en pesos"` fijos; usar símbolo de `monedaDe(region)`; mostrar envases US (`1/6–1/2 BBL`, `12/16 oz`) y bloque de impuesto específico + sales tax excluido cuando `pais === "US"` y `vendo === true`.
  5. En `alquimista-ia.tsx` y `reloj-macerado.tsx`: quitar `toLocaleDateString("es-CO")` fijo; usar sustituciones globales fuera de Colombia.

#### Integrador Ola 2 (Coordinador)
- Conectar `useT()` y `useRegion()` en `components/bitacora/bitacora-app.tsx` y `<html lang>` en `app/layout.tsx`.
- Asegurar que al elegir `US` por primera vez, las nuevas recetas inicien en `5 gal`, `0 ft` (nivel del mar), agua RO, idioma `EN` y costos en `0 USD`.
- Correr `npm run verificar` y comprobar viewport 390×844 sin scroll lateral.

---

### OLA 3 — Tráfico Orgánico, Portabilidad, IndexedDB y Donación Opcional

#### Paso 3A — 4 Subagentes en PARALELO

##### Agente 3-1 · Exportación BeerXML + Import/Export BeerJSON 1.0
- **Archivos exclusivos:** `lib/brewing/beerxml.ts`, crear `lib/brewing/beerjson.ts`, `pruebas/beerxml.test.ts`, crear `pruebas/beerjson.test.ts`.
- **Tareas:** Añadir `exportarRecetaBeerXml` / `exportarColeccionBeerXml` en `beerxml.ts`; crear `beerjson.ts` (import/export BeerJSON 1.0); pruebas *round-trip* completas.

##### Agente 3-2 · Migración a IndexedDB + Fixes de Historial y Respaldo
- **Archivos exclusivos:** crear `lib/almacen/idb.ts`, crear `lib/almacen/repositorio.ts`, `lib/historial-cocciones.ts`, `lib/almacen-recetas.ts`, `pruebas/almacen-idb.test.ts`.
- **Tareas:**
  1. Wrapper nativo `bitacora_olla_v1` en IndexedDB (`recipes`, `batches`, `versions`, `equipment_profiles`, `sync_base`, `outbox`, `settings`, `quarantine`) con migración idempotente de 1 vez desde `localStorage` (dejando relojes `hervor_v2`/`macerado_v1` espejados en `localStorage` para `MotorHervorAislado`).
  2. Cambiar clave en `historial-cocciones.ts` de `${recetaId}|${fecha}` a UUID `batchId` + `batchNumber` + sincronización entre pestañas.
  3. Corregir restauración completa para recuperar también `cocciones`, `region` y `equipos` desde el respaldo JSON.

##### Agente 3-3 · Calculadoras SEO Públicas Sin Registro
- **Archivos exclusivos:** crear `app/tools/layout.tsx`, `app/tools/abv/page.tsx`, `app/tools/ibu-altitude/page.tsx`, `app/tools/mash-water/page.tsx`, `app/tools/priming/page.tsx`, `app/tools/refractometer/page.tsx`, `components/tools/herramienta-shell.tsx`.
- **Tareas:** Páginas 100 % estáticas bilingües (ES/EN, Métrico/Imperial) sobre `lib/brewing/*.ts` y *Estampa*, con botón **"Abrir en Bitácora con estos datos →"** y metadatos SEO en inglés y español.

##### Agente 3-4 · Módulo de Donación / Apoyo Voluntario
- **Archivos exclusivos:** crear `components/bitacora/apoyo-donacion.tsx`, crear `lib/monetizacion/apoyo.ts`.
- **Tareas:** Botón/tarjeta discreta con montos sugeridos `$5 / $10 / $25` apuntando a `NEXT_PUBLIC_DONATION_URL` (Lemon Squeezy / Ko-fi), disparador sutil pos-acción descartable 30 días, y retorno `null` obligatorio cuando `esAppMovil()` es `true`.

#### Integrador Ola 3 (Coordinador)
- Montar export BeerXML/BeerJSON y `ApoyoDonacion` en `bitacora-app.tsx`; agregar `/tools/*` a `PAGINAS` y subir `VERSION` a `"bitacora-olla-v5"` en `public/sw.js`; correr `npm run verificar`.

---

### OLA 4 — Membresía 1: Plan Pro ($10–$15/mes — Nube Supabase, PDF/CSV/TTB, Cobros MoR, Multi-usuario)

> **Prerrequisito antes de iniciar Ola 4:** Confirmación de Deivis para instalar `@supabase/supabase-js` y `jspdf` (si se usa librería PDF), más credenciales del proyecto Supabase y tienda Lemon Squeezy/Paddle.

#### Paso 4A — 3 Subagentes en PARALELO

##### Agente 4-1 · Exportación PDF, CSV y Reporte TTB (EE. UU.)
- **Archivos exclusivos:** crear `lib/reportes/csv.ts`, `lib/reportes/pdf.ts`, `lib/reportes/ttb.ts`, `components/bitacora/panel-reportes.tsx`, `lib/plataforma.ts`, `pruebas/reportes.test.ts`.
- **Tareas:**
  1. `csv.ts`: RFC 4180 + BOM UTF-8 + escape anti-fórmulas (`=`, `+`, `-`, `@`) para Recetas, BOM/Costos, Lotes y Producción.
  2. `pdf.ts`: generación 100 % cliente offline estilo *Estampa* (Brew Sheet, Costos/Márgenes, Resumen de periodo) + adaptador de descarga/compartir web y Tauri en `lib/plataforma.ts`.
  3. `ttb.ts`: resumen operativo compatible con **TTB Form 5130.9 / 5130.26** en US Barrels (2 decimales): `beginningInventoryBbl`, `producedBbl`, `removedTaxpaidKegsBbl`, `removedTaxpaidBottledCannedBbl`, `removedTaproomBbl`, `removedTaxFreeBbl`, `lossesBbl`, `endingInventoryBbl` + chequeo de cuadre y aviso legal claro.

##### Agente 4-2 · Backend Externo Supabase + Webhooks Lemon Squeezy / Paddle
- **Archivos exclusivos:** crear `supabase/migrations/001_init.sql`, `supabase/migrations/002_rls.sql`, `supabase/functions/billing-webhook/index.ts`, `supabase/functions/workspace-invite/index.ts`, `supabase/README.md`.
- **Tareas:** Tablas Postgres con RLS (`workspaces`, `workspace_members`, `recipes`, `batches`, `equipment_profiles`, `subscriptions`, `workspace_entitlements`); Edge Function `billing-webhook` con validación HMAC y firma de `entitlement_token` offline (14 días); Edge Function `workspace-invite`.

##### Agente 4-3 · Auth, Sync Offline-First (IDB ↔ Supabase), Tauri CSP y `/cuenta/`
- **Archivos exclusivos:** crear `lib/nube/auth.ts`, `lib/nube/cliente-sync.ts`, `lib/nube/licencia.ts`, `app/cuenta/page.tsx`, `components/bitacora/panel-cuenta.tsx`, `src-tauri/tauri.conf.json`, `src-tauri/capabilities/default.json`.
- **Tareas:** Auth opcional PKCE (deep-link en Tauri), licencia offline 14 días, sync delta sobre IndexedDB (`outbox`, `sync_base`, tombstones `deleted_at`, fusión `fusionarRecetas`), UI `/cuenta/` (modo *companion* sin botón de compra web en `esAppMovil()`), y actualización mínima de CSP/plugins en `src-tauri/`.

#### Integrador Ola 4 (Coordinador)
- Montar `PanelReportes` y acceso a `/cuenta/` en `bitacora-app.tsx`; agregar `/cuenta/` a `public/sw.js` (`bitacora-olla-v6`); correr `npm run verificar`.

---

### OLA 5 — Membresía 2: Plan Maestro / Agente IA ($25–$35/mes)

#### Paso 5A — 2 Subagentes en PARALELO

##### Agente 5-1 · Serializador de Contexto + Interfaz Asesor IA (Nivel 2)
- **Archivos exclusivos:** crear `lib/ai/contexto-lote.ts`, `lib/ai/cliente-asesor.ts`, `components/bitacora/asesor-ia-panel.tsx`, `pruebas/contexto-lote.test.ts`.
- **Tareas:**
  1. `contexto-lote.ts`: JSON compacto (~1–2k tokens) con receta activa, equipo (ej. Grainfather G40), altitud/agua, métricas Rust/WASM, últimos 5–10 lotes, `correccionesLote`, `notasCervecero`, unidades e idioma.
  2. `asesor-ia-panel.tsx`: chat con streaming SSE, chips rápidos contextuales y vista previa de *patches* validados por `normalizarReceta` aplicables solo con clic explícito. Degradación limpia offline / sin plan `ai`.

##### Agente 5-2 · Edge Function `ai-advisor` con Cuotas Mensuales
- **Archivos exclusivos:** crear `supabase/functions/ai-advisor/index.ts`, `supabase/migrations/003_ai_usage.sql`.
- **Tareas:** Validar JWT + plan `ai`, controlar cuota mensual (`ai_usage_monthly`, tope 200–250 consultas/mes para margen >85 %), system prompt técnico que responde en idioma/unidades del usuario sin reemplazar la matemática del motor, y streaming SSE seguro.

#### Integrador Ola 5 (Coordinador)
- Integrar sub-pestaña `Rescate y diagnóstico (Gratis) | Asesor IA (Maestro)` dentro de `components/bitacora/alquimista-ia.tsx`, manteniendo el rescate urgente de día de olla siempre primero y 100 % offline.
- Correr `npm run verificar`.
