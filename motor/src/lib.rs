//! Motor de cálculo de Bitácora de Olla.
//!
//! Port fiel del motor TypeScript (`lib/brewing/*.ts`). Cada módulo se verifica contra
//! vectores generados con el motor TS (`motor/pruebas/vectores/*.json`, ver `scripts/vectores/`).
//! Todo es puro: sin E/S, sin reloj, sin aleatoriedad.

pub mod util;
pub mod tipos;
pub mod datos;
pub mod ajustes;

pub mod receta; // calculos.ts: altitud, termodinámica y balance hídrico, métricas, escalado, compensación
pub mod alquimista; // alquimista-datos.ts: rescates de densidad y temperatura
pub mod ph; // ph.ts: ácidos, acidez por malta, pH del empaste, corrector
pub mod agua; // agua.ts: sales, reparto empaste/lavado, dosis sugeridas
pub mod ajuste_agua; // ajuste-agua.ts: dilución con ósmosis y punto dulce (lote 4)
pub mod planta; // planta.ts: carbonatación, refractómetro, densímetro, impuestos y costeo
pub mod cierre_lote; // cierre-lote.ts: embarrilado, fraccionamiento a botella y mermas

pub mod despacho; // calcular(funcion, entrada JSON): punto de entrada para WebAssembly

#[cfg(feature = "wasm")]
pub mod wasm;
