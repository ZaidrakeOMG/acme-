"""Pruebas aisladas, nunca llaman a Google ni usan credenciales reales."""
import asyncio
from urllib.parse import parse_qs, urlsplit

import httpx
import pytest

from core.config import config
from services import google_drive as g
from core.errors import ErrorAPI


@pytest.fixture
def configuracion_drive(monkeypatch):
    for k, v in {
        "google_drive_client_id": "test-client",
        "google_drive_client_secret": "test-secret",
        "google_drive_redirect_uri": "https://app.test/api/integraciones/google-drive/callback",
        "google_drive_folder_id": "folder-123",
        "google_drive_account_email": "demo@example.test",
    }.items():
        monkeypatch.setattr(config, k, v)


def test_autorizacion_limitada_pkce(configuracion_drive):
    url = g.nueva_autorizacion("estado", "verificador")
    p = parse_qs(urlsplit(url).query)
    assert p["scope"] == [g.SCOPE]
    assert p["code_challenge_method"] == ["S256"]
    assert p["access_type"] == ["offline"]
    assert p["state"] == ["estado"]
    assert "client_secret" not in p


@pytest.mark.asyncio
async def test_cuenta_incorrecta(configuracion_drive):
    def handler(req):
        return httpx.Response(200, json={"user": {"emailAddress": "otro@example.test"}})
    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as c:
        with pytest.raises(ErrorAPI) as e:
            await g.Google("falso", c).cuenta()
        assert e.value.codigo == "DRIVE_CUENTA"


@pytest.mark.asyncio
async def test_no_aceptar_carpeta_no_movida(configuracion_drive):
    def handler(req):
        if req.url.path.endswith("/folder-123"):
            return httpx.Response(404)
        if req.url.path.endswith("/files"):
            return httpx.Response(200, json={"files": [{"id": "carpeta-app", "mimeType": g.FOLDER}]})
        return httpx.Response(200, json={"id": "carpeta-app", "name": "ACMA",
                                        "mimeType": g.FOLDER, "parents": ["root"],
                                        "capabilities": {"canAddChildren": True}})
    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as c:
        raiz = await g.Google("falso", c).raiz()
        assert not raiz["lista"]
        assert raiz["id"] == "carpeta-app"


@pytest.mark.asyncio
async def test_carpeta_movida(configuracion_drive):
    def handler(req):
        if req.url.path.endswith("/folder-123"):
            return httpx.Response(404)
        if req.url.path.endswith("/files"):
            return httpx.Response(200, json={"files": [{"id": "carpeta-app", "mimeType": g.FOLDER}]})
        return httpx.Response(200, json={"id": "carpeta-app", "name": "ACMA",
                                        "mimeType": g.FOLDER, "parents": ["folder-123"],
                                        "capabilities": {"canAddChildren": True}})
    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as c:
        assert (await g.Google("falso", c).raiz())["lista"]


@pytest.mark.asyncio
async def test_reutilizar_pdf_existente(configuracion_drive):
    llamadas = []
    def handler(req):
        llamadas.append(req.method)
        return httpx.Response(200, json={"files": [{"id": "pdf-existente", "mimeType": "application/pdf"}]})
    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as c:
        assert await g.Google("falso", c).archivo("parent", "bitacora.pdf", "pdf-1", "application/pdf", b"PDF") == "pdf-existente"
    assert llamadas == ["GET"]



def test_rutas_drive_respetan_modulo():
    from core.modulos import modulo_de_ruta
    assert modulo_de_ruta("/api/integraciones/google-drive/documentos/abc/pdf") == "bitacoras"
    assert modulo_de_ruta("/api/integraciones/google-drive/exportar") == "bitacoras"


def test_estado_sin_ids_para_lector():
    from types import SimpleNamespace
    from routers.google_drive import estado_visible
    estado = {"configurado": True, "autorizado": True, "origen": "https://privado.test",
              "carpeta": {"lista": True, "id": "secreto", "nombre": "privado"}, "mensaje": None}
    visible = estado_visible(estado, SimpleNamespace(es_superadmin=False))
    assert visible["carpeta"] == {"lista": True, "id": None, "nombre": None}
    assert not visible["origen"]
    assert estado_visible(estado, SimpleNamespace(es_superadmin=True)) == estado


def test_excel_neutraliza_formulas():
    from io import BytesIO
    from openpyxl import load_workbook
    from routers.google_drive import construir_excel
    fila = {"id": "id", "formulario": "=1+1", "tecnico": "+texto", "unidad": "",
            "codigo_unidad": "", "enviado_at": "2026-01-01T12:00:00+00:00", "origen": "independiente"}
    ws = load_workbook(BytesIO(construir_excel([fila]))).active
    assert ws["B2"].value == "=1+1" and ws["B2"].data_type == "s"


async def test_drive_no_excede_permiso_bitacoras(cliente, auth, datos, monkeypatch):
    from tests.test_formularios import crear_formulario, publicar, TEC, SA, AP, OTRO_AP
    from services import google_drive as servicio
    from routers.google_drive import estado_visible
    f = await crear_formulario(cliente, auth, SA, prestador_id=str(datos["prestador"]))
    await publicar(cliente, auth, f["id"], SA)
    h = await auth(TEC)
    r = await cliente.post(f"/api/formularios/{f['id']}/respuestas", headers=h,
                           json={"respuestas": {"comentario": "Prueba Drive", "ok": True}})
    assert r.status_code == 201, r.text
    rid = r.json()["id"]
    assert (await cliente.post(f"/api/formularios/respuestas/{rid}/enviar", headers=h)).status_code == 200
    monkeypatch.setattr(servicio, "configurado", lambda: False)
    base = "/api/integraciones/google-drive"
    assert (await cliente.get(base + "/estado", headers=h)).status_code == 403
    assert (await cliente.get(base + f"/documentos/{rid}/estado", headers=h)).status_code == 403
    otro = await auth(OTRO_AP)
    assert (await cliente.get(base + f"/documentos/{rid}/estado", headers=otro)).status_code == 404
    assert (await cliente.get(base + f"/documentos/{rid}/pdf", headers=otro)).status_code == 404
    admin = await auth(AP)
    assert (await cliente.get(base + f"/documentos/{rid}/estado", headers=admin)).json() == {"estado": "no_disponible"}
    assert (await cliente.post(base + "/autorizar", headers=admin)).status_code == 403
    assert (await cliente.post(base + "/prueba", headers=admin)).status_code == 403
    assert (await cliente.post(base + f"/respaldar/{rid}", headers=admin)).status_code == 403
    assert (await cliente.get(base + "/exportar", headers=h)).status_code == 403
    from io import BytesIO
    from openpyxl import load_workbook
    respuesta = await cliente.get(base + "/exportar", headers=admin)
    assert respuesta.status_code == 200
    assert rid in [fila[0] for fila in load_workbook(BytesIO(respuesta.content)).active.values]
    respuesta = await cliente.get(base + "/exportar", headers=otro)
    assert respuesta.status_code == 200
    assert rid not in [fila[0] for fila in load_workbook(BytesIO(respuesta.content)).active.values]
