mod comun;
use motor_cervecero::ph::{self, AcidezGrano, ContextoPh, EntradaCorrectorPh, ParamsPhEmpaste};
use motor_cervecero::tipos::ItemFermentableReceta;
use serde_json::{json, Value};

/// Un número de la entrada; `null` (NaN o Infinity en JS) se lee como NaN.
fn num(e: &Value, clave: &str) -> f64 {
    e[clave].as_f64().unwrap_or(f64::NAN)
}

/// El ácido del vector se busca por id en el catálogo (el vector trae el objeto completo).
fn acido(v: &Value) -> &'static ph::AcidoCervecero {
    ph::obtener_acido(v["id"].as_str())
}

fn constantes() -> Value {
    let rango = |c| serde_json::to_value(ph::rango_corrector(c)).unwrap();
    json!({
        "ACIDOS": ph::ACIDOS,
        "ID_ACIDO_DEFECTO": ph::ID_ACIDO_DEFECTO,
        "ID_MALTA_ACIDULADA": ph::ID_MALTA_ACIDULADA,
        "MEQ_POR_G_BICARBONATO": ph::MEQ_POR_G_BICARBONATO,
        "FRACCION_LACTICO_MALTA_ACIDULADA": ph::FRACCION_LACTICO_MALTA_ACIDULADA,
        "PH_EMPASTE_SANO_MIN": ph::PH_EMPASTE_SANO_MIN,
        "PH_EMPASTE_SANO_MAX": ph::PH_EMPASTE_SANO_MAX,
        "PH_EMPASTE_PELIGRO": ph::PH_EMPASTE_PELIGRO,
        "PH_LAVADO_OBJETIVO": ph::PH_LAVADO_OBJETIVO,
        "ALCALINIDAD_MINIMA_ACIDIFICAR": ph::ALCALINIDAD_MINIMA_ACIDIFICAR,
        "UMBRAL_LACTICO_MG_L": ph::UMBRAL_LACTICO_MG_L,
        "MASA_MOLAR_LACTICO": ph::MASA_MOLAR_LACTICO,
        "TAMPON_MOSTO_MEQ_L_PH_PLATO": ph::TAMPON_MOSTO_MEQ_L_PH_PLATO,
        "COEF_TEMPERATURA_PH": ph::COEF_TEMPERATURA_PH,
        "RANGOS_CORRECTOR": {
            "empaste": rango(ContextoPh::Empaste),
            "mosto": rango(ContextoPh::Mosto),
            "agua": rango(ContextoPh::Agua),
        },
        "SALTO_MAXIMO_CORRECTOR": ph::SALTO_MAXIMO_CORRECTOR,
    })
}

#[test]
fn ph_equivale_a_ts() {
    comun::verificar_area("ph", |funcion, e| match funcion {
        "constantes" => Some(constantes()),
        "obtenerAcido" => comun::json(ph::obtener_acido(e["id"].as_str())),
        "equivalentesPorMol" => {
            let pka: Vec<f64> = comun::arg(e, "pKa");
            comun::json(ph::equivalentes_por_mol(&pka, num(e, "ph")))
        }
        "meqDeAcido" => comun::json(ph::meq_de_acido(
            acido(&e["acido"]),
            num(e, "cantidad"),
            num(e, "phFinal"),
        )),
        "cantidadDeAcido" => comun::json(ph::cantidad_de_acido(
            acido(&e["acido"]),
            num(e, "meq"),
            num(e, "phFinal"),
        )),
        "convertirDosisAcido" => comun::json(ph::convertir_dosis_acido(
            acido(&e["de"]),
            num(e, "cantidad"),
            acido(&e["a"]),
            num(e, "phFinal"),
        )),
        "meqDeMaltaAcidulada" => {
            comun::json(ph::meq_de_malta_acidulada(num(e, "kg"), num(e, "phFinal")))
        }
        "kgMaltaAciduladaParaMeq" => comun::json(ph::kg_malta_acidulada_para_meq(
            num(e, "meq"),
            num(e, "phFinal"),
        )),
        "perfilAcidezMalta" => {
            let item: ItemFermentableReceta = comun::arg(e, "item");
            comun::json(ph::perfil_acidez_malta(&item))
        }
        "acidezDelGrano" => {
            let fs: Vec<ItemFermentableReceta> = comun::arg(e, "fermentables");
            comun::json(ph::acidez_del_grano(&fs))
        }
        "estimarPhEmpaste" => {
            let p = &e["params"];
            let acidez: AcidezGrano = comun::arg(p, "acidez");
            comun::json(ph::estimar_ph_empaste(&ParamsPhEmpaste {
                acidez: &acidez,
                alcalinidad_residual_ppm: num(p, "alcalinidadResidualPpm"),
                litros_empaste: num(p, "litrosEmpaste"),
                acido: acido(&p["acido"]),
                cantidad_acido_empaste: num(p, "cantidadAcidoEmpaste"),
            }))
        }
        "meqParaAcidificarAgua" => comun::json(ph::meq_para_acidificar_agua(
            num(e, "litros"),
            num(e, "alcalinidadPpmCaCO3"),
            num(e, "phInicial"),
            num(e, "phObjetivo"),
        )),
        "phA25C" => comun::json(ph::ph_a25c(
            num(e, "phMedido"),
            num(e, "tempMuestraC"),
            comun::arg(e, "contexto"),
        )),
        "platoDeDensidad" => comun::json(ph::plato_de_densidad(num(e, "sg"))),
        "corregirPhMedido" => {
            let entrada: EntradaCorrectorPh = comun::arg(e, "e");
            comun::json(ph::corregir_ph_medido(&entrada))
        }
        _ => None,
    });
}
