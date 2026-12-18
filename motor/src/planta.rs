//! PLANTA: carbonatación, envasado, refractómetro, densímetro, costeo e impuestos.
//!
//! Port fiel de `lib/brewing/planta.ts`. Se calcula en coma flotante y se redondea solo donde el
//! TS redondea (pesos COP enteros con `Math.round`, densímetro con `toFixed(3)`).

use crate::datos;
use crate::tipos::{
    AzucarPriming, FisicaAltitud, FormatoLevadura, IdTuboChopera, ModoCostoOperativo,
    RecetaCervecera,
};
use crate::util::{fijo, redondear_js};
use serde::{Deserialize, Serialize};

/// Lectura tolerante de la entrada, como el TS: un número guardado como texto (o un enum
/// desconocido de una versión futura) se trata como ausente en vez de rechazar todo el cálculo.
mod tolerante {
    use serde::de::DeserializeOwned;
    use serde::{Deserialize, Deserializer};
    use serde_json::Value;

    /// Número o `None` (texto, null u objeto).
    pub fn num_opc<'de, D: Deserializer<'de>>(d: D) -> Result<Option<f64>, D::Error> {
        Ok(Value::deserialize(d)?.as_f64())
    }
    /// Número o NaN (que después cae al defecto).
    pub fn num<'de, D: Deserializer<'de>>(d: D) -> Result<f64, D::Error> {
        Ok(Value::deserialize(d)?.as_f64().unwrap_or(f64::NAN))
    }
    /// Valor conocido del enum o `None`.
    pub fn enumeracion<'de, D: Deserializer<'de>, T: DeserializeOwned>(
        d: D,
    ) -> Result<Option<T>, D::Error> {
        Ok(serde_json::from_value(Value::deserialize(d)?).ok())
    }
    pub fn nan() -> f64 {
        f64::NAN
    }
}

/// `finito` del TS: número finito o el defecto.
fn finito(n: Option<f64>, defecto: f64) -> f64 {
    match n {
        Some(x) if x.is_finite() => x,
        _ => defecto,
    }
}

// `Math.max` / `Math.min` de JS: propagan NaN (f64::max lo ignora).
pub(crate) fn jmax(a: f64, b: f64) -> f64 {
    if a.is_nan() || b.is_nan() {
        f64::NAN
    } else {
        a.max(b)
    }
}
pub(crate) fn jmin(a: f64, b: f64) -> f64 {
    if a.is_nan() || b.is_nan() {
        f64::NAN
    } else {
        a.min(b)
    }
}
/// `Math.max(lo, Math.min(hi, x))`
fn acotar_js(x: f64, lo: f64, hi: f64) -> f64 {
    jmax(lo, jmin(hi, x))
}

/// Presión atmosférica estándar a nivel del mar (psi).
pub const PSI_ATM_NIVEL_MAR: f64 = 14.696;
/// kPa por psi.
pub const KPA_POR_PSI: f64 = 6.894757;
/// g de CO₂ por litro y volumen: 1 vol = 1 L de CO₂ a 0 °C y 1 atm = 1.977 g.
pub const G_CO2_POR_L_VOL: f64 = 1.977;
/// g/mol
pub const MASA_MOLAR_CO2: f64 = 44.01;
/// J/(mol·K)
pub const R_GAS: f64 = 8.314;

/// Solubilidad del CO₂ (ajuste de A. J. deLange a las tablas ASBC, BYO «Forced carbing»).
/// V = P_abs · k(T) − 0.003342, con P_abs en psia y T en °F.
fn coeficiente_de_lange(temp_c: f64) -> f64 {
    let t_f = temp_c * 1.8 + 32.0;
    0.01821 + 0.090115 * (-(t_f - 32.0) / 43.11).exp()
}

/// Volúmenes de CO₂ disueltos en equilibrio con una presión absoluta (psia) a una temperatura.
pub fn volumenes_co2_en_equilibrio(psi_abs: f64, temp_c: f64) -> f64 {
    psi_abs * coeficiente_de_lange(temp_c) - 0.003342
}

/// Presión absoluta (psia) que mantiene ese volumen de CO₂ disuelto a esa temperatura.
pub fn psi_abs_para_volumenes(volumenes: f64, temp_c: f64) -> f64 {
    (volumenes + 0.003342) / coeficiente_de_lange(temp_c)
}

// ── 5. CARBONATACIÓN EN BARRIL Y BOTELLA EN ALTURA ──

/// `FACTOR_AZUCAR_PRIMING`: g de azúcar por g de sacarosa para el mismo CO₂.
pub fn factor_azucar_priming(azucar: AzucarPriming) -> f64 {
    match azucar {
        AzucarPriming::Sacarosa => 1.0,
        // Dextrosa monohidratada: teórico ×1.158; ×1.09 sobre una sacarosa con +4 % de margen
        AzucarPriming::Dextrosa => 1.09,
        // Panela: ~80 % sacarosa + 8 % azúcar invertido
        AzucarPriming::Panela => 1.12,
        // Miel: 0.381 g CO₂/g frente a 0.515 de la sacarosa (estimado)
        AzucarPriming::Miel => 1.35,
    }
}

/// `NOMBRE_AZUCAR_PRIMING`
pub fn nombre_azucar_priming(azucar: AzucarPriming) -> &'static str {
    match azucar {
        AzucarPriming::Sacarosa => "Azúcar blanca",
        AzucarPriming::Dextrosa => "Dextrosa",
        AzucarPriming::Panela => "Panela",
        AzucarPriming::Miel => "Miel",
    }
}

