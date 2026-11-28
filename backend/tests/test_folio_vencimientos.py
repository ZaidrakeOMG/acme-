"""Reglas de umbrales: los vencidos no cuentan y se evita enviar avisos atrasados."""
import pytest
from services.folio_vencimientos import umbrales_alcanzados

@pytest.mark.parametrize("restantes,esperados", [
    (61, ()), (60, (60,)), (31, (60,)), (30, (60,30)),
    (15, (60,30,15)), (0.1, (60,30,15)), (0, ()), (-1, ()),
])
def test_umbrales(restantes, esperados):
    assert umbrales_alcanzados(restantes) == esperados
