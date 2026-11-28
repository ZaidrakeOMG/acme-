"""Reglas de umbrales: los vencidos no cuentan y se evita enviar avisos atrasados."""
import pytest
from services.folio_vencimientos import umbrales_alcanzados

@pytest.mark.parametrize("restantes,esperados", [
    (61, ()), (60, (60,)), (31, (60,)), (30, (60,30)),
    (15, (60,30,15)), (0.1, (60,30,15)), (0, ()), (-1, ()),
])
def test_umbrales(restantes, esperados):
    assert umbrales_alcanzados(restantes) == esperados


async def test_destinatarios_mercado_y_tecnico(datos):
    from types import SimpleNamespace
    from sqlalchemy import select
    from core.db import nueva_sesion
    from core.rls import CONTEXTO_SISTEMA
    from models.usuarios import Usuario
    from services.folio_vencimientos import destinatarios_vencimiento

    async with nueva_sesion(CONTEXTO_SISTEMA) as db:
        cuentas = dict((await db.execute(select(Usuario.email, Usuario.id))).all())
        folio = SimpleNamespace(
            tenant_id=datos["tenant"], prestador_id=datos["prestador"],
            un_id=datos["unidades"][0], tecnico_id=cuentas["tecnico1@acma.dev"],
        )
        assert set(await destinatarios_vencimiento(db, folio)) == {
            cuentas["tecnico1@acma.dev"], cuentas["supervisor.operadores@acma.dev"],
        }
        folio.tecnico_id = cuentas["tecnico2@acma.dev"]
        assert set(await destinatarios_vencimiento(db, folio)) == {
            cuentas["tecnico2@acma.dev"], cuentas["supervisor.operadores@acma.dev"],
        }
        folio.un_id = datos["un_otro"]
        folio.tenant_id = datos["otro_tenant"]
        folio.prestador_id = datos["otro_prestador"]
        assert not await destinatarios_vencimiento(db, folio)
