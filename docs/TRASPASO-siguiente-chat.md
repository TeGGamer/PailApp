# Traspaso: Bitácora de Olla (para el siguiente chat)

Fecha: 23-nov-2026, actualizado el 16-dic-2026 (arquitectura Paila → Hola Negocios → TapHaus; git, QA con 50 recetas, buscador con la lista de Distrines, Rust instalado y tres niveles). Léelo completo antes de tocar código. **Si eres otra IA:** empieza por «Decisión de arquitectura (16-dic)» y «Hecho el 10-dic».

## Decisión de arquitectura (16-dic-2026 · Deivis)
- **TapHaus ya no tendrá `/bodega` propia.** El panel de control administrativo de las cervecerías pasa a ser **Hola Negocios** (sistema aparte, API en `D:\Aura\Taphaus Proyect\hola_negocios_api`).
- **Rol de Paila (`Bitácora de Olla`) en ese flujo:**
  1. El cervecero crea la receta y cierra el lote cocinado en Paila.
  2. Registra el embarrilado en barriles de **20 L, 30 L o 60 L** y la pérdida (ej. de **450 L** salen **10 barriles de 20 L** y **7 barriles de 30 L** = 410 L; los **40 L** restantes quedan como pérdida).
  3. Registra si usó barriles para embotellar (ej. tomar **2 barriles de 20 L = 40 L** para sacar **~110–115 botellas de 330 ml** o **~48–50 botellas de 750 ml**, registrando la merma de llenado).
  4. Desde ese inventario/cierre de Paila, el resultado neto (barriles disponibles + botellas 330/750 ml + mermas) **se sube a Hola Negocios**, donde alimenta el panel de control del cervecero y, desde ahí, la vitrina pública de **TapHaus**.
- Detalle general en `D:\Aura\Taphaus Proyect\README.md` y en `Boveda TapHaus/05 Decisiones/Registro de decisiones.md`.
- **Hecho el 16-dic (rama `feat/niveles`):** barriles de `60 L` y botellas de `750 ml`, motor `cierre-lote` (TS + Rust/WASM), puente `lib/hola/puente-hola.ts` + UI `cierre-lote-hola.tsx` (`paila.produccion.hola.v1`), insumos propios (maltas, lúpulos y levaduras con precio opcional) y `lib/brewing/auditoria-costos.ts` (`npm.cmd run verificar`: 307 pruebas TS y 19 targets Rust en verde).
- **Seguridad (16-dic):** revisión hecha; se gestiona vía Issue con el equipo (no tocar código de seguridad sin orden de Deivis).
- **Siguiente paso (Multiagente — BD PostgreSQL + `pgvector` + Baches + Agente Cervecero IA):** guía maestra y reparto por Olas («Cerebro + Obreros») en `docs/AGENTE-BD-MULTIAGENTE.md`.

**Dónde viven los documentos:** desde el 24-nov, este traspaso y `claude/PLAN-paso1-global-2026-11-24.md` están en el proyecto «TapHause Mobil» (se recuperaron del proyecto anterior). Hay copia en `Paila\docs\TRASPASO-siguiente-chat.md`.

## Proyecto
- **Qué es:** «Bitácora de Olla», la calculadora cervecera de TapHaus. Su dueño es Deivis, de Medellín.
- **Carpeta en el PC:** `D:\Aura\Taphaus Proyect\paila`.
- **Stack:**
  - Next.js 16 con exportación estática (`out/`).
  - Motor de referencia en TypeScript: `lib/brewing/*.ts`.
  - Motor en Rust compilado a WASM (`motor/`). Se usa cuando carga; si no, se usa el de TS.
  - App Tauri 2 en `src-tauri/`.
- **Dos páginas:** `/` es Sencillo y `/pro/` es Pro. Comparten las recetas en localStorage.
- **Verificar todo:** `npm.cmd run verificar` corre typecheck, lint, 279 pruebas TS, 18 pruebas Rust y build. En Windows usa `npm.cmd` / `npx.cmd`.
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
- **Antes de pisar archivos:** respaldar lo reemplazado en `Paila\respaldo-<fecha>`. Desde el 10-dic hay git: basta con trabajar en una rama.
- **Reglas fijas de Deivis:**
  - No cambiar fórmulas sin hacerlo igual en TS y Rust.
  - No instalar ni actualizar dependencias.
  - No tocar `motor/`, `src-tauri/`, `public/motor`, `lib/motor-rust` ni `package.json` sin que lo pida.

