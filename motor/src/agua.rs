//! Química de agua y sales en planta (el pH lo resuelve `ph`). Espejo de `lib/brewing/agua.ts`.
//!
//! Reparto entre las dos aguas:
//! - Sales de sabor (yeso, cloruro de calcio, Epsom): dosis para el agua total, repartida en
//!   proporción a los litros (las dos aguas quedan con la misma concentración).
//! - Bicarbonato: todo al empaste.
//! - Ácido del empaste: todo al agua de empaste.
//! - Ácido del lavado: aparte, el que neutraliza la alcalinidad del agua de lavado hasta pH 5.6.

// `!(x > 0)` se usa a propósito: replica el trato de NaN del TS.
#![allow(clippy::neg_cmp_op_on_partial_ord)]

use crate::ph::{
    acidez_del_grano, cantidad_de_acido, estimar_ph_empaste, max_js, meq_de_acido,
    meq_para_acidificar_agua, min_js, num_js, num_o_nan, obtener_acido, to_fixed_js, AcidezGrano,
    AcidoCervecero, ParamsPhEmpaste, ALCALINIDAD_MINIMA_ACIDIFICAR,
    FRACCION_LACTICO_MALTA_ACIDULADA, MASA_MOLAR_LACTICO, MEQ_POR_G_BICARBONATO,
    PH_EMPASTE_PELIGRO, PH_EMPASTE_SANO_MAX, PH_EMPASTE_SANO_MIN, PH_LAVADO_OBJETIVO,
    UMBRAL_LACTICO_MG_L,
};
use crate::tipos::{ItemFermentableReceta, PerfilIonicoAgua, PresentacionCaCl2, SalesAguaGramos};
use crate::util::redondear_js;
use serde::{Deserialize, Serialize};

// ───────────────────────── Sales: aportes por gramo ─────────────────────────

/// Masas molares (g/mol).
mod m {
    pub const CA: f64 = 40.078;
    pub const MG: f64 = 24.305;
    pub const NA: f64 = 22.99;
    pub const SO4: f64 = 96.06;
    pub const CL: f64 = 35.453;
    pub const HCO3: f64 = 61.017;
    pub const YESO: f64 = 172.17; // CaSO4·2H2O
    pub const CACL2: f64 = 110.98; // CaCl2 anhidro puro
    pub const EPSOM: f64 = 246.47; // MgSO4·7H2O
    pub const NAHCO3: f64 = 84.007;
}

/// ppm que aporta 1 g de sal en 10 L de agua, por cada g de ion por mol de sal.
fn ppm_por_g_en_10l(g_ion_por_mol: f64, masa_sal: f64) -> f64 {
    (100.0 * g_ion_por_mol) / masa_sal
}

/// `FRACCION_CACL2`: fracción de CaCl₂ en masa según la presentación.
/// Dihidrato (escamas): 110.98/147.01 = 0.755. Anhidro (perlas, 94–97 %): 0.95.
pub fn fraccion_ca_cl2(p: PresentacionCaCl2) -> f64 {
    match p {
        PresentacionCaCl2::Dihidrato => m::CACL2 / 147.01,
        PresentacionCaCl2::Anhidro => 0.95,
    }
}

/// "anhidro" o, cualquier otra cosa, dihidrato.
pub fn presentacion_ca_cl2_valida(p: Option<&str>) -> PresentacionCaCl2 {
    if p == Some("anhidro") {
        PresentacionCaCl2::Anhidro
    } else {
        PresentacionCaCl2::Dihidrato
    }
}

#[derive(Debug, Clone, Copy, Serialize, PartialEq)]
pub struct AporteYeso {
    pub ca: f64,
    pub so4: f64,
}
#[derive(Debug, Clone, Copy, Serialize, PartialEq)]
pub struct AporteCaCl2 {
    pub ca: f64,
    pub cl: f64,
}
#[derive(Debug, Clone, Copy, Serialize, PartialEq)]
pub struct AporteEpsom {
    pub mg: f64,
    pub so4: f64,
}
#[derive(Debug, Clone, Copy, Serialize, PartialEq)]
pub struct AporteNaHCO3 {
    pub na: f64,
    pub hco3: f64,
}

/// Aportes en ppm por cada gramo en 10 L de agua.
#[derive(Debug, Clone, Copy, Serialize, PartialEq)]
pub struct AportesSales {
    pub yeso: AporteYeso,
    pub cacl2: AporteCaCl2,
    pub epsom: AporteEpsom,
    pub nahco3: AporteNaHCO3,
}

