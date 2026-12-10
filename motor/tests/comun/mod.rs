//! Comparación de resultados Rust contra los vectores del motor TS.
#![allow(dead_code)]

use serde_json::Value;
use std::path::PathBuf;

#[derive(serde::Deserialize, Debug, Clone)]
pub struct Vector {
    pub caso: String,
    pub funcion: String,
    pub entrada: Value,
    pub salida: Value,
}

pub fn cargar(area: &str) -> Vec<Vector> {
    let ruta =
        PathBuf::from(env!("CARGO_MANIFEST_DIR")).join(format!("pruebas/vectores/{area}.json"));
    let texto = std::fs::read_to_string(&ruta)
        .unwrap_or_else(|_| panic!("Falta {ruta:?}: corre `npx tsx scripts/vectores/{area}.ts`"));
    serde_json::from_str(&texto).expect("vectores inválidos")
}

/// Decimales con que JS imprimió el número (para tolerar empates de redondeo en el último dígito).
fn decimales(x: f64) -> i32 {
    let s = format!("{x}");
    s.split_once('.').map(|(_, d)| d.len() as i32).unwrap_or(0)
}

fn numeros_iguales(a: f64, e: f64) -> bool {
    if a == e {
        return true;
    }
    let dif = (a - e).abs();
    // Error de coma flotante por orden distinto de operaciones
    if dif <= 1e-9 * e.abs().max(1.0) {
        return true;
    }
    // Valores redondeados con toFixed: se acepta un paso del último decimal impreso
    let d = decimales(e).max(decimales(a));
    d <= 6 && dif <= 10f64.powi(-d) * 1.0001
}

/// Compara recursivamente; devuelve la lista de diferencias con su ruta.
pub fn diferencias(real: &Value, esperado: &Value, ruta: &str, out: &mut Vec<String>) {
    match (real, esperado) {
        (Value::Number(a), Value::Number(e)) => {
            let (a, e) = (a.as_f64().unwrap(), e.as_f64().unwrap());
            if !numeros_iguales(a, e) {
                out.push(format!("{ruta}: rust {a} ≠ ts {e}"));
            }
        }
        (Value::Object(a), Value::Object(e)) => {
            for (k, ve) in e {
                match a.get(k) {
                    Some(va) => diferencias(va, ve, &format!("{ruta}.{k}"), out),
                    None => out.push(format!("{ruta}.{k}: falta en rust")),
                }
            }
            for k in a.keys() {
                if !e.contains_key(k) && !a[k].is_null() {
                    out.push(format!("{ruta}.{k}: sobra en rust"));
                }
            }
        }
        (Value::Array(a), Value::Array(e)) => {
            if a.len() != e.len() {
                out.push(format!("{ruta}: largo rust {} ≠ ts {}", a.len(), e.len()));
            }
            for (i, (va, ve)) in a.iter().zip(e).enumerate() {
                diferencias(va, ve, &format!("{ruta}[{i}]"), out);
            }
        }
        _ if real == esperado => {}
        _ => out.push(format!("{ruta}: rust {real} ≠ ts {esperado}")),
    }
}

/// Corre todos los vectores de un área con `calcular(funcion, entrada) -> salida`.
pub fn verificar_area(area: &str, calcular: impl Fn(&str, &Value) -> Option<Value>) {
    let vectores = cargar(area);
    assert!(!vectores.is_empty(), "sin vectores para {area}");
    let mut fallos = Vec::new();
    let mut sin_implementar = std::collections::BTreeSet::new();
    for v in &vectores {
        match calcular(&v.funcion, &v.entrada) {
            Some(real) => {
                let mut d = Vec::new();
                diferencias(&real, &v.salida, "", &mut d);
                if !d.is_empty() {
                    fallos.push(format!(
                        "[{}] {}:\n    {}",
                        v.funcion,
                        v.caso,
                        d.iter().take(8).cloned().collect::<Vec<_>>().join("\n    ")
                    ));
                }
            }
            None => {
                sin_implementar.insert(v.funcion.clone());
            }
        }
    }
    assert!(
        sin_implementar.is_empty(),
        "funciones sin implementar en {area}: {sin_implementar:?}"
    );
    assert!(
        fallos.is_empty(),
        "{} de {} vectores fallan en {area}:\n{}",
        fallos.len(),
        vectores.len(),
        fallos
            .iter()
            .take(15)
            .cloned()
            .collect::<Vec<_>>()
            .join("\n")
    );
}

/// Deserializa un campo de la entrada.
pub fn arg<T: serde::de::DeserializeOwned>(entrada: &Value, clave: &str) -> T {
    serde_json::from_value(entrada[clave].clone()).unwrap_or_else(|e| panic!("arg {clave}: {e}"))
}

pub fn json<T: serde::Serialize>(x: T) -> Option<Value> {
    Some(serde_json::to_value(x).unwrap())
}
