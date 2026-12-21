"""Paridad sin red, sin iniciar la API y sin ejecutar las migraciones de tests/conftest.py."""
import os
import sys
import unittest
from decimal import ROUND_HALF_UP, Decimal
from itertools import product
from pathlib import Path
from unittest.mock import patch
from random import Random

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))
try:
    import acma_motor
except ModuleNotFoundError:
    if __name__ == "__main__":
        raise SystemExit("Instala la extensión con python -m pip install ./rust/motor")
    raise unittest.SkipTest("La extensión Rust es opcional") from None

with patch.dict(
    os.environ,
    ACMA_ENTORNO="pruebas",
    DATABASE_URL="postgresql+asyncpg://127.0.0.1:1/acma_sin_db",
    DATABASE_READ_URL="",
    JWT_SECRETO="local-acma-solo-tests-sin-conexion",
    CLAVE_CIFRADO="MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=",
):
    from core.config import config
    from core.errors import ErrorAPI
    from models.criticidad import DIMENSIONES, PESOS_DEFAULT, RANGOS_NIVEL_DEFAULT
    from services import motor_nativo as motor
    from services.riesgo_service import nivel_riesgo, categoria_riesgo
    from services.rutas.distancias import Punto, metros_al_trazo, metros_al_segmento
    from services.criticidad_service import impacto_ponderado, indice_de, nivel_de


class ParidadCriticidad(unittest.TestCase):
    def setUp(self):
        self.anterior = config.acma_calculos
        config.acma_calculos = "rust"

    def tearDown(self):
        config.acma_calculos = self.anterior

    def test_impacto_en_todas_las_combinaciones(self):
        for pesos in [PESOS_DEFAULT, dict.fromkeys(DIMENSIONES, 25), dict(zip(DIMENSIONES, (0, 90, 3, 7)))]:
            for valores in product(range(1, 6), repeat=4):
                dims = dict(zip(DIMENSIONES, valores))
                esperado = sum(Decimal(dims[d]) * pesos[d] for d in DIMENSIONES) / 100
                self.assertEqual(acma_motor.impacto([v * 100 for v in valores],
                                                        [pesos[d] for d in DIMENSIONES]), esperado * 100)
                self.assertEqual(impacto_ponderado(dims, pesos), esperado)

    def test_todos_los_indices_a_dos_decimales(self):
        for p, i in product(range(100, 501), repeat=2):
            probabilidad, impacto = Decimal(p) / 100, Decimal(i) / 100
            esperado = (probabilidad * impacto / 25 * 100).quantize(Decimal(".01"), rounding=ROUND_HALF_UP)
            self.assertEqual(acma_motor.indice(p, i), esperado * 100)
            self.assertEqual(indice_de(probabilidad, impacto), esperado)

    def test_redondeo_y_rangos(self):
        self.assertEqual(impacto_ponderado({"seguridad": "1.01"}, {"operacional": 50, "seguridad": 50}), Decimal("1.01"))
        for valor, nivel in [("19.99", "D"), ("20", "C"), ("49.99", "C"), ("50", "B"), ("79.99", "B"), ("80", "A")]:
            self.assertEqual(nivel_de(Decimal(valor), RANGOS_NIVEL_DEFAULT), nivel)
        self.assertEqual(nivel_de(Decimal("51"), [{"desde": 50, "nivel": "A"}]), "A")

    def test_riesgo_con_y_sin_deteccion(self):
        for s, f, d in product(range(1, 6), range(1, 6), [None, 1, 2, 3, 4, 5]):
            base = s * f
            esperado = "bajo" if base < 5 else "medio" if base < 10 else "alto" if base < 16 else "critico"
            self.assertEqual(acma_motor.riesgo(s, f, d or 1), (base * (d or 1), esperado))
            self.assertEqual(nivel_riesgo(s, f, d), base * (d or 1))
            self.assertEqual(categoria_riesgo(s, f), esperado)

    def test_trazos_sinteticos(self):
        azar = Random(42)
        punto = Punto(25.56, -103.4)
        self.assertEqual(metros_al_trazo(punto, []), float("inf"))
        self.assertEqual(metros_al_trazo(punto, [punto]), 0)
        self.assertEqual(metros_al_trazo(punto, [punto, punto]), 0)
        for _ in range(1000):
            ruta = [Punto(azar.uniform(25, 26), azar.uniform(-104, -103)) for _ in range(10)]
            esperado = min(metros_al_segmento(punto, a, b) for a, b in zip(ruta, ruta[1:]))
            nativo = acma_motor.metros_al_trazo((punto.lat, punto.lng), [(v.lat, v.lng) for v in ruta])
            self.assertAlmostEqual(nativo, esperado, delta=1e-6)
            self.assertAlmostEqual(metros_al_trazo(punto, ruta), esperado, delta=1e-6)
        config.acma_calculos = "comparar"
        with patch.object(acma_motor, "metros_al_trazo", return_value=50), self.assertLogs("acma.criticidad"):
            self.assertEqual(metros_al_trazo(punto, [punto, punto]), 0)

    def test_python_no_necesita_extension(self):
        config.acma_calculos = "python"
        with patch.object(motor, "_extension", side_effect=AssertionError):
            self.assertEqual(indice_de(4, "4.30"), Decimal("68.80"))
            self.assertEqual(impacto_ponderado({}, PESOS_DEFAULT), Decimal("1.00"))

    def test_comparar_mantiene_python_ante_discrepancia(self):
        config.acma_calculos = "comparar"
        with patch.object(acma_motor, "indice", return_value=400), self.assertLogs("acma.criticidad", "WARNING"):
            self.assertEqual(indice_de(4, "4.30"), Decimal("68.80"))

    def test_extension_ausente_o_precision_adicional(self):
        with patch.object(motor, "_extension", return_value=None):
            self.assertEqual(indice_de(4, "4.30"), Decimal("68.80"))
        with patch.object(acma_motor, "indice", side_effect=AssertionError):
            self.assertEqual(indice_de("1.005", "4.30"), Decimal("17.29"))
        with self.assertRaises(ErrorAPI) as error:
            impacto_ponderado({"imagen": 6}, PESOS_DEFAULT)
        self.assertEqual((error.exception.estado, error.exception.codigo), (422, "DIMENSION_INVALIDA"))


if __name__ == "__main__":
    unittest.main(verbosity=2)
