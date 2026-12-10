---
tags: [fuente, gemini, estrategia]
fecha: 2026-11-24
origen: Paila/BENCHMARK_BITACORA_VS_COMPETENCIA.md
---
> [!warning] Documento de Gemini, copiado tal cual
> La evaluación está en [[Evaluación del plan de Gemini]]. Ahí se marcan los errores: el plan gratis de Brewfather no es una prueba de 30 días, y otras apps sí ajustan por altitud.

# Benchmark Competitivo y Hoja de Ruta Estratégica — Bitácora de Olla (`Paila`)

> **Documento estratégico y técnico** · Cruce de auditoría interna de `Paila` (`bitacora-cervecera` v0.3.0) contra Brewer's Friend, Brewfather, Grainfather App y Brewgenix.
> **Objetivo:** Definir qué funciones de pago de la competencia ofrecer **100 % gratis** en Bitácora con costo de infraestructura cercano a cero, qué guardrails aplicar para no quemar margen y cuál es el backlog técnico exacto sobre la arquitectura actual de `Paila`.

---

## 1. Resumen Ejecutivo y Posicionamiento Estratégico

### Diagnóstico honesto de `Paila` hoy (v0.3.0)
**Bitácora de Olla (`Paila`) no es un juguete ni un prototipo:** en cálculo cervecero, física de altitud y química del agua ya compite de tú a tú —y en nichos LATAM supera— a los planes pagos de Brewfather y Brewer's Friend. Sin embargo, **hoy es una calculadora de élite + asistente de día de cocción centrada en la receta**, no todavía un sistema integral de gestión de producción.

- **Dónde ya gana `Paila` hoy (ventajas difíciles de copiar):**
  1. **Motor dual TypeScript + Rust/WASM verificado con 4.277 vectores:** cálculo puro, determinista, sin red y con tolerancia estricta (`lib/brewing/*.ts` ↔ `motor/src/*.rs`).
  2. **Física de altitud andina real:** temperatura de ebullición barométrica, presión ISA, ΔPSI de manómetro y cinética de isomerización de lúpulo a menor temperatura (Malowicki & Shellhammer) con compensación reversible. Ningún competidor internacional resuelve esto de forma nativa para cerveceros de Medellín (1.500 m) o Bogotá (2.600 m).
  3. **Química de agua y pH de nivel laboratorio:** disociación poliprótica de 7 ácidos, Kai Troester, reparto separado empaste/lavado, acidificación de lavado con sistema carbonato cerrado y corrector de pH medido en vivo con compensación térmica.
  4. **Costeo real y modelo tributario en COP:** prorrateo de fijos/operativos, reinoculación de levadura, costo por barril (20/30/50 L), pinta y botella, impuesto al consumo (48 %) + IVA (19 % vs 8 %) y precio sugerido en múltiplos de $500 COP.
  5. **100 % offline-first (PWA + Tauri 2) y español cervecero nativo:** funciona en un cuarto de cocción sin señal, sin cuenta obligatoria, con relojes nativos y sistema visual propio (*Estampa*) en dos niveles de complejidad (`/` Sencillo y `/pro/` Pro).

- **Cuál es la brecha central hoy:**
  A `Paila` le falta dar el salto de **"diseño y cocino una receta"** a **"gestiono mi producción de grano a barril sin quedarme encerrado"**. Hoy carece de:
  - Ciclo de vida completo de **lotes** (fermentación diaria, FG real, dry hop real, cata, receta congelada por lote).
  - **Inventario** con stock, alertas y descuento automático por lote.
  - **Versionado** real de recetas (historial, diff y rollback).
  - **Portabilidad de salida total** (exportar BeerXML, importar/exportar BeerJSON y descargar PDF real sin depender del diálogo de impresión).
  - **Gestión básica de fermentadores y barriles** y persistencia por encima del techo de 5 MB de `localStorage`.

### Rol estratégico dentro del ecosistema TapHaus
Bitácora Gratis es el **caballo de Troya de adquisición B2B y comunidad** para TapHaus:
1. **Homebrewers y nanocerveceros entran gratis** porque matamos los paywalls que más les duelen en Brewfather (25 recetas, import/export bloqueado, inventario, costos, PDF) y Brewer's Friend (tope de 5 recetas).
2. **Construyen hábito diario en planta** con costo de servidor prácticamente **$0** (todo corre en cliente + WASM + almacenamiento local).
3. **Cuando el cervecero crece y vende barriles**, la transición hacia el panel comercial de TapHaus (`/bodega`: clientes, cobros, parque de barriles, tarifas, cierre) y la vitrina B2B es natural y sin re-digitar datos: *Bitácora es la herramienta gratuita de producción; TapHaus `/bodega` es la operación comercial*.

---

## 2. Estado Actual de `Paila` (Resumen Técnico Consolidado)

### Stack y arquitectura verificada
- **Frontend y build:** Next.js 16.4.6 (App Router) + React 19.2.8 + TypeScript 5 + Tailwind CSS 4 + `lucide-react`. `output: "export"`, `images: { unoptimized: true }`, `trailingSlash: true` (`next.config.ts`). Compila a `out/` 100 % estático; sin servidor Node, sin route handlers ni Server Actions.
- **Identidad visual y rutas:** Sistema visual *Estampa* (`components/estampa/estampa.css`, `lib/brand/estampa.ts`, fuentes locales `@fontsource-variable/besley` y `libre-franklin`; sin shadcn/ui). Dos rutas: `/` (Sencillo) y `/pro/` (Pro con 6 pestañas: Receta, Agua, Olla, Zona, Envasado, Rescate).
- **Motor dual TS + Rust/WASM:**
  - Referencia TS pura: `lib/brewing/*.ts` (19 archivos).
  - Port Rust/WASM: `motor/` (`motor-cervecero` v0.3.0, módulos `util`, `tipos`, `datos`, `ajustes`, `receta`, `alquimista`, `ph`, `agua`, `planta`, `despacho`, `wasm`) compilado a `public/motor/motor_bg.wasm` + `lib/motor-rust/motor.js` vía `scripts/compilar-motor.mjs`.
  - Puente con verificación de paridad y fallback automático: `lib/brewing/puente-motor.ts` + `lib/cargar-motor-rust.ts`.
  - Calidad automatizada (`npm run verificar`): 14 suites TS (`pruebas/*.test.ts`, 198 tests) + 7 suites Rust (`motor/tests/*.rs`) validando **4.277 vectores JSON** (`motor/pruebas/vectores/*.json`).
- **Offline y nativo:** PWA Service Worker (`public/sw.js`, caché `bitacora-olla-v4`) + wrapper Tauri 2 (`src-tauri/`, `co.taphaus.bitacora`) con notificaciones locales nativas (`lib/plataforma-tauri.ts`).
- **Persistencia:** 100 % `window.localStorage` (8 claves `taphaus_bitacora_*` + 1 `sessionStorage`), con `SincronizadorRecetas` (`lib/almacen-recetas.ts`: debounce 300 ms, fusión a 3 vías entre pestañas, caché `WeakMap`), normalización/migración (`VERSION_ESQUEMA_RECETA = 2` en `lib/brewing/normalizar.ts`) y cuarentena de recetas corruptas.