## Hecho el 10-dic (Claude)
- **Git:** el repo está en `Paila/`. Ramas:
  - `main`: estado inicial (lotes 1 a 4 del paso global).
  - `qa/claude-2026-12-10`: QA (banco de 50 recetas, +30 pruebas).
  - `feat/buscador-distrines`: sale de la de QA; commit `16ce6ab`. **Es la rama de trabajo actual.** Ninguna está unida a `main` todavía; Deivis no ha decidido el remoto (GitHub o Bitbucket).
- **QA:** reporte en `docs/qa-2026-12-10/reporte.md` (calificación, hallazgos por impacto, 50 recetas WASM = TS). `scripts/qa/navegador.mjs` recorre la app en Edge (360 y 1280 px); hoy da 75/75.
- **Buscador de maltas y lúpulos** (reemplaza los `<select>` de «Agregar» en la receta):
  - Lógica: `lib/brewing/buscar-insumos.ts` (sinónimos español/inglés, errores de tecleo, número = color °L/EBC o % alfa). UI: `components/bitacora/buscador-insumo.tsx`. Pruebas: `pruebas/buscar-insumos.test.ts`.
  - Si no encuentra, ofrece «Buscar un sustituto» (Alquimista).
- **Lista de Distrines** (Bogotá, Medellín, Cali; PDF de Deivis): `lib/brewing/precios-distrines.ts`, con tramos por cantidad. 27 maltas, 3 azúcares y 30 lúpulos.
  - Catálogo: 35 fermentables (antes 19) y 30 lúpulos (antes 8). Los ids viejos se conservan. Precios solo con Colombia/COP (`usaPreciosCatalogo`).
  - Colores de 13 maltas según las fichas de Bestmalz. `caramelo-60` se dejó en 60 °L porque una prueba lo exige.
  - **No entraron:** las 16 levaduras (Rust tiene su propia tabla), maltodextrina y lactosa (el modelo de FG las fermentaría), especias.
  - `motor/datos/fermentables.json` y `lupulos.json` quedaron viejos. No afecta (Rust solo usa las levaduras), pero se regeneran en el lote 5a de la propuesta.
- **Rust instalado en el PC** (rustup en `%USERPROFILE%\.cargo`, rustc 1.100.1, target `wasm32-unknown-unknown`, `wasm-bindgen-cli` 0.2.130). Visual Studio 2026 con C++ ya estaba. `cargo test` del motor: 18/18. El build a WASM compila. Hay que abrir una terminal nueva para que `cargo` quede en el PATH.
- **Propuesta de tres niveles (Olla · Planta · Laboratorio):** `docs/PROPUESTA-niveles-2026-12-10.md`. Regla: el nivel cambia lo que se ve, nunca cómo se calcula.

## Hecho el 10-dic por la tarde: lotes 5a, 1, 2, 3 y 4 de la propuesta (rama `feat/niveles`, sale de `feat/buscador-distrines`)
- **5a:** `motor/datos` y vectores regenerados con el catálogo nuevo; Rust 18/18; WASM recompilado (`public/motor/motor_bg.wasm`). `scripts/compilar-motor.mjs` usaba `.pathname` y fallaba con los espacios de la carpeta: ahora `fileURLToPath`. Las 50 recetas: WASM = TS.
- **1 · Tres niveles:** `components/bitacora/niveles.ts` (`NIVELES`, `esPlanta`, `esLaboratorio`). Los ids internos siguen siendo `sencillo` («/», se ve como **Olla**) y `pro` («/pro/», **Planta**); nuevo `laboratorio` en `app/laboratorio/page.tsx` («/laboratorio/»). Los módulos usan `esPlanta(modo)` en vez de `modo === "pro"`. Cabecera con 3 botones («Lab» a ≤400 px). La pestaña corta «Olla» de Planta pasó a «Hervor». `public/sw.js` v5 guarda las 3 páginas. Al abrir «/», si el último nivel fue Planta o Laboratorio, va allá.
- **2 · Afinar:** `lib/brewing/afinar.ts` (umbrales, rangos razonables y las fórmulas del motor despejadas) y `components/bitacora/afinar.tsx` (`BloqueAfinar`). Solo en Laboratorio: temperatura del grano (en `calculadora-maceracion.tsx`) y lo que retiene el dry hop (en `constructor-receta.tsx`). Planta dice qué valor se usó («Calculado con el grano a 22 °C…»). Olla lista ambos en «ajustes de Planta o Laboratorio».
- **3 · Efecto en unidades reales:** cada bloque dice «Sin tu dato… el macerado se corre ±0.6 °C: no se nota» o «Con tu dato: agua de empaste a X → Y °C…», y en el dry hop los litros envasados.
- **4 · Curiosidades:** `components/bitacora/curiosidades.tsx`, pestaña solo del Laboratorio: °Plato, alcohol Hall frente a la fórmula corta y ABW, atenuación aparente y real, extracto real, IBU en altura y a nivel del mar, BU:GU frente al estilo, MCU/SRM/EBC, calorías, hervor, presión, CO₂ residual y Terrill cúbica frente a lineal (si hay °Brix). Sin campos ni cálculos nuevos.
- **Pruebas:** `pruebas/niveles.test.ts` (10, mide los umbrales con las 50 recetas) y `paginas.test.ts` actualizado. Total 289 TS, 18 Rust. Navegador (`scripts/qa/navegador.mjs`): 97/97, con capturas `*-09-lab-afinar` y `*-10-lab-curiosidades`.