/// Todos los azúcares de priming, en el orden del TS.
pub const AZUCARES_PRIMING: [AzucarPriming; 4] = [
    AzucarPriming::Sacarosa,
    AzucarPriming::Dextrosa,
    AzucarPriming::Panela,
    AzucarPriming::Miel,
];

/// Sacarosa por litro y volumen: la estequiometría da 3.84 g; 4.0 es el margen habitual (+4 %).
pub const GRAMOS_SACAROSA_POR_L_VOL: f64 = 4.0;

/// Línea de chopera: resistencia de la tabla de la Homebrewers Association (DBQM).
#[derive(Debug, Clone, Copy, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TuboChopera {
    pub id: IdTuboChopera,
    pub nombre: &'static str,
    pub psi_por_pie: f64,
    /// Tope de la sugerencia práctica (hasta 2× el balance).
    pub minimo_practico_m: f64,
}

pub const TUBOS_CHOPERA: [TuboChopera; 4] = [
    TuboChopera {
        id: IdTuboChopera::Vinilo3_16,
        nombre: "Vinilo 3/16\" (4.8 mm)",
        psi_por_pie: 3.0,
        minimo_practico_m: 3.0,
    },
    TuboChopera {
        id: IdTuboChopera::Vinilo1_4,
        nombre: "Vinilo 1/4\" (6.4 mm)",
        psi_por_pie: 0.85,
        minimo_practico_m: 0.0,
    },
    TuboChopera {
        id: IdTuboChopera::Vinilo5_16,
        nombre: "Vinilo 5/16\" (7.9 mm)",
        psi_por_pie: 0.4,
        minimo_practico_m: 0.0,
    },
    TuboChopera {
        id: IdTuboChopera::Vinilo3_8,
        nombre: "Vinilo 3/8\" (9.5 mm)",
        psi_por_pie: 0.2,
        minimo_practico_m: 0.0,
    },
];

const PIES_POR_METRO: f64 = 3.28084;
/// La columna de cerveza resta 0.5 psi por pie de altura del grifo sobre el barril (HBA).
const PSI_POR_METRO_ALTURA: f64 = 0.5 * PIES_POR_METRO;
/// Presión que se deja en el grifo para que sirva (HBA).
const PSI_SALIDA_GRIFO: f64 = 1.0;

/// Límites de aviso.
const TEMP_AVISO_CARBONATAR_C: f64 = 12.0;
const PSI_AVISO_BARRIL: f64 = 30.0;

/// `PSI_LIMITE_BOTELLA_ESTANDAR`: 3 vol a 25 °C a nivel del mar (≈45.4 psi diferenciales).
pub fn psi_limite_botella_estandar() -> f64 {
    psi_abs_para_volumenes(3.0, 25.0) - PSI_ATM_NIVEL_MAR
}
/// `PSI_LIMITE_BOTELLA_GRUESA`: ≈ 4 vol a 25 °C a nivel del mar.
pub fn psi_limite_botella_gruesa() -> f64 {
    psi_abs_para_volumenes(4.0, 25.0) - PSI_ATM_NIVEL_MAR
}