/// `aportesSales(presentacion = "dihidrato")`.
pub fn aportes_sales(presentacion: PresentacionCaCl2) -> AportesSales {
    let masa_cacl2_efectiva = m::CACL2 / fraccion_ca_cl2(presentacion);
    AportesSales {
        yeso: AporteYeso {
            ca: ppm_por_g_en_10l(m::CA, m::YESO),
            so4: ppm_por_g_en_10l(m::SO4, m::YESO),
        },
        cacl2: AporteCaCl2 {
            ca: ppm_por_g_en_10l(m::CA, masa_cacl2_efectiva),
            cl: ppm_por_g_en_10l(2.0 * m::CL, masa_cacl2_efectiva),
        },
        epsom: AporteEpsom {
            mg: ppm_por_g_en_10l(m::MG, m::EPSOM),
            so4: ppm_por_g_en_10l(m::SO4, m::EPSOM),
        },
        nahco3: AporteNaHCO3 {
            na: ppm_por_g_en_10l(m::NA, m::NAHCO3),
            hco3: ppm_por_g_en_10l(m::HCO3, m::NAHCO3),
        },
    }
}

/// Tope de sal de Epsom: ~0.8 g/L (más magnesio da amargor áspero).
pub const EPSOM_MAX_G_L: f64 = 0.8;
/// Calcio mínimo del agua de lote (BYO: al menos 50 ppm en todo empaste).
pub const CALCIO_MINIMO_PPM: f64 = 50.0;

/// Límites de aviso (BYO, Understanding Mash Chemistry; Palmer, Water).
#[derive(Debug, Clone, Copy, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct LimitesIones {
    pub mg_max: f64,
    pub na_max: f64,
    pub so4_max: f64,
    pub cl_max: f64,
}
pub const LIMITES_IONES: LimitesIones = LimitesIones {
    mg_max: 35.0,
    na_max: 100.0,
    so4_max: 350.0,
    cl_max: 250.0,
};

/// Bicarbonato (ppm) a alcalinidad (ppm como CaCO₃). Válido por debajo de pH 8.3.
pub fn alcalinidad_de_hco3(hco3: f64) -> f64 {
    (max_js(0.0, hco3) * 50.0) / m::HCO3
}

/// Versión del significado de SalesAguaGramos. 2: acidoMl es solo del empaste y el bicarbonato va todo al empaste.
pub const ESQUEMA_AGUA_ACTUAL: f64 = 2.0;

/// Dosis del esquema anterior (ácido y bicarbonato del total, repartidos): se conserva lo que
/// recibía el empaste, así el pH estimado no cambia.
pub fn migrar_sales_agua(
    sales: &SalesAguaGramos,
    esquema: Option<f64>,
    fraccion_empaste: f64,
) -> SalesAguaGramos {
    if esquema == Some(ESQUEMA_AGUA_ACTUAL) {
        return *sales;
    }
    let f = max_js(
        0.0,
        min_js(
            1.0,
            if fraccion_empaste.is_finite() {
                fraccion_empaste
            } else {
                1.0
            },
        ),
    );
    SalesAguaGramos {
        acido_ml: sales.acido_ml * f,
        bicarbonato_na_hco3: sales.bicarbonato_na_hco3 * f,
        ..*sales
    }
}

// ───────────────────────── Cálculo ─────────────────────────

/// Entrada de `calcular_quimica_agua`. En `autocalcular_sales_para_objetivo` se ignora `sales`
/// (el TS recibe `Omit<EntradaQuimicaAgua, "sales">`). Los litros `null` se leen como NaN.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct EntradaQuimicaAgua {
    pub origen: PerfilIonicoAgua,
    #[serde(default)]
    pub sales: SalesAguaGramos,
    pub acido_id: String,
    #[serde(deserialize_with = "num_o_nan")]
    pub agua_total_litros: f64,
    #[serde(deserialize_with = "num_o_nan")]
    pub agua_empaste_litros: f64,
    pub fermentables: Vec<ItemFermentableReceta>,
    /// Presentación del cloruro de calcio. Por defecto, dihidrato.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub presentacion_ca_cl2: Option<PresentacionCaCl2>,
    /// pH buscado: si se da, avisa cuando las dosis no lo alcanzan.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ph_objetivo: Option<f64>,
    /// pH al que se lleva el agua de lavado. Por defecto 5.6.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ph_lavado_objetivo: Option<f64>,
}

