mod comun;
use motor_cervecero::cierre_lote::{calcular_cierre_lote, EntradaCierreLote};

#[test]
fn cierre_lote_equivale_a_ts() {
    comun::verificar_area("cierre-lote", |funcion, e| match funcion {
        "calcularCierreLote" => {
            let entrada: EntradaCierreLote = comun::arg(e, "entrada");
            comun::json(calcular_cierre_lote(&entrada))
        }
        _ => None,
    });
}