### Clasificación rápida del código actual

| Estado | Capacidades actuales | Módulos / archivos clave |
| :--- | :--- | :--- |
| **Listo** | Constructor de recetas (Sencillo + Pro), 137 estilos BJCP/BA + consejos accionables en 1 toque, escalado reversible (`FotoEscalado`), física de altitud/barometría, termodinámica y balance hídrico, química de agua y pH poliprótico + corrector medido en vivo, costeo e impuestos CO, carbonatación/chopera/refractómetro/densímetro, rescates y sustituciones deterministas, cronómetros macerado/hervor con Web Audio/Wake Lock/Tauri, eficiencia aprendida (3 puntos), importación BeerXML v1.0, respaldo/import JSON propio, impresión `@media print`, PWA offline + motor Rust/WASM. | `lib/brewing/{calculos,agua,ph,planta,eficiencia,dia-olla,consejos-estilo,alquimista-datos,beerxml,normalizar,estilos-bjcp,zonas-colombia,ajustes-planta,puente-motor}.ts`, `motor/src/*.rs`, `lib/almacen-recetas.ts`, `lib/historial-cocciones.ts`, `components/bitacora/*.tsx`, `components/estampa/estampa.css`, `public/sw.js`. |
| **A medias** | **Lotes:** solo registro de eficiencia en 3 puntos (`CoccionRegistrada`) + notas planas (`correccionesLote`) pegadas a la receta.<br>**Portabilidad:** importa BeerXML v1.0 y detecta BeerJSON con aviso, pero no exporta BeerXML ni lee/escribe BeerJSON.<br>**PDF:** solo impresión vía `window.print()` / `@media print`, no genera archivo `.pdf` descargable.<br>**Catálogo:** fijo (19 fermentables, 8 lúpulos, 6 levaduras), sin insumos propios ni perfiles de equipo reutilizables.<br>**Tauri 2 y QA:** falta validar `/pro/` y builds firmados en Android/Desktop; quedan 4 defectos QA menores (`E`, `23`, `25`, `27` en `docs/TRASPASO-siguiente-chat.md`). | `lib/brewing/eficiencia.ts`, `lib/brewing/beerxml.ts`, `lib/brewing/catalogo-insumos.ts`, `components/bitacora/bitacora-app.tsx`, `components/bitacora/cronometro-hervor.tsx`, `src-tauri/src/lib.rs`, `docs/TRASPASO-siguiente-chat.md`. |
| **Planeado / Inexistente** | Entidad `LoteProduccion` (fermentación, FG real, dry hop real, cold crash, envasado, cata), `VersionReceta` (snapshots/diff/rollback), `Inventario/Stock` + descuento automático, `Fermentador` y `Barril/Keg`, macerado escalonado (*step mash*), IndexedDB (>5 MB), sincronización en nube / cuentas, sensores IoT, API/Webhooks, puente directo hacia TapHaus `/bodega`. | Sin entidades ni módulos creados aún. |

---

## 3. Tabla Comparativa 1 a 1 (Precios y Las 12 Dimensiones Obligatorias)

### 3.1 Contexto de Precios, Límites Free y Modelo de Monetización

| Plataforma | Plan Free (Límites reales) | Planes Pagos (referencia) | Modelo de Monetización |
| :--- | :--- | :--- | :--- |
| **Bitácora (`Paila`)** | **$0 · Sin límites de recetas**, sin anuncios, sin cuenta obligatoria, offline 100 %. | Hoy $0. Futuro: monetización B2B en **TapHaus `/bodega`** (operación comercial, ventas, parque de barriles, multi-usuario) y extras de nube con costo real. | Adquisición orgánica → ecosistema B2B TapHaus (cero lock-in de recetas). |
| **Brewer's Friend** | **$0 · Tope duro: 5 recetas y 5 brew sessions**, con anuncios. | Premium ~$6/mes ($36–$42/año); Plus ~$15/mes ($120–$135/año); Pro (nano-brewery, superior). | Freemium restrictivo + publicidad + paywalls escalonados por tier. |
| **Brewfather** | **$0 (30 días trial) · Tope: 25 recetas y 25 lotes** (excedentes en solo lectura). Bloquea import/export, PDF, inventario, costos, versionado, IoT y API. | Premium ~$29.99–$35/año; Premium Plus ~$49.99/año (IA ~500 créditos/mes + 5 GB adjuntos). | SaaS freemium con fuerte lock-in en export/import y flujos avanzados. |
| **Grainfather App** | **$0 · 100 % gratis**, recetas/lotes ilimitados, agua, PDF, BeerXML, IoT y offline. | Sin suscripción de software. | Subvencionado por venta de hardware propio (equipos Grainfather). |
| **Brewgenix** | **$0 durante Beta abierta** (prometen Free permanente básico). | Planes pagos futuros para *power users* y microcervecerías (sin precio definitivo aún). | Freemium puente Homebrew → Microcervecería (en fase Beta). |

### 3.2 Matriz Comparativa 1 a 1 (12 Dimensiones)

> Etiquetas de competencia: **`Gratis`** (incluido en plan gratuito), **`Paywall`** (bloqueado tras pago), **`Parcial`** (limitado o incompleto), **`No disp.`** / **`Roadmap`** (no existe o está solo planeado).

