# Reglas para portar el motor a Rust (léelas completas antes de empezar)

Objetivo: un port FIEL del motor TypeScript (`/home/claude/paila/lib/brewing/*.ts`) al crate Rust `/home/claude/paila/motor` (nombre `motor_cervecero`). El motor TS ya está auditado y corregido: no cambies fórmulas ni "mejores" nada; si ves un bug, anótalo en tu informe, no lo arregles. Hay otros dos agentes portando otros módulos a la vez.

## Lo que ya existe (no lo cambies salvo lo indicado)
- `motor/src/tipos.rs`: tipos de `types.ts` con serde camelCase. Si te falta un tipo o un campo, agrégalo con un Edit pequeño y aditivo (relee el archivo antes). Ojo con nombres que camelCase no reproduce (p. ej. `yesoCaSO4` lleva `#[serde(rename)]`).
- `motor/src/util.rs`: `fijo(x, d)` = `Number(x.toFixed(d))` de JS; `redondear_js(x)` = `Math.round`. Úsalos en el mismo lugar donde el TS redondea.
- `motor/src/datos.rs`: catálogos embebidos (`datos::fermentables()`, `levaduras()`, `zonas()`, `zona_por_id`, `levadura_por_id`, etc.), generados con `npx tsx scripts/exportar-datos.ts`.
- `motor/src/ajustes.rs`: `ajustes_planta_de`, `agua_origen_de`, `agua_objetivo_de` (ya verificados).
- `motor/tests/comun/mod.rs`: `verificar_area(area, |funcion, entrada| -> Option<Value>)` compara contra `motor/pruebas/vectores/<area>.json` con tolerancia de coma flotante y de un paso en el último decimal redondeado. Ejemplo completo: `scripts/vectores/ajustes.ts` + `motor/tests/ajustes.rs`.

## Cómo trabajar
1. Escribe `scripts/vectores/<area>.ts` que ejecute el motor TS sobre MUCHOS casos (las 4 recetas de ejemplo × varias zonas y altitudes, variantes de volumen, eficiencia, equipo, modo de macerado, lúpulos de todos los usos, entradas en los bordes: 0, negativos, enormes, listas vacías) y llame `escribirVectores(area, vectores)`. Cada vector: `{ caso, funcion, entrada: {argumentos con nombre}, salida }`. Mínimo 150 vectores por área.
2. Porta el TS a tu archivo `motor/src/<modulo>.rs`: funciones puras, mismas firmas en snake_case, estructuras de resultado con serde camelCase que serialicen EXACTAMENTE los mismos campos que el TS (mismos nombres, mismos `null`). Constantes con el mismo valor y un comentario con su fuente.
3. Escribe `motor/tests/<area>.rs` con `verificar_area` y haz que pasen todos los vectores. Corre `cd /home/claude/paila/motor && cargo test --test <area>` (y `cargo test` completo al final). Si un fallo viene de otro módulo que no es tuyo, espera y reintenta.
4. Compatibilidad WebAssembly: nada de `std::fs`, hilos, reloj ni aleatoriedad en `src/`. `cargo build --target wasm32-unknown-unknown --release` debe compilar.
5. `cargo clippy --all-targets` sin advertencias en tus archivos y `cargo fmt` sobre tus archivos.
6. Comentarios en español, breves.
7. Al terminar escribe `/home/claude/auditoria/PORT-<area>.md`: funciones portadas, número de vectores y resultado, diferencias inevitables (si las hay) y bugs del TS que viste. Responde con un resumen de 6 líneas.
