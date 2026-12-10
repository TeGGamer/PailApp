mod comun;
use motor_cervecero::{ajustes, tipos::RecetaCervecera};

#[test]
fn ajustes_equivalen_a_ts() {
    comun::verificar_area("ajustes", |funcion, e| {
        let receta: RecetaCervecera = comun::arg(e, "receta");
        match funcion {
            "ajustesPlantaDe" => comun::json(ajustes::ajustes_planta_de(&receta)),
            "aguaOrigenDe" => comun::json(ajustes::agua_origen_de(&receta)),
            "aguaObjetivoDe" => comun::json(ajustes::agua_objetivo_de(&receta)),
            _ => None,
        }
    });
}