#[derive(Debug, Clone, Copy, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DosisPorAgua {
    pub litros: f64,
    #[serde(rename = "yesoCaSO4")]
    pub yeso_ca_so4: f64,
    #[serde(rename = "cloruroCaCl2")]
    pub cloruro_ca_cl2: f64,
    #[serde(rename = "epsomMgSO4")]
    pub epsom_mg_so4: f64,
    #[serde(rename = "bicarbonatoNaHCO3")]
    pub bicarbonato_na_hco3: f64,
    /// ml (o g si es cítrico) del ácido elegido.
    pub acido: f64,
}

/// muy-bajo: por debajo de 4.8 (dosis peligrosa). bajo/alto: fuera de 5.2–5.6.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum AlertaPh {
    MuyBajo,
    Bajo,
    Alto,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ResultadoQuimicaAgua {
    /// Agua del lote (empaste + lavado juntas) tras las sales. Sin redondear.
    pub perfil_resultante: PerfilIonicoAgua,
    pub ratio_so4_cl: f64,
    pub descripcion_ratio: String,
    /// Alcalinidad residual del agua de empaste (ppm como CaCO₃).
    pub alcalinidad_residual: f64,
    /// Alcalinidad del agua de empaste con el bicarbonato, antes del ácido.
    pub alcalinidad_empaste_ppm: f64,
    /// Alcalinidad del agua de lavado antes del ácido.
    pub alcalinidad_lavado_ppm: f64,
    pub ph_maceracion_estimado: f64,
    /// pH que daría el grano con agua destilada y sin ácido.
    pub ph_grano_destilada: f64,
    pub alerta_ph: Option<AlertaPh>,
    /// Fracción del agua total que va al empaste.
    pub fraccion_empaste: f64,
    pub empaste: DosisPorAgua,
    pub lavado: DosisPorAgua,
    pub ph_lavado_objetivo: f64,
    /// mEq que entrega el ácido del empaste al pH final.
    pub acido_empaste_meq: f64,
    /// mEq de ácido que necesita el agua de lavado.
    pub acido_lavado_meq: f64,
    /// Ácido láctico total en el agua del lote (ácido + malta acidulada), mg/L.
    pub lactico_mg_l: Option<f64>,
    /// No hay grano: el pH no se puede estimar.
    pub sin_grano: bool,
    pub avisos: Vec<String>,
}

struct Iones {
    ca: f64,
    mg: f64,
    na: f64,
    so4: f64,
    cl: f64,
}

/// Iones del agua del lote (sales de sabor a la misma concentración en las dos aguas; bicarbonato diluido).
fn iones_del_lote(
    origen: &PerfilIonicoAgua,
    s: &SalesAguaGramos,
    k: &AportesSales,
    litros: f64,
) -> Iones {
    let v10 = litros / 10.0;
    Iones {
        ca: origen.ca + (s.yeso_ca_so4 * k.yeso.ca + s.cloruro_ca_cl2 * k.cacl2.ca) / v10,
        mg: origen.mg + (s.epsom_mg_so4 * k.epsom.mg) / v10,
        na: origen.na + (s.bicarbonato_na_hco3 * k.nahco3.na) / v10,
        so4: origen.so4 + (s.yeso_ca_so4 * k.yeso.so4 + s.epsom_mg_so4 * k.epsom.so4) / v10,
        cl: origen.cl + (s.cloruro_ca_cl2 * k.cacl2.cl) / v10,
    }
}

struct Volumenes {
    total: f64,
    empaste: f64,
    lavado: f64,
}

fn volumenes(agua_total_litros: f64, agua_empaste_litros: f64) -> Volumenes {
    let total = max_js(
        0.0,
        if agua_total_litros.is_finite() {
            agua_total_litros
        } else {
            0.0
        },
    );
    let empaste = max_js(
        0.0,
        min_js(
            total,
            if agua_empaste_litros.is_finite() {
                agua_empaste_litros
            } else {
                0.0
            },
        ),
    );
    Volumenes {
        total,
        empaste,
        lavado: max_js(0.0, total - empaste),
    }
}

struct PhEmpaste {
    ph: f64,
    ion: Iones,
    alcalinidad_empaste_ppm: f64,
    alcalinidad_residual: f64,
    acido: &'static AcidoCervecero,
}

