mod comun;
use motor_cervecero::alquimista::*;
use serde_json::{json, Value};

/// Argumento opcional: ausente o null → None.
fn opc<T: serde::de::DeserializeOwned>(e: &Value, clave: &str) -> Option<T> {
    match e.get(clave) {
        None | Some(Value::Null) => None,
        Some(_) => Some(comun::arg(e, clave)),
    }
}

#[test]
fn sustituciones_cargan() {
    assert!(!sustituciones_maltas().is_empty());
    assert!(!sustituciones_lupulos().is_empty());
    assert!(sustituciones_maltas().iter().any(|m| m.id == "maris-otter"));
    assert!(sustituciones_lupulos().iter().any(|l| l.id == "galaxy-aus"));
}

#[test]
fn alquimista_equivale_a_ts() {
    comun::verificar_area("alquimista", |funcion, e| {
        let n = |k: &str| -> f64 { comun::arg(e, k) };
        match funcion {
            "sustituciones" => Some(json!({
                "maltas": sustituciones_maltas(),
                "lupulos": sustituciones_lupulos(),
            })),
            "calcularRescateDensidadPreHervor" => {
                comun::json(calcular_rescate_densidad_pre_hervor(
                    n("densidadCorregida"),
                    n("densidadObjetivo"),
                    n("volumenActualLitros"),
                    n("tasaEvaporacionLh"),
                    n("ogObjetivoReceta"),
                    opc(e, "volumenPlanLitros"),
                    opc(e, "volumenPostHervorPlanLitros"),
                ))
            }
            "calcularRescateTemperaturaMaceracion" => {
                comun::json(calcular_rescate_temperatura_maceracion(
                    n("tempActualC"),
                    n("tempObjetivoC"),
                    n("pesoGranoKg"),
                    n("aguaEnMaceradorLitros"),
                    n("puntoEbullicionLocalC"),
                    n("tempAguaAmbienteC"),
                    opc(e, "equipoConCalor"),
                    opc(e, "capacidadEquipoKcalC"),
                    opc(e, "sinLavado"),
                ))
            }
            _ => None,
        }
    });
}
