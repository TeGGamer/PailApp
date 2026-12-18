//! Ajustes de planta con defectos y agua de origen/objetivo. Espejo de `lib/brewing/ajustes-planta.ts`.

use crate::datos;
use crate::tipos::*;
use serde::de::DeserializeOwned;
use serde_json::Value;

pub const ID_AGUA_PROPIA: &str = "propia";
pub const ID_ACIDO_DEFECTO: &str = "lactico-88";
/// Ids válidos de ácido (deben coincidir con `ACIDOS` en ph.ts / ph.rs).
pub const IDS_ACIDO: [&str; 7] = [
    "fosforico-85",
    "fosforico-75",
    "fosforico-10",
    "lactico-88",
    "lactico-80",
    "citrico",
    "citrico-monohidrato",
];

pub fn ajustes_planta_defecto() -> AjustesPlanta {
    AjustesPlanta {
        perfil_origen_id: None,
        perfil_objetivo_id: None,
        sales: None,
        acido_id: ID_ACIDO_DEFECTO.to_string(),
        agua_propia: None,
        vol_co2_objetivo: 2.4,
        temp_camara_fria_c: 3.5,
        temp_max_fermentacion_c: 20.0,
        brix_original: 14.8,
        brix_actual: 6.8,
        factor_wcf: 1.04,
        costo_gas_energia_cop: 32000.0,
        costo_insumos_varios_cop: 18000.0,
        costo_mano_obra_cop: 0.0,
        costo_empaque_unidad330_cop: 1450.0,
        merma_envasado_pct: 8.0,
        litros_embotellar: None,
        azucar_priming: AzucarPriming::Sacarosa,
        temp_botella_c: None,
        tubo_chopera: IdTuboChopera::Vinilo3_16,
        altura_grifo_m: 0.0,
        modo_costos_operativos: ModoCostoOperativo::Lote,
        costos_fijos_mes_cop: 0.0,
        litros_envasados_mes: 200.0,
        formato_levadura: FormatoLevadura::Sobre,
        precio_ladrillo500g_cop: 380000.0,
        usos_levadura: 1.0,
        precio_co2_kg_cop: 10000.0,
        precio_azucar_priming_kg_cop: 4500.0,
        impuesto_consumo_pct: 48.0,
        iva_pct: 19.0,
        pct_costo_objetivo: 24.0,
        precio_pinta_publico_cop: None,
        precio_botella_publico_cop: None,
        presentacion_ca_cl2: None,
        esquema_agua: None,
        canal_venta: None,
        impuesto_bar_pct: None,
        osmosis_pct: None,
        costo_empaque_unidad750_cop: None,
        precio_botella750_publico_cop: None,
        cierre_barriles20: None,
        cierre_barriles30: None,
        cierre_barriles50: None,
        cierre_barriles60: None,
        cierre_usados20: None,
        cierre_usados30: None,
        cierre_usados50: None,
        cierre_usados60: None,
        cierre_formato_estimado: None,
        cierre_botellas330_reales: None,
        cierre_botellas750_reales: None,
    }
}

pub fn agua_propia_defecto() -> PerfilIonicoAgua {
    PerfilIonicoAgua {
        id: ID_AGUA_PROPIA.into(),
        nombre: "Mi reporte de agua".into(),
        descripcion: "Valores del análisis de laboratorio de tu propia fuente.".into(),
        ca: 14.0,
        mg: 3.0,
        na: 6.0,
        so4: 12.0,
        cl: 10.0,
        hco3: 42.0,
        ph_base: 7.2,
    }
}

