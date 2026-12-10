//! Agua objetivo y ajuste (lote 4 del paso global). Espejo de `lib/brewing/ajuste-agua.ts`.
//!
//! - Dilución con ósmosis (`mezclar_con_osmosis`, `sugerir_dilucion`): las sales solo suman iones.
//! - «Punto dulce» (`meta_punto_dulce`): pH 5.2–5.6, calcio 50–150, la proporción sulfato/cloruro
//!   del objetivo y lo más cerca posible sin pasar los máximos.
//!
//! El TS no enruta estas funciones al WASM (el motor compilado de antes no las conoce): este
//! módulo las reproduce y se prueba con `motor/pruebas/vectores/ajuste-agua.json`.

use crate::agua::{aportes_sales, CALCIO_MINIMO_PPM, EPSOM_MAX_G_L, LIMITES_IONES};
use crate::ajustes::{agua_origen_de, ajustes_planta_de};
use crate::datos;
use crate::ph::{max_js, min_js, num_js, PH_EMPASTE_SANO_MAX, PH_EMPASTE_SANO_MIN};
use crate::tipos::{PerfilIonicoAgua, PresentacionCaCl2, RecetaCervecera};
use crate::util::redondear_js;
use serde::{Deserialize, Serialize};

/// Calcio máximo del punto dulce.
pub const CALCIO_MAXIMO_PPM: f64 = 150.0;
/// Margen al subir hasta el calcio mínimo (las sales se pesan redondeadas a 0.1 g).
const MARGEN_CALCIO_PESADA: f64 = 1.0;

fn r1(x: f64) -> f64 {
    redondear_js(x * 10.0) / 10.0
}

/// `Math.min(max, Math.max(min, x))` de JS.
fn acotar_js(x: f64, min: f64, max: f64) -> f64 {
    min_js(max, max_js(min, x))
}

/// Agua de ósmosis del catálogo (`osmosis-inversa`).
pub fn agua_osmosis() -> &'static PerfilIonicoAgua {
    datos::perfiles_agua_origen()
        .iter()
        .find(|p| p.id == "osmosis-inversa")
        .expect("falta osmosis-inversa en perfiles-agua-origen.json")
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum IonAjustable {
    Ca,
    Mg,
    Na,
    So4,
    Cl,
}

pub const IONES_AJUSTABLES: [IonAjustable; 5] =
    [IonAjustable::Ca, IonAjustable::Mg, IonAjustable::Na, IonAjustable::So4, IonAjustable::Cl];

fn ion_de(p: &PerfilIonicoAgua, ion: IonAjustable) -> f64 {
    match ion {
        IonAjustable::Ca => p.ca,
        IonAjustable::Mg => p.mg,
        IonAjustable::Na => p.na,
        IonAjustable::So4 => p.so4,
        IonAjustable::Cl => p.cl,
    }
}

/* ───────── Dilución ───────── */

/// `pctOsmosisValido`: entero de 0 a 100 (lo que no es número, 0).
pub fn pct_osmosis_valido(x: Option<f64>) -> f64 {
    match x {
        Some(v) if v.is_finite() => redondear_js(acotar_js(v, 0.0, 100.0)),
        _ => 0.0,
    }
}

/// `mezclarConOsmosis`: tu agua con `pct` % de ósmosis. Con 0 % devuelve la misma agua.
pub fn mezclar_con_osmosis(origen: &PerfilIonicoAgua, pct: Option<f64>) -> PerfilIonicoAgua {
    let p = pct_osmosis_valido(pct);
    if p == 0.0 {
        return origen.clone();
    }
    let f = p / 100.0;
    let ro = agua_osmosis();
    let mezcla = |a: f64, b: f64| r1(a * (1.0 - f) + b * f);
    PerfilIonicoAgua {
        id: origen.id.clone(),
        nombre: format!("{} + {} % de ósmosis", origen.nombre, num_js(p)),
        descripcion: origen.descripcion.clone(),
        ca: mezcla(origen.ca, ro.ca),
        mg: mezcla(origen.mg, ro.mg),
        na: mezcla(origen.na, ro.na),
        so4: mezcla(origen.so4, ro.so4),
        cl: mezcla(origen.cl, ro.cl),
        hco3: mezcla(origen.hco3, ro.hco3),
        ph_base: if p == 100.0 { ro.ph_base } else { origen.ph_base },
    }
}

