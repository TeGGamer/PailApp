//! Tipos del dominio, espejo de `lib/brewing/types.ts`.
//!
//! Se serializan en camelCase para que JavaScript los lea igual que antes.
//! Los campos opcionales de TS son `Option` con `#[serde(default)]`; los nulos explícitos también.

use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ZonaCervecera {
    pub id: String,
    pub nombre: String,
    pub region: String,
    pub altitud_metros: f64,
    pub temp_ambiente_grados: f64,
    pub perfil_agua_id: String,
    pub nota_termica: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct FisicaAltitud {
    pub altitud_metros: f64,
    pub temp_ambiente_grados: f64,
    pub punto_ebullicion_c: f64,
    pub presion_kpa: f64,
    pub presion_psi_abs: f64,
    pub delta_psi_manometro: f64,
    pub factor_isomerizacion_lupulo: f64,
    pub razon_tasa_isomerizacion: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PerfilIonicoAgua {
    pub id: String,
    pub nombre: String,
    pub descripcion: String,
    pub ca: f64,
    pub mg: f64,
    pub na: f64,
    pub so4: f64,
    pub cl: f64,
    pub hco3: f64,
    pub ph_base: f64,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Hash)]
#[serde(rename_all = "kebab-case")]
pub enum CategoriaFermentable {
    Base,
    Caramelo,
    Tostada,
    Adjunto,
    Azucar,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct InsumoFermentableCatalogo {
    pub id: String,
    pub nombre: String,
    pub proveedor: String,
    pub categoria: CategoriaFermentable,
    pub ppg: f64,
    pub lovibond: f64,
    pub costo_kg_cop: f64,
    pub nota_sensorial: String,
    /// La levadura de cerveza no lo fermenta (lactosa, maltodextrina): queda entero en la FG.
    #[serde(default)]
    pub no_fermentable: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ItemFermentableReceta {
    pub id: String,
    pub insumo_id: String,
    pub nombre: String,
    pub categoria: CategoriaFermentable,
    pub kg: f64,
    pub ppg: f64,
    pub lovibond: f64,
    pub costo_kg_cop: f64,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Hash)]
#[serde(rename_all = "lowercase")]
pub enum UsoLupulo {
    Hervor,
    Fwh,
    Whirlpool,
    Dryhop,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct InsumoLupuloCatalogo {
    pub id: String,
    pub nombre: String,
    pub alfa_acidos: f64,
    pub origen: String,
    pub perfil: String,
    pub costo_kg_cop: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ItemLupuloReceta {
    pub id: String,
    pub insumo_id: String,
    pub nombre: String,
    pub gramos: f64,
    pub alfa_acidos: f64,
    pub minutos: f64,
    pub uso: UsoLupulo,
    pub costo_kg_cop: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct InsumoLevaduraCatalogo {
    pub id: String,
    pub nombre: String,
    pub laboratorio: String,
    pub atenuacion_pct: f64,
    pub temp_min_c: f64,
    pub temp_max_c: f64,
    /// "Baja" | "Media" | "Alta" | "Muy alta"
    pub floculacion: String,
    pub perfil: String,
    pub costo_sobre_cop: f64,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Hash)]
#[serde(rename_all = "kebab-case")]
pub enum TipoEquipoMacerador {
    OllaAcero,
    Keggle,
    NeveraAislada,
    AllInOne,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct EstiloBjcpReferencia {
    pub id: String,
    pub codigo_bjcp: String,
    pub nombre: String,
    pub og_min: f64,
    pub og_max: f64,
    pub fg_min: f64,
    pub fg_max: f64,
    pub ibu_min: f64,
    pub ibu_max: f64,
    pub srm_min: f64,
    pub srm_max: f64,
    pub abv_min: f64,
    pub abv_max: f64,
    pub bugu_ideal: f64,
    pub perfil_agua_objetivo_id: String,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Hash)]
#[serde(rename_all = "kebab-case")]
pub enum AzucarPriming {
    Sacarosa,
    Dextrosa,
    Panela,
    Miel,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Hash)]
#[serde(rename_all = "kebab-case")]
pub enum IdTuboChopera {
    #[serde(rename = "vinilo-3-16")]
    Vinilo3_16,
    #[serde(rename = "vinilo-1-4")]
    Vinilo1_4,
    #[serde(rename = "vinilo-5-16")]
    Vinilo5_16,
    #[serde(rename = "vinilo-3-8")]
    Vinilo3_8,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Hash)]
#[serde(rename_all = "kebab-case")]
pub enum ModoCostoOperativo {
    Lote,
    Litro,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Hash)]
#[serde(rename_all = "kebab-case")]
pub enum FormatoLevadura {
    Sobre,
    Ladrillo,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Hash)]