/// Lo justo para el pH del empaste (lo usa la búsqueda de dosis).
fn ph_empaste(
    e: &EntradaQuimicaAgua,
    sales: &SalesAguaGramos,
    acidez: &AcidezGrano,
    vol: &Volumenes,
) -> PhEmpaste {
    let k = aportes_sales(
        e.presentacion_ca_cl2
            .unwrap_or(PresentacionCaCl2::Dihidrato),
    );
    let litros = max_js(1.0, vol.total);
    let ion = iones_del_lote(&e.origen, sales, &k, litros);
    // El bicarbonato va todo al empaste: su concentración se cuenta sobre los litros de empaste
    let hco3_empaste = e.origen.hco3
        + if vol.empaste > 0.0 {
            (max_js(0.0, sales.bicarbonato_na_hco3) * k.nahco3.hco3) / (vol.empaste / 10.0)
        } else {
            0.0
        };
    let alcalinidad_empaste_ppm = alcalinidad_de_hco3(hco3_empaste);
    // Kolbach en ppm como CaCO3: Ca/1.40 y Mg/1.70
    let alcalinidad_residual = alcalinidad_empaste_ppm - (ion.ca / 1.4 + ion.mg / 1.7);
    let acido = obtener_acido(Some(&e.acido_id));
    let ph = estimar_ph_empaste(&ParamsPhEmpaste {
        acidez,
        alcalinidad_residual_ppm: alcalinidad_residual,
        litros_empaste: vol.empaste,
        acido,
        cantidad_acido_empaste: max_js(0.0, sales.acido_ml),
    });
    PhEmpaste {
        ph,
        ion,
        alcalinidad_empaste_ppm,
        alcalinidad_residual,
        acido,
    }
}

#[derive(Debug, Clone, Copy, Serialize, PartialEq)]
pub struct AcidoLavado {
    pub meq: f64,
    pub cantidad: f64,
}

/// Ácido para llevar el agua de lavado a su pH (sistema carbonato cerrado).
/// `ph_objetivo` es `PH_LAVADO_OBJETIVO` (5.6) por defecto en el TS.
pub fn acido_para_lavado(
    origen: &PerfilIonicoAgua,
    litros_lavado: f64,
    acido_id: &str,
    ph_objetivo: f64,
) -> AcidoLavado {
    let alcalinidad = alcalinidad_de_hco3(origen.hco3);
    if !(litros_lavado > 0.0)
        || alcalinidad < ALCALINIDAD_MINIMA_ACIDIFICAR
        || !(origen.ph_base > ph_objetivo)
    {
        return AcidoLavado {
            meq: 0.0,
            cantidad: 0.0,
        };
    }
    let meq = meq_para_acidificar_agua(litros_lavado, alcalinidad, origen.ph_base, ph_objetivo);
    AcidoLavado {
        meq,
        cantidad: cantidad_de_acido(obtener_acido(Some(acido_id)), meq, ph_objetivo),
    }
}

