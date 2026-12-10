// Evita una consola extra en Windows al abrir la app de escritorio
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    bitacora_de_olla_lib::run()
}