| # | Dimensión | Bitácora (Estado Actual) | Brewer's Friend | Brewfather | Grainfather App | Brewgenix |
| :-: | :--- | :--- | :--- | :--- | :--- | :--- |
| **1** | **Recetas** | **Gratis ilimitadas.** Modos Sencillo/Pro, 137 estilos BJCP/BA, consejos accionables en 1 toque, escalado reversible. Sin carpetas ni insumos/equipos custom guardables aún. | **Parcial:** máx. 5 recetas en Free (con anuncios); ilimitadas en **Paywall**. | **Parcial:** máx. 25 recetas en Free; ilimitadas, carpetas y estilos custom en **Paywall**. | **Gratis:** ilimitadas, gran biblioteca comunitaria y clonación. | **Gratis (Beta):** constructor moderno con recetas ilimitadas. |
| **2** | **Lotes** | **Parcial básico:** día de olla en vivo (relojes macerado/hervor), eficiencia en 3 puntos (`CoccionRegistrada`) y notas planas. **Falta** entidad de lote con fermentación, FG real, cata y receta congelada. | **Parcial:** máx. 5 brew sessions en Free; ilimitados en **Paywall** (split/double batch solo Pro). | **Parcial:** máx. 25 lotes en Free; ilimitados y seguimiento live IoT en **Paywall**. | **Gratis:** ilimitados con guía paso a paso integrada al controlador. | **Gratis (Beta):** seguimiento de lotes grano-a-vaso. |
| **3** | **Versionado** | **No disp.** (solo `FotoEscalado` interno para escalar ida/vuelta y respaldo manual JSON). | **Paywall:** escalonado (25 versiones en Plus ~$135/año; 100 en Pro). | **Paywall (Premium):** snapshots, bloqueo (*lock*) y restauración de versiones. | **No disp.:** solo duplicar receta manualmente. | **Parcial (Gratis Beta):** historial básico en evolución. |
| **4** | **Cálculos / Agua** | **Gratis · Nivel élite.** Motor dual TS + Rust/WASM (4.277 vectores), física de altitud andina, 7 ácidos polipróticos, Kai Troester, reparto empaste/lavado, corrector pH medido. Falta *step mash*. | **Parcial:** calculadoras básicas **Gratis**; química de agua avanzada en **Paywall (Premium)**. | **Gratis:** motor muy completo de cálculos y química de agua. | **Gratis:** +30 calculadoras y perfilado de agua integrados. | **Gratis (Beta):** motor completo de cálculos y agua. |
| **5** | **Inventario** | **No disp.** Catálogo estático (19 fermentables, 8 lúpulos, 6 levaduras) sin stock ni descuento por lote. | **Paywall:** inventario personal en Premium; compartido en Pro. | **Paywall (Premium):** stock, alertas, descuento automático al cocinar y PDF de inventario. | **No disp.** | **Gratis (Beta):** inventario integrado con alertas de stock mínimo. |
| **6** | **Costos** | **Gratis · Diferenciador LATAM.** Costeo detallado por receta en COP (fijos, operativos, levadura, barril 20/30/50 L, pinta, botella) + impuestos CO (48 % consumo + IVA) y precio sugerido. Falta enlace automático a precios de inventario. | **Paywall (Premium+):** cálculo de costos por receta/lote. | **Paywall (Premium):** cálculo automático de costos por receta y lote desde inventario. | **No disp.** | **Parcial (Gratis Beta):** costos básicos; COGS comercial en **Roadmap**. |
| **7** | **IoT / Sensores** | **No disp.** Sin ingesta ni conexión con hidrómetros/controladores. | **Paywall (Premium):** Tilt, iSpindel, RAPT, Plaato; alertas SMS/Email/Slack en Plus. | **Paywall (Premium):** líder del mercado en integraciones IoT y gráficas en vivo. | **Gratis:** BT/WiFi nativo Grainfather + Tilt, iSpindel, RAPT y Plaato. | **Roadmap** ("Planned"). |
| **8** | **Import/Export BeerXML - BeerJSON** | **Parcial:** importa BeerXML v1.0 + JSON propio y respaldo completo. **Falta** exportar BeerXML e importar/exportar BeerJSON (hoy solo lo detecta y avisa). | **Parcial / Paywall:** soporte BeerXML limitado en Free; BeerJSON rezagado. | **Paywall total (Premium):** bloquea tanto importar como exportar BeerXML/BeerJSON/CSV en Free. | **Parcial (Gratis):** importa/exporta BeerXML; sin BeerJSON nativo. | **Parcial (Gratis Beta):** importa BeerXML/BF/BS; BeerJSON y export completo en progreso. |
| **9** | **PDF / Brew Sheets** | **Parcial:** hoja de cocción imprimible vía `window.print()` (`@media print` Estampa). **Falta** descarga directa de archivo `.pdf` limpio sin márgenes del navegador. | **Parcial (Gratis):** hoja básica gratis hasta el límite de 5 lotes. | **Paywall (Premium):** exportación PDF de recetas, lotes e inventario. | **Gratis:** PDF completo de *brew sheet*. | **Parcial (Gratis Beta):** impresión/export en evolución. |
| **10** | **Barriles / Fermentadores** | **No disp.** (solo cálculo de carbonatación, consumo de CO₂ y chopera en `planta.ts`, sin inventario de equipos/barriles ni estados). | **Paywall (solo Pro):** gestión de tanques/fermentadores; sin *taplist*. | **Parcial / Paywall:** seguimiento de fermentadores y Plaato Keg; *taplist* vía terceros/API. | **Parcial (Gratis):** enfocado en fermentadores propios; sin gestión de kegs ni *taplist*. | **Gratis (Beta):** seguimiento de barriles (lleno → vacío) y líneas/taps. |
| **11** | **Offline / UX** | **Gratis · Muy fuerte.** PWA offline (SW v4) + Tauri 2 nativo, 100 % español nativo, sistema visual *Estampa*, UX pensada para cuarto de cocción. Pendiente pulir 4 detalles QA y validar Tauri `/pro/`. | **Parcial:** app móvil con offline, pero web anticuada, con anuncios en Free y solo en inglés. | **Gratis (Top UX):** PWA + apps nativas offline de referencia, español nativo. | **Gratis:** apps móviles offline + web, español; flujo rígido fuera de su hardware. | **Parcial:** web moderna, pero solo online hoy y sin español nativo. |
| **12** | **API / Webhooks** | **No disp.** (arquitectura 100 % estática sin backend hoy). | **Paywall:** API keys limitadas por tier. | **Paywall (Premium):** REST API (~500 req/h) + custom webhooks. | **No disp.** API de desarrollador (solo webhooks de entrada para sensores). | **Roadmap** ("Planned"). |

---

## 4. Lista de "Paywall Killers" (Qué traer GRATIS y qué NO dar ilimitado)

### 4.1 Paywall Killers: Funciones de pago de la competencia para ofrecer 100 % GRATIS en Bitácora

#### A. Paywall Killers que `Paila` YA tiene GRATIS hoy (explotar ya en posicionamiento)

| Paywall Killer ya listo | Quién lo cobra hoy | Por qué duele al cervecero | Por qué cuesta ~$0 en `Paila` |
| :--- | :--- | :--- | :--- |
| **Recetas ilimitadas sin anuncios** | Brewer's Friend (tope 5, $36–$42/año), Brewfather (tope 25, $30–$35/año) | Un cervecero activo supera 5 recetas en 2 meses y 25 en un año; en Brewfather las recetas excedentes quedan congeladas en solo lectura. | Cada `RecetaCervecera` pesa ~2–4 KB de JSON en el dispositivo del usuario. |
| **Química de agua y pH avanzada + altitud** | Brewer's Friend (agua avanzada en Premium $36–$42/año); ninguno ofrece altitud andina ni corrector pH medido en vivo | Ajustar sales y ácido es lo que separa una cerveza casera de una comercial repetible; equivocarse en altura arruina IBU y evaporación. | Motor puro TS + Rust/WASM (`agua.ts`, `ph.ts`, `calculos.ts`) ejecutado 100 % en el navegador/Tauri. |
| **Costeo detallado + impuestos locales (COP)** | Brewfather ($30–$35/año), Brewer's Friend (Premium+) | Quien vende sus primeros barriles no sabe su margen real ni el peso del impuesto al consumo (48 %) + IVA. | Cómputo puramente matemático (`planta.ts` / `motor/src/planta.rs`), cero llamadas a servidor. |
| **Offline-first real en planta (PWA + Tauri)** | Brewgenix aún sin offline; Brewer's Friend web depende de conexión | En bodegas y cuartos de cocción el Wi-Fi se cae justo en el empaste o en la adición de lúpulo. | Bundle estático (`out/`) cacheado por `public/sw.js` o empaquetado en binario Tauri 2. |

