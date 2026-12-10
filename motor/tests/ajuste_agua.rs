//! Agua objetivo y ajuste (lote 4) contra los vectores del motor TS.
mod comun;
use motor_cervecero::ajuste_agua;
use motor_cervecero::tipos::{PerfilIonicoAgua, RecetaCervecera};
use serde_json::Value;

#[test]
fn ajuste_agua_equivale_a_ts() {
    comun::verificar_area("ajuste-agua", |funcion, e| match funcion {
        "mezclarConOsmosis" => {
            let origen: PerfilIonicoAgua = comun::arg(e, "origen");
            comun::json(ajuste_agua::mezclar_con_osmosis(&origen, e["pct"].as_f64()))
        }
        "metaPuntoDulce" => comun::json(ajuste_agua::meta_punto_dulce(&comun::arg(e, "e"))),
        "sugerirDilucion" => comun::json(ajuste_agua::sugerir_dilucion(&comun::arg(e, "e"))),
        "aguaDeLoteDe" => {
            let receta: RecetaCervecera = comun::arg(e, "receta");
            comun::json(ajuste_agua::agua_de_lote_de(&receta))
        }
        _ => None::<Value>,
    });
}