/// Purgas, fugas y CO₂ que se pierde al conectar (estimado, %).
pub const MERMA_CO2_PCT: f64 = 20.0;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum NivelPresionBotella {
    Normal,
    Alta,
    Extrema,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct OpcionesCarbonatacion {
    /// Temperatura más alta que verán las botellas llenas (°C).
    #[serde(default, deserialize_with = "tolerante::num_opc")]
    pub temp_botella_c: Option<f64>,
    /// Tubo desconocido → el primero de la tabla, como en el TS.
    #[serde(default, deserialize_with = "tolerante::enumeracion")]
    pub tubo: Option<IdTuboChopera>,
    /// Altura del grifo sobre el barril (m; negativa si está más abajo).
    #[serde(default, deserialize_with = "tolerante::num_opc")]
    pub altura_grifo_m: Option<f64>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ResultadoCarbonatacion {
    pub volumenes_objetivo: f64,
    pub psi_nivel_mar: f64,
    pub psi_manometro_local: f64,
    pub psi_abs_barril: f64,
    pub objetivo_bajo_para_temperatura: bool,
    pub volumenes_con_regulador_en_cero: f64,
    pub aviso_temperatura_alta: bool,
    pub aviso_presion_alta: bool,
    pub linea_casi_sin_freno: bool,
    pub co2_residual_vol: f64,
    pub litros_embotellados: f64,
    pub azucar_cana_gramos: f64,
    pub dextrosa_gramos: f64,
    pub panela_gramos: f64,
    pub miel_gramos: f64,
    #[serde(rename = "gramosPorBotella330")]
    pub gramos_por_botella330: f64,
    pub temp_botella_c: f64,
    pub psi_botella: f64,
    pub nivel_presion_botella: NivelPresionBotella,
    pub tubo: TuboChopera,
    pub altura_grifo_m: f64,
    pub largo_linea_minimo_teorico_metros: f64,
    pub largo_linea_chopera_metros: f64,
    pub gramos_co2_por_litro_barril: f64,
}

pub fn calcular_carbonatacion_altura(
    volumenes_co2_objetivo: f64,
    temp_camara_fria_c: f64,
    temp_fermentacion_max_c: f64,
    // Litros que se embotellan (volumen al fermentador menos la merma)
    litros_embotellados: f64,
    fisica: &FisicaAltitud,
    opciones: &OpcionesCarbonatacion,
) -> ResultadoCarbonatacion {
    let v = acotar_js(volumenes_co2_objetivo, 1.2, 4.0);
    let t_frio = acotar_js(temp_camara_fria_c, -2.0, 30.0);
    let psi_atm_local = fisica.presion_psi_abs;

    // El manómetro mide relativo al aire local; el mínimo de 0 va después de restar
    let psi_abs_barril = psi_abs_para_volumenes(v, t_frio);
    let psi_nivel_mar = jmax(0.0, psi_abs_barril - PSI_ATM_NIVEL_MAR);
    let psi_manometro_local = jmax(0.0, psi_abs_barril - psi_atm_local);
    let objetivo_bajo_para_temperatura = psi_abs_barril < psi_atm_local;
    let volumenes_con_regulador_en_cero = volumenes_co2_en_equilibrio(psi_atm_local, t_frio);

    // CO₂ residual tras fermentar abierto al aire local
    let co2_residual_vol = jmax(
        0.0,
        volumenes_co2_en_equilibrio(psi_atm_local, temp_fermentacion_max_c),
    );
    let delta_vol = jmax(0.0, v - co2_residual_vol);

    let litros = jmax(0.0, litros_embotellados);
    let azucar_cana_gramos = delta_vol * GRAMOS_SACAROSA_POR_L_VOL * litros;
    let gramos_por_botella330 = delta_vol * GRAMOS_SACAROSA_POR_L_VOL * 0.33;

    // Presión en la botella carbonatada a la temperatura más alta de guarda
    let temp_botella_c = acotar_js(finito(opciones.temp_botella_c, 25.0), -2.0, 40.0);
    let psi_botella = jmax(
        0.0,
        psi_abs_para_volumenes(v, temp_botella_c) - psi_atm_local,
    );
    // +0.1 psi de tolerancia: la presión local llega redondeada
    let nivel_presion_botella = if psi_botella > psi_limite_botella_gruesa() + 0.1 {
        NivelPresionBotella::Extrema
    } else if psi_botella > psi_limite_botella_estandar() + 0.1 {
        NivelPresionBotella::Alta
    } else {
        NivelPresionBotella::Normal
    };

    // Línea balanceada (HBA): L = (P_regulador − 1 psi − altura·0.5 psi/pie) / resistencia
    let tubo = opciones
        .tubo
        .and_then(|id| TUBOS_CHOPERA.iter().find(|t| t.id == id))
        .copied()
        .unwrap_or(TUBOS_CHOPERA[0]);
    let altura_grifo_m = acotar_js(finito(opciones.altura_grifo_m, 0.0), -3.0, 5.0);
    let psi_por_metro = tubo.psi_por_pie * PIES_POR_METRO;
    let largo_linea_minimo_teorico_metros = jmax(
        0.0,
        (psi_manometro_local - PSI_SALIDA_GRIFO - altura_grifo_m * PSI_POR_METRO_ALTURA)
            / psi_por_metro,
    );
    // Sugerencia práctica: en 3/16" hasta el doble del balance (máx. 3 m)
    let largo_linea_chopera_metros = jmax(
        jmax(0.3, largo_linea_minimo_teorico_metros),
        jmin(
            tubo.minimo_practico_m,
            2.0 * largo_linea_minimo_teorico_metros,
        ),
    );

    // CO₂ de barril: lo disuelto + el gas que ocupa el barril al vaciarse (gas ideal)
    let densidad_gas_gl = (psi_abs_barril * KPA_POR_PSI * 1000.0 * MASA_MOLAR_CO2)
        / (R_GAS * (t_frio + 273.15))
        / 1000.0;
    let gramos_co2_por_litro_barril = delta_vol * G_CO2_POR_L_VOL + densidad_gas_gl;

    ResultadoCarbonatacion {
        volumenes_objetivo: v,
        psi_nivel_mar,
        psi_manometro_local,
        psi_abs_barril,
        objetivo_bajo_para_temperatura,
        volumenes_con_regulador_en_cero,
        aviso_temperatura_alta: t_frio > TEMP_AVISO_CARBONATAR_C,
        aviso_presion_alta: psi_manometro_local > PSI_AVISO_BARRIL,
        linea_casi_sin_freno: largo_linea_minimo_teorico_metros < 0.5,
        co2_residual_vol,
        litros_embotellados: litros,
        azucar_cana_gramos,
        dextrosa_gramos: azucar_cana_gramos * factor_azucar_priming(AzucarPriming::Dextrosa),
        panela_gramos: azucar_cana_gramos * factor_azucar_priming(AzucarPriming::Panela),
        miel_gramos: azucar_cana_gramos * factor_azucar_priming(AzucarPriming::Miel),
        gramos_por_botella330,
        temp_botella_c,
        psi_botella,
        nivel_presion_botella,
        tubo,
        altura_grifo_m,
        largo_linea_minimo_teorico_metros,
        largo_linea_chopera_metros,
        gramos_co2_por_litro_barril,
    }
}

/// Merma entre fermentador y envase, limitada a 0–40 % (sin número: 0).
fn fraccion_merma(merma_envasado_pct: f64) -> f64 {
    acotar_js(finito(Some(merma_envasado_pct), 0.0), 0.0, 40.0) / 100.0
}

/// Litros que llegan al envase: volumen al fermentador × (1 − merma).
pub fn litros_envasados_de(volumen_final_litros: f64, merma_envasado_pct: f64) -> f64 {
    jmax(0.0, volumen_final_litros) * (1.0 - fraccion_merma(merma_envasado_pct))
}

/// Litros para el priming: los escritos por el cervecero o, si no, los envasados con la merma.
pub fn litros_para_embotellar(
    volumen_final_litros: f64,
    merma_envasado_pct: f64,
    litros_embotellar_manual: Option<f64>,
) -> f64 {
    match litros_embotellar_manual {
        Some(l) if l > 0.0 => l,
        _ => litros_envasados_de(volumen_final_litros, merma_envasado_pct),
    }
}

// ── 6. REFRACTÓMETRO CON ALCOHOL PRESENTE (cúbica de Sean Terrill, 2011) ──

/// Factor de corrección del mosto por defecto (WCF).
pub const FACTOR_CORRECCION_MOSTO_DEFECTO: f64 = 1.04;

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ResultadoRefractometro {
    pub og_corregida: f64,
    pub fg_corregida: f64,
    /// FG con la ecuación lineal de Terrill, como contraste.
    pub fg_lineal_terrill: f64,
    pub plato_final_aparente: f64,
    /// ABV con la fórmula de Hall.
    pub abv_real: f64,
    pub atenuacion_aparente_pct: f64,
    pub lectura_dudosa: bool,
    pub fuera_de_rango: bool,
}

/// `factor_correccion_mosto`: `None` = 1.04 (el defecto del TS).
pub fn corregir_refractometro(
    brix_original: f64,
    brix_actual: f64,
    factor_correccion_mosto: Option<f64>,
) -> ResultadoRefractometro {
    let wcf = acotar_js(
        factor_correccion_mosto.unwrap_or(FACTOR_CORRECCION_MOSTO_DEFECTO),
        0.98,
        1.1,
    );
    let ri = jmax(2.0, brix_original / wcf);
    let rf = jmax(0.5, jmin(ri, brix_actual / wcf));

    let og_corregida = 1.0 + ri / (258.6 - (ri / 258.2) * 227.1);

    let fg_raw = 1.0 - 0.0044993 * ri + 0.011774 * rf + 0.00027581 * ri * ri
        - 0.0012717 * rf * rf
        - 0.00000728 * ri * ri * ri
        + 0.000063293 * rf * rf * rf;
    let fg_lineal_terrill = 1.0 - 0.00085683 * ri + 0.0034941 * rf;

    let fg_corregida = jmax(0.99, jmin(og_corregida, fg_raw));
    let plato_final_aparente = -616.868 + 1111.14 * fg_corregida
        - 630.272 * fg_corregida * fg_corregida
        + 135.997 * fg_corregida * fg_corregida * fg_corregida;
    // Hall: ABW = 76.08·(OG−FG)/(1.775−OG); ABV = ABW·FG/0.794
    let abw = (76.08 * (og_corregida - fg_corregida)) / (1.775 - og_corregida);
    let abv_real = jmax(0.0, (abw * fg_corregida) / 0.794);
    let atenuacion_aparente_pct = if og_corregida > 1.001 {
        ((og_corregida - fg_corregida) / (og_corregida - 1.0)) * 100.0
    } else {
        0.0
    };

    ResultadoRefractometro {
        og_corregida,
        fg_corregida,
        fg_lineal_terrill,
        plato_final_aparente,
        abv_real,
        atenuacion_aparente_pct,
        lectura_dudosa: atenuacion_aparente_pct > 95.0 || brix_actual > brix_original,
        fuera_de_rango: og_corregida > 1.08 || (fg_corregida - fg_lineal_terrill).abs() > 0.004,
    }
}

// ── 6A. DENSIDAD DESDE UNA LECTURA DE REFRACTÓMETRO SIN ALCOHOL ──

/// °Plato = °Brix ÷ WCF (típico 1.02–1.06) y SG con la ecuación de Plato a densidad del
/// corrector. Sin corrección por temperatura (el ATC ya compensa). `None` = WCF 1.04.
pub fn densidad_desde_brix(brix: f64, factor_correccion_mosto: Option<f64>) -> f64 {
    let wcf = acotar_js(
        finito(factor_correccion_mosto, FACTOR_CORRECCION_MOSTO_DEFECTO),
        0.98,
        1.1,
    );
    let plato = acotar_js(finito(Some(brix), 0.0) / wcf, 0.0, 40.0);
    fijo(1.0 + plato / (258.6 - (plato / 258.2) * 227.1), 3)
}

// ── 6B. DENSÍMETRO POR TEMPERATURA DE LA MUESTRA ──

/// Temperatura de calibración por defecto del densímetro (°C).
pub const TEMP_CALIBRACION_DENSIMETRO_C: f64 = 20.0;

/// Densidad corregida a la temperatura de calibración (`None` = 20 °C), con 3 decimales.
pub fn corregir_densimetro_por_temperatura(
    densidad_leida: f64,
    temp_muestra_c: f64,
    temp_calibracion_c: Option<f64>,
) -> f64 {
    let volumen_relativo_agua = |t_c: f64| {
        let t_f = t_c * 1.8 + 32.0;
        1.00130346 - 0.000134722124 * t_f + 0.00000204052596 * t_f * t_f
            - 0.00000000232820948 * t_f * t_f * t_f
    };
    let cal = temp_calibracion_c.unwrap_or(TEMP_CALIBRACION_DENSIMETRO_C);
    fijo(
        densidad_leida * (volumen_relativo_agua(temp_muestra_c) / volumen_relativo_agua(cal)),
        3,
    )
}

// ── 7. IMPUESTOS COLOMBIANOS SOBRE LA CERVEZA (estimación, no asesoría tributaria) ──

/// Impuesto al consumo 48 % (Ley 223 de 1995, arts. 189 y 190) e IVA 19 % (ET arts. 468 y 475).
#[derive(Debug, Clone, Copy, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ImpuestosCervezaCo {
    pub impuesto_consumo_pct: f64,
    pub iva_pct: f64,
    pub vigentes_a: &'static str,
    pub fuente_consumo: &'static str,
    pub fuente_iva: &'static str,
}

pub const IMPUESTOS_CERVEZA_CO: ImpuestosCervezaCo = ImpuestosCervezaCo {
    impuesto_consumo_pct: 48.0,
    iva_pct: 19.0,
    vigentes_a: "noviembre de 2026",
    fuente_consumo: "Ley 223 de 1995, arts. 189 y 190",
    fuente_iva: "Estatuto Tributario arts. 468 y 475, Ley 1819 de 2016, Oficio DIAN 6454 de 2019",
};

/// Impuesto nacional al consumo de bares y restaurantes (ET arts. 426, 512-1 num. 3 y 512-11).
#[derive(Debug, Clone, Copy, Serialize, PartialEq)]
pub struct ImpuestoConsumoBaresCo {
    pub pct: f64,
    pub fuente: &'static str,
}

pub const IMPUESTO_CONSUMO_BARES_CO: ImpuestoConsumoBaresCo = ImpuestoConsumoBaresCo {
    pct: 8.0,
    fuente: "Estatuto Tributario arts. 426, 512-1 num. 3 y 512-11",
};

/// Dónde se vende: taproom con IVA o bar propio con impuesto al consumo de bares.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum CanalVenta {
    Taproom,
    Bar,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ParametrosImpuestos {
    #[serde(default = "tolerante::nan", deserialize_with = "tolerante::num")]
    pub impuesto_consumo_pct: f64,
    #[serde(default = "tolerante::nan", deserialize_with = "tolerante::num")]
    pub iva_pct: f64,
    /// Impuesto al consumo de bares (%), sobre neto + impuesto al consumo de cerveza.
    #[serde(
        default,
        deserialize_with = "tolerante::num_opc",
        skip_serializing_if = "Option::is_none"
    )]
    pub impuesto_bar_pct: Option<f64>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DesglosePrecio {
    pub precio_publico_cop: f64,
    /// Precio sin impuesto al consumo ni IVA.
    pub ingreso_neto_cop: f64,
    pub impuesto_consumo_cop: f64,
    pub iva_cop: f64,
    /// Impuesto al consumo de bares (0 si se vende con IVA).
    pub impuesto_bar_cop: f64,
    pub costo_cop: f64,
    /// Costo como % del ingreso neto.
    pub pct_costo_sobre_neto: f64,
    pub margen_cop: f64,
}