#### B. Nuevos Paywall Killers a construir 100 % GRATIS

| # | Nuevo Paywall Killer | Quién lo cobra hoy | Por qué duele al cervecero | Costo real en `Paila` |
| :-: | :--- | :--- | :--- | :--- |
| **1** | **Portabilidad total sin candados (Export BeerXML + Import/Export BeerJSON)** | Brewfather cobra Premium ($30–$35/año) hasta para importar o sacar tus propias recetas; Brewer's Friend limita en Free | Es el paywall más odiado (*data lock-in*): impide migrar desde Brewfather/BeerSmith o compartir una receta con otro cervecero. | **$0.** Serialización/parsing puro en TypeScript cliente (como ya hace `lib/brewing/beerxml.ts`). |
| **2** | **Versionado de recetas (snapshots, diff y rollback)** | Brewer's Friend cobra $120–$135/año (Plus, 25 versiones); Brewfather cobra Premium ($30–$35/año) | Iterar una IPA o ajustar malta/lúpulo sin perder la versión que ganó medalla o se vendió bien es básico; hoy toca duplicar recetas a mano. | **$0.** Snapshots JSON (~3 KB c/u) o diffs comprimidos en IndexedDB. |
| **3** | **PDF descargable real (Brew Sheet limpia)** | Brewfather cobra Premium ($30–$35/año) para exportar PDF | En planta muchos imprimen o envían la hoja por WhatsApp al ayudante; `window.print()` varía por navegador y agrega encabezados/URL feos. | **$0.** Generación 100 % en cliente con librería liviana o SVG/Canvas → PDF (sin renderizado en servidor). |
| **4** | **Lotes ilimitados con fermentación, FG real y cata** | Brewer's Friend (tope 5), Brewfather (tope 25; funciones avanzadas en Premium) | Una receta no es un lote: necesitas congelar qué cocinaste ese día, registrar gravedad diaria, dry hop real, eficiencia y notas de cata para repetir el éxito. | **$0.** JSON ligero por lote (~5–10 KB) en IndexedDB; sincronización futura de solo texto es mínima. |
| **5** | **Inventario con descuento automático y costos reales** | Brewfather ($30–$35/año), Brewer's Friend ($36–$42/año personal, Pro compartido) | Comprar malta y lúpulo a ojo genera sobrestock vencido o quiebres el viernes antes de cocinar; además alimenta el costo real por lote. | **$0.** Tablas locales de insumos/lotes de compra + descuento determinista al iniciar/cerrar lote. |
| **6** | **Perfiles de equipo e insumos personalizados reutilizables** | Brewfather (estilos/perfiles limitados en Free), Brewer's Friend (topes Free) | En Colombia se usan maltas locales, lúpulos importados con AA% variable y ollas artesanales; re-escribir parámetros en cada receta genera fricción. | **$0.** Catálogo local extensible en almacenamiento del cliente + incluido en respaldo JSON. |
| **7** | **Gestión básica de fermentadores y barriles (kegs)** | Brewer's Friend solo en Pro; Brewfather requiere terceros/API; SaaS cerveceros cobran $100–$200/mes | El nanocervecero pierde la pista de qué fermentador está libre y qué barriles llenos tiene listos para despachar. Además, es el puente natural hacia `/bodega`. | **$0.** Estado local de tanques y kegs; en Fase 3 sincroniza con `/bodega`. |
| **8** | **Ingesta IoT gratuita acotada (Tilt, iSpindel, RAPT Pill)** | Brewfather ($30–$35/año), Brewer's Friend ($36–$42/año) | Quien ya compró un hidrómetro Wi-Fi/BT de $60–$150 USD resiente pagar suscripción anual solo para recibir un POST cada 15 minutos. | **Muy bajo (Fase 3)** si se aplica rate-limit (1 lectura cada 10–15 min) y *downsampling* al cerrar lote. |

---

### 4.2 Guardrails de Infraestructura: Qué NO dar gratis sin límites (para no quemar costos)

Regla de oro financiera: **todo lo que corre en la CPU/almacenamiento del usuario es 100 % gratis e ilimitado; todo lo que genera consumo recurrente de egress, cómputo cloud, tokens o mensajería paga lleva límite duro o vive en un plan pago / B2B.**

| Funcionalidad | Riesgo / Costo de infraestructura | Cómo lo monetiza la competencia | Regla / Límite recomendado para Bitácora |
| :--- | :--- | :--- | :--- |
| **Fotos, etiquetas y adjuntos pesados en nube** | Almacenamiento acumulado + *egress* de ancho de banda creciente mes a mes. | Brewfather limita a 5 GB en Premium Plus ($49.99/año). | **Local:** permitir adjuntos livianos en IndexedDB comprimidos a WebP (<200 KB). **En nube (Fase 3):** tope estricto de 20–50 MB por cuenta o reservado a plan pago; nunca binarios sin comprimir. |
| **IA / LLM generativa** (crear recetas, diagnósticos por chat, visión) | Costo variable directo por token/llamada; un usuario intensivo puede costar más que una suscripción. | Brewfather cobra Premium Plus ($49.99/año) con tope (~500 créditos/mes). | **No incluir LLM abierto gratis.** Mantener y ampliar el motor determinista local (`alquimista-datos.ts`, `consejos-estilo.ts`, costo **$0**). Si algún día hay IA, siempre con cuota mínima estricta o BYOK / pago. |
| **Ingesta IoT de alta frecuencia (1–10 s, PID / glicol)** | Millones de escrituras/mes en base de datos de series temporales y explosión de invocaciones serverless. | SaaS industriales y controladores propietarios de pago; Brewfather exige intervalos mínimos (15 min). | **Aceptar máximo 1 lectura cada 10–15 min** (rechazar con HTTP 429 frecuencias mayores) y aplicar **downsampling** automático al cerrar el lote (conservar puntos clave/curva resumida, borrar crudos >90 días). |
| **Alertas SMS y WhatsApp Business API automatizado** | Costo directo por mensaje entregado (tarifa por conversación/SMS de Meta/Twilio). | Brewer's Friend exige Premium Plus ($120–$135/año) para alertas avanzadas. | **Nunca gratis automatizado.** Usar notificaciones locales Tauri/PWA (costo **$0**) y email con tope diario bajo. Mantener WhatsApp solo como enlace manual `wa.me` (costo **$0**), igual que en TapHaus. |
| **Analítica BI pesada, multi-sede y roles multi-usuario** | Consultas agregadas complejas, auditoría de permisos, soporte B2B dedicado y responsabilidad contable. | Brewer's Friend Pro, Brewgenix comercial futuro, Ekos/Beer30 ($200+/mes). | **Frontera exacta con TapHaus `/bodega`:** Bitácora Gratis es monousuario / una planta. Multi-usuario, clientes, facturación, parque comercial de barriles y reportes financieros van en el ecosistema B2B de TapHaus. |

