# Port Rust: área planta (planta.ts + cálculos de alquimista-datos.ts)

Fecha: 2026-11-21. Crate `motor/` (`motor_cervecero`).

## Archivos
- `motor/src/planta.rs`: port completo de `lib/brewing/planta.ts`.
- `motor/src/alquimista.rs`: tipos y carga de las tablas de sustituciones (`include_str!` + `OnceLock`, igual que `datos.rs`) y los dos rescates de `alquimista-datos.ts`.
- `motor/tests/planta.rs`, `motor/tests/alquimista.rs`: comparan contra los vectores con `verificar_area`. También hay una prueba que comprueba que las tablas de sustituciones cargan.
- `scripts/vectores/planta.ts`, `scripts/vectores/alquimista.ts`: generan `motor/pruebas/vectores/{planta,alquimista}.json`.
- `motor/src/tipos.rs`: sin cambios. Ya tenía todo lo necesario: `FisicaAltitud`, `AzucarPriming`, `IdTuboChopera`, `ModoCostoOperativo`, `FormatoLevadura` y `RecetaCervecera`.

## Funciones portadas
**planta.rs**
- Modelo de deLange: `volumenes_co2_en_equilibrio`, `psi_abs_para_volumenes`.
- `calcular_carbonatacion_altura`, con `OpcionesCarbonatacion` y `ResultadoCarbonatacion`.
- Litros envasados: `litros_envasados_de`, `litros_para_embotellar`.
- `corregir_refractometro`, `corregir_densimetro_por_temperatura`.
- Impuestos: `desglosar_precio_publico`, `precio_publico_sugerido`, `IMPUESTOS_CERVEZA_CO`, `ParametrosImpuestos`, `DesglosePrecio`.
- `calcular_costeo_lote`, con `ParametrosCosteo` y `ResultadoCosteoLote`.
- Constantes:
  - Para cada azúcar: `factor_azucar_priming`, `nombre_azucar_priming`, `precio_referencia_azucar_kg_cop`, y la lista `AZUCARES_PRIMING`.
  - Chopera: `TUBOS_CHOPERA`.
  - Límites de botella: `psi_limite_botella_estandar()` y `psi_limite_botella_gruesa()`. Son funciones porque usan `exp`, que no se puede evaluar en un `const`.
  - Otras: `MERMA_CO2_PCT`, `GRAMOS_SACAROSA_POR_L_VOL`, `GRAMOS_POR_SOBRE_LEVADURA`, `GRAMOS_POR_LADRILLO_LEVADURA`, `FECHA_PRECIOS_REFERENCIA`, y las constantes físicas con su fuente.

**alquimista.rs**
- Tipos de las tablas: `SustitucionMaltaIA`, `SustitucionLupuloIA`, `ComponenteMezclaColombia`, `ReemplazoDirectoMalta`, `EnsamblePrecision`, `ReemplazoColombiaLupulo`, `OpcionRecomendada`.
- Carga de las tablas: `sustituciones_maltas()`, `sustituciones_lupulos()`.
- `calcular_rescate_densidad_pre_hervor`, con `ResultadoRescateDensidad`, `CausaRescateDensidad` y `EstadoRescateDensidad`.
- `calcular_rescate_temperatura_maceracion`, con `ResultadoRescateTemperaturaMash` y `EstadoRescateTemperatura`.
- Los diagnósticos e instrucciones se escriben igual que en JS:
  - `texto_js` reproduce `${n}` (`-0` → "0", exponente `e+21`).
  - `fijo_texto` reproduce `toFixed` como texto.
  - El texto sale idéntico en todos los vectores.

Los parámetros que en TS tienen valor por defecto son `Option` en Rust, y `None` aplica el mismo defecto:
- `factorCorreccionMosto` (1.04)
- `tempCalibracionC` (20)
- `multiplo` (500)
- `volumenPlanLitros` (el volumen medido)
- `equipoConCalor` (false)
- `capacidadEquipoKcalC` (0)

`Math.max` y `Math.min` se replican con `jmax`/`jmin`, que propagan NaN como en JS.

## Vectores: 1088 en total, todos pasan
- **planta: 778**
  - 405 de carbonatación:
    - Zonas: Medellín, Bogotá, Pasto (altitud manual 2527 m), nivel del mar y Santa Elena.
    - Volúmenes de 1.0 a 4.5 y cámara de −5 a 35 °C. Hay 92 casos con más de 30 psi y botella en los niveles normal, alta y extrema.
    - Los 4 tubos más el defecto, por alturas de grifo de −4 a 6 m.
    - Variaciones de CO₂ residual y de litros, y bordes.
  - 102 de costeo:
    - 4 recetas × sobre / ladrillo / reinoculación ×4 / sobre ×3 × costos por lote o por litro × con o sin precio al público.
    - Lote de 1000 L con merma del 12 %, el umbral de 250 L, los 4 azúcares de priming y bordes.
  - 72 de refractómetro, con 14.8→6.8, 18→7 y lecturas imposibles.
  - 60 de densímetro, a temperaturas de 4 a 100 °C y tres calibraciones.
  - 56 de impuestos y precio sugerido.
  - 42 de litros envasados.
  - 40 del modelo de deLange.
  - 1 de constantes.