#[serde(rename_all = "kebab-case")]
pub enum PresentacionCaCl2 {
    Dihidrato,
    Anhidro,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Hash)]
#[serde(rename_all = "kebab-case")]
pub enum ModoMacerado {
    Lavado,
    SinLavado,
}

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SalesAguaGramos {
    #[serde(rename = "yesoCaSO4")]
    pub yeso_ca_so4: f64,
    #[serde(rename = "cloruroCaCl2")]
    pub cloruro_ca_cl2: f64,
    #[serde(rename = "epsomMgSO4")]
    pub epsom_mg_so4: f64,
    #[serde(rename = "bicarbonatoNaHCO3")]
    pub bicarbonato_na_hco3: f64,
    /// ml (o g si es cítrico) del ácido elegido. Desde esquema de agua 2: solo el del empaste.
    pub acido_ml: f64,
}

/// Ajustes de planta resueltos (con defectos aplicados). Espejo de `AjustesPlanta`.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AjustesPlanta {
    pub perfil_origen_id: Option<String>,
    pub perfil_objetivo_id: Option<String>,
    pub sales: Option<SalesAguaGramos>,
    pub acido_id: String,
    pub agua_propia: Option<PerfilIonicoAgua>,
    pub vol_co2_objetivo: f64,
    pub temp_camara_fria_c: f64,
    pub temp_max_fermentacion_c: f64,
    pub brix_original: f64,
    pub brix_actual: f64,
    pub factor_wcf: f64,
    pub costo_gas_energia_cop: f64,
    pub costo_insumos_varios_cop: f64,
    pub costo_mano_obra_cop: f64,
    pub costo_empaque_unidad330_cop: f64,
    pub merma_envasado_pct: f64,
    pub litros_embotellar: Option<f64>,
    pub azucar_priming: AzucarPriming,
    pub temp_botella_c: Option<f64>,
    pub tubo_chopera: IdTuboChopera,
    pub altura_grifo_m: f64,
    pub modo_costos_operativos: ModoCostoOperativo,
    pub costos_fijos_mes_cop: f64,
    pub litros_envasados_mes: f64,
    pub formato_levadura: FormatoLevadura,
    pub precio_ladrillo500g_cop: f64,
    pub usos_levadura: f64,
    pub precio_co2_kg_cop: f64,
    pub precio_azucar_priming_kg_cop: f64,
    pub impuesto_consumo_pct: f64,
    pub iva_pct: f64,
    pub pct_costo_objetivo: f64,
    pub precio_pinta_publico_cop: Option<f64>,
    pub precio_botella_publico_cop: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub presentacion_ca_cl2: Option<PresentacionCaCl2>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub esquema_agua: Option<f64>,
    /// Dónde se vende ("taproom" o "bar"); sin guardar, la interfaz asume taproom.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub canal_venta: Option<crate::planta::CanalVenta>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub impuesto_bar_pct: Option<f64>,
    /// % del agua del lote que es ósmosis o destilada (lote 4). Sin valor = solo tu agua.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub osmosis_pct: Option<f64>,
    #[serde(default, rename = "costoEmpaqueUnidad750Cop", skip_serializing_if = "Option::is_none")]
    pub costo_empaque_unidad750_cop: Option<f64>,
    #[serde(default, rename = "precioBotella750PublicoCop", skip_serializing_if = "Option::is_none")]
    pub precio_botella750_publico_cop: Option<f64>,
    #[serde(default, rename = "cierreBarriles20", skip_serializing_if = "Option::is_none")]
    pub cierre_barriles20: Option<f64>,
    #[serde(default, rename = "cierreBarriles30", skip_serializing_if = "Option::is_none")]
    pub cierre_barriles30: Option<f64>,
    #[serde(default, rename = "cierreBarriles50", skip_serializing_if = "Option::is_none")]
    pub cierre_barriles50: Option<f64>,
    #[serde(default, rename = "cierreBarriles60", skip_serializing_if = "Option::is_none")]
    pub cierre_barriles60: Option<f64>,
    #[serde(default, rename = "cierreUsados20", skip_serializing_if = "Option::is_none")]
    pub cierre_usados20: Option<f64>,
    #[serde(default, rename = "cierreUsados30", skip_serializing_if = "Option::is_none")]
    pub cierre_usados30: Option<f64>,
    #[serde(default, rename = "cierreUsados50", skip_serializing_if = "Option::is_none")]
    pub cierre_usados50: Option<f64>,
    #[serde(default, rename = "cierreUsados60", skip_serializing_if = "Option::is_none")]
    pub cierre_usados60: Option<f64>,
    #[serde(default, rename = "cierreFormatoEstimado", skip_serializing_if = "Option::is_none")]
    pub cierre_formato_estimado: Option<String>,
    #[serde(default, rename = "cierreBotellas330Reales", skip_serializing_if = "Option::is_none")]
    pub cierre_botellas330_reales: Option<f64>,
    #[serde(default, rename = "cierreBotellas750Reales", skip_serializing_if = "Option::is_none")]
    pub cierre_botellas750_reales: Option<f64>,
}

