//! Receta: física de altitud, termodinámica y balance hídrico, métricas (OG, FG, ABV, IBU, SRM),
//! compensación por altitud y escalado. Espejo de `lib/brewing/calculos.ts`
//! (sin las re-exportaciones de agua y planta).

use crate::datos;
use crate::tipos::*;
use crate::util::{fijo, redondear_js};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

/// Temperatura del reposo de whirlpool por defecto (°C).
pub const TEMP_WHIRLPOOL_DEFECTO_C: f64 = 85.0;
/// Contracción del mosto al enfriar de ebullición a 20 °C.
const FACTOR_FRIO: f64 = 0.96;
const GALONES_POR_LITRO: f64 = 0.264172;
const LIBRAS_POR_KG: f64 = 2.20462;

/// Relación agua/grano admitida con lavado. Sin lavado la fija el volumen (puede pasar de 6).
pub const RELACION_EMPASTE_MIN_LKG: f64 = 1.8;
pub const RELACION_EMPASTE_MAX_LAVADO_LKG: f64 = 6.0;
/// Por encima de esta relación el empaste queda muy diluido: avisar (pH y enzimas).
pub const RELACION_EMPASTE_AVISO_LKG: f64 = 6.0;
/// Volumen que ocupa el grano dentro del empaste (L por kg).
const DESPLAZAMIENTO_GRANO_LKG: f64 = 0.67;
/// Cerveza que retiene el dry hop en pellets (L/kg). Barth-Haas: hasta 14 L/kg; valor medio.
pub const ABSORCION_DRY_HOP_DEFECTO_LKG: f64 = 10.0;
/// Por encima de esta dosis de dry hop (g/L) la pérdida de volumen se nota en el costo.
pub const DRY_HOP_ALTO_G_L: f64 = 8.0;
/// Ollas geométricamente semejantes: la superficie crece con V^(2/3).
pub const EXPONENTE_ESCALA_SUPERFICIE: f64 = 2.0 / 3.0;

/// Razón de la tasa de isomerización a `temp_c` frente a 100 °C.
/// Energía de activación de Malowicki & Shellhammer (2005): k = A · exp(-11858 / T[K]).
pub fn razon_tasa_isomerizacion(temp_c: f64) -> f64 {
    (-11858.0 * (1.0 / (temp_c + 273.15) - 1.0 / 373.15)).exp()
}

/// Fracción de Tinseth dependiente del tiempo, con la tasa escalada por temperatura.
fn factor_tiempo_tinseth(minutos: f64, razon_tasa: f64) -> f64 {
    factor_tinseth_minutos_equivalentes(minutos * razon_tasa)
}

/// Tinseth con "minutos equivalentes a 100 °C" (primer orden: los tramos se suman).
fn factor_tinseth_minutos_equivalentes(minutos_eq: f64) -> f64 {
    (1.0 - (-0.04 * minutos_eq.max(0.0)).exp()) / 4.15
}

/// `Pick<RecetaCervecera, "zonaId" | "altitudManualM" | "tempAmbienteManualC">`.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct EntradaAltitud {
    pub zona_id: String,
    pub altitud_manual_m: f64,
    pub temp_ambiente_manual_c: f64,
}

impl From<&RecetaCervecera> for EntradaAltitud {
    fn from(r: &RecetaCervecera) -> Self {
        EntradaAltitud {
            zona_id: r.zona_id.clone(),
            altitud_manual_m: r.altitud_manual_m,
            temp_ambiente_manual_c: r.temp_ambiente_manual_c,
        }
    }
}

/// 1. Física de altitud y barometría: ebullición (~0.332 °C menos cada 100 m) y presión ISA.
pub fn calcular_fisica_altitud(receta: &EntradaAltitud) -> FisicaAltitud {
    let zona = datos::zona_por_id(&receta.zona_id);
    let manual = receta.zona_id == "manual";
    let altitud_metros = if manual {
        receta.altitud_manual_m.clamp(0.0, 4500.0)
    } else {
        zona.altitud_metros
    };
    let temp_ambiente_grados = if manual {
        receta.temp_ambiente_manual_c.clamp(2.0, 40.0)
    } else {
        zona.temp_ambiente_grados
    };

    let punto_ebullicion_c = fijo(100.0 - 0.00332 * altitud_metros, 1);
    let presion_kpa = fijo(
        101.325 * (1.0 - 2.25577e-5 * altitud_metros).powf(5.25588),
        1,
    );
    let presion_psi_abs = fijo(presion_kpa * 0.145038, 2);
    let delta_psi_manometro = fijo((14.696 - presion_psi_abs).max(0.0), 1);

    let razon_tasa = razon_tasa_isomerizacion(punto_ebullicion_c);
    // Rendimiento de una carga de 60 min frente al nivel del mar (informativo)
    let factor_isomerizacion_lupulo = fijo(
        factor_tiempo_tinseth(60.0, razon_tasa) / factor_tiempo_tinseth(60.0, 1.0),
        3,
    );

    FisicaAltitud {
        altitud_metros,
        temp_ambiente_grados,
        punto_ebullicion_c,
        presion_kpa,
        presion_psi_abs,
        delta_psi_manometro,
        factor_isomerizacion_lupulo,
        razon_tasa_isomerizacion: fijo(razon_tasa, 4),
    }
}

/// Calor específico del material del macerador (kcal/kg·°C). Acero inoxidable 0.12; plástico ~0.4.
/// La olla a fuego directo y el all-in-one calientan el agua en el mismo recipiente: 0.
pub fn calor_especifico_macerador(equipo: TipoEquipoMacerador) -> f64 {
    match equipo {
        TipoEquipoMacerador::OllaAcero => 0.0,
        TipoEquipoMacerador::Keggle => 0.12,
        TipoEquipoMacerador::NeveraAislada => 0.4,
        TipoEquipoMacerador::AllInOne => 0.0,
    }
}

/// Masa por defecto del macerador (kg): keggle ~10 kg de acero; nevera ~2.25 kg de revestimiento.
pub fn masa_macerador_defecto_kg(equipo: TipoEquipoMacerador) -> f64 {
    match equipo {
        TipoEquipoMacerador::OllaAcero => 0.0,
        TipoEquipoMacerador::Keggle => 10.0,
        TipoEquipoMacerador::NeveraAislada => 2.25,
        TipoEquipoMacerador::AllInOne => 0.0,
    }
}

