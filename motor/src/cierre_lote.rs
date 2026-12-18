//! Cierre de lote, embarrilado y fraccionamiento a botellas.
//!
//! Port fiel de `lib/brewing/cierre-lote.ts`.

use crate::util::{acotar, fijo};
use serde::{Deserialize, Serialize};
use serde_json::Value;

pub const LITROS_BARRIL_20: f64 = 20.0;
pub const LITROS_BARRIL_30: f64 = 30.0;
pub const LITROS_BARRIL_50: f64 = 50.0;
pub const LITROS_BARRIL_60: f64 = 60.0;
pub const LITROS_BOTELLA_330: f64 = 0.33;
pub const LITROS_BOTELLA_750: f64 = 0.75;
pub const MERMA_LLENADO_DEFECTO_PCT: f64 = 8.0;

mod tolerante {
    use serde::{Deserialize, Deserializer};
    use serde_json::Value;

    pub fn num_opc<'de, D: Deserializer<'de>>(d: D) -> Result<Option<f64>, D::Error> {
        Ok(Value::deserialize(d)?.as_f64())
    }
    pub fn num<'de, D: Deserializer<'de>>(d: D) -> Result<f64, D::Error> {
        Ok(Value::deserialize(d)?.as_f64().unwrap_or(f64::NAN))
    }
    pub fn val_opc<'de, D: Deserializer<'de>>(d: D) -> Result<Option<Value>, D::Error> {
        Ok(Some(Value::deserialize(d)?))
    }
    pub fn nan() -> f64 {
        f64::NAN
    }
}

#[derive(Debug, Clone, Default, Deserialize)]
pub struct EntradaCierreLote {
    #[serde(
        rename = "litrosLote",
        default = "tolerante::nan",
        deserialize_with = "tolerante::num"
    )]
    pub litros_lote: f64,
    #[serde(default, rename = "barriles20", deserialize_with = "tolerante::num_opc")]
    pub barriles20: Option<f64>,
    #[serde(default, rename = "barriles30", deserialize_with = "tolerante::num_opc")]
    pub barriles30: Option<f64>,
    #[serde(default, rename = "barriles50", deserialize_with = "tolerante::num_opc")]
    pub barriles50: Option<f64>,
    #[serde(default, rename = "barriles60", deserialize_with = "tolerante::num_opc")]
    pub barriles60: Option<f64>,
    #[serde(default, rename = "usados20", deserialize_with = "tolerante::num_opc")]
    pub usados20: Option<f64>,
    #[serde(default, rename = "usados30", deserialize_with = "tolerante::num_opc")]
    pub usados30: Option<f64>,
    #[serde(default, rename = "usados50", deserialize_with = "tolerante::num_opc")]
    pub usados50: Option<f64>,
    #[serde(default, rename = "usados60", deserialize_with = "tolerante::num_opc")]
    pub usados60: Option<f64>,
    #[serde(
        default,
        rename = "mermaLlenadoPct",
        deserialize_with = "tolerante::num_opc"
    )]
    pub merma_llenado_pct: Option<f64>,
    #[serde(
        default,
        rename = "formatoEstimado",
        deserialize_with = "tolerante::val_opc"
    )]
    pub formato_estimado: Option<Value>,
    #[serde(
        default,
        rename = "botellas330Reales",
        deserialize_with = "tolerante::num_opc"
    )]
    pub botellas330_reales: Option<f64>,
    #[serde(
        default,
        rename = "botellas750Reales",
        deserialize_with = "tolerante::num_opc"
    )]
    pub botellas750_reales: Option<f64>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ResultadoCierreLote {
    pub litros_lote: f64,
    #[serde(rename = "barriles20")]
    pub barriles20: f64,
    #[serde(rename = "barriles30")]
    pub barriles30: f64,
    #[serde(rename = "barriles50")]
    pub barriles50: f64,
    #[serde(rename = "barriles60")]
    pub barriles60: f64,
    #[serde(rename = "usados20")]
    pub usados20: f64,
    #[serde(rename = "usados30")]
    pub usados30: f64,
    #[serde(rename = "usados50")]
    pub usados50: f64,
    #[serde(rename = "usados60")]
    pub usados60: f64,
    #[serde(rename = "barriles20Netos")]
    pub barriles20_netos: f64,
    #[serde(rename = "barriles30Netos")]
    pub barriles30_netos: f64,
    #[serde(rename = "barriles50Netos")]
    pub barriles50_netos: f64,
    #[serde(rename = "barriles60Netos")]
    pub barriles60_netos: f64,
    pub litros_embarrilados: f64,
    pub merma_fermentador_litros: f64,
    pub merma_fermentador_pct: f64,
    pub litros_a_envase: f64,
    pub merma_llenado_pct: f64,
    #[serde(rename = "botellas330Estimadas")]
    pub botellas330_estimadas: f64,
    #[serde(rename = "botellas750Estimadas")]
    pub botellas750_estimadas: f64,
    pub modo_conteo: &'static str,
    #[serde(rename = "botellas330Netas")]
    pub botellas330_netas: f64,
    #[serde(rename = "botellas750Netas")]
    pub botellas750_netas: f64,
    pub litros_embotellados: f64,
    pub merma_envasado_litros: f64,
    pub merma_envasado_pct: f64,
    pub litros_barril_netos: f64,
    pub litros_vendibles_totales: f64,
    pub merma_total_litros: f64,
    pub rendimiento_total_pct: f64,
    pub exceso_embarrilado: bool,
    pub exceso_barriles_usados: bool,
    pub exceso_botellas: bool,
    pub valido_para_hola: bool,
}