/// Sales guardadas por versiones anteriores (campo acidoLactico88Ml). Igual que `normalizarSales`.
fn normalizar_sales(v: Option<&Value>) -> Option<SalesAguaGramos> {
    let o = v?.as_object()?;
    let n = |clave: &str| -> Option<f64> { o.get(clave).and_then(Value::as_f64).filter(|x| x.is_finite()) };
    let pos = |x: Option<f64>| x.map(|x| x.max(0.0)).unwrap_or(0.0);
    Some(SalesAguaGramos {
        yeso_ca_so4: pos(n("yesoCaSO4")),
        cloruro_ca_cl2: pos(n("cloruroCaCl2")),
        epsom_mg_so4: pos(n("epsomMgSO4")),
        bicarbonato_na_hco3: pos(n("bicarbonatoNaHCO3")),
        acido_ml: pos(n("acidoMl").or_else(|| n("acidoLactico88Ml"))),
    })
}

/// Sobrescribe `destino` con el valor guardado si existe y tiene el tipo correcto.
fn tomar<T: DeserializeOwned>(planta: &PlantaParcial, clave: &str, destino: &mut T) {
    if let Some(v) = planta.get(clave) {
        if let Ok(x) = serde_json::from_value::<T>(v.clone()) {
            *destino = x;
        }
    }
}

/// `ajustesPlantaDe`: ajustes guardados en la receta con los defectos rellenados.
pub fn ajustes_planta_de(receta: &RecetaCervecera) -> AjustesPlanta {
    let mut a = ajustes_planta_defecto();
    let vacio = PlantaParcial::new();
    let p = receta.planta.as_ref().unwrap_or(&vacio);
    tomar(p, "perfilOrigenId", &mut a.perfil_origen_id);
    tomar(p, "perfilObjetivoId", &mut a.perfil_objetivo_id);
    tomar(p, "aguaPropia", &mut a.agua_propia);
    tomar(p, "volCo2Objetivo", &mut a.vol_co2_objetivo);
    tomar(p, "tempCamaraFriaC", &mut a.temp_camara_fria_c);
    tomar(p, "tempMaxFermentacionC", &mut a.temp_max_fermentacion_c);
    tomar(p, "brixOriginal", &mut a.brix_original);
    tomar(p, "brixActual", &mut a.brix_actual);
    tomar(p, "factorWcf", &mut a.factor_wcf);
    tomar(p, "costoGasEnergiaCop", &mut a.costo_gas_energia_cop);
    tomar(p, "costoInsumosVariosCop", &mut a.costo_insumos_varios_cop);
    tomar(p, "costoManoObraCop", &mut a.costo_mano_obra_cop);
    tomar(p, "costoEmpaqueUnidad330Cop", &mut a.costo_empaque_unidad330_cop);
    tomar(p, "mermaEnvasadoPct", &mut a.merma_envasado_pct);
    tomar(p, "litrosEmbotellar", &mut a.litros_embotellar);
    tomar(p, "azucarPriming", &mut a.azucar_priming);
    tomar(p, "tempBotellaC", &mut a.temp_botella_c);
    tomar(p, "tuboChopera", &mut a.tubo_chopera);
    tomar(p, "alturaGrifoM", &mut a.altura_grifo_m);
    tomar(p, "modoCostosOperativos", &mut a.modo_costos_operativos);
    tomar(p, "costosFijosMesCop", &mut a.costos_fijos_mes_cop);
    tomar(p, "litrosEnvasadosMes", &mut a.litros_envasados_mes);
    tomar(p, "formatoLevadura", &mut a.formato_levadura);
    tomar(p, "precioLadrillo500gCop", &mut a.precio_ladrillo500g_cop);
    tomar(p, "usosLevadura", &mut a.usos_levadura);
    tomar(p, "precioCo2KgCop", &mut a.precio_co2_kg_cop);
    tomar(p, "precioAzucarPrimingKgCop", &mut a.precio_azucar_priming_kg_cop);
    tomar(p, "impuestoConsumoPct", &mut a.impuesto_consumo_pct);
    tomar(p, "ivaPct", &mut a.iva_pct);
    tomar(p, "pctCostoObjetivo", &mut a.pct_costo_objetivo);
    tomar(p, "precioPintaPublicoCop", &mut a.precio_pinta_publico_cop);
    tomar(p, "precioBotellaPublicoCop", &mut a.precio_botella_publico_cop);
    tomar(p, "presentacionCaCl2", &mut a.presentacion_ca_cl2);
    tomar(p, "esquemaAgua", &mut a.esquema_agua);
    tomar(p, "canalVenta", &mut a.canal_venta);
    tomar(p, "impuestoBarPct", &mut a.impuesto_bar_pct);
    tomar(p, "osmosisPct", &mut a.osmosis_pct);
    tomar(p, "costoEmpaqueUnidad750Cop", &mut a.costo_empaque_unidad750_cop);
    tomar(p, "precioBotella750PublicoCop", &mut a.precio_botella750_publico_cop);
    tomar(p, "cierreBarriles20", &mut a.cierre_barriles20);
    tomar(p, "cierreBarriles30", &mut a.cierre_barriles30);
    tomar(p, "cierreBarriles50", &mut a.cierre_barriles50);
    tomar(p, "cierreBarriles60", &mut a.cierre_barriles60);
    tomar(p, "cierreUsados20", &mut a.cierre_usados20);
    tomar(p, "cierreUsados30", &mut a.cierre_usados30);
    tomar(p, "cierreUsados50", &mut a.cierre_usados50);
    tomar(p, "cierreUsados60", &mut a.cierre_usados60);
    tomar(p, "cierreFormatoEstimado", &mut a.cierre_formato_estimado);
    tomar(p, "cierreBotellas330Reales", &mut a.cierre_botellas330_reales);
    tomar(p, "cierreBotellas750Reales", &mut a.cierre_botellas750_reales);
    a.sales = normalizar_sales(p.get("sales"));
    a.acido_id = p
        .get("acidoId")
        .and_then(Value::as_str)
        .filter(|id| IDS_ACIDO.contains(id))
        .unwrap_or(ID_ACIDO_DEFECTO)
        .to_string();
    a
}