/// Porcentaje de impuesto acotado a 0–100 (sin número: 0).
fn pct_impuesto(n: Option<f64>) -> f64 {
    acotar_js(finito(n, 0.0), 0.0, 100.0)
}

/// Fracciones de cada impuesto sobre el ingreso neto: (consumo, IVA, bares).
fn tasas_impuestos(imp: &ParametrosImpuestos) -> (f64, f64, f64) {
    let consumo = pct_impuesto(Some(imp.impuesto_consumo_pct)) / 100.0;
    let iva = pct_impuesto(Some(imp.iva_pct)) / 100.0;
    // El de bares grava el valor total del consumo, con el impuesto al consumo de cerveza incluido
    let bar = (pct_impuesto(imp.impuesto_bar_pct) / 100.0) * (1.0 + consumo);
    (consumo, iva, bar)
}

fn factor_impuestos(imp: &ParametrosImpuestos) -> f64 {
    let (consumo, iva, bar) = tasas_impuestos(imp);
    1.0 + consumo + iva + bar
}

/// Separa un precio al público (con impuestos) en ingreso neto e impuestos.
pub fn desglosar_precio_publico(
    precio_publico_cop: f64,
    costo_cop: f64,
    imp: &ParametrosImpuestos,
) -> DesglosePrecio {
    let precio = jmax(0.0, precio_publico_cop);
    let (consumo, iva, bar) = tasas_impuestos(imp);
    let neto = precio / factor_impuestos(imp);
    DesglosePrecio {
        precio_publico_cop: precio,
        ingreso_neto_cop: redondear_js(neto),
        impuesto_consumo_cop: redondear_js(neto * consumo),
        iva_cop: redondear_js(neto * iva),
        impuesto_bar_cop: redondear_js(neto * bar),
        costo_cop: redondear_js(costo_cop),
        pct_costo_sobre_neto: if neto > 0.0 {
            (costo_cop / neto) * 100.0
        } else {
            0.0
        },
        margen_cop: redondear_js(neto - costo_cop),
    }
}