/// `aguaDeLoteDe`: el agua con que se cocina la receta (la tuya con su ósmosis).
pub fn agua_de_lote_de(receta: &RecetaCervecera) -> PerfilIonicoAgua {
    let pct = ajustes_planta_de(receta).osmosis_pct.or(Some(0.0));
    mezclar_con_osmosis(&agua_origen_de(receta), pct)
}

/* ───────── Iones tras las sales ───────── */

struct IonesSales {
    ca: f64,
    so4: f64,
    cl: f64,
    ca_sin_completar: f64,
}

/// `ionesConSales`: el mismo reparto de `autocalcular_sales_para_objetivo`, en ppm y sin redondear.
fn iones_con_sales(
    agua: &PerfilIonicoAgua,
    mg: f64,
    so4: f64,
    cl: f64,
    presentacion: PresentacionCaCl2,
) -> IonesSales {
    let k = aportes_sales(presentacion);
    let mut cl_mas = max_js(0.0, cl - agua.cl);
    let mg_mas = min_js(EPSOM_MAX_G_L * 10.0 * k.epsom.mg, max_js(0.0, mg - agua.mg));
    let so4_epsom = (mg_mas * k.epsom.so4) / k.epsom.mg;
    let mut so4_mas = max_js(0.0, so4 - agua.so4 - so4_epsom);
    let ca_yeso = (so4_mas * k.yeso.ca) / k.yeso.so4;
    let ca_cloruro = (cl_mas * k.cacl2.ca) / k.cacl2.cl;
    let ca_sin_completar = agua.ca + ca_yeso + ca_cloruro;
    let mut ca = ca_sin_completar;
    let falta_ca = CALCIO_MINIMO_PPM - ca;
    if falta_ca > 0.0 {
        let suma = ca_yeso + ca_cloruro;
        let p_yeso = if suma > 0.0 { ca_yeso / suma } else { 0.5 };
        so4_mas += (falta_ca * p_yeso * k.yeso.so4) / k.yeso.ca;
        cl_mas += (falta_ca * (1.0 - p_yeso) * k.cacl2.cl) / k.cacl2.ca;
        ca = CALCIO_MINIMO_PPM;
    }
    IonesSales {
        ca,
        so4: agua.so4 + so4_epsom + so4_mas,
        cl: agua.cl + cl_mas,
        ca_sin_completar,
    }
}