---

## 5. Plan de Implementación Técnica (Backlog Priorizado sobre la Arquitectura Real de `Paila`)

### Convenciones arquitectónicas obligatorias para las 3 fases
1. **Export estático innegociable en `Paila`:** `next.config.ts` mantiene `output: "export"`. Cero route handlers (`app/**/route.ts`) y cero Server Actions dentro de `Paila`. Cualquier servicio en nube (Fase 3) vive como API externa (Supabase / Edge Functions) consumida opcionalmente por el cliente sin degradar el modo 100 % offline.
2. **Regla del doble motor (`TS` ↔ `Rust/WASM`):**
   - **SÍ requiere paridad Rust/WASM:** todo cambio en fórmulas cerveceras, balance hídrico, macerado, química de agua/pH, carbonatación o costeo. Obliga a actualizar `lib/brewing/*.ts`, `motor/src/*.rs`, `motor/src/tipos.rs`, `motor/src/despacho.rs`, regenerar vectores (`npx tsx scripts/vectores/todos.ts`), recompilar WASM (`node scripts/compilar-motor.mjs`) y pasar `npm run verificar`.
   - **NO requiere duplicarse en Rust/WASM:** formatos de intercambio (BeerXML/BeerJSON), versionado/diff JSON, generación PDF, CRUD de inventario/lotes/fermentadores/barriles, IndexedDB, UI y capa de sincronización. Mantener Rust estrictamente enfocado en matemática pura evita sobrecarga de mantenimiento.
3. **Migración y resiliencia:** todo campo nuevo en `RecetaCervecera` sube o extiende de forma retrocompatible `VERSION_ESQUEMA_RECETA` en `lib/brewing/normalizar.ts`, entra en el respaldo completo de `lib/almacen-recetas.ts` y respeta la estrategia de caché de `public/sw.js` (incrementando versión de caché `bitacora-olla-vN` cuando cambien assets precacheados).
4. **Estampa y modos `/` vs `/pro/`:** todo componente nuevo sigue tokens/clases de `components/estampa/estampa.css` y `lib/brand/estampa.ts`. `/` (Sencillo) sigue limpio y directo; la gestión avanzada (versionado, inventario, lotes, tanques) vive en `/pro/` (ampliando pestañas o sub-vistas sin romper la rejilla móvil).

---

### Fase 1 — Quick Wins (Alto impacto, bajo esfuerzo · Infraestructura: $0)
*Meta: Eliminar el data lock-in de la competencia, pulir la calidad visual/nativa y entregar 4 Paywall Killers rápidos sin cambiar todavía la arquitectura base.*

#### 1.1 Portabilidad Total: Exportación BeerXML v1.0 + Import/Export BeerJSON 1.0
- **Paywall que mata / Impacto:** Mata el paywall más criticado de Brewfather ($30–$35/año por importar/exportar) y habilita migración directa de 1 clic desde Brewfather, Brewer's Friend, BeerSmith y Grainfather.
- **Esfuerzo / Infra:** **Bajo** · **$0 cliente**.
- **Paridad TS + Rust/WASM:** **NO** (capa de serialización/conversión de formatos; no altera fórmulas).
- **Archivos y módulos exactos:**
  - Extender `lib/brewing/beerxml.ts`: añadir `exportarRecetaBeerXml(receta, resultado)` y `exportarColeccionBeerXml(recetas)` (XML puro sin DOM, escapado seguro, mapeo de fermentables, lúpulos con uso `Boil`/`Whirlpool`/`Dry Hop`/`First Wort`, levadura, macerado y sales de agua).
  - Crear `lib/brewing/beerjson.ts`: `importarBeerJson(texto)` y `exportarBeerJson(receta, resultado)` bajo el esquema BeerJSON 1.0 (`beerjson.version = 1.0`), reemplazando el aviso actual de "no soportado" en `components/bitacora/bitacora-app.tsx` (líneas ~962–967).
  - UI: botones de descarga en el menú de receta de `components/bitacora/bitacora-app.tsx` (disponibles en `/` y `/pro/`).
  - Pruebas: ampliar `pruebas/beerxml.test.ts` (round-trip import→export→import) y crear `pruebas/beerjson.test.ts`.
  - Esquema/PWA: sin cambios en `VERSION_ESQUEMA_RECETA` ni en `public/sw.js`.

#### 1.2 Versionado de Recetas (Snapshots Inmutables, Diff Legible y Rollback)
- **Paywall que mata / Impacto:** Mata un paywall de $120–$135/año en Brewer's Friend Plus y $30–$35/año en Brewfather Premium.
- **Esfuerzo / Infra:** **Bajo** · **$0 cliente**.
- **Paridad TS + Rust/WASM:** **NO** (gestión documental sobre `RecetaCervecera`).
- **Archivos y módulos exactos:**
  - Extender `lib/brewing/types.ts`: añadir interfaz `VersionReceta { id, numero, etiqueta?, creadaEn, notaCambio?, resumenMetricas: { og, fg, abv, ibu, srm }, snapshot: Omit<RecetaCervecera, 'versiones'> }` y campo opcional `versiones?: VersionReceta[]` (o colección paralela ligada por `recetaId` en almacenamiento para no inflar el payload que viaja a WASM). *Recomendación técnica:* guardarlo en clave/store separado (`taphaus_bitacora_versiones_v1` y luego IndexedDB) para mantener `RecetaCervecera` liviana al serializar hacia `motor/src/tipos.rs`.
  - Crear `lib/versionado-recetas.ts`: `crearSnapshot()`, `compararVersiones(vA, vB)` (diff semántico legible: grano, lúpulo, levadura, macerado, agua), `restaurarVersion()`, límite sano por receta en `localStorage` (p. ej. 20 snapshots hasta migrar a IndexedDB en Fase 2).
  - Extender `lib/almacen-recetas.ts`: incluir la nueva clave en el respaldo completo (`exportarRespaldoCompleto` / `importarRespaldoCompleto`).
  - UI: crear `components/bitacora/historial-versiones.tsx` (drawer/panel en `/pro/`, pestaña Receta) con botón "Guardar versión" y "Restaurar".
  - Pruebas: crear `pruebas/versionado-recetas.test.ts`.

