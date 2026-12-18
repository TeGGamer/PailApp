//! Punto de entrada único del motor: `calcular(funcion, entrada)` con JSON.
//!
//! Lo usan la capa WebAssembly (`wasm.rs`) y las pruebas `tests/despacho.rs`, que pasan por aquí
//! todos los vectores del motor TS. Los nombres de función y de argumentos son los del TS.

use crate::tipos::*;
use crate::{agua, ajuste_agua, alquimista, cierre_lote, ph, planta, receta};
use serde::de::DeserializeOwned;
use serde::Serialize;
use serde_json::Value;
use std::collections::BTreeMap;

type Resultado = Result<Value, String>;

fn arg<T: DeserializeOwned>(e: &Value, clave: &str) -> Result<T, String> {
    serde_json::from_value(e.get(clave).cloned().unwrap_or(Value::Null)).map_err(|err| format!("argumento «{clave}»: {err}"))
}

/// Argumento opcional: ausente o null → None.
fn opc<T: DeserializeOwned>(e: &Value, clave: &str) -> Result<Option<T>, String> {
    match e.get(clave) {
        None | Some(Value::Null) => Ok(None),
        Some(_) => arg(e, clave).map(Some),
    }
}

/// Número que en JS puede llegar como null (NaN o Infinity serializados).
fn num(e: &Value, clave: &str) -> f64 {
    e.get(clave).and_then(Value::as_f64).unwrap_or(f64::NAN)
}

fn json<T: Serialize>(x: T) -> Resultado {
    serde_json::to_value(x).map_err(|e| e.to_string())
}

fn acido(v: &Value) -> &'static ph::AcidoCervecero {
    ph::obtener_acido(v.get("id").and_then(Value::as_str))
}

