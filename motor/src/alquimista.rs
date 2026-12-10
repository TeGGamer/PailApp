//! ALQUIMISTA: tablas de sustituciones y rescates del día de cocción.
//!
//! Port fiel de `lib/brewing/alquimista-datos.ts`. Las tablas se embeben desde
//! `motor/datos/sustituciones-*.json` (generadas con `npx tsx scripts/exportar-datos.ts`).

use crate::planta::{jmax, jmin};
use crate::util::{fijo, redondear_js};
use serde::{Deserialize, Serialize};
use std::sync::OnceLock;

// ── Tablas de sustituciones ──

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ComponenteMezclaColombia {
    pub insumo_catalogo_id: String,
    pub nombre_colombia: String,
    pub porcentaje: f64,
    pub ppg: f64,
    pub lovibond: f64,
    pub costo_kg_cop: f64,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum OpcionRecomendada {
    Directa,
    Ensamble,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ReemplazoDirectoMalta {
    pub insumo_catalogo_id: String,
    pub nombre: String,
    pub fidelidad_pct: f64,
    pub nota: String,
    /// Fracción del peso original a usar (1 = mismo peso).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub factor_peso: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct EnsamblePrecision {
    pub fidelidad_pct: f64,
    pub explicacion_alquimista: String,
    pub componentes: Vec<ComponenteMezclaColombia>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SustitucionMaltaIA {
    pub id: String,
    pub nombre_buscado: String,
    pub aliases: Vec<String>,
    pub origen_original: String,
    pub ppg_original: f64,
    pub lovibond_original: f64,
    pub perfil_original: String,
    /// Cuál de las dos opciones se acerca más en sabor.
    pub recomendada: OpcionRecomendada,
    pub reemplazo_directo: ReemplazoDirectoMalta,
    pub ensamble_precision: EnsamblePrecision,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ReemplazoColombiaLupulo {
    pub insumo_catalogo_id: String,
    pub nombre: String,
    pub alfa_colombia: f64,
    pub fidelidad_pct: f64,
    pub explicacion: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SustitucionLupuloIA {
    pub id: String,
    pub nombre_buscado: String,
    pub aliases: Vec<String>,
    pub origen_original: String,
    pub alfa_original: f64,
    pub perfil_original: String,
    pub reemplazo_colombia: ReemplazoColombiaLupulo,
}

fn leer<T: serde::de::DeserializeOwned>(json: &str, nombre: &str) -> T {
    serde_json::from_str(json).unwrap_or_else(|e| panic!("motor/datos/{nombre}.json inválido: {e}"))
}

/// `SUSTITUCIONES_MALTAS_IA`
pub fn sustituciones_maltas() -> &'static [SustitucionMaltaIA] {
    static CELDA: OnceLock<Vec<SustitucionMaltaIA>> = OnceLock::new();
    CELDA.get_or_init(|| {
        leer(
            include_str!("../datos/sustituciones-maltas.json"),
            "sustituciones-maltas",
        )
    })
}

/// `SUSTITUCIONES_LUPULOS_IA`
pub fn sustituciones_lupulos() -> &'static [SustitucionLupuloIA] {
    static CELDA: OnceLock<Vec<SustitucionLupuloIA>> = OnceLock::new();
    CELDA.get_or_init(|| {
        leer(
            include_str!("../datos/sustituciones-lupulos.json"),
            "sustituciones-lupulos",
        )
    })
}

// ── Texto como JavaScript ──

/// `String(x)` / `${x}` de JS: dígitos mínimos que reproducen el número; exponente fuera de [1e-6, 1e21).
fn texto_js(x: f64) -> String {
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
        return "0".into(); // -0 también se imprime "0"
    }
    let a = x.abs();
    if (1e-6..1e21).contains(&a) {
        return format!("{x}");
    }
    // Notación exponencial: 1e+21, 1.5e-7
    let s = format!("{x:e}");
    match s.split_once('e') {
        Some((m, e)) if !e.starts_with('-') => format!("{m}e+{e}"),
        _ => s,
    }
}

/// `x.toFixed(d)` de JS como texto.
fn fijo_texto(x: f64, d: usize) -> String {
    if !x.is_finite() || x.abs() >= 1e21 {
        return texto_js(x);
    }
    let signo = if x < 0.0 { "-" } else { "" };
    format!("{signo}{:.*}", d, fijo(x.abs(), d))
}

// ── RESCATE DE DENSIDAD PRE-HERVOR (balance de extracto en puntos·galón, en frío) ──

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum CausaRescateDensidad {
    Ninguna,
    AguaDeMas,
    FaltaAgua,
    FaltaExtracto,
    SobraExtracto,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum EstadoRescateDensidad {
    Baja,
    Alta,
    Exacta,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ResultadoRescateDensidad {
    pub densidad_corregida: f64,
    pub diferencia_puntos: f64,
    pub estado: EstadoRescateDensidad,
    pub causa: CausaRescateDensidad,
    /// Extracto medido frente al del plan, en %.
    pub extracto_vs_plan_pct: f64,
    /// Litros en olla por encima (+) o por debajo (−) del plan, en caliente.
    pub litros_frente_al_plan: f64,
    pub gramos_dme_necesarios: f64,
    pub gramos_panela_necesarios: f64,
    pub gramos_dextrosa_necesarios: f64,
    /// Minutos de hervor extra para evaporar el agua de más si se corrige con azúcar.
    pub minutos_hervor_extra_con_azucar: f64,
    /// Minutos de hervor extra para llegar a la densidad objetivo solo concentrando.
    pub minutos_hervor_extra: f64,
    /// Litros fríos que se pierden frente al plan si se corrige concentrando.
    pub litros_perdidos_concentrando: f64,
    pub litros_agua_dilucion: f64,
    pub og_estimada_sin_corregir: f64,
    pub diagnostico: String,
}

/// Puntos por libra por galón de los azúcares de rescate.
const PPG_DME: f64 = 44.0;
const PPG_PANELA: f64 = 41.0;
const PPG_DEXTROSA: f64 = 42.0; // monohidratada
const FACTOR_FRIO_RESCATE: f64 = 0.96;
const GAL_POR_L: f64 = 0.264172;
const G_POR_LB: f64 = 453.592;
/// Tolerancia del balance de extracto: ±1 % se considera "completo".
const TOLERANCIA_EXTRACTO: f64 = 0.01;

/// `densidad_corregida`: ya corregida a 20 °C. `densidad_objetivo`: pre-hervor del plan (solo grano).
/// `volumen_plan_litros`: litros en olla del plan (en caliente); `None` = el medido.
pub fn calcular_rescate_densidad_pre_hervor(
    densidad_corregida: f64,
    densidad_objetivo: f64,
    volumen_actual_litros: f64,
    tasa_evaporacion_lh: f64,
    og_objetivo_receta: f64,
    volumen_plan_litros: Option<f64>,
    volumen_post_hervor_plan_litros: Option<f64>,
) -> ResultadoRescateDensidad {
    let volumen_plan_litros = volumen_plan_litros.unwrap_or(volumen_actual_litros);
    let gu_medidos = (densidad_corregida - 1.0) * 1000.0;
    let gu_objetivo = (densidad_objetivo - 1.0) * 1000.0;
    let diff_gu = gu_objetivo - gu_medidos;
    let galones =
        |litros_caliente: f64| jmax(1.0, litros_caliente * FACTOR_FRIO_RESCATE * GAL_POR_L);
    let gal_medidos = galones(volumen_actual_litros);
    let gal_plan = galones(volumen_plan_litros);
    let extracto_medido = gu_medidos * gal_medidos;
    let extracto_plan = gu_objetivo * gal_plan;
    let fraccion_extracto = if extracto_plan > 0.0 {
        extracto_medido / extracto_plan
    } else {
        1.0
    };
    let extracto_vs_plan_pct = fijo(fraccion_extracto * 100.0, 1);
    let litros_frente_al_plan = fijo(volumen_actual_litros - volumen_plan_litros, 1);
    let evaporacion = jmax(1.5, tasa_evaporacion_lh);
    let minutos_para = |litros: f64| redondear_js((jmax(0.0, litros) / evaporacion) * 60.0);

    let base = ResultadoRescateDensidad {
        densidad_corregida,
        diferencia_puntos: 0.0,
        estado: EstadoRescateDensidad::Exacta,
        causa: CausaRescateDensidad::Ninguna,
        extracto_vs_plan_pct,
        litros_frente_al_plan,
        gramos_dme_necesarios: 0.0,
        gramos_panela_necesarios: 0.0,
        gramos_dextrosa_necesarios: 0.0,
        minutos_hervor_extra_con_azucar: 0.0,
        minutos_hervor_extra: 0.0,
        litros_perdidos_concentrando: 0.0,
        litros_agua_dilucion: 0.0,
        og_estimada_sin_corregir: og_objetivo_receta,
        diagnostico: String::new(),
    };

    if diff_gu.abs() <= 1.0 {
        let nota_volumen = if litros_frente_al_plan.abs() > jmax(1.0, volumen_plan_litros * 0.03) {
            let palabra = if litros_frente_al_plan > 0.0 {
                "más"
            } else {
                "menos"
            };
            format!(
                " Tienes {} L {palabra} que el plan: saldrá {palabra} cerveza y el amargor cambia un poco.",
                texto_js(litros_frente_al_plan.abs())
            )
        } else {
            String::new()
        };
        return ResultadoRescateDensidad {
            diagnostico: format!(
                "El mosto pre-hervor está en rango (±0.001). Mantén el hervor programado.{nota_volumen}"
            ),
            ..base
        };
    }

    let og_estimada_sin_corregir = match volumen_post_hervor_plan_litros.filter(|v| v.is_finite()) {
        None => {
            let ratio_real = if gu_objetivo > 0.0 {
                gu_medidos / gu_objetivo
            } else {
                1.0
            };
            fijo(1.0 + (og_objetivo_receta - 1.0) * ratio_real, 3)
        }
        Some(post_plan_litros) => {
            // Hervor programado: se evaporan los mismos litros que en el plan
            let evaporacion_plan = jmax(0.0, volumen_plan_litros - post_plan_litros);
            let post_plan = jmax(1.0, post_plan_litros);
            let post_real = jmax(1.0, volumen_actual_litros - evaporacion_plan);
            let gu_grano_plan = (gu_objetivo * volumen_plan_litros) / post_plan;
            // Azúcares de olla: no dependen del macerado
            let gu_azucares = jmax(0.0, (og_objetivo_receta - 1.0) * 1000.0 - gu_grano_plan);
            let gu_grano_real = (gu_medidos * volumen_actual_litros) / post_real;
            fijo(1.0 + (gu_grano_real + gu_azucares) / 1000.0, 3)
        }
    };
    let lectura = format!(
        "{} vs {}",
        fijo_texto(densidad_corregida, 3),
        fijo_texto(densidad_objetivo, 3)
    );
    let diferencia_puntos = fijo(-diff_gu, 1);

    // Concentrar hasta la densidad objetivo: V2 = V1 · (GU_med / GU_obj)
    let volumen_concentrado = volumen_actual_litros * (gu_medidos / jmax(1.0, gu_objetivo));

    if diff_gu > 0.0 {
        let minutos_hervor_extra = minutos_para(volumen_actual_litros - volumen_concentrado);
        let litros_perdidos_concentrando = fijo(
            jmax(0.0, volumen_plan_litros - volumen_concentrado) * FACTOR_FRIO_RESCATE,
            1,
        );

        if fraccion_extracto >= 1.0 - TOLERANCIA_EXTRACTO {
            return ResultadoRescateDensidad {
                diferencia_puntos,
                estado: EstadoRescateDensidad::Baja,
                causa: CausaRescateDensidad::AguaDeMas,
                minutos_hervor_extra,
                litros_perdidos_concentrando,
                og_estimada_sin_corregir,
                diagnostico: format!(
                    "Faltan {} puntos ({lectura}), pero no falta extracto: sobran {} L de agua. Hierve {} min más y llegas a la densidad del plan sin perder cerveza.",
                    fijo_texto(diff_gu, 0),
                    texto_js(jmax(0.0, litros_frente_al_plan)),
                    texto_js(minutos_hervor_extra)
                ),
                ..base
            };
        }

        // Falta extracto: con azúcar se llega al plan. Si además sobra agua, primero se evapora.
        let volumen_destino = jmin(volumen_actual_litros, volumen_plan_litros);
        let puntos_faltantes = jmax(
            0.0,
            gu_objetivo * galones(volumen_destino) - extracto_medido,
        );
        let gramos_de = |ppg: f64| redondear_js((puntos_faltantes / ppg) * G_POR_LB);
        let minutos_hervor_extra_con_azucar =
            minutos_para(volumen_actual_litros - volumen_plan_litros);
        let nota_agua = if litros_frente_al_plan > 0.5 {
            format!(
                " Además sobran {} L de agua.",
                texto_js(litros_frente_al_plan)
            )
        } else {
            String::new()
        };

        return ResultadoRescateDensidad {
            diferencia_puntos,
            estado: EstadoRescateDensidad::Baja,
            causa: CausaRescateDensidad::FaltaExtracto,
            gramos_dme_necesarios: gramos_de(PPG_DME),
            gramos_panela_necesarios: gramos_de(PPG_PANELA),
            gramos_dextrosa_necesarios: gramos_de(PPG_DEXTROSA),
            minutos_hervor_extra_con_azucar,
            minutos_hervor_extra,
            litros_perdidos_concentrando,
            og_estimada_sin_corregir,
            diagnostico: format!(
                "Faltan {} puntos ({lectura}). El macerado rindió el {} % del extracto previsto.{nota_agua} Sin corregir, la OG quedará cerca de {}.",
                fijo_texto(diff_gu, 0),
                fijo_texto(extracto_vs_plan_pct, 0),
                fijo_texto(og_estimada_sin_corregir, 3)
            ),
            ..base
        };
    }

    // Densidad más alta de lo esperado: diluir. V_nuevo = V_actual · (GU_medidos / GU_objetivo)
    let litros_agua_dilucion = fijo(jmax(0.0, volumen_concentrado - volumen_actual_litros), 1);
    let falta_agua = fraccion_extracto <= 1.0 + TOLERANCIA_EXTRACTO && litros_frente_al_plan < 0.0;

    let diagnostico = if falta_agua {
        format!(
            "Sobran {} puntos ({lectura}), pero el extracto es el del plan: faltan {} L de agua. Completa con {} L y quedas en el plan.",
            fijo_texto(diff_gu.abs(), 0),
            texto_js(litros_frente_al_plan.abs()),
            texto_js(litros_agua_dilucion)
        )
    } else {
        format!(
            "La eficiencia superó lo previsto por {} puntos ({lectura}; {} % del extracto del plan). Puedes diluir o dejar una cerveza más intensa ({}).",
            fijo_texto(diff_gu.abs(), 0),
            fijo_texto(extracto_vs_plan_pct, 0),
            fijo_texto(og_estimada_sin_corregir, 3)
        )
    };
    ResultadoRescateDensidad {
        diferencia_puntos,
        estado: EstadoRescateDensidad::Alta,
        causa: if falta_agua {
            CausaRescateDensidad::FaltaAgua
        } else {
            CausaRescateDensidad::SobraExtracto
        },
        litros_agua_dilucion,
        og_estimada_sin_corregir,
        diagnostico,
        ..base
    }
}

// ── RESCATE DE TEMPERATURA DE MACERACIÓN ──

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum EstadoRescateTemperatura {
    Fria,
    Caliente,
    Exacta,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ResultadoRescateTemperaturaMash {
    pub diferencia_grados: f64,
    pub estado: EstadoRescateTemperatura,
    pub litros_agua_hirviendo_local: f64,
    pub litros_agua_fria_ambiente: f64,
    /// Cuánto crece el volumen del empaste con la infusión, en %.
    pub aumento_volumen_pct: f64,
    pub instruccion: String,
}

/// Infusión correctiva: V_add = (T_obj − T_actual)·(0.41·G_kg + V_agua_L + C_equipo) / (T_agua − T_obj).
/// `equipo_con_calor`: `None` = false; `capacidad_equipo_kcal_c`: `None` = 0.
#[allow(clippy::too_many_arguments)]
pub fn calcular_rescate_temperatura_maceracion(
    temp_actual_c: f64,
    temp_objetivo_c: f64,
    peso_grano_kg: f64,
    agua_en_macerador_litros: f64,
    punto_ebullicion_local_c: f64,
    temp_agua_ambiente_c: f64,
    equipo_con_calor: Option<bool>,
    capacidad_equipo_kcal_c: Option<f64>,
    sin_lavado: Option<bool>,
) -> ResultadoRescateTemperaturaMash {
    let equipo_con_calor = equipo_con_calor.unwrap_or(false);
    let sin_lavado = sin_lavado.unwrap_or(false);
    let capacidad_equipo_kcal_c = capacidad_equipo_kcal_c.unwrap_or(0.0);
    let diff = fijo(temp_objetivo_c - temp_actual_c, 1);
    let capacidad_calorica_mash =
        0.41 * peso_grano_kg + agua_en_macerador_litros + jmax(0.0, capacidad_equipo_kcal_c);
    let aumento = |litros: f64| {
        if agua_en_macerador_litros > 0.0 {
            redondear_js((litros / agua_en_macerador_litros) * 100.0)
        } else {
            0.0
        }
    };

    if diff.abs() <= 0.3 {
        return ResultadoRescateTemperaturaMash {
            diferencia_grados: 0.0,
            estado: EstadoRescateTemperatura::Exacta,
            litros_agua_hirviendo_local: 0.0,
            litros_agua_fria_ambiente: 0.0,
            aumento_volumen_pct: 0.0,
            instruccion:
                "El empaste está en la temperatura objetivo. Cierra la tapa y conserva el calor."
                    .into(),
        };
    }

    if diff > 0.0 {
        let denom = jmax(4.0, punto_ebullicion_local_c - temp_objetivo_c);
        let litros = fijo(jmax(0.2, (diff * capacidad_calorica_mash) / denom), 1);
        let aumento_volumen_pct = aumento(litros);
        let aviso_volumen = if aumento_volumen_pct > 25.0 {
            " Es mucho volumen: confirma que cabe en el macerador."
        } else {
            ""
        };
        let instruccion = if equipo_con_calor {
            format!(
                "Enciende el fuego suave o la resistencia y revuelve o recircula hasta {} °C. Si no puedes calentar, agrega {} L de agua hirviendo ({} °C) y {}.{aviso_volumen}",
                fijo_texto(temp_objetivo_c, 1),
                texto_js(litros),
                texto_js(punto_ebullicion_local_c),
                if sin_lavado {
                    "hierve unos minutos más para evaporarlos"
                } else {
                    "réstalos del lavado"
                }
            )
        } else {
            format!(
                "Agrega {} L de agua hirviendo ({} °C en tu altitud) mientras revuelves, y {}.{aviso_volumen}",
                texto_js(litros),
                texto_js(punto_ebullicion_local_c),
                if sin_lavado {
                    "hierve unos minutos más para evaporar ese volumen"
                } else {
                    "resta ese volumen del agua de lavado"
                }
            )
        };
        return ResultadoRescateTemperaturaMash {
            diferencia_grados: -diff,
            estado: EstadoRescateTemperatura::Fria,
            litros_agua_hirviendo_local: litros,
            litros_agua_fria_ambiente: 0.0,
            aumento_volumen_pct,
            instruccion,
        };
    }

    let denom = jmax(4.0, temp_objetivo_c - temp_agua_ambiente_c);
    let litros = fijo(jmax(0.2, (diff.abs() * capacidad_calorica_mash) / denom), 1);
    ResultadoRescateTemperaturaMash {
        diferencia_grados: diff.abs(),
        estado: EstadoRescateTemperatura::Caliente,
        litros_agua_hirviendo_local: 0.0,
        litros_agua_fria_ambiente: litros,
        aumento_volumen_pct: aumento(litros),
        instruccion: format!(
            "Agrega {} L de agua fría declorada a {} °C y revuelve 2 minutos. {}",
            texto_js(litros),
            texto_js(temp_agua_ambiente_c),
            if sin_lavado {
                "Como no lavas, hierve unos minutos más para evaporar ese volumen."
            } else {
                "Resta ese volumen del agua de lavado."
            }
        ),
    }
}

#[cfg(test)]
mod pruebas {
    use super::*;

    #[test]
    fn tablas_cargan() {
        assert_eq!(sustituciones_maltas().len(), 6);
        assert_eq!(sustituciones_lupulos().len(), 3);
        let pc = sustituciones_maltas()
            .iter()
            .find(|m| m.id == "pale-chocolate")
            .unwrap();
        assert_eq!(pc.reemplazo_directo.factor_peso, Some(0.7));
        assert!(sustituciones_maltas().iter().all(|m| {
            let suma: f64 = m
                .ensamble_precision
                .componentes
                .iter()
                .map(|c| c.porcentaje)
                .sum();
            (suma - 100.0).abs() < 1e-9
        }));
    }

    #[test]
    fn texto_como_js() {
        assert_eq!(texto_js(5.0), "5");
        assert_eq!(texto_js(-0.0), "0");
        assert_eq!(texto_js(6.1), "6.1");
        assert_eq!(texto_js(1e21), "1e+21");
        assert_eq!(texto_js(1.5e-7), "1.5e-7");
        assert_eq!(fijo_texto(1.0544, 3), "1.054");
        assert_eq!(fijo_texto(2.5, 0), "3");
        assert_eq!(fijo_texto(-0.04, 1), "-0.0");
    }

    /// `util::fijo` toma por empate un producto redondeado (1.0545·1000 = 1054.5 en f64, pero
    /// 1.0545 es 1.05449… y JS da "1.054"). Se arregla en util.rs (ver PORT-planta.md).
    #[test]
    fn empate_falso_de_fijo() {
        assert_eq!(fijo_texto(1.0545, 3), "1.054");
        assert_eq!(fijo(0.15, 1), 0.1);
    }
}