/// `Partial<AjustesPlanta>` tal como se guarda en la receta. Los valores se leen sin validar
/// (`serde_json::Value`) y `ajustes::ajustes_planta_de` los resuelve con defectos.
pub type PlantaParcial = serde_json::Map<String, serde_json::Value>;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CorreccionLote {
    pub id: String,
    pub fecha: String,
    pub texto: String,
}

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq, Eq, Hash)]
#[serde(rename_all = "lowercase")]
pub enum FamiliaLevaduraPropia {
    #[default]
    Ale,
    Lager,
    Kveik,
}

fn defecto_atenuacion_propia() -> f64 {
    75.0
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct LevaduraPropia {
    #[serde(default)]
    pub nombre: String,
    #[serde(default)]
    pub familia: FamiliaLevaduraPropia,
    #[serde(default = "defecto_atenuacion_propia")]
    pub atenuacion_pct: f64,
    #[serde(default, rename = "tempMinC")]
    pub temp_min_c: f64,
    #[serde(default, rename = "tempMaxC")]
    pub temp_max_c: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct RecetaCervecera {
    pub id: String,
    pub nombre: String,
    pub subtitulo: String,
    pub estilo_id: String,
    pub estilo_nombre: String,
    pub zona_id: String,
    pub altitud_manual_m: f64,
    pub temp_ambiente_manual_c: f64,
    pub volumen_final_litros: f64,
    pub eficiencia_brewhouse_pct: f64,
    pub tiempo_hervor_min: f64,
    pub relacion_empaste_lkg: f64,
    pub temp_maceracion_objetivo_c: f64,
    pub temp_grano_personalizada_c: Option<f64>,
    pub equipo_macerador: TipoEquipoMacerador,
    pub absorcion_grano_lkg: f64,
    pub espacio_muerto_litros: f64,
    pub tasa_evaporacion_base_lh: f64,
    pub perdida_trub_litros: f64,
    pub fermentables: Vec<ItemFermentableReceta>,
    pub lupulos: Vec<ItemLupuloReceta>,
    pub levadura_id: String,
    #[serde(default, rename = "levaduraPropia", skip_serializing_if = "Option::is_none")]
    pub levadura_propia: Option<LevaduraPropia>,
    pub sobres_levadura: f64,
    /// FormaVaso | "auto"
    pub forma_vaso_override: String,
    pub notas_cervecero: String,
    pub actualizada_en: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub temp_whirlpool_c: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub compensacion_altitud: Option<BTreeMap<String, f64>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub planta: Option<PlantaParcial>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub minutos_whirlpool: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub modo_macerado: Option<ModoMacerado>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub masa_macerador_kg: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub macerador_precalentado: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub absorcion_dry_hop_lkg: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub correcciones_lote: Option<Vec<CorreccionLote>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub esquema: Option<f64>,
    /// Foto del último escalado (área receta). Se lee sin validar: `receta::escalar_receta` la revisa.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub escalado: Option<serde_json::Value>,
}
