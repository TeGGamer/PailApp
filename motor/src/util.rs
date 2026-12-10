//! Utilidades numéricas que replican el comportamiento de JavaScript.

/// Equivale a `Number(x.toFixed(d))` de JavaScript.
///
/// `toFixed` elige el decimal más cercano al valor binario exacto y, en empate exacto,
/// el mayor en magnitud. `format!` de Rust redondea empates exactos al par, así que se corrige.
pub fn fijo(x: f64, d: usize) -> f64 {
    if !x.is_finite() {
        return x;
    }
    let escala = 10f64.powi(d as i32);
    let m = x.abs() * escala;
    // Empate exacto (p. ej. 2.5, 0.125 con d = 2): JS redondea alejándose de cero.
    // Solo es empate si x·10^d es exacto: el FMA da el error del producto (0.15·10 = 1.5 no lo es).
    let exacto = x.abs().mul_add(escala, -m) == 0.0;
    let resultado = if exacto && m.fract() == 0.5 && m < 9.0e15 {
        m.ceil() / escala
    } else {
        format!("{:.*}", d, x.abs()).parse::<f64>().unwrap_or(x.abs())
    };
    if x < 0.0 { -resultado } else { resultado }
}

/// `Math.round` de JavaScript: empates hacia +∞ (Rust `round` aleja de cero).
pub fn redondear_js(x: f64) -> f64 {
    (x + 0.5).floor()
}

pub fn acotar(x: f64, min: f64, max: f64) -> f64 {
    x.max(min).min(max)
}

#[cfg(test)]
mod pruebas {
    use super::*;
    #[test]
    fn fijo_como_js() {
        assert_eq!(fijo(2.5, 0), 3.0);
        assert_eq!(fijo(-2.5, 0), -3.0);
        assert_eq!(fijo(1.005, 2), 1.0); // 1.005 es 1.00499… en binario
        assert_eq!(fijo(1.055, 3), 1.055);
        assert_eq!(fijo(0.125, 2), 0.13);
        assert_eq!(redondear_js(-2.5), -2.0);
        // Falsos empates: el producto redondea a .5 pero el valor exacto no lo es
        assert_eq!(fijo(0.15, 1), 0.1);
        assert_eq!(fijo(7.35, 1), 7.3);
        assert_eq!(fijo(0.015, 2), 0.01);
        assert_eq!(fijo(1.0545, 3), 1.054);
        assert_eq!(fijo(5.305, 2), 5.3);
    }
}
