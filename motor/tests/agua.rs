mod comun;
use motor_cervecero::agua::{self, EntradaQuimicaAgua};
use motor_cervecero::ph::PH_LAVADO_OBJETIVO;
use motor_cervecero::tipos::{PerfilIonicoAgua, PresentacionCaCl2, SalesAguaGramos};
use serde_json::{json, Value};

/// Un número de la entrada; `null` (NaN o Infinity en JS) se lee como NaN.
fn num(e: &Value, clave: &str) -> f64 {
    e[clave].as_f64().unwrap_or(f64::NAN)
}

fn constantes() -> Value {
    json!({
        "FRACCION_CACL2": {
            "dihidrato": agua::fraccion_ca_cl2(PresentacionCaCl2::Dihidrato),
            "anhidro": agua::fraccion_ca_cl2(PresentacionCaCl2::Anhidro),
        },
        "CALCIO_MINIMO_PPM": agua::CALCIO_MINIMO_PPM,
        "LIMITES_IONES": agua::LIMITES_IONES,
        "ESQUEMA_AGUA_ACTUAL": agua::ESQUEMA_AGUA_ACTUAL,
    })
}

#[test]
fn agua_equivale_a_ts() {
    comun::verificar_area("agua", |funcion, e| match funcion {
        "constantes" => Some(constantes()),
        "presentacionCaCl2Valida" => comun::json(agua::presentacion_ca_cl2_valida(e["p"].as_str())),
        "aportesSales" => {
            let p: Option<PresentacionCaCl2> = comun::arg(e, "presentacion");
            comun::json(agua::aportes_sales(
                p.unwrap_or(PresentacionCaCl2::Dihidrato),
            ))
        }
        "alcalinidadDeHco3" => comun::json(agua::alcalinidad_de_hco3(num(e, "hco3"))),
        "migrarSalesAgua" => {
            let sales: SalesAguaGramos = comun::arg(e, "sales");
            let esquema: Option<f64> = comun::arg(e, "esquema");
            comun::json(agua::migrar_sales_agua(
                &sales,
                esquema,
                num(e, "fraccionEmpaste"),
            ))
        }
        "acidoParaLavado" => {
            let origen: PerfilIonicoAgua = comun::arg(e, "origen");
            let ph: Option<f64> = comun::arg(e, "phObjetivo");
            comun::json(agua::acido_para_lavado(
                &origen,
                num(e, "litrosLavado"),
                e["acidoId"].as_str().unwrap(),
                ph.unwrap_or(PH_LAVADO_OBJETIVO),
            ))
        }
        "calcularQuimicaAgua" => {
            let entrada: EntradaQuimicaAgua = comun::arg(e, "e");
            comun::json(agua::calcular_quimica_agua(&entrada))
        }
        "autocalcularSalesParaObjetivo" => {
            let objetivo: PerfilIonicoAgua = comun::arg(e, "objetivo");
            let entrada: EntradaQuimicaAgua = comun::arg(e, "entrada");
            comun::json(agua::autocalcular_sales_para_objetivo(&objetivo, &entrada))
        }
        _ => None,
    });
}
