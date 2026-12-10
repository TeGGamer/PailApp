---
tags: [bitacora, tecnico]
actualizado: 2026-11-24
---
# Arquitectura y archivos clave

Mapa técnico de [[Bitácora de Olla]] (carpeta `Paila`).

| Área | Archivos |
|---|---|
| Páginas | `app/page.tsx` (Sencillo) y `app/pro/page.tsx` (Pro) |
| Interfaz principal | `components/bitacora/bitacora-app.tsx` (cabecera, recetas, importar/exportar, pie) |
| Región y moneda | `components/bitacora/region.tsx` y `lib/regiones/*` ([[Lote 1 · Región y moneda]]) |
| Costos y planta | `components/bitacora/calculos-planta.tsx`, `lib/brewing/planta.ts`, `lib/brewing/ajustes-planta.ts` |
| Receta | `components/bitacora/constructor-receta.tsx`, `lib/brewing/calculos.ts`, `lib/brewing/types.ts` |
| Agua y pH | `lib/brewing/agua.ts`, `lib/brewing/ph.ts`, `lib/brewing/quimica-receta.ts`, `components/bitacora/quimica-agua.tsx`, `corrector-ph.tsx` |
| Zonas y altitud | `lib/brewing/zonas-colombia.ts`, `components/bitacora/selector-zona.tsx`. Las zonas también viven en Rust: `motor/datos/zonas.json` y `ajustes.rs` |
| Día de olla | `lib/brewing/dia-olla.ts`, `reloj-macerado.tsx`, `cronometro-hervor.tsx`, `mediciones-lote.tsx` |
| Estilos y consejos | `lib/brewing/estilos-bjcp.ts`, `lib/brewing/consejos-estilo.ts` |
| Catálogo | `lib/brewing/catalogo-insumos.ts` (19 maltas, 8 lúpulos y 6 levaduras, con precios en COP) |
| Guardado | `lib/almacen-recetas.ts` (localStorage, claves `taphaus_bitacora_*`) y `lib/brewing/normalizar.ts` |
| Motor Rust | `motor/src/*.rs`, `motor/pruebas/vectores/*.json`, `scripts/vectores/*`, `scripts/compilar-motor.mjs` y `public/motor/motor_bg.wasm` |
| Pruebas | `pruebas/*.test.ts` (`npm test`) y `motor/tests/*.rs` (`npm run motor:test`) |
| Estampa | `components/estampa/estampa.css` y `lib/brand/estampa.ts` |

## Trampas conocidas
- El WASM solo se recompila en un equipo con el target `wasm32-unknown-unknown` y `wasm-bindgen`; el entorno de Claude no los tiene.
- La zona «a mano» usa el agua de EPM (es un error de base y se arregla en el lote 3).
- Sencillo no muestra el selector de agua.
- Cambiar de moneda no convierte los precios ya escritos.