fn finito(n: Option<f64>, defecto: f64) -> f64 {
    match n {
        Some(x) if x.is_finite() => x,
        _ => defecto,
    }
}

fn entero_no_neg(n: Option<f64>) -> f64 {
    finito(n, 0.0).max(0.0).floor()
}

fn entero_opcional(n: Option<f64>) -> Option<f64> {
    match n {
        Some(x) if x.is_finite() && x >= 0.0 => Some(x.floor()),
        _ => None,
    }
}

fn fijo_limpio(x: f64, d: usize) -> f64 {
    let v = fijo(x, d);
    if v == 0.0 { 0.0 } else { v }
}

pub fn calcular_cierre_lote(entrada: &EntradaCierreLote) -> ResultadoCierreLote {
    let litros_lote = fijo_limpio(finito(Some(entrada.litros_lote), 0.0).max(0.0), 3);

    let b20 = entero_no_neg(entrada.barriles20);
    let b30 = entero_no_neg(entrada.barriles30);
    let b50 = entero_no_neg(entrada.barriles50);
    let b60 = entero_no_neg(entrada.barriles60);

    let u20_ped = entero_no_neg(entrada.usados20);
    let u30_ped = entero_no_neg(entrada.usados30);
    let u50_ped = entero_no_neg(entrada.usados50);
    let u60_ped = entero_no_neg(entrada.usados60);

    let exceso_barriles_usados = u20_ped > b20 || u30_ped > b30 || u50_ped > b50 || u60_ped > b60;

    let u20 = u20_ped.min(b20);
    let u30 = u30_ped.min(b30);
    let u50 = u50_ped.min(b50);
    let u60 = u60_ped.min(b60);

    let litros_embarrilados =
        b20 * LITROS_BARRIL_20 + b30 * LITROS_BARRIL_30 + b50 * LITROS_BARRIL_50 + b60 * LITROS_BARRIL_60;

    let merma_fermentador_litros = fijo_limpio(litros_lote - litros_embarrilados, 3);
    let exceso_embarrilado = merma_fermentador_litros < -0.001;
    let merma_fermentador_pct = if litros_lote > 0.0 && merma_fermentador_litros > 0.0 {
        fijo_limpio((merma_fermentador_litros / litros_lote) * 100.0, 2)
    } else {
        0.0
    };

    let litros_a_envase =
        u20 * LITROS_BARRIL_20 + u30 * LITROS_BARRIL_30 + u50 * LITROS_BARRIL_50 + u60 * LITROS_BARRIL_60;

    let merma_llenado_pct = fijo_limpio(
        acotar(finito(entrada.merma_llenado_pct, MERMA_LLENADO_DEFECTO_PCT), 0.0, 40.0),
        2,
    );
    let litros_utiles = litros_a_envase * (1.0 - merma_llenado_pct / 100.0);
    let botellas330_estimadas = if litros_a_envase > 0.0 {
        ((litros_utiles + 1e-9) / LITROS_BOTELLA_330).floor()
    } else {
        0.0
    };
    let botellas750_estimadas = if litros_a_envase > 0.0 {
        ((litros_utiles + 1e-9) / LITROS_BOTELLA_750).floor()
    } else {
        0.0
    };

    let real330 = entero_opcional(entrada.botellas330_reales);
    let real750 = entero_opcional(entrada.botellas750_reales);
    let modo_conteo = if real330.is_some() || real750.is_some() {
        "real"
    } else {
        "estimado"
    };
    let es_750 = entrada
        .formato_estimado
        .as_ref()
        .and_then(|v| v.as_str())
        == Some("750");

    let (botellas330_netas, botellas750_netas) = if modo_conteo == "real" {
        (real330.unwrap_or(0.0), real750.unwrap_or(0.0))
    } else if es_750 {
        (0.0, botellas750_estimadas)
    } else {
        (botellas330_estimadas, 0.0)
    };

    let litros_embotellados = fijo_limpio(
        botellas330_netas * LITROS_BOTELLA_330 + botellas750_netas * LITROS_BOTELLA_750,
        3,
    );
    let merma_envasado_litros = fijo_limpio(litros_a_envase - litros_embotellados, 3);
    let exceso_botellas = merma_envasado_litros < -0.001;
    let merma_envasado_pct = if litros_a_envase > 0.0 && merma_envasado_litros > 0.0 {
        fijo_limpio((merma_envasado_litros / litros_a_envase) * 100.0, 2)
    } else {
        0.0
    };

    let barriles20_netos = b20 - u20;
    let barriles30_netos = b30 - u30;
    let barriles50_netos = b50 - u50;
    let barriles60_netos = b60 - u60;

    let litros_barril_netos = barriles20_netos * LITROS_BARRIL_20
        + barriles30_netos * LITROS_BARRIL_30
        + barriles50_netos * LITROS_BARRIL_50
        + barriles60_netos * LITROS_BARRIL_60;

    let litros_vendibles_totales = fijo_limpio(litros_barril_netos + litros_embotellados, 3);
    let merma_total_litros = fijo_limpio((litros_lote - litros_vendibles_totales).max(0.0), 3);
    let rendimiento_total_pct = if litros_lote > 0.0 {
        fijo_limpio((litros_vendibles_totales / litros_lote) * 100.0, 2)
    } else {
        0.0
    };

    let valido_para_hola = litros_vendibles_totales > 0.0
        && !exceso_embarrilado
        && !exceso_barriles_usados
        && !exceso_botellas;

    ResultadoCierreLote {
        litros_lote,
        barriles20: b20,
        barriles30: b30,
        barriles50: b50,
        barriles60: b60,
        usados20: u20,
        usados30: u30,
        usados50: u50,
        usados60: u60,
        barriles20_netos,
        barriles30_netos,
        barriles50_netos,
        barriles60_netos,
        litros_embarrilados,
        merma_fermentador_litros,
        merma_fermentador_pct,
        litros_a_envase,
        merma_llenado_pct,
        botellas330_estimadas,
        botellas750_estimadas,
        modo_conteo,
        botellas330_netas,
        botellas750_netas,
        litros_embotellados,
        merma_envasado_litros,
        merma_envasado_pct,
        litros_barril_netos,
        litros_vendibles_totales,
        merma_total_litros,
        rendimiento_total_pct,
        exceso_embarrilado,
        exceso_barriles_usados,
        exceso_botellas,
        valido_para_hola,
    }
}
