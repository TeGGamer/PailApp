# Port a Rust del área «receta» (`lib/brewing/calculos.ts` → `motor/src/receta.rs`)

Fecha: 2026-11-21. Archivos: `motor/src/receta.rs`, `motor/tests/receta.rs`, `scripts/vectores/receta.ts`, `motor/pruebas/vectores/receta.json`. `tipos.rs` no hizo falta tocarlo.

## Funciones y constantes portadas
- Constantes: `TEMP_WHIRLPOOL_DEFECTO_C`, `RELACION_EMPASTE_MIN_LKG`, `RELACION_EMPASTE_MAX_LAVADO_LKG`, `RELACION_EMPASTE_AVISO_LKG`, `ABSORCION_DRY_HOP_DEFECTO_LKG`, `DRY_HOP_ALTO_G_L`, `EXPONENTE_ESCALA_SUPERFICIE`. Las privadas `FACTOR_FRIO`, `GALONES_POR_LITRO`, `LIBRAS_POR_KG` y `DESPLAZAMIENTO_GRANO_LKG` también se portaron.
- Los tres `Record<TipoEquipoMacerador, number>` pasan a ser funciones con `match`: `calor_especifico_macerador`, `masa_macerador_defecto_kg` y `capacidad_termica_equipo` (esta última la usa `normalizar.ts`).
- Funciones: `razon_tasa_isomerizacion`, `calcular_fisica_altitud`, `macerador_roba_calor`, `capacidad_termica_macerador`, `calcular_termodinamica_y_agua`, `alcohol_balling_hall`, `calcular_metricas_receta`, `calcular_todo`, `aplicar_compensacion_altitud`, `quitar_compensacion_altitud` y `escalar_receta`. Las privadas `factor_tiempo_tinseth`, `factor_tinseth_minutos_equivalentes` y `plato_exacto_de_sg` se portaron igual.
- Tipos de resultado (serde camelCase, mismos campos que TS): `ResultadoTermodinamicaAgua`, `ResultadoMetricasReceta`, `ResultadoBallingHall`, `ResultadoTodo`, `OpcionesEscalado`.
- Los `Pick<>` de TS pasan a ser structs deserializables, que aceptan tanto el objeto parcial como la receta completa y tienen `From<&RecetaCervecera>`:
  - `EntradaAltitud`
  - `EntradaMacerador`
  - `LupulosYCompensacion`, que es la entrada y la salida de aplicar y quitar; `compensacionAltitud` sale como `null`.
- Cambio de firma: `aplicar_compensacion_altitud` recibe el mapa `gramosCompensacionAltitud` directamente, no un `Pick` de las métricas.

## Vectores
- Hay **1493 vectores**, todos pasan (`cargo test --test receta`).
- Por función:
  - escalarReceta: 218
  - capacidadTermicaMacerador: 193
  - aplicarCompensacionAltitud: 181
  - quitarCompensacionAltitud: 178
  - calcularFisicaAltitud: 177
  - calcularTermodinamicaYAgua, calcularMetricasReceta y calcularTodo: 173 cada una
  - razonTasaIsomerizacion: 13
  - alcoholBallingHall: 9
  - maceradorRobaCalor: 4
  - constantes: 1
- Qué cubren:
  - Las 4 recetas de ejemplo en las 6 zonas, más altitudes manuales: −100, 0, 500, 2600, 3000, 4500, 6000 y 1e6 m.
  - Volumen: 0, negativo, 0.5 y hasta 1e7 L.
  - Eficiencia de 0 a 150 %. Hervor de −10 a 120 min. Relación de empaste de 0 a 10.
  - Temperaturas de maceración, de grano y de whirlpool.
  - Los 4 equipos, cada uno con masa por defecto, 40 kg, −3 kg, 0 kg y precalentado.
  - Con y sin lavado. Minutos de whirlpool: −5, 0, 1, 20 y 45.
  - Absorciones de grano y de dry hop negativas y en el borde.
  - Listas vacías, solo azúcar, kg y gramos negativos, lovibond negativo o enorme, ids repetidos, levadura y zona inexistentes.
  - Lúpulos de todos los usos, incluidos 29.9/30 min, 0 min, minutos negativos, más minutos que el hervor, alfa 0 y 1e6 g.
  - Compensaciones guardadas, null, vacías o de ids ausentes.
  - Escalado a 9 volúmenes con y sin equipo, más la ida y vuelta 50 → 5 → 50.
- Verifiqué que la prueba de verdad detecta fallos: multiplicar el IBU a nivel del mar por 1.001 hace fallar 30 vectores, y cambiar el 0.41 de Palmer por 0.42 hace fallar 264.
- `cargo build --target wasm32-unknown-unknown --release` compila. `cargo clippy --all-targets` no da advertencias en mis archivos y `rustfmt --check` está limpio.
- En el `cargo test` completo falla `ph::pruebas::texto_como_js`. Esa prueba es del agente de ph y estaba en curso.

