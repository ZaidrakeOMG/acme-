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