/// `CAPACIDAD_TERMICA_EQUIPO`: kcal/°C con la masa por defecto, sin precalentar.
pub fn capacidad_termica_equipo(equipo: TipoEquipoMacerador) -> f64 {
    match equipo {
        TipoEquipoMacerador::OllaAcero | TipoEquipoMacerador::AllInOne => 0.0,
        _ => calor_especifico_macerador(equipo) * masa_macerador_defecto_kg(equipo),
    }
}

/// true si el macerador roba calor (entra frío y no se calienta en él mismo).
pub fn macerador_roba_calor(equipo: TipoEquipoMacerador) -> bool {
    calor_especifico_macerador(equipo) > 0.0
}

/// `Pick<RecetaCervecera, "equipoMacerador" | "masaMaceradorKg" | "maceradorPrecalentado">`.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct EntradaMacerador {
    pub equipo_macerador: TipoEquipoMacerador,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub masa_macerador_kg: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub macerador_precalentado: Option<bool>,
}

impl From<&RecetaCervecera> for EntradaMacerador {
    fn from(r: &RecetaCervecera) -> Self {
        EntradaMacerador {
            equipo_macerador: r.equipo_macerador,
            masa_macerador_kg: r.masa_macerador_kg,
            macerador_precalentado: r.macerador_precalentado,
        }
    }
}