## Hecho el 10-dic por la noche: lotes 5b, 5c y 5d (rama `feat/niveles`; TS y Rust a la par)
- **5b · Levaduras Fermentis de Distrines:** `CATALOGO_LEVADURAS` pasa de 6 a 16. Nuevas: K-97, S-33, T-58, WB-06, BW-20, W-68, BE-134, S-189, S-23, SH-45 (atenuación y temperatura: punto medio de las fichas de Fermentis). Precio del sobre de 11,5 g de Distrines; US-05 bajó de 19.500 a 17.500, S-04 a 17.000, W-34/70 a 24.000. SH-45 solo viene en 500 g: su «sobre» es el equivalente (13.800). No entran LD-20 (con enzima, ~100 % de atenuación) ni F2 (refermentar en botella). BeerXML (`CLAVES_LEVADURAS`) reconoce las nuevas. Rust las lee de `motor/datos/levaduras.json` (sin cambios de código).
  - El banco de 50 recetas usa ahora K-97 (Kölsch, Altbier), WB-06 (Hefeweizen, OG bajada a 1.047 porque atenúa mucho), BW-20 (Witbier) y BE-134 (Saison). `esperados.json` regenerado.
- **5c · Lo que no fermenta:** campo `noFermentable` en el catálogo (TS `InsumoFermentableCatalogo`, Rust `no_fermentable` con `serde(default)`); `esNoFermentable(insumoId)` / `datos::es_no_fermentable`. FG = 1 + (GU fermentable·(1 − atenuación) + GU no fermentable)/1000. Sin esos insumos la FG es idéntica a la de antes. Catálogo: **maltodextrina** (Distrines, 10.000/9.000/8.000 por kg) y **lactosa** (Distrines no la trae: ≈ 24.000/kg, editable). El buscador dice «no fermenta (queda en la FG)». BeerXML: «lactose», «milk sugar», «maltodextrin».
  - Ojo, sin cambiar: la dextrosa y los demás azúcares siguen fermentando con la atenuación de la levadura (en la realidad, casi del todo). Sería un lote aparte.
- **5d · Calcio en lotes chicos:** `autocalcularSalesParaObjetivo` (TS `agua.ts` y Rust `agua.rs`), tras pesar a 0.1 g, si el calcio quedó < 50 ppm sube 0.1 g la sal que más calcio aporta hasta llegar. Prueba con aguas blandas × perfiles × 5–14 L: nunca «Calcio bajo».
- **Pruebas:** `pruebas/levaduras-lactosa-calcio.test.ts` (10). Vectores nuevos: 4 recetas con lactosa/maltodextrina y 5 lotes chicos por receta. Costos (`planta.test.ts`, `region.test.ts`) actualizados al sobre de 17.500. Total 298 TS, 18 Rust (1.849 vectores de receta, 531 de agua). Navegador 99/99.

## Hecho el 25-nov por la noche: lote 4 del paso global, Agua objetivo y ajuste (respaldo en `respaldo-2026-11-25c`)
- **Decisiones de Deivis (25-nov):**
  - Con un agua famosa manda **su** proporción sulfato/cloruro; si se aleja de la del estilo (más del doble o menos de la mitad), solo se avisa.
  - La dilución con ósmosis **la propone la app y la acepta el cervecero** (botón «Usar X %»): hace falta tener esa agua.
