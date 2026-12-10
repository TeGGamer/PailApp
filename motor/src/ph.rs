//! Química de pH: ácidos, acidez del grano y corrección de un pH medido. Espejo de `lib/brewing/ph.ts`.
//!
//! Todo se cuenta en miliequivalentes (mEq) de protones:
//! - Un ácido entrega tantos mEq como protones suelta hasta el pH final (Henderson-Hasselbalch).
//! - El grano y el mosto resisten el cambio de pH con un tampón en mEq por unidad de pH.
//! - El agua resiste por su alcalinidad (sistema carbonato).

// `!(x > 0)` se usa a propósito: replica el trato de NaN del TS.
#![allow(clippy::neg_cmp_op_on_partial_ord)]

use crate::tipos::{CategoriaFermentable, ItemFermentableReceta};
use crate::util::{fijo, redondear_js};
use serde::{Deserialize, Deserializer, Serialize};

// ───────────────────────── Utilidades JS ─────────────────────────

/// `Math.max` de JS: propaga NaN (el `f64::max` de Rust lo ignora).
pub(crate) fn max_js(a: f64, b: f64) -> f64 {
    if a.is_nan() || b.is_nan() {
        f64::NAN
    } else {
        a.max(b)
    }
}

/// `Math.min` de JS: propaga NaN.
pub(crate) fn min_js(a: f64, b: f64) -> f64 {
    if a.is_nan() || b.is_nan() {
        f64::NAN
    } else {
        a.min(b)
    }
}

/// `String(x)` de JS (lo que imprime una plantilla `${x}`).
pub(crate) fn num_js(x: f64) -> String {
    if x.is_nan() {
        return "NaN".into();
    }
    if x.is_infinite() {
        return if x > 0.0 {
            "Infinity".into()
        } else {
            "-Infinity".into()
        };
    }
    if x == 0.0 {
        return "0".into();
    }
    let a = x.abs();
    if !(1e-6..1e21).contains(&a) {
        // Notación exponencial de JS: 1e+21, 1.5e-7
        let s = format!("{x:e}");
        return match s.split_once('e') {
            Some((m, e)) if !e.starts_with('-') => format!("{m}e+{e}"),
            _ => s,
        };
    }
    format!("{x}")
}

/// `x.toFixed(d)` de JS como texto.
pub(crate) fn to_fixed_js(x: f64, d: usize) -> String {
    if !x.is_finite() || x.abs() >= 1e21 {
        return num_js(x);
    }
    // `format!` redondea al par en empate exacto; JS se aleja de cero. El empate solo es exacto si
    // x·10^d no tuvo error de redondeo (5.305·100 da 530.5 pero 5.305 es 5.30499… en binario).
    let a = x.abs();
    let escala = 10f64.powi(d as i32);
    let m = a * escala;
    let s = if m.fract() == 0.5 && a.mul_add(escala, -m) == 0.0 {
        format!("{:.*}", d, m.ceil() / escala)
    } else {
        format!("{:.*}", d, a)
    };
    if x < 0.0 {
        format!("-{s}")
    } else {
        s
    }
}

fn nan() -> f64 {
    f64::NAN
}

/// Lee un número que en JSON llegó como `null` (NaN o ±Infinity en JS) como NaN.
pub(crate) fn num_o_nan<'de, D: Deserializer<'de>>(d: D) -> Result<f64, D::Error> {
    Ok(Option::<f64>::deserialize(d)?.unwrap_or(f64::NAN))
}