pub fn calcular_quimica_agua(e: &EntradaQuimicaAgua) -> ResultadoQuimicaAgua {
    let vol = volumenes(e.agua_total_litros, e.agua_empaste_litros);
    let litros = max_js(1.0, vol.total);
    let fraccion_empaste = if vol.total > 0.0 {
        vol.empaste / vol.total
    } else {
        1.0
    };
    let acidez = acidez_del_grano(&e.fermentables);
    let sin_grano = !(acidez.kg_grano > 0.0) || !(vol.empaste > 0.0);
    let p = ph_empaste(e, &e.sales, &acidez, &vol);
    let (ion, acido) = (&p.ion, p.acido);
    let ph = if sin_grano { acidez.ph_di } else { p.ph };
    let ph_lavado_objetivo = e.ph_lavado_objetivo.unwrap_or(PH_LAVADO_OBJETIVO);

    let lavado_acido = acido_para_lavado(&e.origen, vol.lavado, acido.id, ph_lavado_objetivo);
    let acido_empaste = max_js(0.0, e.sales.acido_ml);
    let acido_empaste_meq = meq_de_acido(acido, acido_empaste, ph);

    // Sales de sabor: proporcionales a los litros de cada agua
    let s = &e.sales;
    let empaste = DosisPorAgua {
        litros: vol.empaste,
        yeso_ca_so4: s.yeso_ca_so4 * fraccion_empaste,
        cloruro_ca_cl2: s.cloruro_ca_cl2 * fraccion_empaste,
        epsom_mg_so4: s.epsom_mg_so4 * fraccion_empaste,
        bicarbonato_na_hco3: max_js(0.0, s.bicarbonato_na_hco3),
        acido: acido_empaste,
    };
    let f_lavado = 1.0 - fraccion_empaste;
    let lavado = DosisPorAgua {
        litros: vol.lavado,
        yeso_ca_so4: s.yeso_ca_so4 * f_lavado,
        cloruro_ca_cl2: s.cloruro_ca_cl2 * f_lavado,
        epsom_mg_so4: s.epsom_mg_so4 * f_lavado,
        bicarbonato_na_hco3: 0.0,
        acido: lavado_acido.cantidad,
    };

    // Bicarbonato del lote (diluido en toda el agua) antes del ácido, para el perfil
    let k = aportes_sales(
        e.presentacion_ca_cl2
            .unwrap_or(PresentacionCaCl2::Dihidrato),
    );
    let hco3_lote =
        e.origen.hco3 + (max_js(0.0, s.bicarbonato_na_hco3) * k.nahco3.hco3) / (litros / 10.0);

    let mut alerta_ph = None;
    if !sin_grano {
        if ph < PH_EMPASTE_PELIGRO {
            alerta_ph = Some(AlertaPh::MuyBajo);
        } else if ph < PH_EMPASTE_SANO_MIN {
            alerta_ph = Some(AlertaPh::Bajo);
        } else if ph > PH_EMPASTE_SANO_MAX {
            alerta_ph = Some(AlertaPh::Alto);
        }
    }

    let ratio_so4_cl = if ion.cl > 0.0 {
        ion.so4 / ion.cl
    } else {
        ion.so4
    };
    let descripcion_ratio = if ratio_so4_cl >= 2.2 {
        "Seco y afilado (Resalta amargor y corte de lúpulo)"
    } else if ratio_so4_cl >= 1.4 {
        "Firme hacia el lúpulo"
    } else if ratio_so4_cl <= 0.65 {
        "Sedoso y redondo (Perfil Hazy / Jugoso)"
    } else if ratio_so4_cl < 0.95 {
        "Orientado a plenitud de malta"
    } else {
        "Balanceado (Malta y Lúpulo en equilibrio)"
    };

    // Láctico total: ácido de las dos aguas + malta acidulada (~3 % de láctico)
    let mg_lactico_acido = if acido.id.starts_with("lactico") {
        (acido_empaste + lavado_acido.cantidad) * acido.mmol_por_unidad * MASA_MOLAR_LACTICO
    } else {
        0.0
    };
    let mg_lactico_malta = acidez.kg_malta_acidulada * FRACCION_LACTICO_MALTA_ACIDULADA * 1e6;
    let lactico_mg_l = if mg_lactico_acido + mg_lactico_malta > 0.0 {
        Some((mg_lactico_acido + mg_lactico_malta) / litros)
    } else {
        None
    };

    let mut avisos = Vec::new();
    let r0 = |n: f64| num_js(redondear_js(n));
    if let Some(obj) = e.ph_objetivo {
        if !sin_grano && (ph - obj).abs() > 0.05 {
            avisos.push(format!(
                "Con estas dosis el empaste queda en {} y no en {}.",
                to_fixed_js(ph, 2),
                to_fixed_js(obj, 2)
            ));
        }
    }
    let lim = LIMITES_IONES;
    if ion.ca < CALCIO_MINIMO_PPM {
        avisos.push(format!(
            "Calcio bajo ({} ppm): con menos de {} la levadura flocula peor. Sube el yeso o el cloruro de calcio.",
            r0(ion.ca),
            num_js(CALCIO_MINIMO_PPM)
        ));
    }
    if ion.mg > lim.mg_max {
        avisos.push(format!(
            "Magnesio alto ({} ppm): por encima de ~{} da amargor áspero. Baja la sal de Epsom.",
            r0(ion.mg),
            num_js(lim.mg_max)
        ));
    }
    if ion.na > lim.na_max {
        avisos.push(format!(
            "Sodio alto ({} ppm): por encima de ~{} sabe salado. Baja el bicarbonato.",
            r0(ion.na),
            num_js(lim.na_max)
        ));
    }
    if ion.so4 > lim.so4_max {
        avisos.push(format!(
            "Sulfato alto ({} ppm): por encima de ~{} el amargor se vuelve áspero.",
            r0(ion.so4),
            num_js(lim.so4_max)
        ));
    }
    if ion.cl > lim.cl_max {
        avisos.push(format!(
            "Cloruro alto ({} ppm): por encima de ~{} sabe mineral o salado.",
            r0(ion.cl),
            num_js(lim.cl_max)
        ));
    }
    if let Some(l) = lactico_mg_l {
        if l > UMBRAL_LACTICO_MG_L {
            avisos.push(format!(
                "El ácido láctico suma ~{} mg/L en el lote: por encima de ~{} puede notarse. Considera fosfórico.",
                r0(l),
                num_js(UMBRAL_LACTICO_MG_L)
            ));
        }
    }

    ResultadoQuimicaAgua {
        perfil_resultante: PerfilIonicoAgua {
            id: "resultante".into(),
            nombre: "Agua Tratada de Lote".into(),
            descripcion: descripcion_ratio.into(),
            ca: ion.ca,
            mg: ion.mg,
            na: ion.na,
            so4: ion.so4,
            cl: ion.cl,
            hco3: hco3_lote,
            ph_base: ph,
        },
        ratio_so4_cl,
        descripcion_ratio: descripcion_ratio.into(),
        alcalinidad_residual: p.alcalinidad_residual,
        alcalinidad_empaste_ppm: p.alcalinidad_empaste_ppm,
        alcalinidad_lavado_ppm: alcalinidad_de_hco3(e.origen.hco3),
        ph_maceracion_estimado: ph,
        ph_grano_destilada: acidez.ph_di,
        alerta_ph,
        fraccion_empaste,
        empaste,
        lavado,
        ph_lavado_objetivo,
        acido_empaste_meq,
        acido_lavado_meq: lavado_acido.meq,
        lactico_mg_l,
        sin_grano,
        avisos,
    }
}