/// Múltiplo de redondeo por defecto del precio sugerido (COP).
pub const MULTIPLO_PRECIO_DEFECTO: f64 = 500.0;

/// Precio al público para que el costo pese `pct_costo_objetivo` % del ingreso neto.
/// `multiplo`: `None` = 500.
pub fn precio_publico_sugerido(
    costo_cop: f64,
    pct_costo_objetivo: f64,
    imp: &ParametrosImpuestos,
    multiplo: Option<f64>,
) -> f64 {
    let multiplo = multiplo.unwrap_or(MULTIPLO_PRECIO_DEFECTO);
    let pct = acotar_js(pct_costo_objetivo, 5.0, 90.0) / 100.0;
    let neto = jmax(0.0, costo_cop) / pct;
    ((neto * factor_impuestos(imp)) / multiplo).ceil() * multiplo
}

// ── 8. COSTEO DEL LOTE EN PESOS COLOMBIANOS (COP) ──

pub const GRAMOS_POR_SOBRE_LEVADURA: f64 = 11.5;
pub const GRAMOS_POR_LADRILLO_LEVADURA: f64 = 500.0;
const LITROS_PINTA: f64 = 0.473;
const LITROS_BOTELLA: f64 = 0.33;
const LITROS_BOTELLA_750: f64 = 0.75;

