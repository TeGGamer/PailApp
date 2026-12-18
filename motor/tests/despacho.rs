//! El despachador (lo que usa WebAssembly) reproduce TODOS los vectores de todas las áreas.
mod comun;
use motor_cervecero::despacho;

#[test]
fn despacho_cubre_todos_los_vectores() {
    let mut total = 0;
    let mut fallos = Vec::new();
    for area in ["ajustes", "receta", "ph", "agua", "ajuste-agua", "planta", "cierre-lote", "alquimista"] {
        for v in comun::cargar(area) {
            // Constantes y tablas se verifican en las pruebas de cada área
            if matches!(v.funcion.as_str(), "constantes" | "sustituciones" | "ajustesPlantaDe" | "aguaOrigenDe" | "aguaObjetivoDe" | "aguaDeLoteDe") {
                continue;
            }
            total += 1;
            match despacho::calcular(&v.funcion, &v.entrada) {
                Ok(real) => {
                    let mut d = Vec::new();
                    comun::diferencias(&real, &v.salida, "", &mut d);
                    if !d.is_empty() {
                        fallos.push(format!("{area}/{} [{}]: {}", v.funcion, v.caso, d[0]));
                    }
                }
                Err(e) => fallos.push(format!("{area}/{} [{}]: error {e}", v.funcion, v.caso)),
            }
        }
    }
    assert!(total > 3000, "pocos vectores: {total}");
    assert!(fallos.is_empty(), "{} de {total} fallan:\n{}", fallos.len(), fallos.iter().take(20).cloned().collect::<Vec<_>>().join("\n"));
}

#[test]
fn funcion_desconocida_da_error() {
    assert!(despacho::calcular("noExiste", &serde_json::json!({})).is_err());
}