#### 1.3 Catálogo Personalizado de Insumos + Perfiles de Equipo Reutilizables
- **Paywall que mata / Impacto:** Resuelve la mayor queja práctica en LATAM (maltas locales, AA% real de cada bolsa de lúpulo, ollas artesanales) y cierra la brecha con los perfiles de equipo de Brewfather.
- **Esfuerzo / Infra:** **Bajo–Medio** · **$0 cliente**.
- **Paridad TS + Rust/WASM:** **NO en fórmulas** (las fórmulas ya reciben los atributos numéricos del fermentable/lúpulo y los campos de equipo dentro de `RecetaCervecera`; solo se debe verificar en `motor/src/tipos.rs` y `motor/src/datos.rs` que una levadura personalizada pueda pasar atenuación/parámetros explícitos si hoy solo se busca por `levaduraId` en el catálogo embebido — **si se añade levadura custom con parámetros propios, sí requiere campo opcional en `types.ts` + `motor/src/tipos.rs` + `motor/src/receta.rs` + vectores**).
- **Archivos y módulos exactos:**
  - Crear `lib/catalogo-usuario.ts`: tipos `FermentableUsuario`, `LupuloUsuario`, `LevaduraUsuario`, `PerfilEquipo { id, nombre, volumenFinalLitros, eficienciaBrewhousePct, modoMacerado, equipoMacerador, masaMaceradorKg, absorcionGranoLkg, espacioMuertoLitros, tasaEvaporacionBaseLh, perdidaTrubLitros, absorcionDryHopLkg }` + store reactivo (`useSyncExternalStore`) persistido en `taphaus_bitacora_catalogo_v1` y `taphaus_bitacora_equipos_v1`.
  - Extender `lib/brewing/catalogo-insumos.ts`: helpers `combinarCatalogo(base, usuario)` manteniendo los 19/8/6 base intactos.
  - Extender `lib/almacen-recetas.ts`: sumar ambas claves al respaldo completo.
  - UI: selector de perfil de equipo ("Aplicar perfil" / "Guardar equipo actual como perfil") en pestaña Olla de `/pro/` y botón "+ Insumo propio" en los selectores de `components/bitacora/`.
  - Pruebas: `pruebas/catalogo-usuario.test.ts` (y vectores WASM solo si se agregan campos explícitos de levadura custom).

#### 1.4 PDF Descargable Real (Brew Sheet Profesional en Cliente)
- **Paywall que mata / Impacto:** Mata el paywall de exportación PDF de Brewfather ($30–$35/año) y ofrece una hoja de cocción limpia lista para imprimir o compartir por WhatsApp en planta.
- **Esfuerzo / Infra:** **Bajo** · **$0 cliente**.
- **Paridad TS + Rust/WASM:** **NO** (solo presentación/exportación).
- **Archivos y módulos exactos:**
  - **Nota de dependencias:** evaluar con Deivis si se agrega una dependencia liviana client-side (ej. `jspdf` ~90 KB gzipped) o si se construye un generador PDF vectorial mínimo sin dependencias externas en `lib/exportar-pdf.ts` (respetando la regla de no instalar paquetes sin aprobación previa).
  - Crear `lib/exportar-pdf.ts`: maqueta hoja A4/Carta en estilo *Estampa* (encabezado de receta y estilo, tabla de fermentables/lúpulos/agua/sales/ácido, cronograma de macerado y hervor, checklist de densidades en blanco para llenar a lápiz en planta y resumen de costos opcional).
  - Mantener intacto `@media print` en `components/estampa/estampa.css` como alternativa instantánea.
  - UI: acción "Descargar PDF (Hoja de cocción)" en `components/bitacora/bitacora-app.tsx`.

#### 1.5 Cierre de Deuda QA + Validación Tauri 2 en `/pro/`
- **Impacto:** Elimina fricciones reales ya detectadas en móvil/escritorio antes de abrir la app a más cerveceros.
- **Esfuerzo / Infra:** **Bajo** · **$0 cliente**.
- **Paridad TS + Rust/WASM:** **NO**.
- **Archivos y módulos exactos (según `docs/TRASPASO-siguiente-chat.md`):**
  - Defecto `E`: ajustar posicionamiento/z-index/altura de la alarma flotante en `components/bitacora/cronometro-hervor.tsx` y `components/estampa/estampa.css` para que no tape la cabecera.
  - Defecto `23`: estandarizar formato de decimales en pH, Rescate y Día de cocción (`components/bitacora/`).
  - Defecto `25`: mostrar aviso inline no invasivo al acotar límites (litros < 5, eficiencia > 92 %) en `components/bitacora/campo-numero.tsx` o controlador de receta.
  - Defecto `27`: corregir contraste visual de checkbox desmarcado en escritorio (`components/estampa/estampa.css` ~L690).
  - Limpieza manual en repo/PC: eliminar `components/estampa/botanica.tsx`, `components/estampa/particulas.tsx` y `tsconfig.tsbuildinfo`.
  - Verificación Tauri 2: comprobar navegación `/` ↔ `/pro/` y notificaciones en build empaquetado de `src-tauri/` (`src-tauri/src/lib.rs`, `lib/plataforma-tauri.ts`).

---

### Fase 2 — Diferenciadores (De calculadora a gestor integral de producción gratis · Infraestructura: $0)
*Meta: Superar funcionalmente al plan gratuito de Brewfather, Brewer's Friend y Grainfather juntos, preparando los datos locales para conectar con TapHaus `/bodega`.*

#### 2.1 Migración de Persistencia a IndexedDB (Cimiento de Fase 2)
- **Por qué va primero en Fase 2:** `localStorage` tiene tope de ~5 MB y operaciones síncronas. Al sumar lotes históricos, versiones, inventario y barriles, se agotaría rápido.
- **Esfuerzo / Infra:** **Medio** · **$0 cliente**.
- **Paridad TS + Rust/WASM:** **NO**.
- **Archivos y módulos exactos:**
  - Crear `lib/almacen/idb.ts`: wrapper ligero nativo sobre `window.indexedDB` (sin dependencias pesadas, o librería aprobada por Deivis) con *object stores*: `recetas`, `versiones`, `lotes`, `inventario`, `equipos`, `activos_planta` (fermentadores/barriles), `meta`.
  - Refactorizar `lib/almacen-recetas.ts`: migración automática e idempotente de las 8 claves `taphaus_bitacora_*` desde `localStorage` → IndexedDB al primer arranque, manteniendo fallback a `localStorage` si IndexedDB está bloqueado (modo privado restrictivo) y conservando sincronización entre pestañas vía `BroadcastChannel` + `fusionarRecetas` (fusión a 3 vías).
  - Actualizar respaldo completo JSON (`TapHaus-Bitacora-Respaldo-v3`) para volcar todos los *object stores* en un único archivo portable.
  - Pruebas: `pruebas/almacen-idb.test.ts` + actualización de `pruebas/almacen-recetas.test.ts`.

