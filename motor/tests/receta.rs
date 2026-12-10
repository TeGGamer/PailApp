mod comun;
use motor_cervecero::receta::{self, *};
use motor_cervecero::tipos::{FisicaAltitud, RecetaCervecera, TipoEquipoMacerador};
use serde_json::{json, Value};
use std::collections::BTreeMap;

const EQUIPOS: [(&str, TipoEquipoMacerador); 4] = [
    ("olla-acero", TipoEquipoMacerador::OllaAcero),
    ("keggle", TipoEquipoMacerador::Keggle),
    ("nevera-aislada", TipoEquipoMacerador::NeveraAislada),
    ("all-in-one", TipoEquipoMacerador::AllInOne),
];

fn por_equipo(f: fn(TipoEquipoMacerador) -> f64) -> Value {
    Value::Object(
        EQUIPOS
            .iter()
            .map(|(k, e)| (k.to_string(), json!(f(*e))))
            .collect(),
    )
}

fn constantes() -> Value {
    json!({
        "TEMP_WHIRLPOOL_DEFECTO_C": TEMP_WHIRLPOOL_DEFECTO_C,
        "CALOR_ESPECIFICO_MACERADOR": por_equipo(calor_especifico_macerador),
        "MASA_MACERADOR_DEFECTO_KG": por_equipo(masa_macerador_defecto_kg),
        "CAPACIDAD_TERMICA_EQUIPO": por_equipo(capacidad_termica_equipo),
        "RELACION_EMPASTE_MIN_LKG": RELACION_EMPASTE_MIN_LKG,
        "RELACION_EMPASTE_MAX_LAVADO_LKG": RELACION_EMPASTE_MAX_LAVADO_LKG,
        "RELACION_EMPASTE_AVISO_LKG": RELACION_EMPASTE_AVISO_LKG,
        "ABSORCION_DRY_HOP_DEFECTO_LKG": ABSORCION_DRY_HOP_DEFECTO_LKG,
        "DRY_HOP_ALTO_G_L": DRY_HOP_ALTO_G_L,
        "EXPONENTE_ESCALA_SUPERFICIE": EXPONENTE_ESCALA_SUPERFICIE,
        "LIMITES_EQUIPO_ESCALADO": {
            "evaporacionLhPorL": LIMITE_EVAPORACION_LH_POR_L,
            "masaAceroKgPorL": LIMITE_MASA_ACERO_KG_POR_L,
            "masaPlasticoKgPorL": LIMITE_MASA_PLASTICO_KG_POR_L,
        },
    })
}

#[test]
fn receta_equivale_a_ts() {
    comun::verificar_area("receta", |funcion, e| match funcion {
        "constantes" => Some(constantes()),
        "razonTasaIsomerizacion" => {
            comun::json(receta::razon_tasa_isomerizacion(comun::arg(e, "tempC")))
        }
        "alcoholBallingHall" => comun::json(alcohol_balling_hall(
            comun::arg(e, "og"),
            comun::arg(e, "fg"),
        )),
        "maceradorRobaCalor" => comun::json(macerador_roba_calor(comun::arg(e, "equipo"))),
        "minutosWhirlpoolEfectivos" => {
            let r: RecetaCervecera = comun::arg(e, "receta");
            comun::json(minutos_whirlpool_efectivos(&r))
        }
        "calcularFisicaAltitud" => {
            let entrada: EntradaAltitud = comun::arg(e, "receta");
            comun::json(calcular_fisica_altitud(&entrada))
        }
        "capacidadTermicaMacerador" => {
            let entrada: EntradaMacerador = comun::arg(e, "receta");
            comun::json(capacidad_termica_macerador(&entrada))
        }
        "calcularTermodinamicaYAgua" => {
            let r: RecetaCervecera = comun::arg(e, "receta");
            let fisica: FisicaAltitud = comun::arg(e, "fisica");
            comun::json(calcular_termodinamica_y_agua(&r, &fisica))
        }
        "calcularMetricasReceta" => {
            let r: RecetaCervecera = comun::arg(e, "receta");
            let fisica: FisicaAltitud = comun::arg(e, "fisica");
            let agua: ResultadoTermodinamicaAgua = comun::arg(e, "agua");
            comun::json(calcular_metricas_receta(&r, &fisica, &agua))
        }
        "calcularTodo" => comun::json(calcular_todo(&comun::arg(e, "receta"))),
        "aplicarCompensacionAltitud" => {
            let r: RecetaCervecera = comun::arg(e, "receta");
            let mapa: BTreeMap<String, f64> =
                serde_json::from_value(e["metricas"]["gramosCompensacionAltitud"].clone()).unwrap();
            comun::json(aplicar_compensacion_altitud(&r, &mapa))
        }
        "quitarCompensacionAltitud" => {
            let entrada: LupulosYCompensacion = comun::arg(e, "receta");
            comun::json(quitar_compensacion_altitud(&entrada))
        }
        "escalarReceta" => {
            let r: RecetaCervecera = comun::arg(e, "receta");
            let opciones: OpcionesEscalado = comun::arg(e, "opciones");
            let mut salida = serde_json::to_value(escalar_receta(
                &r,
                comun::arg(e, "volumenNuevoLitros"),
                opciones,
            ))
            .unwrap();
            // Rust no distingue `compensacionAltitud` ausente de `null`; TS escribe `null` al escalar
            salida
                .as_object_mut()
                .unwrap()
                .entry("compensacionAltitud")
                .or_insert(Value::Null);
            Some(salida)
        }
        _ => None,
    });
}
