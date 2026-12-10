mod comun;
use motor_cervecero::planta::{self, *};
use motor_cervecero::tipos::{FisicaAltitud, RecetaCervecera};
use serde_json::{json, Map, Value};

/// Argumento opcional: ausente o null → None.
fn opc<T: serde::de::DeserializeOwned>(e: &Value, clave: &str) -> Option<T> {
    match e.get(clave) {
        None | Some(Value::Null) => None,
        Some(_) => Some(comun::arg(e, clave)),
    }
}

fn constantes() -> Value {
    let por_azucar = |f: &dyn Fn(motor_cervecero::tipos::AzucarPriming) -> Value| {
        let mut m = Map::new();
        for a in AZUCARES_PRIMING {
            let clave = serde_json::to_value(a)
                .unwrap()
                .as_str()
                .unwrap()
                .to_string();
            m.insert(clave, f(a));
        }
        Value::Object(m)
    };
    json!({
        "PSI_LIMITE_BOTELLA_ESTANDAR": psi_limite_botella_estandar(),
        "PSI_LIMITE_BOTELLA_GRUESA": psi_limite_botella_gruesa(),
        "MERMA_CO2_PCT": MERMA_CO2_PCT,
        "GRAMOS_SACAROSA_POR_L_VOL": GRAMOS_SACAROSA_POR_L_VOL,
        "GRAMOS_POR_SOBRE_LEVADURA": GRAMOS_POR_SOBRE_LEVADURA,
        "GRAMOS_POR_LADRILLO_LEVADURA": GRAMOS_POR_LADRILLO_LEVADURA,
        "FECHA_PRECIOS_REFERENCIA": FECHA_PRECIOS_REFERENCIA,
        "FACTOR_AZUCAR_PRIMING": por_azucar(&|a| json!(factor_azucar_priming(a))),
        "NOMBRE_AZUCAR_PRIMING": por_azucar(&|a| json!(nombre_azucar_priming(a))),
        "PRECIO_REFERENCIA_AZUCAR_KG_COP": por_azucar(&|a| json!(precio_referencia_azucar_kg_cop(a))),
        "TUBOS_CHOPERA": TUBOS_CHOPERA,
        "IMPUESTOS_CERVEZA_CO": IMPUESTOS_CERVEZA_CO,
        "IMPUESTO_CONSUMO_BARES_CO": IMPUESTO_CONSUMO_BARES_CO,
    })
}

#[test]
fn planta_equivale_a_ts() {
    comun::verificar_area("planta", |funcion, e| {
        let n = |k: &str| -> f64 { comun::arg(e, k) };
        match funcion {
            "constantes" => Some(constantes()),
            "volumenesCo2EnEquilibrio" => {
                comun::json(volumenes_co2_en_equilibrio(n("psiAbs"), n("tempC")))
            }
            "psiAbsParaVolumenes" => {
                comun::json(psi_abs_para_volumenes(n("volumenes"), n("tempC")))
            }
            "calcularCarbonatacionAltura" => {
                let fisica: FisicaAltitud = comun::arg(e, "fisica");
                let opciones: OpcionesCarbonatacion = opc(e, "opciones").unwrap_or_default();
                comun::json(calcular_carbonatacion_altura(
                    n("volumenesCo2Objetivo"),
                    n("tempCamaraFriaC"),
                    n("tempFermentacionMaxC"),
                    n("litrosEmbotellados"),
                    &fisica,
                    &opciones,
                ))
            }
            "litrosEnvasadosDe" => comun::json(litros_envasados_de(
                n("volumenFinalLitros"),
                n("mermaEnvasadoPct"),
            )),
            "litrosParaEmbotellar" => comun::json(litros_para_embotellar(
                n("volumenFinalLitros"),
                n("mermaEnvasadoPct"),
                opc(e, "litrosEmbotellarManual"),
            )),
            "corregirRefractometro" => comun::json(corregir_refractometro(
                n("brixOriginal"),
                n("brixActual"),
                opc(e, "factorCorreccionMosto"),
            )),
            "densidadDesdeBrix" => comun::json(densidad_desde_brix(
                n("brix"),
                opc(e, "factorCorreccionMosto"),
            )),
            "corregirDensimetroPorTemperatura" => comun::json(corregir_densimetro_por_temperatura(
                n("densidadLeida"),
                n("tempMuestraC"),
                opc(e, "tempCalibracionC"),
            )),
            "desglosarPrecioPublico" => {
                let imp: ParametrosImpuestos = comun::arg(e, "imp");
                comun::json(desglosar_precio_publico(
                    n("precioPublicoCop"),
                    n("costoCop"),
                    &imp,
                ))
            }
            "precioPublicoSugerido" => {
                let imp: ParametrosImpuestos = comun::arg(e, "imp");
                comun::json(precio_publico_sugerido(
                    n("costoCop"),
                    n("pctCostoObjetivo"),
                    &imp,
                    opc(e, "multiplo"),
                ))
            }
            "calcularCosteoLote" => {
                let receta: RecetaCervecera = comun::arg(e, "receta");
                let parametros: ParametrosCosteo = comun::arg(e, "parametros");
                comun::json(planta::calcular_costeo_lote(&receta, &parametros))
            }
            _ => None,
        }
    });
}
