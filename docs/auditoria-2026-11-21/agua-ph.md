# Auditoría · Agua, sales, ácidos y pH — Bitácora de Olla (Paila)

Fecha: 2026-11-21 · Alcance: `lib/brewing/ph.ts`, `lib/brewing/calculos.ts` (§4), `lib/brewing/zonas-colombia.ts`, `lib/brewing/ajustes-planta.ts`, `components/bitacora/quimica-agua.tsx`, `components/bitacora/corrector-ph.tsx`. Sitio compilado `out/` (más nuevo que las fuentes), probado con Playwright y Chrome.

Método: cada número sale de un script que corrí (motor con `npx tsx`, interfaz con Playwright, referencias independientes en Python). Los scripts están en `/home/claude/auditoria/agua-ph-scripts/` (`a1`–`a8.ts`, `carb.py`, `sp.py`, `ui1`–`ui3.py`). No toqué nada en `/home/claude/paila`. Las 9 pruebas de `npm test` pasan, y aun así hay dos fallos críticos que esas pruebas no cubren.

## 0. Lo que sí está bien (verificado)

| Qué | App | Referencia independiente | Veredicto |
|---|---|---|---|
| Yeso CaSO₄·2H₂O, por g en 10 L | Ca 23.28 / SO₄ 55.79 ppm | 40.078/172.17 → 23.28; 96.06/172.17 → 55.79 | exacto |
| CaCl₂·2H₂O | Ca 27.26 / Cl 48.23 | 147.01 g/mol → 27.26 / 48.23 | exacto |
| Epsom MgSO₄·7H₂O | Mg 9.86 / SO₄ 38.96 | 246.47 → 9.86 / 38.97 | exacto |
| NaHCO₃ | Na 27.37 / HCO₃ 72.63 | 84.007 → 27.37 / 72.63 | exacto |
| Fosfórico 85 / 75 / 10 % (mmol/ml) | 14.62 / 12.08 / 1.075 | ρ 1.685 / 1.579 / 1.053 (CRC: 1.6893 a 20 °C para 85 % → 14.65) | correcto (±0.3 %) |
| Láctico 88 / 80 % | 11.81 / 10.57 | ρ 1.209 / 1.19 | correcto |
| pKa | H₃PO₄ 2.15/7.20/12.35; láctico 3.86; cítrico 3.13/4.76/6.40 | valores termodinámicos estándar | correcto |
| Protones por mol a pH 5.2 | fosf. 1.009; láctico 0.956; cítrico 1.786 | mi cálculo en Python: idénticos | correcto |
| Ácido para el agua (sistema carbonato cerrado), 150 ppm de pH 7.8 a 5.5 | 2.6199 mEq/L | mi solucionador en Python: 2.6199 | idéntico |
| Kolbach: Ca/1.4 + Mg/1.7 (ppm como CaCO₃) | ok | Ca·2.497/3.5 = Ca/1.40; Mg·4.116/7 = Mg/1.70 | correcto |
| Sensibilidad del pH a la AR a 3 L/kg | 0.0016 pH/ppm | Palmer (ASBC 2016): ΔAR ≈ 200/R ppm por 0.1 pH → 0.0015 | correcto |
| pH DI de pils | 5.76 | BYO "Understanding mash chemistry": pils 100 % en destilada ≈ 5.75 | correcto |
| Malta acidulada | 1 % del grist baja 0.084 pH | regla de Weyermann/BYO: ~0.1 por 1 % | razonable |
| Ejemplo del corrector: 200 L, 12 °P, pH 5.5 → 5.2, fosfórico 85 % | **19.5 ml** (primera tanda 13 ml) | regla de campo "1 ml de láctico 88 % baja 0.1 en 5 gal" → 5.8 mEq/(L·pH) ≈ 0.48/°P → **23.6 ml** | **razonable**: unos 17 % por debajo, y como primero se echan 2/3, el error va en la dirección segura (ver A17) |

## 1. Tabla de hallazgos

Severidad: **crítico** = daña un lote siguiendo la app al pie de la letra; **alto** = número claramente equivocado en un caso común; **medio** = engaña en casos plausibles; **bajo** = pulido o documentación.