// ───────────────────────── Ácidos y bases ─────────────────────────

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum UnidadAcido {
    /// Líquidos
    Ml,
    /// Polvo
    G,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AcidoCervecero {
    /// Uno de `IdAcido` ("fosforico-85", "lactico-88", "citrico", …).
    pub id: &'static str,
    pub nombre: &'static str,
    pub unidad: UnidadAcido,
    /// Milimoles de ácido por ml (o por g).
    pub mmol_por_unidad: f64,
    pub p_ka: &'static [f64],
    pub nota: &'static str,
}

/// mmol/ml = densidad (g/ml) × fracción en peso / masa molar × 1000.
const fn mmol(densidad: f64, fraccion: f64, masa_molar: f64) -> f64 {
    (densidad * fraccion * 1000.0) / masa_molar
}

const PKA_FOSFORICO: [f64; 3] = [2.15, 7.2, 12.35];
const PKA_LACTICO: [f64; 1] = [3.86];
const PKA_CITRICO: [f64; 3] = [3.13, 4.76, 6.4];

pub static ACIDOS: [AcidoCervecero; 7] = [
    AcidoCervecero {
        id: "fosforico-85",
        nombre: "Ácido fosfórico 85 %",
        unidad: UnidadAcido::Ml,
        mmol_por_unidad: mmol(1.685, 0.85, 97.994),
        p_ka: &PKA_FOSFORICO,
        nota: "Sabor neutro. El más usado en planta.",
    },
    AcidoCervecero {
        id: "fosforico-75",
        nombre: "Ácido fosfórico 75 %",
        unidad: UnidadAcido::Ml,
        mmol_por_unidad: mmol(1.579, 0.75, 97.994),
        p_ka: &PKA_FOSFORICO,
        nota: "Grado alimenticio común en Colombia.",
    },
    AcidoCervecero {
        id: "fosforico-10",
        nombre: "Ácido fosfórico 10 %",
        unidad: UnidadAcido::Ml,
        mmol_por_unidad: mmol(1.053, 0.1, 97.994),
        p_ka: &PKA_FOSFORICO,
        nota: "Diluido: más fácil de dosificar en lotes pequeños.",
    },
    AcidoCervecero {
        id: "lactico-88",
        nombre: "Ácido láctico 88 %",
        unidad: UnidadAcido::Ml,
        mmol_por_unidad: mmol(1.209, 0.88, 90.08),
        p_ka: &PKA_LACTICO,
        nota: "Puede notarse en el sabor por encima de ~3 % del grist en equivalente.",
    },
    AcidoCervecero {
        id: "lactico-80",
        nombre: "Ácido láctico 80 %",
        unidad: UnidadAcido::Ml,
        mmol_por_unidad: mmol(1.19, 0.8, 90.08),
        p_ka: &PKA_LACTICO,
        nota: "Presentación de algunos proveedores locales.",
    },
    AcidoCervecero {
        // C6H8O7 anhidro: 192.12 g/mol
        id: "citrico",
        nombre: "Ácido cítrico anhidro (polvo)",
        unidad: UnidadAcido::G,
        mmol_por_unidad: 1000.0 / 192.12,
        p_ka: &PKA_CITRICO,
        nota: "Mira la etiqueta: si dice monohidrato, elige esa opción (lleva ~9 % más). Puede dar notas cítricas en dosis altas.",
    },
    AcidoCervecero {
        // C6H8O7·H2O: 210.14 g/mol (el más común en tiendas)
        id: "citrico-monohidrato",
        nombre: "Ácido cítrico monohidrato (polvo)",
        unidad: UnidadAcido::G,
        mmol_por_unidad: 1000.0 / 210.14,
        p_ka: &PKA_CITRICO,
        nota: "El cítrico más común en tiendas. Puede dar notas cítricas en dosis altas.",
    },
];

pub const ID_ACIDO_DEFECTO: &str = "lactico-88";

/// El ácido pedido o el láctico 88 % si el id no existe.
pub fn obtener_acido(id: Option<&str>) -> &'static AcidoCervecero {
    ACIDOS
        .iter()
        .find(|a| Some(a.id) == id)
        .unwrap_or_else(|| ACIDOS.iter().find(|a| a.id == ID_ACIDO_DEFECTO).unwrap())
}

/// Protones que suelta un mol de ácido desde su forma neutra hasta el pH dado.
pub fn equivalentes_por_mol(p_ka: &[f64], ph: f64) -> f64 {
    let h = 10f64.powf(-ph);
    let n = p_ka.len();
    let mut terminos = Vec::with_capacity(n + 1);
    let mut producto_ka = 1.0;
    for k in 0..=n {
        if k > 0 {
            producto_ka *= 10f64.powf(-p_ka[k - 1]);
        }
        terminos.push(h.powf((n - k) as f64) * producto_ka);
    }
    let total = terminos.iter().fold(0.0, |s, t| s + t);
    terminos
        .iter()
        .enumerate()
        .fold(0.0, |s, (k, t)| s + k as f64 * (t / total))
}