- **Tarjeta nueva «Agua objetivo»** (solo Pro, entre «Tu agua» y «Sales y ácido»): `components/bitacora/agua-objetivo.tsx`.
  - «¿Qué agua buscas?»: «Según el estilo: …», «Para el estilo» (los 5 perfiles de siempre) y «Aguas famosas (históricas)». El selector salió de «Sales y ácido».
  - Tabla lado a lado: Tu agua | Objetivo | Diferencia (objetivo − tu agua) | Queda (con ósmosis, sales y ácido), más SO₄:Cl y pH. Lo que tu agua trae de más va en negrita roja (`data-bajar`). Cabe en 360 px.
  - Bloque de ósmosis: campo % (paso 5), «X L de tu agua + Y L de ósmosis = Z L», sugerencia con «Usar X %» y «Quitar la ósmosis».
  - «Punto dulce: lo que se ajustó del objetivo» (lista de recortes), aviso de proporción con aguas famosas y «¿Qué es el punto dulce?».
- **Aguas famosas:** `lib/brewing/aguas-famosas.ts` (ids `famosa-…`): Pilsen, Múnich, Dortmund, Viena, Burton, Dublín, Londres, Edimburgo. Valores de Palmer (How to Brew) según el BJCP (https://www.bjcp.org/?p=3216), con nota de aproximadas; Burton avisa que varía según la fuente.
  - `aguaObjetivoDe` (TS y Rust) las busca y les pone el **pH del macerado del estilo** (`perfilAguaDelEstilo`).
  - Rust las lee de `motor/datos/aguas-famosas.json` (lo exporta `scripts/exportar-datos.ts`).
- **Lógica nueva:** `lib/brewing/ajuste-agua.ts`, con espejo en `motor/src/ajuste_agua.rs`.
  - `mezclarConOsmosis(origen, pct)`, `aguaDeLoteDe(receta)`, `pctOsmosisValido`.
  - `metaPuntoDulce({ objetivo, agua })`: pH 5.2–5.6 → calcio 50–150 (si las sales lo pasarían de 150, bajan sulfato y cloruro juntos; si no llegan a 50, suben juntos hasta 51 por el redondeo de las pesadas) → proporción del objetivo → máximos (SO₄ 350, Cl 250, Mg 35, Na 100; sulfato y cloruro bajan juntos). Devuelve `meta` y `recortes` (motivos: maximo, proporcion, calcio, calcio-minimo, calcio-agua, rango).
  - `sugerirDilucion({ agua, objetivo })`: Ca, Mg y Na solo si pasan su máximo (150/35/100); SO₄ y Cl si pasan lo que dejaría el punto dulce con ósmosis pura, con holgura (10 ppm, 15 % del ion o 20 % del otro del par). Redondea hacia arriba a múltiplos de 5 %.
  - `avisoProporcion`, `fmtProporcion` («3:1», «1:2»): solo TS (son de pantalla).
  - **No se enrutan al WASM** (el motor compilado de antes no las conoce y cada fallo contaría). El calculador de sales (`autocalcularSalesParaObjetivo`) **no cambió**: recibe la meta del punto dulce. Por eso **no hace falta recompilar el WASM**; si se recompila, quedan dentro (están en `despacho.rs`).
- **Campo nuevo `planta.osmosisPct`** (0–100, entero; sin valor = solo tu agua). Lo normaliza `normalizar.ts`, no pasa a una receta nueva (`PLANTA_DEL_LOTE`) y Rust lo lee en `ajustes_planta_de` (`osmosis_pct`). El motor Rust pasa `planta` tal cual al escalar: no hizo falta tocar `CAMPOS_SOLO_INTERFAZ`.
- **`quimicaDeReceta`** (`quimica-receta.ts`) ahora calcula todo: tu agua, la del lote (con ósmosis), objetivo, meta, recortes y dilución sugerida. La usan «Agua objetivo», «Sales y ácido» (ya no repite el cálculo) y el día de olla.
  - «Sales y ácido»: cada agua dice «X L de tu agua + Y L de ósmosis»; la rejilla de iones se cambió por «Sulfato:cloruro del lote» (los iones van en la columna Queda).
  - Día de olla (Sencillo y Pro): si hay ósmosis, paso «Antes · Prepara el agua (Z L): X L de tu agua y Y L de ósmosis o destilada (N %)».
  - «Tu agua» (Sencillo y Pro) avisa «Esta receta la mezcla con N % de ósmosis…».
  - El corrector de pH y el macerado usan la alcalinidad del agua del lote (`aguaDeLoteDe`).
- **Qué cambia en recetas viejas:** con las aguas de Colombia y los 5 perfiles por estilo, nada (hay prueba). Cambian las sugeridas solo cuando el punto dulce actúa: p. ej. «No sé» + West Coast (el calcio quedaba en ~158, ahora 150) o ósmosis + Pils (el calcio se completa con sulfato y cloruro en la proporción del objetivo).
- **Vectores:** `scripts/vectores/ajuste-agua.ts` → `motor/pruebas/vectores/ajuste-agua.json` (824), más 5 casos en `ajustes.json`. Prueba Rust nueva `motor/tests/ajuste_agua.rs`; `tests/despacho.rs` incluye el área.
- **Pruebas nuevas:** `pruebas/ajuste-agua.test.ts` (12). Total: 236 de TS y 18 de Rust.
- **Probado a 390×844 y 360×640** con Playwright (`/home/claude/qa/lote4.py`, no queda en el PC): agua dura + Hazy → «Usar 70 %» → mezcla en las tres tarjetas y en Sencillo; Burton con aviso y punto dulce; quitar la ósmosis. Sin errores de consola ni scroll lateral.

## Hecho el 25-nov por la tarde: lote 3 del paso global, Tu agua (respaldo en `respaldo-2026-11-25b`)
- **Tarjeta «Tu agua»** en Sencillo y en Pro (en «Macerado y agua», antes de Sales y ácido). Código: `components/bitacora/tu-agua.tsx` (`TuAgua`, `FormularioAgua`, `useMisAguas`) y la lógica en `lib/brewing/tu-agua.ts`.
  - Lista «¿Qué agua usas?»: la de la zona (o «Sin elegir: agua moderada» en la zona «a mano»), Mis aguas, Rápidas («No sé», «Ósmosis o destilada»), Acueductos de Colombia (solo con región Colombia o si ya está elegido) y «+ Crear mi agua».
  - Pro muestra además los iones («Ca 14 · Mg 3 … mg/L · pH 7.2»). Sencillo, no.
  - Se quitaron de Sales y ácido el selector «Agua de partida» y el editor «Mi reporte de agua». La prueba PP8 de `interfaz-2.test.ts` ahora revisa el formulario nuevo.
- **Mis aguas:** se guardan por dispositivo en `taphaus_bitacora_aguas_v1` (máx. 30; entra sola en el respaldo completo por el prefijo). Se crean, editan y borran (borrar pide confirmación).
  - **La receta guarda una copia** en `planta.aguaPropia` (con el id `mia-…`) y `perfilOrigenId: "propia"`. Así Rust, exportar y compartir siguen igual, y un lote viejo no cambia si después editas tu agua. Si borras un agua, la receta la muestra como «(guardada en esta receta)».
- **Formulario guiado:** reporte en mg/L/ppm o meq/L; alcalinidad como CaCO₃ (× 1,22) o bicarbonato; dureza total como CaCO₃ solo si falta Ca o Mg (reparte 70/30 o completa el que falta); pH. Muestra «Queda: Ca … mg/L» y avisa si el balance iónico pasa del 10 %.
  - **Kit GH/KH de acuario** (°dH/gotas o ppm): Ca/Mg 70/30, HCO₃ = KH × 1,22, Na 10 y el resto de la carga mitad sulfato, mitad cloruro. Queda marcada «Ojo: estimada…» (el aviso se conserva al editar).
- **Arreglado el error de base:** la zona «a mano» ya no usa EPM sino «No sé» (Ca 50, Mg 10, Na 15, SO₄ 40, Cl 30, HCO₃ 140, pH 7.5; cargas balanceadas), con aviso de pH aproximado. Las zonas de Colombia siguen con su acueducto.
  - «No sé» vive en `PERFILES_AGUA_ORIGEN` (`zonas-colombia.ts`) porque Rust lee esa lista.
- **Rust:** no cambió el código. Se regeneraron `motor/datos/` (zonas, perfiles de agua y, de paso, `lupulos.json` con `rol`) y los vectores (`agua.json`, `ajustes.json`, con 3 casos nuevos). Pasan las 17 pruebas.
  - El WASM compilado conserva los JSON viejos. No afecta: el agua de origen se resuelve solo en TS. Al recompilar el WASM en el PC quedan al día.
- **Pruebas nuevas:** `pruebas/tu-agua.test.ts` (9). Total: 224 de TS y 17 de Rust.
- **Probado a 390×844 y 360×640** con Playwright: México en zona «a mano» → «No sé» con aviso; crear desde reporte; kit con aviso; editar; borrar (queda la copia); Sencillo comparte Mis aguas; Colombia ve sus acueductos. No hubo errores de consola ni scroll lateral.

## Hecho el 25-nov: lote 2 del paso global, altitud y clima (respaldo en `respaldo-2026-11-25`)
- **Pestaña Pro «Altitud y clima»** (antes «Zona y altitud»). El id sigue siendo `zona`, así que `/pro/?pestana=zona` sirve igual.
  - Código: `components/bitacora/selector-zona.tsx` (`SelectorZona`, `BotonUbicacion`, `lugarDeReceta`).
- **Botón «Usar mi ubicación»** en Pro y en Sencillo. Pide permiso solo al tocarlo. El orden:
  1. La altitud del teléfono, si está entre −50 y 5.000 m (un 0 exacto cuenta como «sin dato»). Se limita a 0–4.500 m.
  2. Si no, la ciudad más cercana de la lista, sin internet (haversine, hasta 75 km): «≈ 2.240 m (cerca de Ciudad de México)».
  3. Si no, un aviso y el botón «Escribir los metros» (en Pro enfoca el campo; en Sencillo abre Pro en esta pestaña).
  - Se guardan los metros (`zonaId: "manual"` + `altitudManualM`). Las coordenadas no se guardan.
  - Sin https, o sin geolocalización, avisa y pide la ciudad o los metros.
- **Lista de ciudades:** `lib/regiones/altitud.ts` (`CIUDADES_ALTITUD`, `resolverUbicacion`, `parcialAltitud`, `ciudadDeReceta`, `ciudadesPorPais`, `formatearMetros`). Es la lista del PLAN más las zonas de Colombia.
  - Las ciudades que ya son zona del paquete Colombia (Medellín, Rionegro, Santa Elena, Bogotá, Costa Caribe) eligen esa zona. Conservan su agua y su temperatura, y Rust no cambia. Bogotá queda en los 2.600 m de la zona (la ciudad está a ~2.640 m: 0,1 °C de diferencia).
  - Las demás escriben `zonaId: "manual"`, así que todavía usan el agua de EPM (lo arregla el lote 3).
  - La temperatura ambiente sigue manual. Solo las zonas de Colombia traen la suya, como antes.
  - La lista va agrupada por país, con el país de la región primero. Los metros salen con el formato del país («1.495 m», «2,240 m»).
- **Sencillo:** «Calculado para Medellín · Valle de Aburrá (1.495 m, hierve a 95.0 °C)» o, con metros sueltos, «Calculado para 1.539 m (hierve a 94.9 °C)». Debajo va el botón compacto.
- **El motor no se tocó** (ni TS ni Rust ni WASM ni vectores).
- **Pruebas nuevas:** `pruebas/altitud.test.ts` (11). Total: 215 de TS y 17 de Rust.
- **Probado a 390×844 y 360×640** con Playwright: México sin altitud → CDMX, lista → Denver, sin ciudad cerca → foco en los metros, permiso negado, Sencillo con la altitud del teléfono (y sigue tras recargar). No quedan coordenadas en localStorage. No hubo errores de consola ni scroll lateral.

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

## Siguiente paso exacto (actualizado el 10-dic)
0. **Primero:** Deivis prueba los tres niveles en el celular. Pendientes de aprobar: lotes 6 y 7 de `docs/PROPUESTA-niveles-2026-12-10.md`; unir las ramas a `main` y elegir remoto. Hallazgos del QA aún abiertos: ver `docs/qa-2026-12-10/reporte.md`.
1. **Prueba en el celular de los lotes 1 a 4.** Deivis tiene la lista (abajo, en «Pruebas en el celular»). Él manda captura y una frase por cada falla; se corrige, se corre `npm run verificar` y se le dice qué volver a probar.
2. Al terminar las pruebas, actualizar este traspaso (proyecto y `Paila\docs`).
3. Luego los lotes 5 (botellas rápidas) y 6 (`lote.json`), y después el módulo Cervecerías (ver el PLAN y `claude/ESTRATEGIA-monetizacion-2026-11-24.md`).
4. Después: la bóveda de Obsidian en `Paila\Boveda TapHaus` (Deivis la dejó para más adelante).

## Pruebas en el celular (lotes 1 a 4), lista que tiene Deivis
0. PC: `npm run verificar` (verde) → `abrir-en-celular.bat` → en el celular, `http://<ip>:3002`. GPS por http: `chrome://flags/#unsafely-treat-insecure-origin-as-secure` con `http://<ip>:3002`, Enabled, Relaunch (después de la prueba 2.1).
1. Lote 1: borrar datos del sitio (candado → Configuración del sitio → Borrar y restablecer) → «¿Dónde cocinas?»; México/MXN (precios en 0, decimales, «Precio (MXN/kg)»); «Vendo» en México (0 %) y en Colombia (48/19/8); botón del pie.
2. Lote 2: 2.1 sin flag, aviso de https; con flag, «Usar mi ubicación» en Sencillo y en Pro (permiso solo al tocar); otra ciudad; metros a mano cambian el hervor.
3. Lote 3: zona «a mano» → «No sé» con aviso; crear desde reporte y desde kit; editar; borrar (la receta conserva la copia); Mis aguas compartidas.
4. Lote 4: tarjeta y lista; tabla sin scroll; agua dura + Hazy → «Usar 70 %» → mezcla en Agua objetivo, Sales y ácido, Tu agua y día de olla en Sencillo; quitar; Burton (aviso y punto dulce); EPM sin dilución; Pilsen con EPM (sube a 50 de calcio).

## Pendiente
- **Paso global, lotes 5 y 6** (ver el PLAN).
- **Recetas de ejemplo:** siguen en zonas de Colombia (Medellín, Oriente, Santa Elena). Fuera de Colombia, quien las cargue ve esa altitud y esa agua hasta que las cambie.
- **Si un día se recompila el WASM**, no hace falta nada por los lotes 1 a 4 (los JSON nuevos y `ajuste_agua.rs` entran solos). Opcional después: enrutar `metaPuntoDulce`, `sugerirDilucion` y `mezclarConOsmosis` al motor, pero solo cuando todos tengan el WASM nuevo (un motor viejo daría «función desconocida» y contaría como fallo).
- **Tauri Android:** al correr `tauri android init`, agregar `ACCESS_COARSE_LOCATION` y `ACCESS_FINE_LOCATION` al AndroidManifest y probar «Usar mi ubicación» en la app instalada. Todavía no existe `src-tauri/gen/android`.
- **Ciudades:** Guatemala, Costa Rica y Uruguay están en la lista de países, pero no tienen ciudades (el PLAN no las trae).
- **Levadura lager poco atenuante:** falta saber cuál consigue Deivis en Medellín y el precio del sobre. Destraba Czech Pale, Amber y Dark.
- **Opcional:** enzima y Brett en el catálogo (Brut, Gueuze y sours). Falta preguntar.
- **Probar la app Tauri** pasando de Sencillo a Pro, con macerado y hervor.
- **Con la app instalada:** confirmar que las alarmas nativas del macerado suenan con la pantalla bloqueada. Usan ids `idNativo("<receta>|macerado|<evento>")`.
- **Pruebas Rust:** el 25-nov (noche) pasaron las 18 aquí. Igual hay que correr `npm run verificar` completo en el PC.
- **Si `npm run dev` falla en el PC:** `cmd /c rmdir node_modules` y luego `npm.cmd install`.

## Cómo probar lo visual
- Playwright para Python con Chrome: `p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])`, con viewport de 390×844 y de 360×640.
- Sirve `out/` con `python3 -m http.server 3077 -d out`.
- Para simular el GPS: `new_context(geolocation={...}, permissions=["geolocation"])` da lat/lon sin altitud. Para probar con altitud, cambia `navigator.geolocation.getCurrentPosition` con `add_init_script`. Script de este lote: `/home/claude/qa/lote2.py` (no queda en el PC).
- Para simular el tiempo, mueve `inicioMs` en `taphaus_bitacora_macerado_v1` o en `taphaus_bitacora_hervor_v2` y recarga.