## Bug en `util::fijo` (no es mío; no lo toqué)
Al contar coincidencias exactas aparecieron **8 valores que difieren en un paso del último decimal**. La tolerancia del comparador los deja pasar. Todos vienen de `fijo`:
- Para detectar un empate, `fijo` mira `x·10^d`, y esa multiplicación redondea. Por eso trata como empate valores que en binario quedan por debajo del 5.
- Ejemplos: `fijo(0.15, 1)` da 0.2 cuando JS da 0.1. Lo mismo pasa con 7.35 → 7.4 (JS 7.3), 0.015 → 0.02 (JS 0.01) y 54.15 → 54.2 (JS 54.1).
- En la receta, el error se propaga en cadena. Por ejemplo, el stout con absorción 0.6 desvía absorción, primer mosto, lavado y agua total.
- **Corrección propuesta:** decidir el empate con la expansión decimal exacta, así:
  ```rust
  let largo = format!("{:.*}", d + 30, x.abs());
  let dec = &largo[largo.find('.').map(|i| i + 1).unwrap_or(largo.len())..];
  let empate = dec.len() > d && dec.as_bytes()[d] == b'5' && dec[d + 1..].bytes().all(|c| c == b'0');
  // si empate: m.ceil() / escala; si no: format!("{:.*}", d, x.abs())
  ```
- La probé en una copia del crate (`/tmp/motor-copia`):
  - Las diferencias de la receta bajan a **0**.
  - Los demás vectores y las pruebas unitarias de `util` siguen pasando (2.5 → 3, −2.5 → −3, 0.125 → 0.13, 1.005 → 1).
- Afecta a todas las áreas que usan `fijo`.

## Diferencias inevitables
- `RecetaCervecera.compensacionAltitud` es un `Option`, así que no distingue «ausente» de `null`. `escalarReceta` en TS siempre escribe `null`, y en Rust el campo se omite. La prueba inserta `null` antes de comparar. Para JS es lo mismo: lo lee con `??` o `!comp`.
- Los `Record<string, number>` son `BTreeMap`, con las claves en orden alfabético y no en orden de inserción. El contenido es el mismo.
- Los enums inválidos no se aceptan: un `equipoMacerador`, `uso`, `categoria` o `modoMacerado` desconocido falla al deserializar. TS los degrada (por ejemplo, un equipo desconocido da 0 kcal/°C).
- NaN e Infinity no viajan en JSON, así que no hay vectores con esos valores. Con NaN, `f64::max/min` de Rust lo ignoran y `Math.max/min` de JS lo propagan. Los `clamp` sí propagan NaN, como JS.
- Las claves de objeto heredadas de JS (`"constructor"`, `"toString"`, `"__proto__"`) no se reproducen. Ver el bug 1.

## Bugs y rarezas del TS (no se arreglaron)
1. **Ids de lúpulo como claves de objeto plano.** `metricas.gramosCompensacionAltitud[l.id]` y `originales[l.id] === undefined` leen el prototipo. Con un id `"constructor"` o `"toString"`, `extra` es una función y `l.gramos + extra` concatena texto. Lo mismo pasa con `ibusPorAdicion` y `porcentajePorFermentable`. Los ids reales son `l-…`/`f-…`, así que el riesgo es bajo. Rust no tiene este problema.
2. **Ids repetidos.** Los mapas se quedan con el último valor, pero `gramosExtraCompensacionAltura` suma todas las cargas. `aplicarCompensacionAltitud` suma el último extra a todos los lúpulos que comparten ese id. Rust lo reproduce igual.
3. **`tiempoHervorMin` negativo no se acota.** La evaporación sale negativa (el pre-hervor queda por debajo del post-hervor). Los lúpulos de hervor salen marcados como «recortados». En un FWH con whirlpool, la base de minutos queda negativa.
4. **Fondo negativo tratado distinto según el modo.** En sin lavado, el agua de empaste usa `max(0, espacioMuerto)`, pero el primer mosto usa el valor crudo. El trub negativo tampoco se acota en `volumenPostHervorFrio`.
5. **`aplicarCompensacionAltitud` aplica extras negativos** (`!extra` solo descarta 0 y NaN), y eso puede dejar gramos negativos. Desde `calcularMetricasReceta` nunca llega un extra ≤ 0.
6. **Redondeos intermedios.** Los `toFixed(1)` en cadena dentro de `calcularTermodinamicaYAgua` amplifican los empates de redondeo. Esto ya estaba anotado en ARREGLOS-receta.md.

## Nota de proceso
Al formatear `tests/receta.rs`, rustfmt siguió `mod comun;` y reescribió `tests/comun/mod.rs`. El cambio fue solo de espacios y saltos de línea, sin cambios de lógica. Antes había corrido `cargo fmt` sin argumentos, que falló porque falta `src/wasm.rs` (declarado en `lib.rs` detrás del feature `wasm`). No puedo descartar que ese intento también haya reformateado archivos de otros módulos: no hay git para comprobarlo. En ese caso, el cambio sería igualmente solo de formato.