/// mEq de protones que entrega una cantidad (ml o g) de ácido al llegar al pH final.
pub fn meq_de_acido(acido: &AcidoCervecero, cantidad: f64, ph_final: f64) -> f64 {
    max_js(0.0, cantidad) * acido.mmol_por_unidad * equivalentes_por_mol(acido.p_ka, ph_final)
}

/// Cantidad (ml o g) de ácido para entregar unos mEq al llegar al pH final.
pub fn cantidad_de_acido(acido: &AcidoCervecero, meq: f64, ph_final: f64) -> f64 {
    let por_unidad = acido.mmol_por_unidad * equivalentes_por_mol(acido.p_ka, ph_final);
    if por_unidad > 0.0 {
        max_js(0.0, meq) / por_unidad
    } else {
        0.0
    }
}

/// Dosis de otro ácido que entrega los mismos protones al pH final (no se convierte por moles).
pub fn convertir_dosis_acido(
    de: &AcidoCervecero,
    cantidad: f64,
    a: &AcidoCervecero,
    ph_final: f64,
) -> f64 {
    cantidad_de_acido(a, meq_de_acido(de, cantidad, ph_final), ph_final)
}

/// Bicarbonato de sodio: 84.007 g/mol, 1 mEq por mmol (a pH 5.3 consume ~0.92: dirección segura).
pub const MEQ_POR_G_BICARBONATO: f64 = 1000.0 / 84.007;
/// Malta acidulada: ~3 % de ácido láctico en peso.
pub const FRACCION_LACTICO_MALTA_ACIDULADA: f64 = 0.03;
const MMOL_LACTICO_POR_KG_ACIDULADA: f64 = (FRACCION_LACTICO_MALTA_ACIDULADA * 1e6) / 90.08;

pub fn meq_de_malta_acidulada(kg: f64, ph_final: f64) -> f64 {
    max_js(0.0, kg) * MMOL_LACTICO_POR_KG_ACIDULADA * equivalentes_por_mol(&PKA_LACTICO, ph_final)
}

pub fn kg_malta_acidulada_para_meq(meq: f64, ph_final: f64) -> f64 {
    let por_kg = MMOL_LACTICO_POR_KG_ACIDULADA * equivalentes_por_mol(&PKA_LACTICO, ph_final);
    if por_kg > 0.0 {
        max_js(0.0, meq) / por_kg
    } else {
        0.0
    }
}

// ───────────────────────── Grano ─────────────────────────

pub const ID_MALTA_ACIDULADA: &str = "acidulada";

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq)]
pub struct PerfilAcidezMalta {
    #[serde(rename = "phDI")]
    pub ph_di: f64,
    pub tampon: f64,
}