/// Precios de referencia de la app (no verificados con proveedor).
pub const FECHA_PRECIOS_REFERENCIA: &str = "noviembre de 2026";

/// `PRECIO_REFERENCIA_AZUCAR_KG_COP`
pub fn precio_referencia_azucar_kg_cop(azucar: AzucarPriming) -> f64 {
    match azucar {
        AzucarPriming::Sacarosa => 4500.0,
        AzucarPriming::Dextrosa => 14000.0,
        AzucarPriming::Panela => 7200.0,
        AzucarPriming::Miel => 28000.0,
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ParametrosCosteo {
    /// Litros que quedan para envasar tras el dry hop. Por defecto, el lote.
    #[serde(default, deserialize_with = "tolerante::num_opc")]
    pub litros_para_envasar: Option<f64>,
    #[serde(default = "tolerante::nan", deserialize_with = "tolerante::num")]
    pub costo_gas_energia_cop: f64,
    #[serde(default = "tolerante::nan", deserialize_with = "tolerante::num")]
    pub costo_insumos_varios_cop: f64,
    #[serde(default = "tolerante::nan", deserialize_with = "tolerante::num")]
    pub costo_mano_obra_cop: f64,
    #[serde(
        rename = "costoEmpaqueUnidad330Cop",
        default = "tolerante::nan",
        deserialize_with = "tolerante::num"
    )]
    pub costo_empaque_unidad330_cop: f64,
    #[serde(
        default,
        rename = "costoEmpaqueUnidad750Cop",
        deserialize_with = "tolerante::num_opc"
    )]
    pub costo_empaque_unidad750_cop: Option<f64>,
    /// Merma entre fermentador y envase, en %.
    #[serde(default = "tolerante::nan", deserialize_with = "tolerante::num")]
    pub merma_envasado_pct: f64,
    #[serde(default, deserialize_with = "tolerante::enumeracion")]
    pub modo_costos_operativos: Option<ModoCostoOperativo>,
    #[serde(default, deserialize_with = "tolerante::num_opc")]
    pub costos_fijos_mes_cop: Option<f64>,
    #[serde(default, deserialize_with = "tolerante::num_opc")]
    pub litros_envasados_mes: Option<f64>,
    #[serde(default, deserialize_with = "tolerante::enumeracion")]
    pub formato_levadura: Option<FormatoLevadura>,
    #[serde(
        default,
        rename = "precioLadrillo500gCop",
        deserialize_with = "tolerante::num_opc"
    )]
    pub precio_ladrillo500g_cop: Option<f64>,
    /// Lotes con la misma compra de levadura (1 = sin reinocular).
    #[serde(default, deserialize_with = "tolerante::num_opc")]
    pub usos_levadura: Option<f64>,
    #[serde(default, deserialize_with = "tolerante::num_opc")]
    pub precio_co2_kg_cop: Option<f64>,
    #[serde(default, deserialize_with = "tolerante::num_opc")]
    pub gramos_co2_por_litro_barril: Option<f64>,
    #[serde(default, deserialize_with = "tolerante::num_opc")]
    pub precio_azucar_priming_kg_cop: Option<f64>,
    #[serde(default, deserialize_with = "tolerante::num_opc")]
    pub gramos_azucar_priming_por_litro: Option<f64>,
    #[serde(default, deserialize_with = "tolerante::num_opc")]
    pub impuesto_consumo_pct: Option<f64>,
    #[serde(default, deserialize_with = "tolerante::num_opc")]
    pub iva_pct: Option<f64>,
    /// "bar": venta en bar propio, sin IVA y con impuesto al consumo de bares.
    #[serde(default, deserialize_with = "tolerante::enumeracion")]
    pub canal_venta: Option<CanalVenta>,
    /// Impuesto al consumo de bares (%), solo con canal "bar". Por defecto 8.
    #[serde(default, deserialize_with = "tolerante::num_opc")]
    pub impuesto_bar_pct: Option<f64>,
    /// Litros envasados medidos (balde escrito a mano): reemplazan la estimación.
    #[serde(default, deserialize_with = "tolerante::num_opc")]
    pub litros_envasados_medidos: Option<f64>,
    #[serde(default, deserialize_with = "tolerante::num_opc")]
    pub pct_costo_objetivo: Option<f64>,
    /// Precio al público con impuestos. `None` = sugerido.
    #[serde(default, deserialize_with = "tolerante::num_opc")]
    pub precio_pinta_publico_cop: Option<f64>,
    #[serde(default, deserialize_with = "tolerante::num_opc")]
    pub precio_botella_publico_cop: Option<f64>,
    #[serde(
        default,
        rename = "precioBotella750PublicoCop",
        deserialize_with = "tolerante::num_opc"
    )]
    pub precio_botella750_publico_cop: Option<f64>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ResultadoCosteoLote {
    pub costo_maltas_cop: f64,
    pub costo_lupulos_cop: f64,
    pub costo_levadura_cop: f64,
    pub gramos_levadura: f64,
    pub costo_gas_energia_cop: f64,
    pub costo_insumos_varios_cop: f64,
    pub costo_mano_obra_cop: f64,
    pub costo_operativo_cop: f64,
    pub costos_fijos_prorrateados_cop: f64,
    pub costo_total_lote_cop: f64,
    pub litros_envasados: f64,
    pub costo_por_litro_cop: f64,
    pub costo_por_litro_sin_mano_obra_cop: f64,
    pub costo_co2_por_litro_cop: f64,
    #[serde(rename = "costoBarril20LCop")]
    pub costo_barril20_l_cop: f64,
    #[serde(rename = "costoBarril30LCop")]
    pub costo_barril30_l_cop: f64,
    #[serde(rename = "costoBarril50LCop")]
    pub costo_barril50_l_cop: f64,
    #[serde(rename = "costoBarril60LCop")]
    pub costo_barril60_l_cop: f64,
    pub costo_priming_botella_cop: f64,
    #[serde(rename = "costoPrimingBotella750Cop")]
    pub costo_priming_botella750_cop: f64,
    #[serde(rename = "costoBotella330Cop")]
    pub costo_botella330_cop: f64,
    #[serde(rename = "costoBotella750Cop")]
    pub costo_botella750_cop: f64,
    pub costo_pinta_cop: f64,
    pub precio_sugerido_pinta_publico_cop: f64,
    pub precio_sugerido_botella_publico_cop: f64,
    #[serde(rename = "precioSugeridoBotella750PublicoCop")]
    pub precio_sugerido_botella750_publico_cop: f64,
    pub pinta: DesglosePrecio,
    pub botella: DesglosePrecio,
    #[serde(rename = "botella750")]
    pub botella750: DesglosePrecio,
    /// Costos por lote heredados de un lote casero en un volumen grande.
    pub operativo_no_escala: bool,
}