#### 2.2 Entidad `LoteProduccion` Completa (Ciclo de Vida, Curva de Fermentación y Cata)
- **Paywall que mata / Impacto:** Convierte a Bitácora en un verdadero cuaderno de planta (mata el tope de 5 sesiones de Brewer's Friend y 25 lotes de Brewfather).
- **Esfuerzo / Infra:** **Alto** · **$0 cliente**.
- **Paridad TS + Rust/WASM:** **SÍ (parcial)** — si se añaden cálculos nuevos de atenuación real aparente/real y ABV real a partir de OG/FG medidos (incluyendo corrección por refractómetro en fermentación, que ya existe en `planta.ts`), reutilizar `planta.ts` / `motor/src/planta.rs`; si se agregan funciones nuevas de resumen de lote, espejarlas en `motor/src/planta.rs` + `despacho.rs` + vectores.
- **Archivos y módulos exactos:**
  - Crear `lib/brewing/lotes.ts`: modelo `LoteProduccion { id, codigoLote, recetaId, versionRecetaId, snapshotReceta, estado: 'planificado' | 'coccion' | 'fermentacion' | 'acondicionamiento' | 'envasado' | 'terminado' | 'descartado', fechaCoccion, medicionesCoccion (reemplaza/extiende CoccionRegistrada), lecturasFermentacion: LecturaFermentacion[] ({ fecha, gravedadSg, tempC, ph?, fuente: 'manual' | 'iot', nota? }), adicionesPostCoccion: { dryHop, clarificantes, adjuntos }, volumenEnvasadoLitros, fgReal, abvReal, eficienciaRealPct, costoRealCop, notasCata: { aroma, apariencia, sabor, sensacion, puntaje?, comentarios }, fermentadorId?, barrilesAsignadosIds? }`.
  - Migrar/compatibilizar `lib/historial-cocciones.ts` y `lib/brewing/eficiencia.ts`: la eficiencia aprendida ponderada (5,4,3,2,1) se alimenta ahora directamente de los lotes cerrados sin perder las `CoccionRegistrada` anteriores.
  - UI: nueva vista/pestaña **"Lotes"** en `/pro/` (`components/bitacora/panel-lotes.tsx` + `components/bitacora/grafica-fermentacion.tsx` en SVG puro estilo *Estampa*, cero librerías pesadas de gráficos). Botón "Iniciar lote desde esta receta" que congela snapshot y arranca los relojes de `dia-olla.ts`.
  - Pruebas: `pruebas/lotes.test.ts`.

#### 2.3 Módulo de Inventario con Descuento Automático y Costeo Real en COP
- **Paywall que mata / Impacto:** Mata uno de los paywalls estrella de Brewfather ($30–$35/año) y Brewer's Friend ($36–$42/año), y conecta con la ventaja competitiva de costeo en COP de `Paila`.
- **Esfuerzo / Infra:** **Medio–Alto** · **$0 cliente**.
- **Paridad TS + Rust/WASM:** **NO** para CRUD/descuento de stock; **SÍ (revisión menor)** solo si `lib/brewing/planta.ts` y `motor/src/planta.rs` aceptan override opcional de precios unitarios por insumo provenientes del inventario (manteniendo retrocompatibilidad total en `AjustesPlanta` y vectores existentes).
- **Archivos y módulos exactos:**
  - Crear `lib/inventario.ts`: entidades `ItemInventario { id, tipo: 'fermentable' | 'lupulo' | 'levadura' | 'sal' | 'acido' | 'otro', insumoCatalogoId?, nombre, unidad: 'kg' | 'g' | 'sobre' | 'ml' | 'l', stockActual, stockMinimo, costoUnitarioCop, loteProveedor?, fechaVencimiento?, aaRealPct? }` y `MovimientoInventario { id, itemId, fecha, delta, motivo: 'compra' | 'lote' | 'ajuste' | 'merma', loteId? }`.
  - Lógica clave: `verificarFaltantesReceta(receta, inventario)` (lista de compras instantánea) y `descontarInsumosDeLote(lote, inventario)` (descuento reversible si el lote se cancela).
  - Conexión con `lib/brewing/planta.ts`: precargar costos de insumos en `AjustesPlanta` desde el costo promedio/última compra del inventario.
  - UI: pestaña **"Inventario"** en `/pro/` (`components/bitacora/panel-inventario.tsx`) con alertas visuales de stock bajo/vencimiento y botón "Lista de compra".
  - Pruebas: `pruebas/inventario.test.ts`.

#### 2.4 Gestión Local de Fermentadores y Barriles + Puente Preparado hacia TapHaus `/bodega`
- **Paywall que mata / Impacto:** Cubre el vacío de Brewer's Friend (solo Pro), Brewfather y Grainfather, y crea el **embudo estructural directo hacia TapHaus `/bodega`**.
- **Esfuerzo / Infra:** **Medio** · **$0 cliente**.
- **Paridad TS + Rust/WASM:** **NO**.
- **Archivos y módulos exactos:**
  - Crear `lib/activos-planta.ts`:
    - `Fermentador { id, nombre, capacidadLitros, tipo: 'plastico' | 'acero' | 'conico' | 'isobarico', estado: 'libre' | 'ocupado' | 'limpieza', loteActualId? }`.
    - `BarrilLocal { id, codigo, capacidadLitros: 20 | 30 | 50 | number, tipoValvula: 'sankey_d' | 'sankey_s' | 'corny', estado: 'vacio' | 'limpio' | 'lleno' | 'pinchado', loteId?, fechaLlenado?, ubicacionNota? }`.
  - Crear `lib/puente-taphaus.ts`: exportador de payload JSON estandarizado (`TapHaus-Lote-Bodega-v1`) con metadatos de receta, lote, volumen envasado, costo unitario COP y barriles llenos, listo para ser importado manualmente en `/bodega` hoy y por API en Fase 3.
  - UI: sub-sección en `/pro/` (pestaña Envasado o Bodega local) con `components/bitacora/panel-activos.tsx` y CTA discreto "Gestionar despachos y cobros en TapHaus `/bodega`".
  - Pruebas: `pruebas/activos-planta.test.ts`.

#### 2.5 Macerado Escalonado (*Step Mash*) + Química Avanzada Pendiente
- **Paywall que mata / Impacto:** Cierra la única brecha técnica relevante del motor cervecero de `Paila` frente a Brewfather (infusiones múltiples para lagers/trigo) y completa los pendientes documentados del motor de agua.
- **Esfuerzo / Infra:** **Medio** · **$0 cliente**.
- **Paridad TS + Rust/WASM:** **SÍ (obligatorio)**.
- **Archivos y módulos exactos:**
  - `lib/brewing/types.ts` + `motor/src/tipos.rs`: añadir `escalonesMacerado?: EscalonMacerado[]` (`{ nombre, tempC, minutos, tipo: 'infusion' | 'temperatura' | 'decoccion' }`), manteniendo retrocompatibilidad con `tempMaceracionObjetivoC` / `minutosMacerado` (`VERSION_ESQUEMA_RECETA = 3` en `lib/brewing/normalizar.ts`).
  - `lib/brewing/calculos.ts` + `motor/src/receta.rs`: cálculo de volumen y temperatura de agua hirviendo por escalón de infusión + balance hídrico actualizado.
  - `lib/brewing/agua.ts`, `lib/brewing/ph.ts` + `motor/src/agua.rs`, `motor/src/ph.rs`: soporte opcional para `Ca(OH)2` / `CaCO3` y ajuste fino de pH en cervezas oscuras (recalibración documentada).
  - `lib/brewing/dia-olla.ts` + `components/bitacora/reloj-macerado.tsx`: soporte de múltiples alertas secuenciales por escalón.
  - `motor/src/despacho.rs`, `scripts/vectores/todos.ts`, `motor/pruebas/vectores/*.json`, `scripts/compilar-motor.mjs`, `pruebas/*.test.ts`.

---

### Fase 3 — Ecosistema Avanzado (Backend ligero externo con guardrails · Sin romper modo estático/offline)
*Meta: Conectar la Bitácora offline con la nube, sensores IoT y TapHaus `/bodega` manteniendo el costo marginal cercano a cero gracias a cuotas estrictas.*

> **Principio arquitectónico de Fase 3:** `Paila` **sigue compilando 100 % estático** (`output: "export"`). La nube es una capa externa opcional (Supabase Auth + Postgres + Edge Functions, alineado con la decisión ya registrada en TapHaus). Si el usuario nunca inicia sesión, el 100 % de Fases 1 y 2 sigue funcionando gratis y offline.

#### 3.1 Sincronización Local-First Multi-Dispositivo + Puente Directo con TapHaus `/bodega`
- **Paywall que mata / Impacto:** Permite diseñar en el PC y cocinar desde el celular sin archivos manuales, y habilita el botón **"Enviar lote y barriles a TapHaus `/bodega`"** con la misma cuenta.
- **Esfuerzo / Infra:** **Alto** · **Backend ligero** (JSON delta con debounce; costo despreciable por usuario: <1 MB en Postgres).
- **Paridad TS + Rust/WASM:** **NO**.
- **Archivos y módulos exactos:**
  - Crear `lib/nube/cliente-sync.ts`: motor de sincronización *offline-first* sobre IndexedDB (`lib/almacen/idb.ts`) reutilizando la lógica de resolución de conflictos a 3 vías de `lib/almacen-recetas.ts` (`fusionarRecetas`), cola de operaciones pendientes (*outbox*) y envío solo cuando `navigator.onLine`.
  - Crear `lib/nube/auth.ts`: login opcional (magic link / OAuth) compartido con TapHaus (`/cerveceros`).
  - Extender `lib/puente-taphaus.ts`: publicación directa de lotes terminados y barriles llenos hacia la tabla comercial de `/bodega` (cuando la cuenta tenga perfil cervecero activo).
  - Actualizar `public/sw.js`: asegurar que las llamadas a la API externa nunca se cacheen como páginas HTML (`NetworkOnly` para dominio de API).

#### 3.2 Ingesta IoT Gratuita Acotada (Tilt, iSpindel, RAPT Pill, Plaato)
- **Paywall que mata / Impacto:** Mata el segundo paywall más fuerte de Brewfather ($30–$35/año) y Brewer's Friend ($36–$42/año), atrayendo a homebrewers avanzados y nanocerveceros.
- **Esfuerzo / Infra:** **Medio–Alto** · **Backend ligero con guardrails estrictos** (Edge Function de ingesta + tabla de lecturas).
- **Paridad TS + Rust/WASM:** **NO**.
- **Guardrails obligatorios:**
  - Webhook por token único asignable a un `LoteProduccion` activo.
  - **Rate-limit duro:** 1 lectura aceptada cada 10–15 minutos por dispositivo (HTTP 429 si excede).
  - **Downsampling automático:** al pasar el lote a estado `envasado`/`terminado`, compactar serie a 1 punto cada 2–4 horas (o curva clave) y purgar lecturas crudas antiguas.
- **Archivos y módulos exactos:**
  - Servicio externo (repo backend/Supabase): Edge Function `ingest-iot` con parsers para payloads estándar de **iSpindel**, **TiltBridge**, **RAPT Pill** y **custom JSON**.
  - En `Paila`: crear `lib/iot/dispositivos.ts` (gestión de tokens, enlace a `LoteProduccion`, visualización de última lectura) y conectar las lecturas al componente `components/bitacora/grafica-fermentacion.tsx` de Fase 2.

#### 3.3 REST API Pública + Webhooks Salientes con Cuota Justa
- **Paywall que mata / Impacto:** Equilibra el ecosistema técnico frente a Brewfather Premium (~500 req/h) y permite integrar *taplists*, pantallas de taproom o scripts propios.
- **Esfuerzo / Infra:** **Medio** · **Backend ligero con cuota**.
- **Paridad TS + Rust/WASM:** **NO**.
- **Guardrails obligatorios:** API key por usuario, límite **100–300 req/hora**, solo lectura + creación básica de lecturas/lotes, webhooks salientes limitados a eventos de cambio de estado de lote/barril con máximo 3 reintentos.
- **Archivos y módulos exactos:**
  - Servicio externo (Supabase Edge Functions): endpoints `/v1/recetas`, `/v1/lotes`, `/v1/barriles`, `/v1/inventario`.
  - En `Paila`: sección "Integraciones y API" en `/pro/` (`components/bitacora/panel-integraciones.tsx`) para generar/revocar claves y configurar URL de webhook.

#### 3.4 Frontera Comercial B2B (Monetización en TapHaus `/bodega`, NO en Bitácora)
- **Qué vive fuera de Bitácora Gratis:**
  - Equipos multi-usuario con roles (maestro cervecero, ayudante de planta, comercial, contador).
  - Gestión de clientes B2B, entregas/recolecciones de parque de barriles con trazabilidad comercial, cobros, facturación y reportes multi-sede.
  - Adjuntos pesados en nube (>50 MB) y analítica BI histórica comercial.
- **Implementación en `Paila`:** únicamente enlaces de continuidad y sincronización controlada vía `lib/puente-taphaus.ts`, manteniendo intacta la promesa: **Bitácora de Olla es y seguirá siendo gratis para diseñar, calcular y registrar tu cerveza.**

---

## 6. Resumen de Priorización Ejecutiva

| Fase | Horizonte sugerido | Paywalls destruidos | Costo de Infra | Dependencia de Backend |
| :--- | :--- | :--- | :--- | :--- |
| **Fase 1 — Quick Wins** | Inmediato (Sprints 1–2) | Export/Import Brewfather, Versionado BF/Brewfather, PDF Brewfather, pulido QA/Tauri | **$0** | Ninguna (`output: "export"`) |
| **Fase 2 — Diferenciadores** | Corto–Mediano plazo (Sprints 3–6) | Lotes ilimitados, Inventario + descuento auto, Fermentadores/Barriles, Step Mash, IndexedDB | **$0** | Ninguna (`output: "export"`) |
| **Fase 3 — Ecosistema** | Mediano plazo (con backend TapHaus) | Sync multi-dispositivo, IoT acotado (Tilt/iSpindel/RAPT), API/Webhooks, puente vivo a `/bodega` | **Muy bajo** (con guardrails) | Supabase / Edge Functions externas |
