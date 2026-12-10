---
tags: [proyecto, bitacora]
actualizado: 2026-11-24
---
# Bitácora de Olla

Calculadora y asistente del día de olla para cerveceros caseros y nanocervecerías. Es la puerta de entrada gratuita de [[TapHaus]].

## Qué hace hoy
- **Recetas:** constructor de recetas en dos páginas, `/` (Sencillo) y `/pro/` (Pro), que comparten las recetas. Trae 137 estilos (BJCP 2021, BA 2025) con consejos de un toque.
- **Altitud:** punto de ebullición, IBU, evaporación y carbonatación según la altura.
- **Agua y pH:** química del agua, pH del macerado y corrector de pH medido.
- **Costos:** costeo con impuestos. Desde el [[Lote 1 · Región y moneda]] se adapta al país y a la moneda, y los impuestos van apagados hasta marcar «Vendo mi cerveza».
- **Día de olla:** relojes de macerado y hervor con alarmas, rescates y sustituciones.
- **Importar y respaldar:** importa BeerXML y guarda un respaldo completo en JSON.
- **Sin conexión:** funciona offline (PWA y app Tauri para Android y Windows), sin cuenta y guardando en el dispositivo.

## Stack
- Next.js 16 con exportación estática (`out/`).
- Motor de referencia en TypeScript (`lib/brewing/*.ts`) y motor en Rust compilado a WASM (`motor/`). La app usa Rust cuando carga y, si no, TypeScript.
- App Tauri 2 en `src-tauri/`.

## Cómo verificar
- `npm run verificar` corre typecheck, lint, pruebas de TypeScript (204) y de Rust (17), y build.
- **Si cambias un cálculo:** cámbialo en TypeScript **y** en Rust, regenera los vectores (`npx tsx scripts/vectores/todos.ts`) y recompila el WASM (`node scripts/compilar-motor.mjs`).
- **Para probarla en el celular:** abre `abrir-en-celular.bat` (que corre `npm run dev` en el puerto 3002) y entra a `http://<ip-del-PC>:3002` desde el teléfono.

Más detalle en [[Arquitectura y archivos clave]] y en el [[Traspaso (estado actual)]].