/// `noNeg`: número finito ≥ 0 o el defecto.
fn no_neg(n: Option<f64>, defecto: f64) -> f64 {
    match n {
        Some(x) if x.is_finite() => x.max(0.0),
        _ => defecto,
    }
}

/// `x || defecto` de JS para números (0 y NaN son falsos).
fn o_defecto(x: f64, defecto: f64) -> f64 {
    if x == 0.0 || x.is_nan() {
        defecto
    } else {
        x
    }
}

pub fn calcular_costeo_lote(
    receta: &RecetaCervecera,
    parametros: &ParametrosCosteo,
) -> ResultadoCosteoLote {
    let costo_maltas_cop = receta
        .fermentables
        .iter()
        .fold(0.0, |s, f| s + jmax(0.0, f.kg) * f.costo_kg_cop);
    let costo_lupulos_cop = receta.lupulos.iter().fold(0.0, |s, l| {
        s + (jmax(0.0, l.gramos) / 1000.0) * l.costo_kg_cop
    });

    // Levadura en gramos (sobres de 11.5 g); el ladrillo cobra por gramo
    let costo_sobre_catalogo = datos::costo_sobre_catalogo_receta(receta);
    let sobres = jmax(1.0, receta.sobres_levadura);
    let gramos_levadura = sobres * GRAMOS_POR_SOBRE_LEVADURA;
    let compra_levadura = if parametros.formato_levadura == Some(FormatoLevadura::Ladrillo) {
        (gramos_levadura * no_neg(parametros.precio_ladrillo500g_cop, 0.0))
            / GRAMOS_POR_LADRILLO_LEVADURA
    } else {
        sobres * costo_sobre_catalogo
    };
    // Reinocular reparte la compra entre los lotes que la usan
    let usos = jmax(
        1.0,
        jmin(
            20.0,
            o_defecto(redondear_js(no_neg(parametros.usos_levadura, 1.0)), 1.0),
        ),
    );
    let costo_levadura_cop = compra_levadura / usos;

    let merma = fraccion_merma(parametros.merma_envasado_pct);
    let litros_lote = jmax(0.0, receta.volumen_final_litros);
    let litros_tras_dry_hop = jmin(
        litros_lote,
        no_neg(parametros.litros_para_envasar, litros_lote),
    );
    let medidos = no_neg(parametros.litros_envasados_medidos, 0.0);
    let litros_envasados = jmax(
        1.0,
        if medidos > 0.0 {
            jmin(litros_tras_dry_hop, medidos)
        } else {
            litros_tras_dry_hop * (1.0 - merma)
        },
    );

    let por_litro = parametros.modo_costos_operativos == Some(ModoCostoOperativo::Litro);
    let escala = if por_litro { litros_lote } else { 1.0 };
    let costo_gas_energia_cop = no_neg(Some(parametros.costo_gas_energia_cop), 0.0) * escala;
    let costo_insumos_varios_cop = no_neg(Some(parametros.costo_insumos_varios_cop), 0.0) * escala;
    let costo_mano_obra_cop = no_neg(Some(parametros.costo_mano_obra_cop), 0.0) * escala;
    let costo_operativo_cop =
        costo_gas_energia_cop + costo_insumos_varios_cop + costo_mano_obra_cop;

    let litros_mes = no_neg(parametros.litros_envasados_mes, 0.0);
    let costos_fijos_prorrateados_cop = if litros_mes > 0.0 {
        (no_neg(parametros.costos_fijos_mes_cop, 0.0) / litros_mes) * litros_envasados
    } else {
        0.0
    };

    let costo_insumos = costo_maltas_cop + costo_lupulos_cop + costo_levadura_cop;
    let costo_total_lote_cop = costo_insumos + costo_operativo_cop + costos_fijos_prorrateados_cop;

    // El costo se reparte sobre lo que realmente se envasa
    let costo_por_litro = costo_total_lote_cop / litros_envasados;
    let costo_por_litro_sin_mano_obra =
        (costo_insumos + costo_gas_energia_cop + costo_insumos_varios_cop) / litros_envasados;

    let costo_co2_por_litro = ((no_neg(parametros.gramos_co2_por_litro_barril, 0.0)
        * (1.0 + MERMA_CO2_PCT / 100.0))
        / 1000.0)
        * no_neg(parametros.precio_co2_kg_cop, 0.0);
    let costo_barril_litro = costo_por_litro + costo_co2_por_litro;

    let costo_priming_botella =
        ((no_neg(parametros.gramos_azucar_priming_por_litro, 0.0) * LITROS_BOTELLA) / 1000.0)
            * no_neg(parametros.precio_azucar_priming_kg_cop, 0.0);
    let costo_botella = costo_por_litro * LITROS_BOTELLA
        + no_neg(Some(parametros.costo_empaque_unidad330_cop), 0.0)
        + costo_priming_botella;
    let costo_priming_botella750 =
        ((no_neg(parametros.gramos_azucar_priming_por_litro, 0.0) * LITROS_BOTELLA_750) / 1000.0)
            * no_neg(parametros.precio_azucar_priming_kg_cop, 0.0);
    let costo_botella750 = costo_por_litro * LITROS_BOTELLA_750
        + no_neg(parametros.costo_empaque_unidad750_cop, 0.0)
        + costo_priming_botella750;
    let costo_pinta = costo_barril_litro * LITROS_PINTA;

    // En bar propio no hay IVA: va el impuesto al consumo de bares (ET art. 426)
    let en_bar = parametros.canal_venta == Some(CanalVenta::Bar);
    let imp = ParametrosImpuestos {
        impuesto_consumo_pct: no_neg(
            parametros.impuesto_consumo_pct,
            IMPUESTOS_CERVEZA_CO.impuesto_consumo_pct,
        ),
        iva_pct: if en_bar {
            0.0
        } else {
            no_neg(parametros.iva_pct, IMPUESTOS_CERVEZA_CO.iva_pct)
        },
        impuesto_bar_pct: Some(if en_bar {
            no_neg(parametros.impuesto_bar_pct, IMPUESTO_CONSUMO_BARES_CO.pct)
        } else {
            0.0
        }),
    };
    let pct_objetivo = o_defecto(no_neg(parametros.pct_costo_objetivo, 24.0), 24.0);
    let precio_sugerido_pinta_publico_cop =
        precio_publico_sugerido(costo_pinta, pct_objetivo, &imp, None);
    let precio_sugerido_botella_publico_cop =
        precio_publico_sugerido(costo_botella, pct_objetivo, &imp, None);
    let precio_sugerido_botella750_publico_cop =
        precio_publico_sugerido(costo_botella750, pct_objetivo, &imp, None);
    let precio_pinta = match parametros.precio_pinta_publico_cop {
        Some(p) if p > 0.0 => p,
        _ => precio_sugerido_pinta_publico_cop,
    };
    let precio_botella = match parametros.precio_botella_publico_cop {
        Some(p) if p > 0.0 => p,
        _ => precio_sugerido_botella_publico_cop,
    };
    let precio_botella750 = match parametros.precio_botella750_publico_cop {
        Some(p) if p > 0.0 => p,
        _ => precio_sugerido_botella750_publico_cop,
    };

    ResultadoCosteoLote {
        costo_maltas_cop: redondear_js(costo_maltas_cop),
        costo_lupulos_cop: redondear_js(costo_lupulos_cop),
        costo_levadura_cop: redondear_js(costo_levadura_cop),
        gramos_levadura,
        costo_gas_energia_cop: redondear_js(costo_gas_energia_cop),
        costo_insumos_varios_cop: redondear_js(costo_insumos_varios_cop),
        costo_mano_obra_cop: redondear_js(costo_mano_obra_cop),
        costo_operativo_cop: redondear_js(costo_operativo_cop),
        costos_fijos_prorrateados_cop: redondear_js(costos_fijos_prorrateados_cop),
        costo_total_lote_cop: redondear_js(costo_total_lote_cop),
        litros_envasados,
        costo_por_litro_cop: redondear_js(costo_por_litro),
        costo_por_litro_sin_mano_obra_cop: redondear_js(costo_por_litro_sin_mano_obra),
        costo_co2_por_litro_cop: redondear_js(costo_co2_por_litro),
        costo_barril20_l_cop: redondear_js(costo_barril_litro * 20.0),
        costo_barril30_l_cop: redondear_js(costo_barril_litro * 30.0),
        costo_barril50_l_cop: redondear_js(costo_barril_litro * 50.0),
        costo_barril60_l_cop: redondear_js(costo_barril_litro * 60.0),
        costo_priming_botella_cop: redondear_js(costo_priming_botella),
        costo_priming_botella750_cop: redondear_js(costo_priming_botella750),
        costo_botella330_cop: redondear_js(costo_botella),
        costo_botella750_cop: redondear_js(costo_botella750),
        costo_pinta_cop: redondear_js(costo_pinta),
        precio_sugerido_pinta_publico_cop,
        precio_sugerido_botella_publico_cop,
        precio_sugerido_botella750_publico_cop,
        pinta: desglosar_precio_publico(precio_pinta, costo_pinta, &imp),
        botella: desglosar_precio_publico(precio_botella, costo_botella, &imp),
        botella750: desglosar_precio_publico(precio_botella750, costo_botella750, &imp),
        // Gas y varios por lote pensados para 20–50 L: a ≥ 250 L casi seguro no escalan
        operativo_no_escala: !por_litro && litros_lote >= 250.0,
    }
}

#[cfg(test)]
mod pruebas {
    use super::*;
    #[test]
    fn limites_botella() {
        assert!((psi_limite_botella_estandar() - 45.4).abs() < 0.1);
        assert!(psi_limite_botella_gruesa() > psi_limite_botella_estandar());
    }
}
