import io
import pytest
from PIL import Image
from core.errors import ErrorAPI
from services.foto_perfil_service import normalizar

def imagen_prueba():
    archivo = io.BytesIO()
    Image.new("RGB", (700, 400), "#92203b").save(archivo, format="PNG")
    return archivo.getvalue()

def test_normaliza_foto():
    with Image.open(io.BytesIO(normalizar(imagen_prueba()))) as im:
        assert im.size == (384, 384)
        assert im.format == "JPEG"
        assert not im.getexif()

def test_rechaza_archivo_no_imagen():
    with pytest.raises(ErrorAPI):
        normalizar(b"<svg>no</svg>")

async def test_foto_privada(cliente, auth):
    operador = await auth("operador@acma.dev")
    otro = await auth("superadmin@acma.dev")
    try:
        r = await cliente.put("/api/auth/yo/foto", headers=operador, files={"archivo":("foto.png", imagen_prueba(), "image/png")})
        assert r.status_code == 200, r.text
        propio = (await cliente.get("/api/auth/yo", headers=operador)).json()["foto_perfil"]
        assert propio.startswith("data:image/jpeg;base64,")
        ajeno = (await cliente.get("/api/auth/yo", headers=otro)).json()["foto_perfil"]
        assert propio != ajeno
    finally:
        await cliente.delete("/api/auth/yo/foto", headers=operador)
    assert (await cliente.get("/api/auth/yo", headers=operador)).json()["foto_perfil"] is None
