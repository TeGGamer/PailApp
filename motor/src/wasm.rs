//! Puente WebAssembly: la web y la app Tauri llaman al motor con JSON.

use wasm_bindgen::prelude::*;

/// Calcula `funcion` con `entrada` (JSON con los argumentos por nombre, como en el TS).
/// Devuelve el resultado en JSON o lanza un error de JavaScript con el motivo.
#[wasm_bindgen]
pub fn calcular(funcion: &str, entrada_json: &str) -> Result<String, JsError> {
    let entrada: serde_json::Value =
        serde_json::from_str(entrada_json).map_err(|e| JsError::new(&format!("entrada inválida: {e}")))?;
    let salida = crate::despacho::calcular(funcion, &entrada).map_err(|e| JsError::new(&e))?;
    serde_json::to_string(&salida).map_err(|e| JsError::new(&e.to_string()))
}

#[wasm_bindgen]
pub fn version() -> String {
    crate::despacho::VERSION.to_string()
}
