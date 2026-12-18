//! Catálogos embebidos. Se generan desde el motor TS con `npx tsx scripts/exportar-datos.ts`.

use crate::tipos::*;
use std::sync::OnceLock;

fn leer<T: serde::de::DeserializeOwned>(json: &str, nombre: &str) -> T {
    serde_json::from_str(json).unwrap_or_else(|e| panic!("motor/datos/{nombre}.json inválido: {e}"))
}

macro_rules! catalogo {
    ($fn:ident, $tipo:ty, $archivo:literal) => {
        pub fn $fn() -> &'static [$tipo] {
            static CELDA: OnceLock<Vec<$tipo>> = OnceLock::new();
            CELDA.get_or_init(|| leer(include_str!(concat!("../datos/", $archivo, ".json")), $archivo))
        }
    };
}

catalogo!(fermentables, InsumoFermentableCatalogo, "fermentables");
catalogo!(lupulos, InsumoLupuloCatalogo, "lupulos");
catalogo!(levaduras, InsumoLevaduraCatalogo, "levaduras");
catalogo!(estilos, EstiloBjcpReferencia, "estilos");
catalogo!(zonas, ZonaCervecera, "zonas");
catalogo!(perfiles_agua_origen, PerfilIonicoAgua, "perfiles-agua-origen");
catalogo!(perfiles_agua_objetivo, PerfilIonicoAgua, "perfiles-agua-objetivo");
catalogo!(aguas_famosas, PerfilIonicoAgua, "aguas-famosas");
catalogo!(recetas_ejemplo, RecetaCervecera, "recetas-ejemplo");

/// `obtenerZonaPorId`: la zona pedida o la primera (Medellín).
pub fn zona_por_id(id: &str) -> &'static ZonaCervecera {
    zonas().iter().find(|z| z.id == id).unwrap_or(&zonas()[0])
}

/// `esNoFermentable`: el insumo del catálogo no lo fermenta la levadura (lactosa, maltodextrina).
pub fn es_no_fermentable(insumo_id: &str) -> bool {
    fermentables().iter().any(|f| f.id == insumo_id && f.no_fermentable)
}

pub const ID_LEVADURA_PROPIA: &str = "propia";

/// Levadura de la receta o la primera del catálogo.
pub fn levadura_por_id(id: &str) -> &'static InsumoLevaduraCatalogo {
    levaduras().iter().find(|l| l.id == id).unwrap_or(&levaduras()[0])
}

/// Atenuación efectiva de la levadura (soporta `levaduraId: "propia"`).
pub fn atenuacion_levadura_receta(receta: &RecetaCervecera) -> f64 {
    if receta.levadura_id == ID_LEVADURA_PROPIA {
        return receta
            .levadura_propia
            .as_ref()
            .map(|l| l.atenuacion_pct)
            .filter(|x| x.is_finite())
            .map(|x| crate::util::redondear_js(x).clamp(50.0, 95.0))
            .unwrap_or(75.0);
    }
    levadura_por_id(&receta.levadura_id).atenuacion_pct
}

/// Costo por sobre de referencia en catálogo (`0` para levadura propia fuera del catálogo).
pub fn costo_sobre_catalogo_receta(receta: &RecetaCervecera) -> f64 {
    if receta.levadura_id == ID_LEVADURA_PROPIA {
        return 0.0;
    }
    levadura_por_id(&receta.levadura_id).costo_sobre_cop
}

#[cfg(test)]
mod pruebas {
    #[test]
    fn catalogos_cargan() {
        assert!(!super::fermentables().is_empty());
        assert!(!super::recetas_ejemplo().is_empty());
        assert_eq!(super::zona_por_id("bogota").id, "bogota");
    }
}
