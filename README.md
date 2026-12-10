# Bitácora de Olla · Calculadora cervecera de TapHaus

Calculadora gratis para cocinar cerveza en altura: receta (OG, FG, IBU, SRM, ABV), agua de empaste y balance hídrico, sales y ácido por agua (empaste y lavado), corrector de pH medido, cronómetro de hervor con alarmas, carbonatación, línea de chopera, refractómetro, costos e impuestos en pesos, rescates del día de olla y sustituciones de insumos.

Tres formas de usarla, un solo motor de cálculo en Rust:

| Dónde | Qué es |
|---|---|
| Web | Sitio estático (Next.js `output: "export"`), funciona sin conexión tras la primera visita (service worker) |
| App Android / iOS | Tauri 2: la misma interfaz empaquetada + alarmas nativas del hervor con la pantalla apagada |
| Motor | Crate Rust `motor/` compilado a WebAssembly; la web y la app calculan con él |

Las recetas se guardan en el dispositivo de cada usuario. No hay servidor ni base de datos.

## Comandos (Windows: usar `npm.cmd`)

| Comando | Qué hace |
|---|---|
| `npm.cmd install` | Instala dependencias |
| `npm.cmd run dev` | Servidor local en http://localhost:3002 |
| `npm.cmd test` | Pruebas del motor TypeScript (`pruebas/`) |
| `npm.cmd run motor:test` | Pruebas del motor Rust: 3.600+ vectores contra el motor TS |
| `npm.cmd run motor:wasm` | Recompila el motor Rust a WebAssembly (`public/motor/motor_bg.wasm`) |
| `npm.cmd run motor:vectores` | Regenera datos y vectores desde el motor TS |
| `npm.cmd run verificar` | Tipos + lint + pruebas TS + pruebas Rust + build |
| `npm.cmd run build` | Genera el sitio en `out/` |
| `npm.cmd run app:dev` | Abre la app de escritorio (Tauri) con recarga en vivo |
| `npm.cmd run app:android` | Compila el APK de Android |

## Cómo está armado el motor

- `lib/brewing/*.ts` es el motor de **referencia** en TypeScript. Genera los vectores de prueba y es el respaldo si el WebAssembly no carga.
- `motor/` es el port fiel en Rust. `motor/tests/` compara cada función contra `motor/pruebas/vectores/*.json`.
- `lib/brewing/puente-motor.ts` enruta las funciones principales: cuando `lib/cargar-motor-rust.ts` carga el WebAssembly, se calcula en Rust. El pie de página dice qué motor está activo. Con `?motor=ts` en la URL se fuerza TypeScript.

**Para cambiar un cálculo:** cámbialo en el TS, corre `npm.cmd run motor:vectores` (la prueba Rust fallará), porta el cambio a `motor/src/`, corre `npm.cmd run motor:test` hasta que pase y luego `npm.cmd run motor:wasm`.

Requisitos para recompilar el motor: Rust, `rustup target add wasm32-unknown-unknown` y `cargo install wasm-bindgen-cli --version 0.2.130 --locked`. El `.wasm` y su puente JS (`lib/motor-rust/`) van en el repositorio, así que para publicar la web no hace falta Rust.

## Publicar la web

`npm run build` deja el sitio en `out/`. Sirve tal cual en Netlify, Vercel, Cloudflare Pages o GitHub Pages (carpeta de publicación: `out`, comando: `npm run build`).

## App Android (Windows)

1. Instala Android Studio con SDK, NDK y Build-Tools (desde SDK Manager).
2. Variables de entorno: `JAVA_HOME` = `C:\Program Files\Android\Android Studio\jbr`, `ANDROID_HOME` = `%LOCALAPPDATA%\Android\Sdk`, `NDK_HOME` = `%ANDROID_HOME%\ndk\<versión>`.
3. `rustup target add aarch64-linux-android armv7-linux-androideabi i686-linux-android x86_64-linux-android`
4. Una sola vez: `npm.cmd run app:android:init` (crea `src-tauri/gen/android`).
5. Con el teléfono en modo desarrollador y depuración USB: `npm.cmd run app:android:dev`. Para el APK: `npm.cmd run app:android` (queda en `src-tauri/gen/android/app/build/outputs/apk/`; para instalarlo fuera de Play hay que firmarlo).

iOS se compila igual (`npm run app:ios`) pero solo desde un Mac con Xcode.

## Estructura

- `lib/brewing/` — motor TS de referencia (`calculos.ts` receta y altura, `ph.ts`, `agua.ts`, `planta.ts`, `alquimista-datos.ts`, catálogos, `normalizar.ts` para recetas guardadas o importadas)
- `motor/` — motor Rust (`src/receta.rs`, `ph.rs`, `agua.rs`, `planta.rs`, `alquimista.rs`, `despacho.rs`, `wasm.rs`)
- `components/bitacora/` — interfaz (un archivo por módulo); `components/estampa/` — sistema visual
- `src-tauri/` — envoltura nativa (Tauri 2) con notificaciones programadas del hervor
- `pruebas/` — pruebas del motor TS contra referencias independientes
- `scripts/` — exportación de datos, vectores y compilación del motor

## Modelos y supuestos

- pH del empaste: pH de cada malta en agua destilada y su tampón (aprox. de Kai Troester), alcalinidad residual del agua del empaste y ácido, resuelto por bisección. Error típico ±0.1 (±0.15 en cervezas oscuras). El ácido del lavado se calcula aparte, hasta pH 5.6.
- Corrector de pH: empaste por tampón del grano; mosto ~0.4 mEq/L·pH·°P (orientativo, ±30 %); agua por sistema carbonato.
- Carbonatación: un solo modelo (deLange) para barril, CO₂ residual y presión en botella.
- Impuestos: 48 % al consumo (Ley 223 de 1995) e IVA 19 %, editables. Es una estimación, no asesoría tributaria.
- Inoculación: 0.75 millones de células/ml/°P en ales, 1.5 en lagers, ~15 mil millones de células por gramo de levadura seca.
- Precios de insumos: referencia de noviembre de 2026, sin verificar con proveedor; cada receta los puede editar.