// ───────────────────────── Dosis sugeridas ─────────────────────────

/// Dosis x ≥ 0 con g(x) = meta, g monótona: duplica una estimación hasta cruzar la meta y
/// luego bisección. `sube` = true si g crece con x.
fn buscar_dosis(g: impl Fn(f64) -> f64, meta: f64, estimacion: f64, sube: bool) -> f64 {
    let cruzo = |x: f64| if sube { g(x) >= meta } else { g(x) <= meta };
    let mut alto = max_js(0.01, estimacion);
    let mut i = 0;
    while i < 60 && !cruzo(alto) {
        alto *= 2.0;
        i += 1;
    }
    let mut bajo = 0.0;
    for _ in 0..60 {
        let medio = (bajo + alto) / 2.0;
        if cruzo(medio) {
            alto = medio;
        } else {
            bajo = medio;
        }
    }
    alto
}

/// Redondeo al pesar: 0.1 g en sales; 0.01 ml por debajo de 10 ml y 0.1 por encima.
fn a_pesada(g: f64) -> f64 {
    redondear_js(g * 10.0) / 10.0
}
fn a_medida(ml: f64) -> f64 {
    if ml < 10.0 {
        redondear_js(ml * 100.0) / 100.0
    } else {
        redondear_js(ml * 10.0) / 10.0
    }
}

