//! Cálculo de criticidad, riesgo y distancias de ACMA. Unidades enteras de 0.01 para evitar redondeos binarios.
//! No conoce identificadores de equipos, usuarios ni credenciales.

/// Impacto en centésimas. Los pesos son porcentajes enteros.
#[cfg_attr(feature = "python", pyo3::pyfunction)]
pub fn impacto(valores: [u16; 4], pesos: [u16; 4]) -> Option<u32> {
    if !valores.iter().all(|v| (100..=500).contains(v))
        || pesos.iter().map(|&p| u32::from(p)).sum::<u32>() != 100
    {
        return None;
    }
    let suma = valores
        .into_iter()
        .zip(pesos)
        .map(|(v, p)| u32::from(v) * u32::from(p))
        .sum::<u32>();
    Some((suma + 50) / 100)
}

/// Probabilidad e impacto en centésimas (1.00–5.00). Redondeo HALF_UP.
#[cfg_attr(feature = "python", pyo3::pyfunction)]
pub fn indice(probabilidad: u16, impacto: u16) -> Option<u32> {
    if !(100..=500).contains(&probabilidad) || !(100..=500).contains(&impacto) {
        return None;
    }
    Some((u32::from(probabilidad) * u32::from(impacto) * 4 + 50) / 100)
}

/// Índice de riesgo, categoría de la matriz 5×5 y detección opcional.
#[cfg_attr(feature = "python", pyo3::pyfunction)]
pub fn riesgo(severidad: u8, frecuencia: u8, deteccion: u8) -> Option<(u16, &'static str)> {
    if ![severidad, frecuencia, deteccion]
        .iter()
        .all(|v| (1..=5).contains(v))
    {
        return None;
    }
    let base = severidad * frecuencia;
    let categoria = match base {
        16.. => "critico",
        10.. => "alto",
        5.. => "medio",
        _ => "bajo",
    };
    Some((u16::from(base) * u16::from(deteccion), categoria))
}

/// Distancia del técnico al tramo más cercano con la misma proyección local de ACMA.
/// Se recibe una polilínea completa en una sola llamada, sin acceder al GPS ni a la red.
#[cfg_attr(feature = "python", pyo3::pyfunction)]
pub fn metros_al_trazo(p: (f64, f64), trazo: Vec<(f64, f64)>) -> Option<f64> {
    let valido =
        |&(lat, lng): &(f64, f64)| (-90.0..=90.0).contains(&lat) && (-180.0..=180.0).contains(&lng);
    if trazo.len() < 2 || !valido(&p) || !trazo.iter().all(valido) {
        return None;
    }
    let mx = 111_320.0 * p.0.to_radians().cos();
    let proyectar = |(lat, lng): (f64, f64)| (lng * mx, lat * 110_540.0);
    let (x, y) = proyectar(p);
    let mut anterior = proyectar(trazo[0]);
    let mut minimo = f64::INFINITY;
    for punto in trazo.into_iter().skip(1) {
        let siguiente = proyectar(punto);
        let (ax, ay) = anterior;
        let (dx, dy) = (siguiente.0 - ax, siguiente.1 - ay);
        let distancia2 = dx * dx + dy * dy;
        let t = if distancia2 == 0.0 {
            0.0
        } else {
            (((x - ax) * dx + (y - ay) * dy) / distancia2).clamp(0.0, 1.0)
        };
        minimo = minimo.min((x - (ax + t * dx)).hypot(y - (ay + t * dy)));
        anterior = siguiente;
    }
    Some(minimo)
}

#[cfg(feature = "python")]
#[pyo3::pymodule]
mod acma_motor {
    #[pymodule_export]
    use super::{impacto, indice, metros_al_trazo, riesgo};
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pesos_por_empresa_y_redondeo() {
        assert_eq!(impacto([500, 400, 400, 400], [30, 35, 25, 10]), Some(430));
        assert_eq!(impacto([100, 101, 500, 500], [50, 50, 0, 0]), Some(101));
        assert_eq!(impacto([100, 101, 500, 500], [51, 49, 0, 0]), Some(100));
    }

    #[test]
    fn escala_y_limites() {
        assert_eq!(indice(100, 100), Some(400));
        assert_eq!(indice(400, 430), Some(6880));
        assert_eq!(indice(500, 500), Some(10000));
        assert_eq!(indice(101, 113), Some(457));
    }

    #[test]
    fn escala_de_riesgo() {
        assert_eq!(riesgo(4, 4, 5), Some((80, "critico")));
        assert_eq!(riesgo(2, 2, 5), Some((20, "bajo")));
        assert_eq!(riesgo(0, 5, 1), None);
    }

    #[test]
    fn distancia_a_trazo() {
        assert_eq!(
            metros_al_trazo((0., 0.), vec![(0., -1.), (0., 1.)]),
            Some(0.)
        );
        assert_eq!(
            metros_al_trazo((0., 0.), vec![(1., 0.), (1., 0.)]),
            Some(110_540.)
        );
        assert_eq!(metros_al_trazo((0., 0.), vec![]), None);
    }

    #[test]
    fn rechaza_datos_fuera_de_rango() {
        assert_eq!(impacto([100; 4], [u16::MAX; 4]), None);
        assert_eq!(impacto([501; 4], [25; 4]), None);
        assert_eq!(indice(99, 200), None);
        assert_eq!(indice(500, u16::MAX), None);
    }
}