/// pH en agua destilada y tampón (mEq/kg·pH) por malta (aproximaciones a Troester, braukaiser.com).
pub fn perfil_acidez_malta(item: &ItemFermentableReceta) -> PerfilAcidezMalta {
    let l = max_js(0.0, item.lovibond);
    let p = |ph_di, tampon| PerfilAcidezMalta { ph_di, tampon };
    if item.insumo_id == "trigo-malteado" {
        return p(5.95, 38.0);
    }
    match item.categoria {
        CategoriaFermentable::Base => p(max_js(5.4, 5.8 - 0.022 * l), 38.0),
        CategoriaFermentable::Adjunto => p(5.95, 25.0),
        CategoriaFermentable::Caramelo => p(
            if l <= 10.0 {
                5.6 - 0.04 * l
            } else {
                max_js(4.5, 5.22 - 0.00504 * l)
            },
            80.0,
        ),
        CategoriaFermentable::Tostada => {
            if l < 100.0 {
                p(max_js(4.75, 5.35 - 0.006 * l), 60.0)
            } else {
                p(4.7, 110.0)
            }
        }
        CategoriaFermentable::Azucar => p(7.0, 0.0),
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AcidezGrano {
    /// pH del empaste con agua destilada y sin ácido.
    #[serde(rename = "phDI")]
    pub ph_di: f64,
    /// Tampón total del empaste (mEq por unidad de pH).
    pub tampon_total_meq_ph: f64,
    /// Tampón medio por kilo, para el corrector.
    pub tampon_medio_meq_kg_ph: f64,
    pub kg_malta_acidulada: f64,
    pub kg_grano: f64,
}

pub fn acidez_del_grano(fermentables: &[ItemFermentableReceta]) -> AcidezGrano {
    let mut suma = 0.0;
    let mut tampon = 0.0;
    let mut kg_grano = 0.0;
    let mut kg_malta_acidulada = 0.0;
    for f in fermentables {
        if f.categoria == CategoriaFermentable::Azucar {
            continue;
        }
        let kg = max_js(0.0, f.kg);
        kg_grano += kg;
        if f.insumo_id == ID_MALTA_ACIDULADA {
            kg_malta_acidulada += kg;
        }
        let p = perfil_acidez_malta(f);
        suma += kg * p.tampon * p.ph_di;
        tampon += kg * p.tampon;
    }
    AcidezGrano {
        ph_di: if tampon > 0.0 { suma / tampon } else { 5.75 },
        tampon_total_meq_ph: tampon,
        tampon_medio_meq_kg_ph: if kg_grano > 0.0 {
            tampon / kg_grano
        } else {
            38.0
        },
        kg_malta_acidulada,
        kg_grano,
    }
}

/// Rango sano del empaste a temperatura ambiente (Palmer: 5.2–5.6).
pub const PH_EMPASTE_SANO_MIN: f64 = 5.2;
pub const PH_EMPASTE_SANO_MAX: f64 = 5.6;
/// Por debajo de esto la dosis de ácido es peligrosa para el lote (enzimas, sabor).
pub const PH_EMPASTE_PELIGRO: f64 = 4.8;

/// Entrada de `estimar_ph_empaste` (el objeto `params` del TS).
#[derive(Debug, Clone, Copy)]
pub struct ParamsPhEmpaste<'a> {
    pub acidez: &'a AcidezGrano,
    pub alcalinidad_residual_ppm: f64,
    pub litros_empaste: f64,
    pub acido: &'a AcidoCervecero,
    pub cantidad_acido_empaste: f64,
}

/// pH del empaste a temperatura ambiente: raíz de
/// F(pH) = pH − pH_DI − (AR − ácido(pH) − acidulada(pH)) / tampón, por bisección en [0, 14].
/// No se recorta: un pH por debajo de 4.8 se avisa, no se esconde.
pub fn estimar_ph_empaste(params: &ParamsPhEmpaste) -> f64 {
    let ParamsPhEmpaste {
        acidez,
        alcalinidad_residual_ppm,
        litros_empaste,
        acido,
        cantidad_acido_empaste,
    } = *params;
    let tampon = max_js(1.0, acidez.tampon_total_meq_ph);
    let ra_meq = (alcalinidad_residual_ppm / 50.0) * max_js(0.0, litros_empaste);
    let f = |ph: f64| {
        ph - acidez.ph_di
            - (ra_meq
                - meq_de_acido(acido, cantidad_acido_empaste, ph)
                - meq_de_malta_acidulada(acidez.kg_malta_acidulada, ph))
                / tampon
    };
    let mut bajo = 0.0;
    let mut alto = 14.0;
    if !(f(bajo) < 0.0) {
        return bajo;
    }
    if !(f(alto) > 0.0) {
        return alto;
    }
    for _ in 0..60 {
        let medio = (bajo + alto) / 2.0;
        if f(medio) > 0.0 {
            alto = medio;
        } else {
            bajo = medio;
        }
    }
    (bajo + alto) / 2.0
}

// ───────────────────────── Agua (sistema carbonato) ─────────────────────────

const PKA1_CARBONICO: f64 = 6.35;
const PKA2_CARBONICO: f64 = 10.33;

/// Alcalinidad (mEq/L) de un carbono inorgánico total (mmol/L) a un pH dado, más H⁺/OH⁻ libres.
fn alcalinidad_meq_l(carbono_total_mmol_l: f64, ph: f64) -> f64 {
    let h = 10f64.powf(-ph);
    let k1 = 10f64.powf(-PKA1_CARBONICO);
    let k2 = 10f64.powf(-PKA2_CARBONICO);
    let d = h * h + h * k1 + k1 * k2;
    let carga = (h * k1 + 2.0 * k1 * k2) / d;
    let oh = 1e-14 / h;
    carbono_total_mmol_l * carga + (oh - h) * 1000.0
}

/// mEq de ácido para llevar agua de un pH a otro conociendo su alcalinidad (ppm como CaCO₃).
/// Sistema cerrado: el CO₂ no escapa durante la dosificación.
pub fn meq_para_acidificar_agua(
    litros: f64,
    alcalinidad_ppm_caco3: f64,
    ph_inicial: f64,
    ph_objetivo: f64,
) -> f64 {
    let alc_inicial_meq_l = max_js(0.0, alcalinidad_ppm_caco3) / 50.0;
    let por_mmol = alcalinidad_meq_l(1.0, ph_inicial) - alcalinidad_meq_l(0.0, ph_inicial);
    let libres = alcalinidad_meq_l(0.0, ph_inicial);
    let carbono_total = if por_mmol > 0.0 {
        max_js(0.0, (alc_inicial_meq_l - libres) / por_mmol)
    } else {
        0.0
    };
    let alc_final_meq_l = alcalinidad_meq_l(carbono_total, ph_objetivo);
    max_js(
        0.0,
        (alc_inicial_meq_l - alc_final_meq_l) * max_js(0.0, litros),
    )
}

/// pH al que se lleva el agua de lavado (meta usual 5.5–6.0: no extrae taninos).
pub const PH_LAVADO_OBJETIVO: f64 = 5.6;
/// Por debajo de esta alcalinidad (ppm como CaCO₃: ósmosis o agua muy blanda) no hace falta ácido.
pub const ALCALINIDAD_MINIMA_ACIDIFICAR: f64 = 10.0;
/// Umbral de sabor del ácido láctico en el mosto (~400 mg/L).
pub const UMBRAL_LACTICO_MG_L: f64 = 400.0;
pub const MASA_MOLAR_LACTICO: f64 = 90.08;

// ───────────────────────── Corrector de pH medido ─────────────────────────

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum ContextoPh {
    Empaste,
    Mosto,
    Agua,
}

/// Tampón del mosto ya separado del grano: ~0.4 mEq por litro, por pH y por °Plato
/// (la regla de campo da ~0.48 a 12 °P; con 0.4 la dosis sale ~17 % corta, la dirección segura).
pub const TAMPON_MOSTO_MEQ_L_PH_PLATO: f64 = 0.4;

/// Coeficiente de temperatura del pH del mosto: lee ~0.0055 más bajo por °C sobre 25 °C.
pub const COEF_TEMPERATURA_PH: f64 = 0.0055;

#[derive(Debug, Clone, Copy, Serialize, PartialEq)]
pub struct RangoCorrector {
    pub medido: [f64; 2],
    pub objetivo: [f64; 2],
}

/// `RANGOS_CORRECTOR`: rangos con los que el corrector da una dosis.
pub const fn rango_corrector(contexto: ContextoPh) -> RangoCorrector {
    match contexto {
        ContextoPh::Empaste => RangoCorrector {
            medido: [4.5, 6.5],
            objetivo: [5.0, 5.8],
        },
        ContextoPh::Mosto => RangoCorrector {
            medido: [4.5, 6.5],
            objetivo: [4.8, 5.6],
        },
        ContextoPh::Agua => RangoCorrector {
            medido: [5.0, 10.0],
            objetivo: [5.0, 7.0],
        },
    }
}

/// En empaste y mosto, una corrección de más de 0.5 de pH suele ser un error de medida.
pub const SALTO_MAXIMO_CORRECTOR: f64 = 0.5;

/// Entrada del corrector. Un número ausente o `null` (NaN/Infinity en JS) se lee como NaN.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct EntradaCorrectorPh {
    pub contexto: ContextoPh,
    #[serde(default = "nan", deserialize_with = "num_o_nan")]
    pub ph_medido: f64,
    #[serde(default = "nan", deserialize_with = "num_o_nan")]
    pub ph_objetivo: f64,
    /// Temperatura de la muestra al medir. Por encima de 25 °C el pH del mosto lee más bajo.
    #[serde(default = "nan", deserialize_with = "num_o_nan")]
    pub temp_muestra_c: f64,
    #[serde(default)]
    pub acido_id: Option<String>,
    // empaste
    #[serde(default = "nan", deserialize_with = "num_o_nan")]
    pub kg_grano: f64,
    #[serde(default = "nan", deserialize_with = "num_o_nan")]
    pub tampon_kg_ph: f64,
    // mosto y agua
    #[serde(default = "nan", deserialize_with = "num_o_nan")]
    pub litros: f64,
    #[serde(default = "nan", deserialize_with = "num_o_nan")]
    pub plato_mosto: f64,
    #[serde(
        rename = "alcalinidadPpmCaCO3",
        default = "nan",
        deserialize_with = "num_o_nan"
    )]
    pub alcalinidad_ppm_caco3: f64,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum DireccionCorrector {
    Bajar,
    Subir,
    EnRango,
    Revisar,
    SinDatos,
    SinAlcalinidad,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ResultadoCorrectorPh {
    pub direccion: DireccionCorrector,
    /// Explicación corta cuando no hay dosis (o por qué no hace falta).
    pub mensaje: Option<String>,
    #[serde(rename = "phMedidoA25C")]
    pub ph_medido_a25c: f64,
    pub meq: f64,
    pub acido: &'static AcidoCervecero,
    pub cantidad: f64,
    /// Primera tanda recomendada: 2/3 de la dosis, mezclar y volver a medir.
    pub cantidad_primera_tanda: f64,
    pub bicarbonato_gramos: f64,
    pub sodio_agregado_ppm: Option<f64>,
    pub malta_acidulada_kg: Option<f64>,
    pub tampon_total: f64,
    pub avisos: Vec<String>,
}

/// pH equivalente a 25 °C de una muestra de empaste o mosto medida en caliente:
/// +0.0055 por °C sobre 25 °C (tope 80 °C). El agua sola no se corrige.
pub fn ph_a25c(ph_medido: f64, temp_muestra_c: f64, contexto: ContextoPh) -> f64 {
    if contexto == ContextoPh::Agua || !(temp_muestra_c > 25.0) {
        return ph_medido;
    }
    ph_medido + COEF_TEMPERATURA_PH * (min_js(80.0, temp_muestra_c) - 25.0)
}

fn fmt_ph(n: f64) -> String {
    to_fixed_js(n, 2)
}

pub fn corregir_ph_medido(e: &EntradaCorrectorPh) -> ResultadoCorrectorPh {
    let acido = obtener_acido(e.acido_id.as_deref());
    let mut avisos: Vec<String> = Vec::new();
    let ph_medido = ph_a25c(e.ph_medido, e.temp_muestra_c, e.contexto);
    let delta = ph_medido - e.ph_objetivo;
    let rango = rango_corrector(e.contexto);

    let vacio = |direccion: DireccionCorrector, mensaje: String, avisos: Vec<String>| {
        ResultadoCorrectorPh {
            direccion,
            mensaje: Some(mensaje),
            ph_medido_a25c: if ph_medido.is_finite() {
                fijo(ph_medido, 2)
            } else {
                0.0
            },
            meq: 0.0,
            acido,
            cantidad: 0.0,
            cantidad_primera_tanda: 0.0,
            bicarbonato_gramos: 0.0,
            sodio_agregado_ppm: None,
            malta_acidulada_kg: None,
            tampon_total: 0.0,
            avisos,
        }
    };

    let numeros = [
        e.ph_medido,
        e.ph_objetivo,
        e.temp_muestra_c,
        e.kg_grano,
        e.tampon_kg_ph,
        e.litros,
        e.plato_mosto,
        e.alcalinidad_ppm_caco3,
    ];
    if !numeros.iter().all(|x| x.is_finite()) {
        return vacio(
            DireccionCorrector::SinDatos,
            "Faltan datos: revisa los campos.".into(),
            avisos,
        );
    }

    if ph_medido - e.ph_medido >= 0.02 {
        avisos.push(format!(
            "La muestra a {} °C equivale a pH {} a 25 °C. Los rangos de referencia son a temperatura ambiente; la compensación ATC del pH-metro no corrige esto.",
            num_js(redondear_js(e.temp_muestra_c)),
            fmt_ph(ph_medido)
        ));
    }

    if e.contexto == ContextoPh::Empaste && !(e.kg_grano > 0.0) {
        return vacio(
            DireccionCorrector::SinDatos,
            "Escribe los kilos de grano que hay en el macerador.".into(),
            avisos,
        );
    }
    if e.contexto != ContextoPh::Empaste && !(e.litros > 0.0) {
        let m = if e.contexto == ContextoPh::Agua {
            "Escribe los litros de agua."
        } else {
            "Escribe los litros de mosto."
        };
        return vacio(DireccionCorrector::SinDatos, m.into(), avisos);
    }

    let [med_min, med_max] = rango.medido;
    if ph_medido < med_min || ph_medido > med_max {
        let que = match e.contexto {
            ContextoPh::Empaste => "Un empaste",
            ContextoPh::Mosto => "Un mosto",
            ContextoPh::Agua => "El agua de acueducto",
        };
        return vacio(
            DireccionCorrector::Revisar,
            format!(
                "{que} no suele dar pH {} (lo normal: {}–{}). Revisa la calibración del pH-metro con las soluciones 4 y 7, y mide con la muestra fría.",
                fmt_ph(ph_medido),
                num_js(med_min),
                num_js(med_max)
            ),
            avisos,
        );
    }
    let [obj_min, obj_max] = rango.objetivo;
    if e.ph_objetivo < obj_min || e.ph_objetivo > obj_max {
        let extra = match e.contexto {
            ContextoPh::Mosto => " Para agriar en olla (kettle sour) esta cuenta no sirve: por debajo de 4.8 el tampón del mosto cambia mucho.",
            ContextoPh::Agua => " Lo usual para el lavado es 5.5–6.0.",
            ContextoPh::Empaste => " Lo usual es 5.2–5.6.",
        };
        return vacio(
            DireccionCorrector::Revisar,
            format!(
                "Busca un pH entre {} y {}.{extra}",
                num_js(obj_min),
                num_js(obj_max)
            ),
            avisos,
        );
    }

    if e.contexto != ContextoPh::Agua && delta.abs() > SALTO_MAXIMO_CORRECTOR {
        return vacio(
            DireccionCorrector::Revisar,
            format!(
                "Te faltan {} de pH: es demasiado para corregir de una. Recalibra el pH-metro, enfría la muestra y vuelve a medir. Si se confirma, revisa el agua y las sales antes de echar ácido.",
                fmt_ph(delta.abs())
            ),
            avisos,
        );
    }

    if e.contexto == ContextoPh::Agua {
        if delta < 0.02 {
            return vacio(
                DireccionCorrector::EnRango,
                "El agua ya está en ese pH o por debajo: no le eches ácido. Al agua de lavado no hace falta subirle el pH.".into(),
                avisos,
            );
        }
        if e.alcalinidad_ppm_caco3 < ALCALINIDAD_MINIMA_ACIDIFICAR {
            return vacio(
                DireccionCorrector::SinAlcalinidad,
                "Con agua de ósmosis o muy blanda no hace falta ácido: tiene tan poca alcalinidad que su pH se mueve con nada y no dice mucho.".into(),
                avisos,
            );
        }
    }

    let mut tampon_total = 0.0;
    let meq = match e.contexto {
        ContextoPh::Empaste => {
            tampon_total = e.kg_grano * max_js(10.0, e.tampon_kg_ph);
            delta.abs() * tampon_total
        }
        ContextoPh::Mosto => {
            tampon_total = e.litros * TAMPON_MOSTO_MEQ_L_PH_PLATO * max_js(1.0, e.plato_mosto);
            delta.abs() * tampon_total
        }
        ContextoPh::Agua => {
            meq_para_acidificar_agua(e.litros, e.alcalinidad_ppm_caco3, ph_medido, e.ph_objetivo)
        }
    };

    if delta.abs() < 0.02 || meq < 0.05 {
        let mut r = vacio(
            DireccionCorrector::EnRango,
            "Ya estás en el pH que buscas: no hace falta corregir.".into(),
            avisos,
        );
        r.tampon_total = fijo(tampon_total, 0);
        return r;
    }
    let direccion = if delta > 0.0 {
        DireccionCorrector::Bajar
    } else {
        DireccionCorrector::Subir
    };
    let bajar = direccion == DireccionCorrector::Bajar;

    let cantidad = if bajar {
        cantidad_de_acido(acido, meq, e.ph_objetivo)
    } else {
        0.0
    };
    let bicarbonato_gramos = if bajar {
        0.0
    } else {
        meq / MEQ_POR_G_BICARBONATO
    };
    let litros_para_sodio = if e.contexto == ContextoPh::Empaste {
        e.kg_grano * 3.0
    } else {
        e.litros
    };
    let sodio_agregado_ppm = if !bajar && litros_para_sodio > 0.0 {
        Some((bicarbonato_gramos * 1000.0 * (22.99 / 84.007)) / litros_para_sodio)
    } else {
        None
    };

    let malta_acidulada_kg = if bajar && e.contexto == ContextoPh::Empaste {
        Some(kg_malta_acidulada_para_meq(meq, e.ph_objetivo))
    } else {
        None
    };

    // `maltaAciduladaKg && …` de JS: ni null, ni 0, ni NaN
    if let Some(m) = malta_acidulada_kg {
        if bajar
            && e.contexto == ContextoPh::Empaste
            && m != 0.0
            && !m.is_nan()
            && m / e.kg_grano > 0.1
        {
            avisos.push(
                "Corrección grande: revisa la medición o el agua antes de echar tanto ácido."
                    .into(),
            );
        }
    }
    if bajar && acido.id.starts_with("lactico") && e.contexto != ContextoPh::Agua {
        let mg_lactico = cantidad * acido.mmol_por_unidad * MASA_MOLAR_LACTICO;
        let litros_lote = if e.contexto == ContextoPh::Mosto {
            e.litros
        } else {
            e.kg_grano * 4.0
        };
        if litros_lote > 0.0 && mg_lactico / litros_lote > UMBRAL_LACTICO_MG_L {
            avisos.push(format!(
                "Más de ~{} mg/L de ácido láctico puede notarse en el sabor: considera fosfórico.",
                num_js(UMBRAL_LACTICO_MG_L)
            ));
        }
    }
    if let Some(na) = sodio_agregado_ppm {
        if !bajar && na > 50.0 {
            avisos.push(format!(
                "El bicarbonato suma ~{} ppm de sodio: por encima de ~100 sabe salado.",
                num_js(redondear_js(na))
            ));
        }
    }
    if e.contexto == ContextoPh::Mosto {
        avisos.push(
            "En mosto el tampón cambia con el grano: la cifra es orientativa (±30 %).".into(),
        );
    }

    let decimales = if cantidad < 10.0 { 2 } else { 1 };
    ResultadoCorrectorPh {
        direccion,
        mensaje: None,
        ph_medido_a25c: fijo(ph_medido, 2),
        meq: fijo(meq, 1),
        acido,
        cantidad: fijo(cantidad, decimales),
        cantidad_primera_tanda: fijo((cantidad * 2.0) / 3.0, decimales),
        bicarbonato_gramos: fijo(bicarbonato_gramos, 1),
        sodio_agregado_ppm: sodio_agregado_ppm.map(|x| fijo(x, 0)),
        malta_acidulada_kg: malta_acidulada_kg.map(|x| fijo(x, 2)),
        tampon_total: fijo(tampon_total, 0),
        avisos,
    }
}

/// °Plato a partir de densidad específica (ASBC).
pub fn plato_de_densidad(sg: f64) -> f64 {
    -616.868 + 1111.14 * sg - 630.272 * sg * sg + 135.997 * sg * sg * sg
}

#[cfg(test)]
mod pruebas {
    use super::*;

    #[test]
    fn ids_de_acido_coinciden_con_ajustes() {
        let ids: Vec<&str> = ACIDOS.iter().map(|a| a.id).collect();
        assert_eq!(ids, crate::ajustes::IDS_ACIDO.to_vec());
        assert_eq!(ID_ACIDO_DEFECTO, crate::ajustes::ID_ACIDO_DEFECTO);
    }

    #[test]
    fn texto_como_js() {
        assert_eq!(to_fixed_js(5.305, 2), "5.30"); // 5.305 es 5.30499… en binario
        assert_eq!(to_fixed_js(-0.001, 2), "-0.00");
        assert_eq!(to_fixed_js(-0.0, 2), "0.00");
        assert_eq!(num_js(5.0), "5");
        assert_eq!(num_js(1e22), "1e+22");
        assert_eq!(num_js(-0.0), "0");
        assert_eq!(to_fixed_js(0.125, 2), "0.13");
        assert_eq!(to_fixed_js(2.345, 2), "2.35");
        assert_eq!(to_fixed_js(1.005, 2), "1.00");
        assert_eq!(to_fixed_js(2.5, 0), "3");
        assert_eq!(to_fixed_js(1e21, 2), "1e+21");
    }
}