/// `aguaOrigenDe`: la elegida, el reporte propio, o la del acueducto de la zona.
pub fn agua_origen_de(receta: &RecetaCervecera) -> PerfilIonicoAgua {
    let planta = ajustes_planta_de(receta);
    if planta.perfil_origen_id.as_deref() == Some(ID_AGUA_PROPIA) {
        return planta.agua_propia.unwrap_or_else(agua_propia_defecto);
    }
    let id = planta
        .perfil_origen_id
        .unwrap_or_else(|| datos::zona_por_id(&receta.zona_id).perfil_agua_id.clone());
    let perfiles = datos::perfiles_agua_origen();
    perfiles.iter().find(|p| p.id == id).unwrap_or(&perfiles[0]).clone()
}

/// `perfilAguaDelEstilo`: el perfil que sugiere el estilo de la receta.
pub fn perfil_agua_del_estilo(receta: &RecetaCervecera) -> PerfilIonicoAgua {
    let estilos = datos::estilos();
    let estilo = estilos.iter().find(|e| e.id == receta.estilo_id).unwrap_or(&estilos[0]);
    let perfiles = datos::perfiles_agua_objetivo();
    perfiles
        .iter()
        .find(|p| p.id == estilo.perfil_agua_objetivo_id)
        .unwrap_or(&perfiles[0])
        .clone()
}

/// `aguaObjetivoDe`: el elegido o el sugerido por el estilo. Un agua famosa (lote 4) lleva el pH
/// del macerado del estilo.
pub fn agua_objetivo_de(receta: &RecetaCervecera) -> PerfilIonicoAgua {
    let planta = ajustes_planta_de(receta);
    let del_estilo = perfil_agua_del_estilo(receta);
    let Some(id) = planta.perfil_objetivo_id else {
        return del_estilo;
    };
    if let Some(famosa) = datos::aguas_famosas().iter().find(|p| p.id == id) {
        return PerfilIonicoAgua { ph_base: del_estilo.ph_base, ..famosa.clone() };
    }
    let perfiles = datos::perfiles_agua_objetivo();
    perfiles.iter().find(|p| p.id == id).unwrap_or(&perfiles[0]).clone()
}