- **alquimista: 310**
  - 126 de rescate de densidad:
    - Por causa: 14 agua-de-mas, 24 falta-extracto, 82 sobra-extracto, 5 falta-agua, 10 ninguna.
    - Incluye casos tomados de las 4 recetas, con la lectura corregida por densímetro.
  - 174 de rescate de temperatura (fria, caliente y exacta), en 4 zonas y con las 4 recetas.
  - 1 con las tablas de sustituciones completas.

Además corrí una comparación estricta temporal, sin la tolerancia de un paso en el último decimal: 0 diferencias a 1e-12. Los pesos redondeados también coinciden exactos.

Verificaciones:
- `cargo test --test planta --test alquimista`: pasa.
- `cargo build --target wasm32-unknown-unknown --release`: compila.
- `cargo clippy --all-targets`: sin advertencias en mis archivos. Las 5 que hay están en `ph.rs`.
- `rustfmt --check` sobre mis archivos: pasa.

## Diferencias inevitables
- **Tubo inexistente:** `opciones.tubo` es el enum `IdTuboChopera`. Un id que no existe (p. ej. "x") falla al deserializar, mientras que el TS usaba el primer tubo. Por eso no hay vectores con un tubo inválido.
- **Textos fijos:** `TuboChopera.nombre` e `ImpuestosCervezaCo` usan `&'static str`, así que esos tipos solo se pueden serializar, no deserializar.

## Bug en Rust (no es mío): `util::fijo` da empates falsos
Es lo único que no está resuelto. `fijo` decide si hay empate con `m = |x|·10^d` y `m.fract() == 0.5`. Pero el producto ya viene redondeado:
- 1.0545·1000 da 1054.5 exacto en f64, aunque 1.0545 vale en realidad 1.05449…
- Entonces `fijo(1.0545, 3)` da 1.055, y JS da 1.054.
- Pasa lo mismo con `fijo(0.15, 1)` (Rust 0.2, JS 0.1) y con `fijo(5.305, 2)`.

El test `ph::pruebas::texto_como_js` del otro agente falla por esta misma causa, y por eso `cargo test` completo no queda en verde. Ninguno de mis vectores cae en el caso, pero sí puede pasar con datos que escriba el usuario, por ejemplo litros o temperaturas con un 5 en el decimal siguiente al que se redondea.

Arreglo propuesto, de una condición. Lo verifiqué contra node en 11 casos, incluidos 2.5, 0.125, 8.345 y −2.5:
```rust
let resultado = if m.fract() == 0.5 && m < 9.0e15 && x.abs().mul_add(escala, -m) == 0.0 {
```
La `fma` da el error exacto del producto, así que solo se cuenta como empate si el producto fue exacto. No lo apliqué porque `util.rs` no está entre mis archivos. Dejé el test ignorado `alquimista::pruebas::empate_falso_de_fijo` para quitarle el `#[ignore]` cuando se corrija.

## Bugs o rarezas del TS (no corregidos)
1. **Rescate de temperatura, enfriar:** si el agua ambiente está más caliente que el objetivo, `denom` se limita a 4 y el texto pide agregar "agua fría" a 80 °C para bajar de 70 a 66 °C (caso «ambiente sobre el objetivo»).
2. **Rescate de densidad con objetivo ≤ 1.000:**
   - `jmax(1, GU_obj)` hace que la dilución sea enorme: 270 L para 30 L.
   - El texto dice «100 % del extracto del plan».
3. **Rescate de densidad con volúmenes 0 o negativos:** `galones` tiene un mínimo de 1 galón, así que igual recomienda azúcar (103 g de DME) para 0 L.
4. **Plural en el diagnóstico:** sale «Faltan 1 puntos» cuando la diferencia está entre 1.0 y 1.5.
5. **Agua de más con densidades muy altas:** si no se pasa `volumenPlanLitros` y el objetivo está por encima de 1.100, puede salir causa "agua-de-mas" con «sobran 0 L de agua», porque la fracción de extracto queda ≥ 0.99 con más de 1 punto de diferencia.
6. **Costeo, `litrosParaEnvasar = 0`:** los litros envasados se limitan a 1 L, así que el costo por litro termina siendo el costo de todo el lote (348 145 COP).
7. **Costeo, ladrillo sin precio:** si `formatoLevadura = "ladrillo"` y falta `precioLadrillo500gCop`, la levadura cuesta 0 sin avisar.
8. **Carbonatación fuera del rango del modelo:**
   - `tempFermentacionMaxC` no se acota (el modelo se usa entre −2 y 30 °C).
   - `tempBotellaC` se acota a 40 °C, así que extrapola por encima del rango dicho en el comentario.
9. **Desglose de precio:** `desglosarPrecioPublico` no acota un `costoCop` negativo, y el margen termina siendo mayor que el ingreso neto.

## Pendiente
- `scripts/exportar-datos.ts` ya exporta las sustituciones. No lo toqué.
- Otro agente podría pasar `texto_js`/`fijo_texto` a `util.rs` (ph.rs tiene sus propias `to_fixed_js`/`num_js`, que hacen lo mismo).