/* ───────── Punto dulce ───────── */

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum IonRecorte {
    Ca,
    Mg,
    Na,
    So4,
    Cl,
    Ph,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum MotivoRecorte {
    Maximo,
    Proporcion,
    Calcio,
    CalcioAgua,
    CalcioMinimo,
    Rango,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct RecortePuntoDulce {
    pub ion: IonRecorte,
    pub pide: f64,
    pub queda: f64,
    pub motivo: MotivoRecorte,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct ResultadoPuntoDulce {
    pub meta: PerfilIonicoAgua,
    pub recortes: Vec<RecortePuntoDulce>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct EntradaPuntoDulce {
    pub objetivo: PerfilIonicoAgua,
    pub agua: PerfilIonicoAgua,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub presentacion_ca_cl2: Option<PresentacionCaCl2>,
}

/// `metaPuntoDulce`.
pub fn meta_punto_dulce(e: &EntradaPuntoDulce) -> ResultadoPuntoDulce {
    let objetivo = &e.objetivo;
    let agua = &e.agua;
    let pres = e.presentacion_ca_cl2.unwrap_or(PresentacionCaCl2::Dihidrato);
    let lim = LIMITES_IONES;
    let mut recortes: Vec<RecortePuntoDulce> = Vec::new();
    let recortar = |recortes: &mut Vec<RecortePuntoDulce>, ion: IonRecorte, pide: f64, queda: f64, motivo: MotivoRecorte| {
        if r1(queda) != r1(pide) {
            recortes.push(RecortePuntoDulce { ion, pide: r1(pide), queda: r1(queda), motivo });
        }
    };

    // 1. pH del macerado
    let ph = acotar_js(objetivo.ph_base, PH_EMPASTE_SANO_MIN, PH_EMPASTE_SANO_MAX);
    if ph != objetivo.ph_base {
        recortes.push(RecortePuntoDulce { ion: IonRecorte::Ph, pide: objetivo.ph_base, queda: ph, motivo: MotivoRecorte::Rango });
    }

    // 2. Calcio de 50 a 150
    let ca = acotar_js(objetivo.ca, CALCIO_MINIMO_PPM, CALCIO_MAXIMO_PPM);
    recortar(&mut recortes, IonRecorte::Ca, objetivo.ca, ca, MotivoRecorte::Rango);

    // 4. Máximos; sulfato y cloruro juntos (3)
    let mg = min_js(objetivo.mg, lim.mg_max);
    recortar(&mut recortes, IonRecorte::Mg, objetivo.mg, mg, MotivoRecorte::Maximo);
    let na = min_js(objetivo.na, lim.na_max);
    recortar(&mut recortes, IonRecorte::Na, objetivo.na, na, MotivoRecorte::Maximo);
    let k_so4 = if objetivo.so4 > lim.so4_max { lim.so4_max / objetivo.so4 } else { 1.0 };
    let k_cl = if objetivo.cl > lim.cl_max { lim.cl_max / objetivo.cl } else { 1.0 };
    let k_max = min_js(k_so4, k_cl);
    let mut so4 = objetivo.so4 * k_max;
    let mut cl = objetivo.cl * k_max;
    recortar(
        &mut recortes,
        IonRecorte::So4,
        objetivo.so4,
        so4,
        if k_so4 <= k_cl { MotivoRecorte::Maximo } else { MotivoRecorte::Proporcion },
    );
    recortar(
        &mut recortes,
        IonRecorte::Cl,
        objetivo.cl,
        cl,
        if k_cl <= k_so4 { MotivoRecorte::Maximo } else { MotivoRecorte::Proporcion },
    );

    // 2. Calcio con las sales, moviendo sulfato y cloruro juntos
    let (so4_0, cl_0) = (so4, cl);
    let ca_con = |s: f64| iones_con_sales(agua, mg, so4_0 * s, cl_0 * s, pres).ca;
    let ca_sin_repartir = |s: f64| iones_con_sales(agua, mg, so4_0 * s, cl_0 * s, pres).ca_sin_completar;
    if ca_sin_repartir(1.0) < CALCIO_MINIMO_PPM && so4 + cl > 0.0 {
        let s_max = min_js(
            if so4 > 0.0 { lim.so4_max / so4 } else { f64::INFINITY },
            if cl > 0.0 { lim.cl_max / cl } else { f64::INFINITY },
        );
        let mut s = 1.0;
        let mut alto = s_max;
        let ca_meta = CALCIO_MINIMO_PPM + MARGEN_CALCIO_PESADA;
        if ca_sin_repartir(s_max) >= ca_meta {
            for _ in 0..50 {
                let medio = (s + alto) / 2.0;
                if ca_sin_repartir(medio) >= ca_meta {
                    alto = medio;
                } else {
                    s = medio;
                }
            }
            s = alto;
        } else {
            s = s_max;
        }
        so4 = so4_0 * s;
        cl = cl_0 * s;
        recortar(&mut recortes, IonRecorte::So4, so4_0, so4, MotivoRecorte::CalcioMinimo);
        recortar(&mut recortes, IonRecorte::Cl, cl_0, cl, MotivoRecorte::CalcioMinimo);
    } else if ca_con(1.0) > CALCIO_MAXIMO_PPM {
        let mut s = 0.0;
        if ca_con(0.0) > CALCIO_MAXIMO_PPM {
            recortes.push(RecortePuntoDulce {
                ion: IonRecorte::Ca,
                pide: objetivo.ca,
                queda: r1(agua.ca),
                motivo: MotivoRecorte::CalcioAgua,
            });
        } else {
            let mut alto = 1.0;
            for _ in 0..50 {
                let medio = (s + alto) / 2.0;
                if ca_con(medio) > CALCIO_MAXIMO_PPM {
                    alto = medio;
                } else {
                    s = medio;
                }
            }
        }
        so4 = so4_0 * s;
        cl = cl_0 * s;
        if s == 0.0 {
            so4 = min_js(so4_0, agua.so4);
            cl = min_js(cl_0, agua.cl);
        } else {
            recortar(&mut recortes, IonRecorte::So4, so4_0, so4, MotivoRecorte::Calcio);
            recortar(&mut recortes, IonRecorte::Cl, cl_0, cl, MotivoRecorte::Calcio);
        }
    }

    ResultadoPuntoDulce {
        meta: PerfilIonicoAgua {
            ca,
            mg: r1(mg),
            na: r1(na),
            so4: r1(so4),
            cl: r1(cl),
            ph_base: ph,
            ..objetivo.clone()
        },
        recortes,
    }
}

/* ───────── Sugerencia de dilución ───────── */

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct SugerenciaDilucion {
    pub pct: f64,
    pub ion: Option<IonAjustable>,
    pub tuya: f64,
    pub hasta: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct EntradaDilucion {
    pub agua: PerfilIonicoAgua,
    pub objetivo: PerfilIonicoAgua,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub presentacion_ca_cl2: Option<PresentacionCaCl2>,
}

/// `sugerirDilucion`.
pub fn sugerir_dilucion(e: &EntradaDilucion) -> SugerenciaDilucion {
    let ro = agua_osmosis();
    let pres = e.presentacion_ca_cl2.unwrap_or(PresentacionCaCl2::Dihidrato);
    let meta_ro = meta_punto_dulce(&EntradaPuntoDulce {
        objetivo: e.objetivo.clone(),
        agua: ro.clone(),
        presentacion_ca_cl2: e.presentacion_ca_cl2,
    })
    .meta;
    let piso = iones_con_sales(ro, meta_ro.mg, meta_ro.so4, meta_ro.cl, pres);
    let so4 = max_js(meta_ro.so4, piso.so4);
    let cl = max_js(meta_ro.cl, piso.cl);
    let tope = |ion: IonAjustable| -> (f64, f64) {
        match ion {
            IonAjustable::Ca => (CALCIO_MAXIMO_PPM, 0.0),
            IonAjustable::Mg => (LIMITES_IONES.mg_max, 0.0),
            IonAjustable::Na => (LIMITES_IONES.na_max, 0.0),
            IonAjustable::So4 => (so4, max_js(max_js(10.0, 0.15 * so4), 0.2 * cl)),
            IonAjustable::Cl => (cl, max_js(max_js(10.0, 0.15 * cl), 0.2 * so4)),
        }
    };
    let mut mejor = SugerenciaDilucion { pct: 0.0, ion: None, tuya: 0.0, hasta: 0.0 };
    for ion in IONES_AJUSTABLES {
        let o = ion_de(&e.agua, ion);
        let (hasta, holgura) = tope(ion);
        let r = ion_de(ro, ion);
        if !(o > hasta + holgura) || !(o > r) {
            continue;
        }
        let f = (o - hasta) / (o - r);
        let pct = min_js(100.0, (f * 20.0 - 1e-9).ceil() * 5.0);
        if pct > mejor.pct {
            mejor = SugerenciaDilucion { pct, ion: Some(ion), tuya: o, hasta: r1(hasta) };
        }
    }
    mejor
}