/// Capacidad térmica del macerador (kcal/°C) según tipo, masa y si entra precalentado.
pub fn capacidad_termica_macerador(receta: &EntradaMacerador) -> f64 {
    if receta.macerador_precalentado == Some(true) {
        return 0.0;
    }
    let c = calor_especifico_macerador(receta.equipo_macerador);
    let masa = receta
        .masa_macerador_kg
        .unwrap_or_else(|| masa_macerador_defecto_kg(receta.equipo_macerador));
    c * masa.max(0.0)
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ResultadoTermodinamicaAgua {
    pub peso_total_grano_kg: f64,
    pub temp_grano_c: f64,
    pub temp_maceracion_c: f64,
    pub temp_strike_water_c: f64,
    pub ajuste_equipo_c: f64,
    pub alerta_ebullicion_strike: bool,
    pub agua_empaste_litros: f64,
    pub absorcion_grano_litros: f64,
    pub primer_mosto_litros: f64,
    pub agua_lavado_litros: f64,
    pub agua_total_litros: f64,
    pub volumen_pre_hervor_litros: f64,
    pub volumen_pre_hervor_frio_litros: f64,
    pub evaporacion_real_litros: f64,
    pub contraccion_enfriamiento_litros: f64,
    pub volumen_en_olla_post_hervor_litros: f64,
    pub volumen_post_hervor_frio_litros: f64,
    /// Primer mosto que excede el pre-hervor necesario (empaste demasiado holgado).
    pub sobrante_sin_lavado_litros: f64,
    /// true si se macera sin lavado (BIAB / volumen completo).
    pub sin_lavado: bool,
    /// Relación agua/grano que de verdad se usa.
    pub relacion_efectiva_lkg: f64,
    /// Volumen del empaste (agua + grano).
    pub volumen_empaste_litros: f64,
    /// Capacidad térmica del macerador usada en el agua de empaste (kcal/°C).
    pub capacidad_macerador_kcal_c: f64,
    pub gramos_dry_hop: f64,
    pub gramos_dry_hop_por_litro: f64,
    /// Cerveza que se queda en el dry hop.
    pub perdida_dry_hop_litros: f64,
    /// Litros al fermentador menos lo que retiene el dry hop.
    pub volumen_envasable_litros: f64,
}

/// 2. Termodinámica de maceración y balance hídrico.
/// - Palmer: Tw = (0.41 / R)·(T_mash − T_grano) + T_mash, más el calor que roba el macerador.
/// - Volúmenes de olla en caliente; post-hervor frío = al fermentador + trub (contracción 4 %).
/// - Sin lavado (BIAB): agua de empaste = pre-hervor + absorción + fondo; la relación sale de ahí.
pub fn calcular_termodinamica_y_agua(
    receta: &RecetaCervecera,
    fisica: &FisicaAltitud,
) -> ResultadoTermodinamicaAgua {
    let peso_total_grano_kg = fijo(
        receta
            .fermentables
            .iter()
            .filter(|f| f.categoria != CategoriaFermentable::Azucar)
            .fold(0.0, |acc, item| acc + item.kg.max(0.0)),
        2,
    );
    let sin_lavado = receta.modo_macerado == Some(ModoMacerado::SinLavado);

    let temp_grano_c = receta
        .temp_grano_personalizada_c
        .unwrap_or(fisica.temp_ambiente_grados);
    let temp_maceracion_c = receta.temp_maceracion_objetivo_c;

    let absorcion_grano_litros = fijo(peso_total_grano_kg * receta.absorcion_grano_lkg.max(0.4), 1);

    // La tasa de evaporación es la medida en la propia olla: no se corrige por altitud
    let evaporacion_real_litros = fijo(
        receta.tasa_evaporacion_base_lh.max(0.0) * (receta.tiempo_hervor_min / 60.0),
        1,
    );

    let volumen_post_hervor_frio_litros =
        fijo(receta.volumen_final_litros + receta.perdida_trub_litros, 1);
    let volumen_en_olla_post_hervor_litros = fijo(volumen_post_hervor_frio_litros / FACTOR_FRIO, 1);
    let contraccion_enfriamiento_litros = fijo(
        volumen_en_olla_post_hervor_litros - volumen_post_hervor_frio_litros,
        1,
    );
    let volumen_pre_hervor_litros = fijo(
        volumen_en_olla_post_hervor_litros + evaporacion_real_litros,
        1,
    );
    let volumen_pre_hervor_frio_litros = fijo(volumen_pre_hervor_litros * FACTOR_FRIO, 1);

    // El agua se mide fría: el balance usa el pre-hervor en litros fríos
    let r: f64;
    let agua_empaste_litros: f64;
    if sin_lavado {
        agua_empaste_litros = fijo(
            volumen_pre_hervor_frio_litros
                + absorcion_grano_litros
                + receta.espacio_muerto_litros.max(0.0),
            1,
        );
        r = if peso_total_grano_kg > 0.0 {
            (agua_empaste_litros / peso_total_grano_kg).max(RELACION_EMPASTE_MIN_LKG)
        } else {
            3.0
        };
    } else {
        r = receta
            .relacion_empaste_lkg
            .clamp(RELACION_EMPASTE_MIN_LKG, RELACION_EMPASTE_MAX_LAVADO_LKG);
        agua_empaste_litros = fijo(peso_total_grano_kg * r, 1);
    }

    // Calor que absorbe el macerador frío, repartido sobre el agua de empaste
    let capacidad_equipo = capacidad_termica_macerador(&EntradaMacerador::from(receta));
    let ajuste_equipo_c = if agua_empaste_litros > 0.0 {
        (capacidad_equipo * (temp_maceracion_c - fisica.temp_ambiente_grados).max(0.0))
            / agua_empaste_litros
    } else {
        0.0
    };

    let strike_bruta =
        (0.41 / r) * (temp_maceracion_c - temp_grano_c) + temp_maceracion_c + ajuste_equipo_c;
    let temp_strike_water_c = fijo(strike_bruta, 1);
    let alerta_ebullicion_strike = temp_strike_water_c >= fisica.punto_ebullicion_c - 1.5;

    let primer_mosto_litros = fijo(
        (agua_empaste_litros - absorcion_grano_litros - receta.espacio_muerto_litros).max(0.0),
        1,
    );
    let agua_lavado_litros = if sin_lavado {
        0.0
    } else {
        fijo(
            (volumen_pre_hervor_frio_litros - primer_mosto_litros).max(0.0),
            1,
        )
    };
    let sobrante_sin_lavado_litros = if sin_lavado {
        0.0
    } else {
        fijo(
            (primer_mosto_litros - volumen_pre_hervor_frio_litros).max(0.0),
            1,
        )
    };
    let agua_total_litros = fijo(agua_empaste_litros + agua_lavado_litros, 1);

    // Dry hop: retiene cerveza en el fermentador (no cambia el volumen al fermentador)
    let gramos_dry_hop = receta
        .lupulos
        .iter()
        .filter(|l| l.uso == UsoLupulo::Dryhop)
        .fold(0.0, |s, l| s + l.gramos.max(0.0));
    let absorcion_dry_hop = receta
        .absorcion_dry_hop_lkg
        .unwrap_or(ABSORCION_DRY_HOP_DEFECTO_LKG)
        .max(0.0);
    let perdida_dry_hop_litros = fijo((gramos_dry_hop / 1000.0) * absorcion_dry_hop, 1);

    ResultadoTermodinamicaAgua {
        peso_total_grano_kg,
        temp_grano_c,
        temp_maceracion_c,
        temp_strike_water_c,
        ajuste_equipo_c: fijo(ajuste_equipo_c, 1),
        alerta_ebullicion_strike,
        agua_empaste_litros,
        absorcion_grano_litros,
        primer_mosto_litros,
        agua_lavado_litros,
        agua_total_litros,
        volumen_pre_hervor_litros,
        volumen_pre_hervor_frio_litros,
        evaporacion_real_litros,
        contraccion_enfriamiento_litros,
        volumen_en_olla_post_hervor_litros,
        volumen_post_hervor_frio_litros,
        sobrante_sin_lavado_litros,
        sin_lavado,
        relacion_efectiva_lkg: fijo(r, 2),
        volumen_empaste_litros: fijo(
            agua_empaste_litros + peso_total_grano_kg * DESPLAZAMIENTO_GRANO_LKG,
            1,
        ),
        capacidad_macerador_kcal_c: fijo(capacidad_equipo, 2),
        gramos_dry_hop,
        gramos_dry_hop_por_litro: if receta.volumen_final_litros > 0.0 {
            fijo(gramos_dry_hop / receta.volumen_final_litros, 1)
        } else {
            0.0
        },
        perdida_dry_hop_litros,
        volumen_envasable_litros: fijo(
            (receta.volumen_final_litros - perdida_dry_hop_litros).max(0.0),
            1,
        ),
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ResultadoMetricasReceta {
    pub og: f64,
    /// Densidad antes de hervir SOLO con el extracto del grano (lo que marca el densímetro).
    pub densidad_pre_hervor: f64,
    /// Puntos de densidad que aportan los azúcares de olla en la OG.
    pub puntos_azucares_olla: f64,
    /// OG que daría solo el grano.
    pub og_solo_grano: f64,
    pub fg: f64,
    pub abv: f64,
    pub atenuacion_efectiva_pct: f64,
    pub ajuste_atenuacion_macerado_pct: f64,
    pub ibu_real_altura: f64,
    pub ibu_nivel_mar: f64,
    /// Gramos extra por carga de amargor para que el IBU total en altura iguale el del nivel del mar.
    pub gramos_compensacion_altitud: BTreeMap<String, f64>,
    pub gramos_extra_compensacion_altura: f64,
    /// IBU en altura que deja la compensación sugerida.
    pub ibu_con_compensacion: f64,
    pub srm: f64,
    pub ebc: f64,
    pub mcu: f64,
    pub bugu: f64,
    pub etiqueta_balance_bugu: String,
    pub calorias_por330_ml: f64,
    pub ibus_por_adicion: BTreeMap<String, f64>,
    /// Ids de lúpulos de hervor cuyos minutos superan el hervor.
    pub lupulos_minutos_recortados: Vec<String>,
    /// Temperatura del whirlpool con la que se calculó (limitada a la ebullición local).
    pub temp_whirlpool_efectiva_c: f64,
    pub porcentaje_por_fermentable: BTreeMap<String, f64>,
}

/// °Plato exacto desde SG (ASBC, polinomio cúbico).
fn plato_exacto_de_sg(sg: f64) -> f64 {
    -616.868 + 1111.14 * sg - 630.272 * sg * sg + 135.997 * sg * sg * sg
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ResultadoBallingHall {
    pub abw: f64,
    pub abv: f64,
    pub extracto_real_p: f64,
}

/// Alcohol y extracto real por Balling / Hall (Zymurgy 1995, ASBC Beer-4).
/// q = 0.22 + 0.001·OE; RE = (q·OE + AE)/(1 + q); ABW = (OE − RE)/(2.0665 − 0.010665·OE); ABV = ABW·FG/0.791.
pub fn alcohol_balling_hall(og: f64, fg: f64) -> ResultadoBallingHall {
    let oe = plato_exacto_de_sg(og);
    let ae = plato_exacto_de_sg(fg);
    let q = 0.22 + 0.001 * oe;
    let re = (q * oe + ae) / (1.0 + q);
    let abw = ((oe - re) / (2.0665 - 0.010665 * oe)).max(0.0);
    ResultadoBallingHall {
        abw,
        abv: (abw * fg) / 0.791,
        extracto_real_p: re,
    }
}

struct CargaAmargor {
    id: String,
    gramos: f64,
    ibu: f64,
}

/// Minutos de reposo caliente tras apagar el fuego: el mayor entre el indicado y el contacto
/// del lúpulo de whirlpool más largo (`minutosWhirlpoolEfectivos` en TS).
pub fn minutos_whirlpool_efectivos(receta: &RecetaCervecera) -> f64 {
    let indicado = receta.minutos_whirlpool.unwrap_or(0.0).max(0.0);
    let de_lupulos = receta.lupulos.iter().fold(0.0_f64, |m, l| {
        if l.uso == UsoLupulo::Whirlpool && l.gramos > 0.0 && l.minutos > m {
            l.minutos
        } else {
            m
        }
    });
    indicado.max(de_lupulos)
}

/// 3. Métricas en vivo: OG, FG, ABV, IBU Tinseth con cinética de altura, SRM Morey, BU:GU.
/// - Eficiencia "a fermentador": los puntos del grano se reparten en el volumen final.
/// - Azúcares de olla: 100 % de su PPG en todo el post-hervor frío (al fermentador + trub).
/// - Densidad pre-hervor: solo grano (los azúcares se echan después de medirla).
pub fn calcular_metricas_receta(
    receta: &RecetaCervecera,
    fisica: &FisicaAltitud,
    agua: &ResultadoTermodinamicaAgua,
) -> ResultadoMetricasReceta {
    let galones_final = (receta.volumen_final_litros * GALONES_POR_LITRO).max(0.5);
    let litros_post_hervor_frio = agua.volumen_post_hervor_frio_litros.max(1.0);
    let litros_pre_hervor_frio = agua.volumen_pre_hervor_frio_litros.max(1.0);
    let galones_post_hervor_frio = litros_post_hervor_frio * GALONES_POR_LITRO;
    let eficiencia = (receta.eficiencia_brewhouse_pct / 100.0).clamp(0.35, 0.95);

    let peso_total_fermentables_kg = receta
        .fermentables
        .iter()
        .fold(0.0, |s, f| s + f.kg.max(0.0));
    let mut porcentaje_por_fermentable = BTreeMap::new();

    let mut puntos_grano = 0.0;
    let mut puntos_azucar = 0.0;
    // Lo que la levadura no fermenta (lactosa, maltodextrina): sus puntos llegan enteros a la FG
    let mut gu_no_fermentable = 0.0;
    let mut mcu_total = 0.0;

    for item in &receta.fermentables {
        let kg = item.kg.max(0.0);
        let libras = kg * LIBRAS_POR_KG;
        porcentaje_por_fermentable.insert(
            item.id.clone(),
            if peso_total_fermentables_kg > 0.0 {
                fijo((kg / peso_total_fermentables_kg) * 100.0, 1)
            } else {
                0.0
            },
        );
        let es_azucar = item.categoria == CategoriaFermentable::Azucar;
        let puntos = if es_azucar {
            libras * item.ppg
        } else {
            libras * item.ppg * eficiencia
        };
        if es_azucar {
            puntos_azucar += puntos;
        } else {
            puntos_grano += puntos;
        }
        if datos::es_no_fermentable(&item.insumo_id) {
            gu_no_fermentable += puntos
                / if es_azucar {
                    galones_post_hervor_frio
                } else {
                    galones_final
                };
        }
        mcu_total += (libras * item.lovibond) / galones_post_hervor_frio;
    }

    let gu_grano = puntos_grano / galones_final;
    let gu_azucar = puntos_azucar / galones_post_hervor_frio;
    let gu_final = gu_grano + gu_azucar;
    let gu_pre_hervor = (gu_grano * litros_post_hervor_frio) / litros_pre_hervor_frio;

    let og_exacta = 1.0 + gu_final / 1000.0;
    let og = fijo(og_exacta, 3);
    let densidad_pre_hervor = fijo(1.0 + gu_pre_hervor / 1000.0, 3);

    let atenuacion_levadura = datos::atenuacion_levadura_receta(receta);
    // Macerar más caliente deja más dextrinas: ~1 punto de atenuación por °C alrededor de 66 °C
    let ajuste_atenuacion_macerado_pct = fijo(
        (66.0 - receta.temp_maceracion_objetivo_c).clamp(-4.0, 4.0),
        1,
    );
    let atenuacion_efectiva_pct =
        (atenuacion_levadura + ajuste_atenuacion_macerado_pct).clamp(50.0, 95.0);
    let gu_fermentable = (gu_final - gu_no_fermentable).max(0.0);
    let fg_exacta = 1.0
        + (gu_fermentable * (1.0 - atenuacion_efectiva_pct / 100.0) + (gu_final - gu_fermentable))
            / 1000.0;
    let fg = fijo(fg_exacta, 3);

    let hall = alcohol_balling_hall(og_exacta, fg_exacta);
    let abv = fijo(hall.abv.max(0.0), 1);

    // Color por Morey: SRM = 1.4922 · MCU^0.6859
    let srm = if mcu_total > 0.0 {
        fijo((1.4922 * mcu_total.powf(0.6859)).clamp(1.5, 60.0), 1)
    } else {
        2.0
    };
    let ebc = fijo(srm * 1.97, 1);

    // IBU por Tinseth con la tasa de isomerización escalada por temperatura
    let sg_promedio_hervor = (1.0 + gu_final / 1000.0 + 1.0 + gu_pre_hervor / 1000.0) / 2.0;
    let bigness_factor = 1.65 * 0.000125f64.powf(sg_promedio_hervor - 1.0);
    let temp_whirlpool_pedida_c = receta
        .temp_whirlpool_c
        .unwrap_or(TEMP_WHIRLPOOL_DEFECTO_C)
        .max(60.0);
    let temp_whirlpool_c = fisica.punto_ebullicion_c.min(temp_whirlpool_pedida_c);
    let razon_hervor = razon_tasa_isomerizacion(fisica.punto_ebullicion_c);
    let razon_whirlpool = razon_tasa_isomerizacion(temp_whirlpool_c);
    // A nivel del mar el whirlpool puede llegar hasta 100 °C
    let razon_whirlpool_mar = razon_tasa_isomerizacion(temp_whirlpool_pedida_c.min(100.0));
    let minutos_whirlpool = minutos_whirlpool_efectivos(receta);

    let mut ibu_real_total = 0.0;
    let mut ibu_nivel_mar_total = 0.0;
    let mut ibu_amargor_real = 0.0;
    let mut ibus_por_adicion = BTreeMap::new();
    let mut lupulos_minutos_recortados = Vec::new();
    let mut cargas_amargor: Vec<CargaAmargor> = Vec::new();

    for lup in &receta.lupulos {
        let g = lup.gramos.max(0.0);
        if lup.uso == UsoLupulo::Dryhop || g <= 0.0 {
            ibus_por_adicion.insert(lup.id.clone(), 0.0);
            continue;
        }

        let multiplicador_uso = if lup.uso == UsoLupulo::Fwh { 1.1 } else { 1.0 };
        let min_eq_real: f64;
        let min_eq_mar: f64;
        let mut minutos_hervor = 0.0;

        if lup.uso == UsoLupulo::Whirlpool {
            // Adición de whirlpool: sus propios minutos a la temperatura del reposo
            let minutos = lup.minutos.max(1.0);
            min_eq_real = minutos * razon_whirlpool;
            min_eq_mar = minutos * razon_whirlpool_mar;
        } else {
            // Hervor y FWH: minutos de hervor (FWH = todo el hervor) más el reposo de whirlpool
            let pedidos = if lup.uso == UsoLupulo::Fwh {
                receta.tiempo_hervor_min
            } else {
                lup.minutos.max(0.0)
            };
            minutos_hervor = pedidos.min(receta.tiempo_hervor_min.max(0.0));
            if lup.uso == UsoLupulo::Hervor && pedidos > receta.tiempo_hervor_min {
                lupulos_minutos_recortados.push(lup.id.clone());
            }
            // Sin reposo, la adición de 0 min (flameout) cuenta como 1 min de hervor
            let base = if minutos_whirlpool > 0.0 {
                minutos_hervor
            } else {
                minutos_hervor.max(1.0)
            };
            min_eq_real = base * razon_hervor + minutos_whirlpool * razon_whirlpool;
            min_eq_mar = base + minutos_whirlpool * razon_whirlpool_mar;
        }

        let util_real =
            bigness_factor * factor_tinseth_minutos_equivalentes(min_eq_real) * multiplicador_uso;
        let util_mar =
            bigness_factor * factor_tinseth_minutos_equivalentes(min_eq_mar) * multiplicador_uso;

        let masa_alfa = (g * (lup.alfa_acidos / 100.0) * 1000.0) / litros_post_hervor_frio;
        let ibu_real = masa_alfa * util_real;
        let ibu_mar = masa_alfa * util_mar;

        ibus_por_adicion.insert(lup.id.clone(), fijo(ibu_real, 1));
        ibu_nivel_mar_total += ibu_mar;
        ibu_real_total += ibu_real;

        // Cargas de amargor: el lúpulo extra cuesta menos y no cambia el aroma
        let es_amargor =
            lup.uso == UsoLupulo::Fwh || (lup.uso == UsoLupulo::Hervor && minutos_hervor >= 30.0);
        if es_amargor && ibu_real > 0.0 {
            cargas_amargor.push(CargaAmargor {
                id: lup.id.clone(),
                gramos: g,
                ibu: ibu_real,
            });
            ibu_amargor_real += ibu_real;
        }
    }

    // Compensación del TOTAL: escalar las cargas de amargor por (1 + déficit / IBU_amargor)
    let mut gramos_compensacion_altitud = BTreeMap::new();
    let mut gramos_extra_totales = 0.0;
    let mut ibu_compensado_total = ibu_real_total;
    let deficit = ibu_nivel_mar_total - ibu_real_total;
    if deficit > 0.5 && ibu_amargor_real > 0.0 {
        let factor = deficit / ibu_amargor_real;
        for c in &cargas_amargor {
            let bruto = c.gramos * factor;
            let extra = if bruto >= 10.0 {
                redondear_js(bruto)
            } else {
                redondear_js(bruto * 10.0) / 10.0
            };
            if extra > 0.0 {
                gramos_compensacion_altitud.insert(c.id.clone(), extra);
                gramos_extra_totales += extra;
                ibu_compensado_total += (c.ibu * extra) / c.gramos;
            }
        }
    }

    let ibu_real_altura = fijo(ibu_real_total, 1);
    let ibu_nivel_mar = fijo(ibu_nivel_mar_total, 1);

    let bugu = if gu_final > 0.0 {
        fijo(ibu_real_altura / gu_final, 2)
    } else {
        0.0
    };
    let etiqueta_balance_bugu = if bugu < 0.4 {
        "Muy maltosa / Dulce"
    } else if bugu < 0.58 {
        "Inclinada a la malta"
    } else if bugu <= 0.78 {
        "Balanceada / Armónica"
    } else if bugu <= 1.05 {
        "Lupulada firme"
    } else {
        "Intensamente amarga"
    }
    .to_string();

    // Calorías ASBC por 100 ml: (6.9·ABW + 4·(RE − 0.1))·FG, con ABW y RE de Balling/Hall
    let kcal_por100_ml = (6.9 * hall.abw + 4.0 * (hall.extracto_real_p - 0.1)) * fg_exacta;
    let calorias_por330_ml = redondear_js(kcal_por100_ml * 3.3).max(0.0);

    ResultadoMetricasReceta {
        og,
        densidad_pre_hervor,
        puntos_azucares_olla: fijo(gu_azucar, 1),
        og_solo_grano: fijo(1.0 + gu_grano / 1000.0, 3),
        fg,
        abv,
        atenuacion_efectiva_pct: fijo(atenuacion_efectiva_pct, 1),
        ajuste_atenuacion_macerado_pct,
        ibu_real_altura,
        ibu_nivel_mar,
        gramos_compensacion_altitud,
        gramos_extra_compensacion_altura: fijo(gramos_extra_totales, 1),
        ibu_con_compensacion: fijo(ibu_compensado_total, 1),
        srm,
        ebc,
        mcu: fijo(mcu_total, 1),
        bugu,
        etiqueta_balance_bugu,
        calorias_por330_ml,
        ibus_por_adicion,
        lupulos_minutos_recortados,
        temp_whirlpool_efectiva_c: temp_whirlpool_c,
        porcentaje_por_fermentable,
    }
}

/// Resultado de `calcularTodo`.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ResultadoTodo {
    pub fisica: FisicaAltitud,
    pub agua: ResultadoTermodinamicaAgua,
    pub metricas: ResultadoMetricasReceta,
}

/// Atajo: física, agua y métricas de una receta.
pub fn calcular_todo(receta: &RecetaCervecera) -> ResultadoTodo {
    let fisica = calcular_fisica_altitud(&EntradaAltitud::from(receta));
    let agua = calcular_termodinamica_y_agua(receta, &fisica);
    let metricas = calcular_metricas_receta(receta, &fisica, &agua);
    ResultadoTodo {
        fisica,
        agua,
        metricas,
    }
}

/// `Pick<RecetaCervecera, "lupulos" | "compensacionAltitud">`. `compensacionAltitud` sale como `null`.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct LupulosYCompensacion {
    pub lupulos: Vec<ItemLupuloReceta>,
    #[serde(default)]
    pub compensacion_altitud: Option<BTreeMap<String, f64>>,
}

/// Compensación por altitud (sección 4): aplica los gramos sugeridos
/// (`metricas.gramosCompensacionAltitud`) y guarda los originales para deshacer.
pub fn aplicar_compensacion_altitud(
    receta: &RecetaCervecera,
    gramos_compensacion_altitud: &BTreeMap<String, f64>,
) -> LupulosYCompensacion {
    let mut originales = receta.compensacion_altitud.clone().unwrap_or_default();
    let lupulos = receta
        .lupulos
        .iter()
        .map(|l| {
            // `if (!extra)`: falta, 0 o NaN dejan el lúpulo igual
            match gramos_compensacion_altitud.get(&l.id) {
                Some(&extra) if extra != 0.0 && !extra.is_nan() => {
                    originales.entry(l.id.clone()).or_insert(l.gramos);
                    ItemLupuloReceta {
                        gramos: fijo(l.gramos + extra, 1),
                        ..l.clone()
                    }
                }
                _ => l.clone(),
            }
        })
        .collect();
    LupulosYCompensacion {
        lupulos,
        compensacion_altitud: if originales.is_empty() {
            None
        } else {
            Some(originales)
        },
    }
}

/// Devuelve los gramos originales (antes de compensar). Úsese al cambiar de zona o altitud.
pub fn quitar_compensacion_altitud(receta: &LupulosYCompensacion) -> LupulosYCompensacion {
    let Some(comp) = &receta.compensacion_altitud else {
        return LupulosYCompensacion {
            lupulos: receta.lupulos.clone(),
            compensacion_altitud: None,
        };
    };
    LupulosYCompensacion {
        lupulos: receta
            .lupulos
            .iter()
            .map(|l| match comp.get(&l.id) {
                Some(&g) => ItemLupuloReceta {
                    gramos: g,
                    ..l.clone()
                },
                None => l.clone(),
            })
            .collect(),
        compensacion_altitud: None,
    }
}

/// `x > 0` (falso para NaN, como `!(x > 0)` en TS).
fn positivo(x: f64) -> bool {
    x > 0.0
}

/// Opciones de `escalarReceta`.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct OpcionesEscalado {
    pub escalar_equipo: bool,
}

/// Límites del equipo escalado, por litro del lote nuevo: evaporación 2–30 % del lote por hora.
pub const LIMITE_EVAPORACION_LH_POR_L: [f64; 2] = [0.02, 0.3];
/// Macerador de acero (keggle): 0.15–1 kg por litro de lote.
pub const LIMITE_MASA_ACERO_KG_POR_L: [f64; 2] = [0.15, 1.0];
/// Macerador de plástico (nevera): 0.03–0.3 kg por litro de lote.
pub const LIMITE_MASA_PLASTICO_KG_POR_L: [f64; 2] = [0.03, 0.3];
/// Claves de `planta.sales` que se escalan (`acidoLactico88Ml`: versiones viejas).
const CLAVES_SALES: [&str; 6] = [
    "yesoCaSO4",
    "cloruroCaCl2",
    "epsomMgSO4",
    "bicarbonatoNaHCO3",
    "acidoMl",
    "acidoLactico88Ml",
];

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct KgPorId {
    pub id: String,
    pub kg: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct GramosPorId {
    pub id: String,
    pub gramos: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct ValorPorClave {
    pub clave: String,
    pub valor: f64,
}

/// Valores que escala `escalarReceta`, a un volumen dado (espejo de `FotoEscalado`).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct FotoEscalado {
    pub volumen_final_litros: f64,
    pub perdida_trub_litros: f64,
    pub espacio_muerto_litros: f64,
    pub tasa_evaporacion_base_lh: f64,
    pub masa_macerador_kg: Option<f64>,
    pub sobres_levadura: f64,
    pub fermentables: Vec<KgPorId>,
    pub lupulos: Vec<GramosPorId>,
    pub compensacion_altitud: Option<Vec<GramosPorId>>,
    pub litros_embotellar: Option<f64>,
    pub sales: Option<Vec<ValorPorClave>>,
}

/// `base`: valores sin redondeo acumulado al volumen base; `resultado`: lo que dejó el último escalado.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct EscaladoReceta {
    pub base: FotoEscalado,
    pub resultado: FotoEscalado,
}

fn casi_igual(a: f64, b: f64) -> bool {
    (a - b).abs() <= 1e-9 * b.abs().max(1.0)
}

fn foto_de(receta: &RecetaCervecera) -> FotoEscalado {
    let planta = receta.planta.as_ref();
    let sales = planta
        .and_then(|p| p.get("sales"))
        .and_then(|v| v.as_object());
    FotoEscalado {
        volumen_final_litros: receta.volumen_final_litros,
        perdida_trub_litros: receta.perdida_trub_litros,
        espacio_muerto_litros: receta.espacio_muerto_litros,
        tasa_evaporacion_base_lh: receta.tasa_evaporacion_base_lh,
        masa_macerador_kg: receta.masa_macerador_kg,
        sobres_levadura: receta.sobres_levadura,
        fermentables: receta
            .fermentables
            .iter()
            .map(|x| KgPorId {
                id: x.id.clone(),
                kg: x.kg,
            })
            .collect(),
        lupulos: receta
            .lupulos
            .iter()
            .map(|x| GramosPorId {
                id: x.id.clone(),
                gramos: x.gramos,
            })
            .collect(),
        compensacion_altitud: receta.compensacion_altitud.as_ref().map(|c| {
            c.iter()
                .map(|(id, &g)| GramosPorId {
                    id: id.clone(),
                    gramos: g,
                })
                .collect()
        }),
        litros_embotellar: planta
            .and_then(|p| p.get("litrosEmbotellar"))
            .and_then(|v| v.as_f64()),
        sales: sales.map(|m| {
            CLAVES_SALES
                .iter()
                .filter_map(|&clave| {
                    m.get(clave)
                        .and_then(|v| v.as_f64())
                        .map(|valor| ValorPorClave {
                            clave: clave.to_string(),
                            valor,
                        })
                })
                .collect()
        }),
    }
}

/// Valor base de un campo: el guardado si no se tocó; si no, el actual llevado al volumen base.
fn campo(a: f64, res: Option<f64>, bas: Option<f64>, factor: f64) -> f64 {
    match (res, bas) {
        (Some(r), Some(b)) if casi_igual(a, r) => b,
        _ => a / factor,
    }
}

/// Valores base al volumen base (ver `baseDeEscalado` en TS).
fn base_de_escalado(receta: &RecetaCervecera, actual: FotoEscalado) -> FotoEscalado {
    let leer = |clave: &str| {
        receta
            .escalado
            .as_ref()
            .and_then(|v| v.get(clave))
            .and_then(|v| serde_json::from_value::<FotoEscalado>(v.clone()).ok())
    };
    let (Some(b), Some(r)) = (leer("base"), leer("resultado")) else {
        return actual;
    };
    if !positivo(b.volumen_final_litros)
        || !casi_igual(actual.volumen_final_litros, r.volumen_final_litros)
    {
        return actual;
    }
    let vb = b.volumen_final_litros;
    let fr = actual.volumen_final_litros / vb;
    let trub = campo(
        actual.perdida_trub_litros,
        Some(r.perdida_trub_litros),
        Some(b.perdida_trub_litros),
        fr,
    );
    let post_base = vb + trub.max(0.0);
    let f_post_r = if post_base > 0.0 {
        (actual.volumen_final_litros + actual.perdida_trub_litros.max(0.0)) / post_base
    } else {
        fr
    };
    let masa = match actual.masa_macerador_kg {
        None => {
            if r.masa_macerador_kg.is_none() {
                b.masa_macerador_kg
            } else {
                None
            }
        }
        Some(a) => Some(campo(a, r.masa_macerador_kg, b.masa_macerador_kg, fr)),
    };
    fn en_lista<'a, T>(l: &'a [T], i: usize, id: &str, id_de: fn(&T) -> &str) -> Option<&'a T> {
        l.get(i).filter(|e| id_de(e) == id)
    }
    let fermentables = actual
        .fermentables
        .iter()
        .enumerate()
        .map(|(i, x)| {
            let azucar = receta
                .fermentables
                .get(i)
                .is_some_and(|f| f.categoria == CategoriaFermentable::Azucar);
            KgPorId {
                id: x.id.clone(),
                kg: campo(
                    x.kg,
                    en_lista(&r.fermentables, i, &x.id, |e| &e.id).map(|e| e.kg),
                    en_lista(&b.fermentables, i, &x.id, |e| &e.id).map(|e| e.kg),
                    if azucar { f_post_r } else { fr },
                ),
            }
        })
        .collect();
    let factor_uso_r = |id: &str| {
        if receta
            .lupulos
            .iter()
            .find(|l| l.id == id)
            .is_some_and(|l| l.uso == UsoLupulo::Dryhop)
        {
            fr
        } else {
            f_post_r
        }
    };
    let lupulos = actual
        .lupulos
        .iter()
        .enumerate()
        .map(|(i, x)| {
            let dry = receta
                .lupulos
                .get(i)
                .is_some_and(|l| l.uso == UsoLupulo::Dryhop);
            GramosPorId {
                id: x.id.clone(),
                gramos: campo(
                    x.gramos,
                    en_lista(&r.lupulos, i, &x.id, |e| &e.id).map(|e| e.gramos),
                    en_lista(&b.lupulos, i, &x.id, |e| &e.id).map(|e| e.gramos),
                    if dry { fr } else { f_post_r },
                ),
            }
        })
        .collect();
    let por_id = |l: &Option<Vec<GramosPorId>>, id: &str| {
        l.as_ref()
            .and_then(|v| v.iter().find(|e| e.id == id))
            .map(|e| e.gramos)
    };
    let compensacion_altitud = actual.compensacion_altitud.as_ref().map(|c| {
        c.iter()
            .map(|x| GramosPorId {
                id: x.id.clone(),
                gramos: campo(
                    x.gramos,
                    por_id(&r.compensacion_altitud, &x.id),
                    por_id(&b.compensacion_altitud, &x.id),
                    factor_uso_r(&x.id),
                ),
            })
            .collect()
    });
    let por_clave = |l: &Option<Vec<ValorPorClave>>, clave: &str| {
        l.as_ref()
            .and_then(|v| v.iter().find(|e| e.clave == clave))
            .map(|e| e.valor)
    };
    let sales = actual.sales.as_ref().map(|v| {
        v.iter()
            .map(|x| ValorPorClave {
                clave: x.clave.clone(),
                valor: campo(
                    x.valor,
                    por_clave(&r.sales, &x.clave),
                    por_clave(&b.sales, &x.clave),
                    fr,
                ),
            })
            .collect()
    });
    FotoEscalado {
        volumen_final_litros: vb,
        perdida_trub_litros: trub,
        espacio_muerto_litros: campo(
            actual.espacio_muerto_litros,
            Some(r.espacio_muerto_litros),
            Some(b.espacio_muerto_litros),
            fr,
        ),
        tasa_evaporacion_base_lh: campo(
            actual.tasa_evaporacion_base_lh,
            Some(r.tasa_evaporacion_base_lh),
            Some(b.tasa_evaporacion_base_lh),
            fr.powf(EXPONENTE_ESCALA_SUPERFICIE),
        ),
        masa_macerador_kg: masa,
        sobres_levadura: campo(
            actual.sobres_levadura,
            Some(r.sobres_levadura),
            Some(b.sobres_levadura),
            fr,
        ),
        fermentables,
        lupulos,
        compensacion_altitud,
        litros_embotellar: actual
            .litros_embotellar
            .map(|a| campo(a, r.litros_embotellar, b.litros_embotellar, fr)),
        sales,
    }
}