| ID | Sev. | Archivo:línea | Qué ve el cervecero | App vs correcto (referencia) | Arreglo concreto |
|---|---|---|---|---|---|
| **A1** | **crítico** | `calculos.ts:408,428`; `quimica-agua.tsx:245` | "Reparte cada dosis: 44 % en el agua de empaste y 56 % en el agua de lavado", **ácido incluido**. La dosis total se infla con 1/f para que el empaste reciba lo que necesita, y el resto va al lavado. | *Rubia del Aburrá* (láctico 88 %): 31.1 ml en total; **17.4 ml van a 40.1 L de lavado** y dejan esa agua a **pH 3.33** (con fosfórico 85 %: 13.4 ml, **pH 2.55**). Para dejar el lavado en 5.6 bastan **≈2 ml / 22.7 mEq** (lo dice el propio corrector de la app). Sobran ~169 mEq en la olla: con el tampón de mosto de la app (0.4·°P) eso baja **~0.65 pH** el mosto de hervor. El láctico en olla sube a **549 mg/L** (241 mg/L si solo se acidifica el empaste). Lo mismo pasa en Machete (−0.26 pH), Bruma (−0.30) y con cítrico. Además, la dosis total sugerida **no depende de los kilos de grano** (prueba a7: 4 kg o 8 kg dan los mismos 24.9 ml). | Separar las dos aguas: (1) ácido al empaste = el que pide el modelo, todo en el agua de empaste; (2) ácido al lavado = `meqParaAcidificarAgua(litrosLavado, alcalinidad, pHagua, 5.6–5.8)`, que ya existe en `ph.ts:249`. Mostrar dos campos ("al empaste", "al lavado") y quitar la palabra "cada" del texto. Prueba de regresión: el pH del lavado tratado nunca queda por debajo de 5.4. |
| **A2** | **crítico** | `ph.ts:220-226` (punto fijo de 6 vueltas, luego un recorte silencioso a 3.8–6.5) | Con una dosis grande (un cero de más), el pH estimado **vuelve a subir** y se pinta verde. Con 300 ml el aviso dice **"pH alto… Añade ácido láctico"**. | *Rubia*, láctico 88 % en el campo: 120 ml → 4.48; **200 ml → 5.19, sin aviso** (la raíz real del mismo modelo es **4.10**); **300 ml → 5.65 con el aviso "añade ácido"** (raíz real 3.84). Fosfórico 85 % 300 ml → 5.48 (raíz real 2.48). La iteración oscila: en 0.5 kg con 5 ml alterna 2.69 ↔ 5.56 (a5). | Resolver F(pH) = pH − pH_DI − (AR − ácido(pH))/tampón = 0 por bisección o Brent en [2, 8]. F es monótona y la raíz es única. Sin recorte silencioso: si da < 4.8, avisar "dosis de ácido peligrosa". Probar la monotonía: más ácido nunca sube el pH. |
| **A3** | alto | `calculos.ts:515` (`alto = max(5, aguaTotalLitros)` ml) | Con fosfórico 10 % (la propia app lo recomienda "para lotes pequeños"), las "dosis sugeridas" no llegan al objetivo y la app no lo dice. | Rubia: sugiere 71.4 ml (= el tope) → **pH 5.60** con meta 5.30, y no sale aviso porque la alerta es > 5.6. Harían falta ≈337 ml. Machete: 74 ml → 5.48 con meta 5.32. Con agua de 350 ppm de HCO₃: 5.97 y el aviso circular "usa las dosis sugeridas". El cítrico con agua dura se queda justo en el tope (71.4 g). | Tope a partir de mEq: `alto = cantidadDeAcido(acido, ARmeq + tampón·(pH_DI − meta) + margen, meta)`, o duplicar el tope hasta cruzar la meta. Si no converge, devolver una bandera `saturado` y mostrarla. |
| **A4** | alto | `quimica-agua.tsx:223-228` | Al cambiar de ácido con la dosis fijada, la app "conserva el efecto". | Convierte por mmol e ignora los protones al pH final. Láctico 31.1 ml → cítrico **70.57 g → pH 5.02** (meta 5.30; la dosis correcta es **36.8 g**). El cítrico suelta 1.85 H⁺/mol a pH 5.3 y el láctico 0.965. Hacia fosfórico el error es de ~5 % (25.1 contra 24.0 ml). Se conserva al recargar (verificado). | Convertir por mEq al pH estimado: `nueva = meqDeAcido(viejo, ml, pH) / (nuevo.mmolPorUnidad · equivalentesPorMol(nuevo.pKa, pH))`, o mejor volver a resolver la dosis. Prueba: cambiar de ácido deja el pH estimado igual ±0.01. |
| **A5** | alto | `corrector-ph.tsx:60-75` | Un estado guardado viejo o dañado en `localStorage` **tumba toda la app** ("This page couldn't load") y no se recupera sin borrar el almacenamiento. | `{"contexto":"xyz"}` → `Cannot read properties of undefined (reading 'toFixed')`; `{"phMedido":{"empaste":"abc"}}` → `c.toFixed is not a function` (ui3.py). Riesgo directo en la migración a Rust/Tauri o en un cambio de esquema. | Validar campo por campo: `contexto` dentro del conjunto, números finitos y acotados, y si algo falla, el valor por defecto. Añadir una versión de esquema y un límite de error (error boundary) por módulo. |
| **A6** | medio | `calculos.ts:408` + `autocalcular…:498-508` | En la stout, el bicarbonato sugerido también se reparte "49 % al lavado". | Socavón: 5.8 g de NaHCO₃ y ~2.8 g al agua de lavado. Eso **le sube la alcalinidad al lavado**, justo lo contrario de lo que se busca (taninos, pH de las últimas corridas). | El bicarbonato (y en el futuro la cal o el carbonato) solo al empaste. Las sales de sabor, a elección: todo en el empaste, proporcional o en la olla. |
| **A7** | medio | `ph.ts:321-326`; `corrector-ph.tsx:167-180` | El corrector acepta pH absurdos y siempre da una cifra en grande. | pH 14 se recorta sin aviso a 9.5 → **149 ml de láctico** para 10 kg (tampón lineal sobre 4.2 unidades). pH 0 → 3 → **78 g de bicarbonato (706 ppm de Na)**. Objetivo 9 → 118 g. Solo sale un aviso de texto; el número se muestra igual. | Rangos por contexto: empaste y mosto medido 4.5–6.5, objetivo 5.0–5.8 (mosto 4.8–5.6; un modo "kettle sour" aparte para 3.2–4.6). Si \|Δ\| > 0.5, no dar dosis: "revisa calibración y temperatura". Avisar cuando el campo recorta. |
| **A8** | medio | `calculos.ts:413-420`; `quimica-agua.tsx:291` | "Cloruro de calcio" a secas. Que se calcula como dihidrato solo se dice en modo Pro. | Con CaCl₂ anhidro (perlas del 94–97 %) a la dosis del dihidrato, entra **+32 %** de Ca y de Cl (147.01/110.98). Ca 36.11 y Cl 63.89 ppm por g en 10 L, frente a 27.26 y 48.23. | Selector de presentación (dihidrato, escamas 77–80 %, anhidro) con el factor de pureza, y la nota visible en modo sencillo. |
| **A9** | medio | `ph.ts:159-162` (tostadas: pH_DI 4.7, tampón 110 → 110 mEq/kg hasta 5.7) | Con stouts en agua blanda la app predice un pH alto y empuja a añadir ácido o poco bicarbonato. | Grist de 80 % pale, 10 % avena y 10 % tostadas en RO → **5.49**; con 15 % de tostadas → 5.39. Palmer (ASBC 2016) midió una stout con AR 14 → **5.3**. BYO: un grist muy tostado en destilada puede bajar de 5.0. Ojo: Troester observa que las tostadas acidifican *menos por unidad de color* que las caramelo; el problema es el valor absoluto. Incertidumbre ±0.15 en oscuras. | Calibrar las tostadas con datos medidos (Troester/Bru'n Water) y decir "±0.15 en cervezas oscuras". Ver la función F1 (calibración con el pH medido de la casa). |
| **A10** | medio | `calculos.ts:484-492`; ausencia de avisos en `ResultadoQuimicaAgua` | Las "dosis sugeridas" no apuntan al calcio, y en la sección de sales no hay ni un aviso de iones. | Ca 128 con meta 110 (IPA) y **124 con meta 95** (Hazy). Ningún aviso por Na > 100, SO₄ > 400, Cl > 250, Mg > 30, Ca < 50 ni láctico total > ~400 mg/L. El único aviso de sodio vive en el corrector. Límites de referencia: BYO (SO₄ < 350, Cl < 250, Mg < 35, Na < 100, Ca ≥ 50) y Palmer (SO₄ 400, Cl 150, suma 500). | Mínimos cuadrados ponderados con Ca, Mg, Na, SO₄ y Cl (con NaCl disponible) y cotas ≥ 0. Devolver `avisos[]` desde `calcularQuimicaAgua`. |
| **A11** | bajo | `ph.ts:303` | La corrección por temperatura salta a los 30 °C. | 29 °C → sin corrección; 30.1 °C → +0.028. En el ejemplo de 200 L, la dosis pasa de 3.25 a 5.4 ml (+66 %) entre 29 y 31 °C. El coeficiente de −0.0055/°C (+0.22 a 65 °C) cae en el rango de la literatura. | Aplicarla de forma continua desde 25 °C, o pedir "¿tu pH-metro tiene ATC?" y explicar que el ATC no corrige la química de la muestra. |
| **A12** | bajo | `ph.ts:328-333`; `corrector-ph.tsx:363-368` | "Ya estás en el pH que buscas" aunque no se pudo calcular. | El motor con 0 kg o 0 L → "en rango"; la interfaz recorta sin aviso a 0.5 kg o 1 L (0.53 ml). Agua a pH 5.0 con objetivo 5.6 → "Ya estás". Agua RO → "echa 0.01 ml · primero 0.00 ml". | Estados distintos: `sin-datos`, `ya-por-debajo`, `sin-alcalinidad` ("con RO no hace falta ácido; el pH del agua RO no significa nada"). |
| **A13** | bajo | `calculos.ts:444` vs `quimica-agua.tsx:258` | El texto dice "rango sano 5.2–5.5", pero la alerta solo salta por debajo de 5.1 o por encima de 5.6. | Un 5.58 sale sin alerta. | Unificar los umbrales (o mostrar un estado de "fuera del rango ideal" para 5.1–5.2 y 5.5–5.6). |
| **A14** | bajo | `calculos.ts:439-442`; perfiles objetivo con `hco3` | La casilla "Bicarbonato 0 · meta 25/35/115" invita a echar bicarbonato para "llegar a la meta". | El HCO₃ mostrado es la mezcla de toda el agua menos el ácido calculado al pH del empaste. No es una meta, es una consecuencia. | Mostrar la alcalinidad del agua de empaste y de lavado (ppm como CaCO₃) y la AR. Quitar "meta" del bicarbonato. |
| **A15** | bajo | `ph.ts:81` | El cítrico se toma como anhidro (192.12). | El de tienda suele ser monohidrato (210.14): **+9.4 %** de dosis. | Opción anhidro/monohidrato. |
| **A16** | bajo | `calculos.ts:425` | El calcio "baja" el pH con el factor 3.5 de Kolbach. | Palmer (ASBC 2016): Barth y Zaman encontraron un factor de 7–15 en lugar de 3.5. Con Ca 128, la app descuenta ~91 ppm de AR (~0.15 pH). Con más Ca, el pH real puede quedar más alto que el estimado. | Documentarlo y dejar el factor calibrable (F1). |
| **A17** | bajo | `ph.ts:268` | Tampón del mosto de 0.4 mEq/(L·pH·°P). | La regla de campo da ≈0.48 a 12 °P; el ejemplo de 200 L da 19.5 contra 23.6 ml (−17 %). Es aceptable por la tanda de 2/3 y el aviso de ±30 %. | Subirlo a 0.45–0.5, o dejarlo y explicar que la dosis es conservadora. |
| **A18** | bajo | `ph.ts:118-119` | Se cuenta 1 mEq por mmol de NaHCO₃. | A pH 5.3 en sistema cerrado consume 0.92 H⁺/mmol, así que al subir pH se echa ~8 % de menos (dirección segura). | Documentarlo; opcional: usar 1/(1+10^(pH−6.35)). |
| **A19** | bajo | `zonas-colombia.ts:50` + `quimica-agua.tsx:141-147` | En modo sencillo el agua de partida no se puede cambiar, y la zona "Nivel del mar · Costa Caribe" usa **RO** por defecto. | Un cervecero de la costa en modo sencillo calcula sin alcalinidad. Además, ningún perfil de EPM/EAAB cita un análisis (lo admite el comentario de la línea 71); no encontré un reporte público con alcalinidad para contrastarlos. | Un perfil "acueducto genérico" para la costa, que se pueda elegir el agua en modo sencillo, y fecha y fuente en cada perfil. |
| **A20** | bajo | `ph.ts:214` | — | `bicarbonatoGEmpaste` se declara y nunca se usa. | Quitarlo antes del port. |

## 2. Funciones que un cervecero profesional echaría de menos (por orden de valor)

1. **Acidificación del lavado calculada aparte** (resuelve A1 y A6): objetivo de pH 5.5–5.8 y dosis en ml a partir de la alcalinidad. Más un aviso de taninos: últimas corridas con pH > 5.8–6.0 o por debajo de ~2–3 °P.
2. **Calibración con el pH medido de la casa**: guardar el pH predicho y el medido por receta o lote de malta, y ajustar un desplazamiento o el tampón. Es lo que hace confiable cualquier modelo (Bru'n Water/EZ dan ±0.1 solo en claras).
3. **Entrada del reporte de agua como lo entrega el acueducto**: alcalinidad total en mg/L de CaCO₃, dureza total y cálcica, pH. Con **balance iónico** (cationes contra aniones en mEq) para detectar reportes malos, y unidades mEq/L y °dH.
4. **Más sales y presentaciones**: CaCl₂ anhidro y escamas al 77–80 %, NaCl (Na 39.34 / Cl 60.66 ppm por g en 10 L), MgCl₂·6H₂O (Mg 11.96 / Cl 34.88), Ca(OH)₂ (Ca 54.09, 27.0 mEq/g) y CaCO₃ (40.04 de Ca, con la advertencia de que no se disuelve bien). Y ácido de concentración libre (%).
5. **Avisos de iones y de sabor** (ver A10), con el láctico total en g/L del lote y no solo del empaste.
6. **Mezcla con agua RO** (porcentaje de dilución) para aguas duras, y **decarbonatación** (hervido, o cal con su dosis).
7. **pH de olla y de fin de hervor**: meta 5.0–5.2 al final, con la caída típica del hervor y el ácido o el CaCl₂ en olla.
8. **Declorado**: el agua de acueducto en Colombia lleva cloro residual. Falta la dosis de metabisulfito de sodio o potasio (Campden) por litro, y un aviso de clorofenoles si no se trata.
9. Que el autocálculo apunte también al **Ca** y deje elegir dónde va cada sal (empaste, lavado, olla).
10. Una hoja imprimible por lote con las pesadas de sales y ácidos por recipiente.

## 3. Notas para el port a Rust

**Funciones puras que hay que portar tal cual** (sin estado; entradas y salidas numéricas): `equivalentesPorMol`, `meqDeAcido`, `cantidadDeAcido`, `meqDeMaltaAcidulada`, `kgMaltaAciduladaParaMeq`, `perfilAcidezMalta`, `acidezDelGrano`, `alcalinidadMeqL` (privada), `meqParaAcidificarAgua`, `phA25C`, `corregirPhMedido`, `platoDeDensidad`, `calcularQuimicaAgua`, `autocalcularSalesParaObjetivo`.

**No portar tal cual**: `estimarPhEmpaste` (cambiarla por un solucionador por raíz, A2), la cota fija de la bisección del ácido (A3), la conversión de ácido de la interfaz (A4) y el reparto proporcional del ácido y el bicarbonato (A1, A6).

**Constantes que hay que conservar**: masas molares y densidades de la §0; pKa del ácido carbónico 6.35/10.33 y Kw 1e-14; `MEQ_POR_G_BICARBONATO` = 1000/84.007; láctico en la acidulada 0.03; `TAMPON_MOSTO_MEQ_L_PH_PLATO` = 0.4; tampones por malta 38/25/80/60/110 y las fórmulas de pH_DI de `ph.ts:151-166`; el coeficiente de temperatura 0.0055/°C (recorte a 80 °C); los factores de sales de `calculos.ts:416-423`; el tope de Epsom 0.8 g/L; las alertas 5.1/5.6; los umbrales de aviso (acidulada > 10 % del grist, láctico > 500 mg/L, Na > 50 ppm).

**Trampas de redondeo JS → Rust** (verificadas con node): `(0.125).toFixed(2)` = "0.13" y `(2.5).toFixed(0)` = "3", mientras que `format!("{:.2}")` en Rust desempata a par ("0.12", "2"). `Math.round(-2.5)` = −2 en JS y `f64::round(-2.5)` = −3 en Rust. La app redondea resultados intermedios (`ca`, `so4`… con `Math.round` antes de calcular la AR, y `toFixed` dentro del autocálculo). Para reproducir los valores dorados hay que imitar esos redondeos o, mejor, redondear solo al mostrar y regenerar los dorados.

**Casos de prueba que hay que conservar** (valores del motor actual; los marcados "corregido" son lo que debería dar después del arreglo):

| Caso | Valor esperado |
|---|---|
| mmol/ml: fosf. 85/75/10, láctico 88/80, cítrico | 14.616 / 12.085 / 1.075 / 11.811 / 10.568 / 5.205 |
| `equivalentesPorMol` a 5.2: fosf. / láctico / cítrico | 1.009 / 0.956 / 1.786 (cítrico a 5.5: 1.956) |
| `meqParaAcidificarAgua(1, 150, 7.8, 5.5)` | 2.6199 |
| `meqParaAcidificarAgua(1, 50, 7.2, 5.6)` / `(1, 34, 7.2, 5.6)` | 0.8304 / 0.5654 |
| Corrector, mosto 200 L, 12 °P, 5.5 → 5.2 | fosf. 85: 19.5 ml (1.ª tanda 13.0); láctico 88: 25.5; cítrico: 31.0 g; fosf. 10: 265.6 ml |
| Corrector, empaste 10 kg, 5.6 → 5.3, tampón 38 | 114 mEq; fosf. 85: 7.71 ml; acidulada 0.35 kg |
| Corrector, empaste 10 kg, 5.0 → 5.3 | 9.6 g de NaHCO₃, Na 87 ppm, con aviso |
| Corrector, agua 40 L, 150 ppm, 7.8 → 5.6, láctico | 101.4 mEq → 8.74 ml |
| `phA25C(5.0, 65, "empaste")` | 5.220 (corregido: sin salto en 30 °C) |
| pH DI: pils / pale / pale + 5 % C45 / stout 10 % tostadas | 5.76 / 5.73 / 5.66 / 5.49 |
| pils con 2 % / 5 % de acidulada, agua RO | 5.59 / 5.34 |
| Rubia, láctico 120 / 200 / 300 ml (modelo actual → corregido) | 4.50 / 5.20 / 5.69 → **4.49 / 4.10 / 3.84** (monotonía obligatoria) |
| Autocálculo de Rubia con láctico 88 (EPM) | yeso 5.2, CaCl₂ 5.9, Epsom 2.2 g, 31.1 ml (corregido: ~13.7 ml al empaste + ~2 ml al lavado) |
| Autocálculo de Socavón (stout) | NaHCO₃ 5.8 g, ácido 0 → pH 5.45 (corregido: todo el NaHCO₃ al empaste) |
| Autocálculo de Rubia con fosf. 10 % | hoy 71.4 ml → 5.60 (corregido: llega a 5.30 ±0.03, ~337 ml) |
| Lavado de Rubia con 17.42 ml de láctico en 40.1 L EPM | pH 3.33 (prueba de que A1 está resuelto: el lavado tratado queda ≥ 5.4) |
| Cambio láctico 31.1 ml → cítrico | corregido: 36.8 g y el pH no cambia (±0.01) |
| Estado guardado del corrector dañado | la app no se cae (A5) |

Fuentes externas consultadas: [BYO, Understanding Mash Chemistry](https://byo.com/articles/understanding-mash-chemistry/) (pH de pils en destilada, regla de la acidulada, límites de iones); [Palmer, ASBC 2016, "GC Water"](https://www.asbcnet.org/events/archives/2016/proceedings/Documents/GC_Water_Palmer.pdf) (ΔAR ≈ 200/R, factor de Ca de Barth y Zaman, pH de stout medido); [Milk The Funk](https://milkthefunk.com/wiki/Special:MobileDiff/4745) (regla de 1 ml de láctico por 0.1 pH en 5 gal); [hilo de HomebrewTalk sobre el trabajo de Troester](https://www.homebrewtalk.com/threads/the-effect-of-brewing-water-and-grist-composition-on-the-ph-of-the-mash.144529/post-1647555) (las tostadas aportan menos acidez por unidad de color). Las masas molares, los pKa y el sistema carbonato los calculé yo en Python (`carb.py`, `sp.py`).