/// Dosis para acercarse al perfil objetivo (cloruro de calcio por el cloruro, Epsom por el
/// magnesio con tope 0.8 g/L, yeso por el sulfato, calcio mínimo 50 ppm; bicarbonato si el pH
/// queda bajo, ácido del empaste si queda alto). `entrada.sales` se ignora.
pub fn autocalcular_sales_para_objetivo(
    objetivo: &PerfilIonicoAgua,
    entrada: &EntradaQuimicaAgua,
) -> SalesAguaGramos {
    let origen = &entrada.origen;
    let k = aportes_sales(
        entrada
            .presentacion_ca_cl2
            .unwrap_or(PresentacionCaCl2::Dihidrato),
    );
    let vol = volumenes(entrada.agua_total_litros, entrada.agua_empaste_litros);
    let v10 = max_js(1.0, vol.total) / 10.0;

    let mut cloruro_ca_cl2 = (max_js(0.0, objetivo.cl - origen.cl) * v10) / k.cacl2.cl;
    let epsom_mg_so4 = min_js(
        EPSOM_MAX_G_L * v10 * 10.0,
        (max_js(0.0, objetivo.mg - origen.mg) * v10) / k.epsom.mg,
    );
    let so4_epsom = (epsom_mg_so4 * k.epsom.so4) / v10;
    let mut yeso_ca_so4 = (max_js(0.0, objetivo.so4 - origen.so4 - so4_epsom) * v10) / k.yeso.so4;

    let ca_yeso = (yeso_ca_so4 * k.yeso.ca) / v10;
    let ca_cloruro = (cloruro_ca_cl2 * k.cacl2.ca) / v10;
    let falta_ca = CALCIO_MINIMO_PPM - (origen.ca + ca_yeso + ca_cloruro);
    if falta_ca > 0.0 {
        let suma_ca = ca_yeso + ca_cloruro;
        let p_yeso = if suma_ca > 0.0 {
            ca_yeso / suma_ca
        } else {
            0.5
        };
        yeso_ca_so4 += (falta_ca * p_yeso * v10) / k.yeso.ca;
        cloruro_ca_cl2 += (falta_ca * (1.0 - p_yeso) * v10) / k.cacl2.ca;
    }

    let mut base = SalesAguaGramos {
        yeso_ca_so4: a_pesada(yeso_ca_so4),
        cloruro_ca_cl2: a_pesada(cloruro_ca_cl2),
        epsom_mg_so4: a_pesada(epsom_mg_so4),
        bicarbonato_na_hco3: 0.0,
        acido_ml: 0.0,
    };
    // Las dosis dejan el calcio en 50 ppm o más, pero la pesada de 0.1 g puede bajarlo a 49,x en lotes
    // chicos (8–12 L) y sacar el aviso «Calcio bajo»: se sube 0.1 g la sal que más calcio aporta
    let ca_pesado =
        |s: &SalesAguaGramos| origen.ca + (s.yeso_ca_so4 * k.yeso.ca + s.cloruro_ca_cl2 * k.cacl2.ca) / v10;
    let mut i = 0;
    while i < 20 && ca_pesado(&base) < CALCIO_MINIMO_PPM {
        if yeso_ca_so4 * k.yeso.ca >= cloruro_ca_cl2 * k.cacl2.ca {
            base.yeso_ca_so4 = a_pesada(base.yeso_ca_so4 + 0.1);
        } else {
            base.cloruro_ca_cl2 = a_pesada(base.cloruro_ca_cl2 + 0.1);
        }
        i += 1;
    }

    let acidez = acidez_del_grano(&entrada.fermentables);
    if !(acidez.kg_grano > 0.0) || !(vol.empaste > 0.0) {
        return base;
    }
    let ph_con = |s: &SalesAguaGramos| ph_empaste(entrada, s, &acidez, &vol).ph;
    let meta = objetivo.ph_base;
    let tampon = max_js(1.0, acidez.tampon_total_meq_ph);

    // Si el grano oscuro deja el pH bajo, se sube con bicarbonato (todo al empaste) antes que con ácido
    let mut bicarbonato_na_hco3 = 0.0;
    let ph0 = ph_con(&base);
    if ph0 < meta - 0.03 {
        let estimacion = (2.0 * tampon * (meta - ph0)) / MEQ_POR_G_BICARBONATO;
        bicarbonato_na_hco3 = a_pesada(buscar_dosis(
            |x| {
                ph_con(&SalesAguaGramos {
                    bicarbonato_na_hco3: x,
                    ..base
                })
            },
            meta,
            estimacion,
            true,
        ));
    }

    // El pH baja de forma monótona con el ácido: dosis exacta hasta el pH objetivo
    let con_bicarbonato = SalesAguaGramos {
        bicarbonato_na_hco3,
        ..base
    };
    let mut acido_ml = 0.0;
    let ph1 = ph_con(&con_bicarbonato);
    if ph1 > meta + 0.03 {
        let acido = obtener_acido(Some(&entrada.acido_id));
        let estimacion = cantidad_de_acido(acido, 2.0 * tampon * (ph1 - meta), meta);
        acido_ml = a_medida(buscar_dosis(
            |x| {
                ph_con(&SalesAguaGramos {
                    acido_ml: x,
                    ..con_bicarbonato
                })
            },
            meta,
            estimacion,
            false,
        ));
    }

    SalesAguaGramos {
        acido_ml,
        ..con_bicarbonato
    }
}