/// 5. Escalado de receta.
/// - Grano × f (f = V_nuevo / V_base); lúpulo de olla y azúcares × fPost (V + trub); dry hop, levadura,
///   sales y litros del balde × f.
/// - Con `escalar_equipo`: trub, fondo y masa del macerador × f; evaporación × f^(2/3), con límites.
/// - kg con 3 decimales, lúpulo con 0.1 g. Un insumo > 0 nunca queda en 0.
/// - Ida y vuelta exacta con la foto `escalado` (base sin redondeo acumulado + último resultado).
pub fn escalar_receta(
    receta: &RecetaCervecera,
    volumen_nuevo_litros: f64,
    opciones: OpcionesEscalado,
) -> RecetaCervecera {
    let anterior = receta.volumen_final_litros;
    if !positivo(volumen_nuevo_litros) || !positivo(anterior) || volumen_nuevo_litros == anterior {
        return RecetaCervecera {
            volumen_final_litros: if volumen_nuevo_litros > 0.0 {
                volumen_nuevo_litros
            } else {
                anterior
            },
            ..receta.clone()
        };
    }
    let mut base = base_de_escalado(receta, foto_de(receta));
    let vb = base.volumen_final_litros;
    let f = volumen_nuevo_litros / vb;
    let f_sup = f.powf(EXPONENTE_ESCALA_SUPERFICIE);
    let eq = opciones.escalar_equipo;
    // Con factor 1 (vuelta al volumen base) se devuelve el valor base tal cual
    let con_decimales = |x: f64, factor: f64, d: usize| {
        if factor == 1.0 {
            x
        } else {
            fijo(x * factor, d)
        }
    };
    let kg = |x: f64, factor: f64| {
        if !positivo(x) || factor == 1.0 {
            return x;
        }
        fijo(x * factor, 3).max(0.001)
    };
    let gramos = |x: f64, factor: f64| {
        if !positivo(x) || factor == 1.0 {
            return x;
        }
        fijo(x * factor, 1).max(0.1)
    };

    let trub_nuevo = if eq {
        con_decimales(base.perdida_trub_litros, f, 2)
    } else {
        receta.perdida_trub_litros
    };
    let post_base = vb + base.perdida_trub_litros.max(0.0);
    let f_post = if post_base > 0.0 {
        (volumen_nuevo_litros + trub_nuevo.max(0.0)) / post_base
    } else {
        f
    };
    let factor_lupulo = |uso: UsoLupulo| if uso == UsoLupulo::Dryhop { f } else { f_post };

    let compensacion_altitud = match &base.compensacion_altitud {
        Some(c) => Some(
            c.iter()
                .map(|x| {
                    let factor = receta
                        .lupulos
                        .iter()
                        .find(|l| l.id == x.id)
                        .map(|l| factor_lupulo(l.uso))
                        .unwrap_or(f_post);
                    (x.id.clone(), gramos(x.gramos, factor))
                })
                .collect::<BTreeMap<_, _>>(),
        ),
        None => receta.compensacion_altitud.clone(),
    };

    let mut escalada = RecetaCervecera {
        volumen_final_litros: volumen_nuevo_litros,
        fermentables: receta
            .fermentables
            .iter()
            .zip(&base.fermentables)
            .map(|(x, b)| ItemFermentableReceta {
                kg: kg(
                    b.kg,
                    if x.categoria == CategoriaFermentable::Azucar {
                        f_post
                    } else {
                        f
                    },
                ),
                ..x.clone()
            })
            .collect(),
        lupulos: receta
            .lupulos
            .iter()
            .zip(&base.lupulos)
            .map(|(x, b)| ItemLupuloReceta {
                gramos: gramos(b.gramos, factor_lupulo(x.uso)),
                ..x.clone()
            })
            .collect(),
        sobres_levadura: if f == 1.0 {
            base.sobres_levadura
        } else {
            redondear_js(base.sobres_levadura * f).max(1.0)
        },
        compensacion_altitud,
        ..receta.clone()
    };

    // Sales y litros del balde (900 L escritos a mano no pueden quedarse en un lote de 20 L)
    if base.litros_embotellar.is_some() || base.sales.is_some() {
        let mut planta = receta.planta.clone().unwrap_or_default();
        if let Some(l) = base.litros_embotellar {
            let v = if l > 0.0 { con_decimales(l, f, 1) } else { l };
            planta.insert("litrosEmbotellar".into(), serde_json::json!(v));
        }
        if let (Some(lista), Some(serde_json::Value::Object(actuales))) =
            (&base.sales, planta.get("sales"))
        {
            let mut sales = actuales.clone();
            for x in lista {
                let d = if x.clave.starts_with("acido") { 2 } else { 1 };
                let v = if x.valor > 0.0 {
                    con_decimales(x.valor, f, d)
                } else {
                    x.valor
                };
                sales.insert(x.clave.clone(), serde_json::json!(v));
            }
            planta.insert("sales".into(), serde_json::Value::Object(sales));
        }
        escalada.planta = Some(planta);
    }

    if eq {
        escalada.perdida_trub_litros = trub_nuevo;
        escalada.espacio_muerto_litros = con_decimales(base.espacio_muerto_litros, f, 2);
        let mut evap = con_decimales(base.tasa_evaporacion_base_lh, f_sup, 2);
        if f != 1.0 && evap > 0.0 {
            let [min, max] = LIMITE_EVAPORACION_LH_POR_L;
            evap = fijo(
                evap.clamp(min * volumen_nuevo_litros, max * volumen_nuevo_litros),
                2,
            );
        }
        escalada.tasa_evaporacion_base_lh = evap;
        let masa_base = base
            .masa_macerador_kg
            .unwrap_or_else(|| masa_macerador_defecto_kg(receta.equipo_macerador));
        if masa_base > 0.0 {
            // La masa por defecto pasa a la base: la vuelta deja el mismo número
            if base.masa_macerador_kg.is_none() {
                base.masa_macerador_kg = Some(masa_base);
            }
            let mut masa = con_decimales(masa_base, f, 1);
            let limites = match receta.equipo_macerador {
                TipoEquipoMacerador::Keggle => Some(LIMITE_MASA_ACERO_KG_POR_L),
                TipoEquipoMacerador::NeveraAislada => Some(LIMITE_MASA_PLASTICO_KG_POR_L),
                _ => None,
            };
            if let (true, Some([min, max])) = (f != 1.0, limites) {
                masa = fijo(
                    masa.clamp(min * volumen_nuevo_litros, max * volumen_nuevo_litros),
                    1,
                );
            }
            escalada.masa_macerador_kg = Some(masa);
        }
    }
    let resultado = foto_de(&escalada);
    escalada.escalado = serde_json::to_value(EscaladoReceta { base, resultado }).ok();
    escalada
}