/// Calcula `funcion` con los argumentos de `entrada` (objeto JSON con nombres del TS).
pub fn calcular(funcion: &str, e: &Value) -> Resultado {
    match funcion {
        // ── receta (calculos.ts) ──
        "razonTasaIsomerizacion" => json(receta::razon_tasa_isomerizacion(arg(e, "tempC")?)),
        "alcoholBallingHall" => json(receta::alcohol_balling_hall(arg(e, "og")?, arg(e, "fg")?)),
        "maceradorRobaCalor" => json(receta::macerador_roba_calor(arg(e, "equipo")?)),
        "calcularFisicaAltitud" => json(receta::calcular_fisica_altitud(&arg::<receta::EntradaAltitud>(e, "receta")?)),
        "capacidadTermicaMacerador" => {
            json(receta::capacidad_termica_macerador(&arg::<receta::EntradaMacerador>(e, "receta")?))
        }
        "calcularTermodinamicaYAgua" => {
            let r: RecetaCervecera = arg(e, "receta")?;
            json(receta::calcular_termodinamica_y_agua(&r, &arg(e, "fisica")?))
        }
        "calcularMetricasReceta" => {
            let r: RecetaCervecera = arg(e, "receta")?;
            json(receta::calcular_metricas_receta(&r, &arg(e, "fisica")?, &arg(e, "agua")?))
        }
        "calcularTodo" => json(receta::calcular_todo(&arg(e, "receta")?)),
        "minutosWhirlpoolEfectivos" => json(receta::minutos_whirlpool_efectivos(&arg(e, "receta")?)),
        "aplicarCompensacionAltitud" => {
            let r: RecetaCervecera = arg(e, "receta")?;
            let metricas = e.get("metricas").cloned().unwrap_or(Value::Null);
            let mapa: BTreeMap<String, f64> = arg(&metricas, "gramosCompensacionAltitud")?;
            json(receta::aplicar_compensacion_altitud(&r, &mapa))
        }
        "quitarCompensacionAltitud" => {
            json(receta::quitar_compensacion_altitud(&arg::<receta::LupulosYCompensacion>(e, "receta")?))
        }
        "escalarReceta" => {
            let r: RecetaCervecera = arg(e, "receta")?;
            let mut salida = serde_json::to_value(receta::escalar_receta(
                &r,
                arg(e, "volumenNuevoLitros")?,
                arg(e, "opciones")?,
            ))
            .map_err(|err| err.to_string())?;
            // TS escribe `compensacionAltitud: null` al escalar
            if let Some(o) = salida.as_object_mut() {
                o.entry("compensacionAltitud").or_insert(Value::Null);
            }
            Ok(salida)
        }

        // ── pH (ph.ts) ──
        "obtenerAcido" => json(ph::obtener_acido(e.get("id").and_then(Value::as_str))),
        "equivalentesPorMol" => json(ph::equivalentes_por_mol(&arg::<Vec<f64>>(e, "pKa")?, num(e, "ph"))),
        "meqDeAcido" => json(ph::meq_de_acido(acido(&e["acido"]), num(e, "cantidad"), num(e, "phFinal"))),
        "cantidadDeAcido" => json(ph::cantidad_de_acido(acido(&e["acido"]), num(e, "meq"), num(e, "phFinal"))),
        "convertirDosisAcido" => json(ph::convertir_dosis_acido(
            acido(&e["de"]),
            num(e, "cantidad"),
            acido(&e["a"]),
            num(e, "phFinal"),
        )),
        "meqDeMaltaAcidulada" => json(ph::meq_de_malta_acidulada(num(e, "kg"), num(e, "phFinal"))),
        "kgMaltaAciduladaParaMeq" => json(ph::kg_malta_acidulada_para_meq(num(e, "meq"), num(e, "phFinal"))),
        "perfilAcidezMalta" => json(ph::perfil_acidez_malta(&arg::<ItemFermentableReceta>(e, "item")?)),
        "acidezDelGrano" => json(ph::acidez_del_grano(&arg::<Vec<ItemFermentableReceta>>(e, "fermentables")?)),
        "estimarPhEmpaste" => {
            let p = e.get("params").cloned().unwrap_or(Value::Null);
            let acidez: ph::AcidezGrano = arg(&p, "acidez")?;
            json(ph::estimar_ph_empaste(&ph::ParamsPhEmpaste {
                acidez: &acidez,
                alcalinidad_residual_ppm: num(&p, "alcalinidadResidualPpm"),
                litros_empaste: num(&p, "litrosEmpaste"),
                acido: acido(&p["acido"]),
                cantidad_acido_empaste: num(&p, "cantidadAcidoEmpaste"),
            }))
        }
        "meqParaAcidificarAgua" => json(ph::meq_para_acidificar_agua(
            num(e, "litros"),
            num(e, "alcalinidadPpmCaCO3"),
            num(e, "phInicial"),
            num(e, "phObjetivo"),
        )),
        "phA25C" => json(ph::ph_a25c(num(e, "phMedido"), num(e, "tempMuestraC"), arg(e, "contexto")?)),
        "platoDeDensidad" => json(ph::plato_de_densidad(num(e, "sg"))),
        "corregirPhMedido" => json(ph::corregir_ph_medido(&arg::<ph::EntradaCorrectorPh>(e, "e")?)),

        // ── agua (agua.ts) ──
        "presentacionCaCl2Valida" => json(agua::presentacion_ca_cl2_valida(e.get("p").and_then(Value::as_str))),
        "aportesSales" => {
            let p: Option<PresentacionCaCl2> = opc(e, "presentacion")?;
            json(agua::aportes_sales(p.unwrap_or(PresentacionCaCl2::Dihidrato)))
        }
        "alcalinidadDeHco3" => json(agua::alcalinidad_de_hco3(num(e, "hco3"))),
        "migrarSalesAgua" => json(agua::migrar_sales_agua(
            &arg::<SalesAguaGramos>(e, "sales")?,
            opc(e, "esquema")?,
            num(e, "fraccionEmpaste"),
        )),
        "acidoParaLavado" => {
            let origen: PerfilIonicoAgua = arg(e, "origen")?;
            let ph_objetivo: Option<f64> = opc(e, "phObjetivo")?;
            let acido_id = e.get("acidoId").and_then(Value::as_str).unwrap_or(ph::ID_ACIDO_DEFECTO);
            json(agua::acido_para_lavado(
                &origen,
                num(e, "litrosLavado"),
                acido_id,
                ph_objetivo.unwrap_or(ph::PH_LAVADO_OBJETIVO),
            ))
        }
        "calcularQuimicaAgua" => json(agua::calcular_quimica_agua(&arg::<agua::EntradaQuimicaAgua>(e, "e")?)),
        "autocalcularSalesParaObjetivo" => {
            let objetivo: PerfilIonicoAgua = arg(e, "objetivo")?;
            json(agua::autocalcular_sales_para_objetivo(&objetivo, &arg(e, "entrada")?))
        }

        // ── agua objetivo y ajuste (ajuste-agua.ts, lote 4) ──
        "mezclarConOsmosis" => {
            let origen: PerfilIonicoAgua = arg(e, "origen")?;
            json(ajuste_agua::mezclar_con_osmosis(&origen, e.get("pct").and_then(Value::as_f64)))
        }
        "metaPuntoDulce" => json(ajuste_agua::meta_punto_dulce(&arg::<ajuste_agua::EntradaPuntoDulce>(e, "e")?)),
        "sugerirDilucion" => json(ajuste_agua::sugerir_dilucion(&arg::<ajuste_agua::EntradaDilucion>(e, "e")?)),

        // ── planta (planta.ts) ──
        "volumenesCo2EnEquilibrio" => {
            json(planta::volumenes_co2_en_equilibrio(arg(e, "psiAbs")?, arg(e, "tempC")?))
        }
        "psiAbsParaVolumenes" => json(planta::psi_abs_para_volumenes(arg(e, "volumenes")?, arg(e, "tempC")?)),
        "calcularCarbonatacionAltura" => {
            let fisica: FisicaAltitud = arg(e, "fisica")?;
            let opciones: planta::OpcionesCarbonatacion = opc(e, "opciones")?.unwrap_or_default();
            json(planta::calcular_carbonatacion_altura(
                arg(e, "volumenesCo2Objetivo")?,
                arg(e, "tempCamaraFriaC")?,
                arg(e, "tempFermentacionMaxC")?,
                arg(e, "litrosEmbotellados")?,
                &fisica,
                &opciones,
            ))
        }
        "litrosEnvasadosDe" => {
            json(planta::litros_envasados_de(arg(e, "volumenFinalLitros")?, arg(e, "mermaEnvasadoPct")?))
        }
        "litrosParaEmbotellar" => json(planta::litros_para_embotellar(
            arg(e, "volumenFinalLitros")?,
            arg(e, "mermaEnvasadoPct")?,
            opc(e, "litrosEmbotellarManual")?,
        )),
        "corregirRefractometro" => json(planta::corregir_refractometro(
            arg(e, "brixOriginal")?,
            arg(e, "brixActual")?,
            opc(e, "factorCorreccionMosto")?,
        )),
        "densidadDesdeBrix" => json(planta::densidad_desde_brix(
            arg(e, "brix")?,
            opc(e, "factorCorreccionMosto")?,
        )),
        "corregirDensimetroPorTemperatura" => json(planta::corregir_densimetro_por_temperatura(
            arg(e, "densidadLeida")?,
            arg(e, "tempMuestraC")?,
            opc(e, "tempCalibracionC")?,
        )),
        "desglosarPrecioPublico" => json(planta::desglosar_precio_publico(
            arg(e, "precioPublicoCop")?,
            arg(e, "costoCop")?,
            &arg(e, "imp")?,
        )),
        "precioPublicoSugerido" => json(planta::precio_publico_sugerido(
            arg(e, "costoCop")?,
            arg(e, "pctCostoObjetivo")?,
            &arg(e, "imp")?,
            opc(e, "multiplo")?,
        )),
        "calcularCosteoLote" => {
            let r: RecetaCervecera = arg(e, "receta")?;
            json(planta::calcular_costeo_lote(&r, &arg(e, "parametros")?))
        }

        // ── cierre de lote (cierre-lote.ts) ──
        "calcularCierreLote" => json(cierre_lote::calcular_cierre_lote(&arg(e, "entrada")?)),

        // ── rescates (alquimista-datos.ts) ──
        "calcularRescateDensidadPreHervor" => json(alquimista::calcular_rescate_densidad_pre_hervor(
            arg(e, "densidadCorregida")?,
            arg(e, "densidadObjetivo")?,
            arg(e, "volumenActualLitros")?,
            arg(e, "tasaEvaporacionLh")?,
            arg(e, "ogObjetivoReceta")?,
            opc(e, "volumenPlanLitros")?,
            opc(e, "volumenPostHervorPlanLitros")?,
        )),
        "calcularRescateTemperaturaMaceracion" => json(alquimista::calcular_rescate_temperatura_maceracion(
            arg(e, "tempActualC")?,
            arg(e, "tempObjetivoC")?,
            arg(e, "pesoGranoKg")?,
            arg(e, "aguaEnMaceradorLitros")?,
            arg(e, "puntoEbullicionLocalC")?,
            arg(e, "tempAguaAmbienteC")?,
            opc(e, "equipoConCalor")?,
            opc(e, "capacidadEquipoKcalC")?,
            opc(e, "sinLavado")?,
        )),

        _ => Err(format!("función desconocida: {funcion}")),
    }
}

/// Versión del motor (para mostrar en la app y en los informes).
pub const VERSION: &str = env!("CARGO_PKG_VERSION");
