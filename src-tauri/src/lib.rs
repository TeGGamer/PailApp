//! Envoltura nativa de Bitácora de Olla.
//!
//! La interfaz es el sitio estático (carpeta `out/`) y los cálculos corren en el motor Rust
//! compilado a WebAssembly (`motor/`). Esta capa nativa solo aporta lo que la web no puede:
//! notificaciones programadas del cronómetro de hervor que suenan con la pantalla apagada.

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_notification::init())
        .run(tauri::generate_context!())
        .expect("no se pudo abrir Bitácora de Olla");
}
