"""Foto propia, recodificada a JPEG pequeño sin metadatos ni archivos públicos."""
import base64
import io
from PIL import Image, ImageOps, UnidentifiedImageError
from sqlalchemy import text
from core.errors import solicitud_invalida
from core.security import cifrar_archivo, descifrar_archivo

MAX_ARCHIVO = 5 * 1024 * 1024
MAX_PIXELES = 20_000_000

def normalizar(datos: bytes) -> bytes:
    if not datos or len(datos) > MAX_ARCHIVO:
        raise solicitud_invalida("Selecciona una imagen de hasta 5 MB.")
    try:
        with Image.open(io.BytesIO(datos)) as im:
            if im.format not in ("JPEG", "PNG", "WEBP"):
                raise solicitud_invalida("Usa una imagen JPG, PNG o WebP.")
            if im.width * im.height > MAX_PIXELES:
                raise solicitud_invalida("La imagen es demasiado grande; elige otra.")
            im = ImageOps.exif_transpose(im)
            im = ImageOps.fit(im.convert("RGB"), (384, 384), method=Image.Resampling.LANCZOS)
            salida = io.BytesIO()
            im.save(salida, format="JPEG", quality=83, optimize=True)
            resultado = salida.getvalue()
            if len(resultado) > 250_000:
                raise solicitud_invalida("La imagen no se pudo comprimir.")
            return resultado
    except (UnidentifiedImageError, OSError, ValueError, Image.DecompressionBombError, SyntaxError):
        raise solicitud_invalida("No se pudo leer la imagen. Prueba otra fotografía.")

def _clave(uid):
    return f"perfil/{uid}"

async def obtener(db, actor):
    foto = (await db.execute(text("SELECT foto_cifrada FROM usuario_fotos_perfil WHERE usuario_id=:uid"),
        {"uid": actor.id})).scalar_one_or_none()
    if foto is None:
        return None
    plano = descifrar_archivo(bytes(foto), clave_objeto=_clave(actor.id))
    return "data:image/jpeg;base64," + base64.b64encode(plano).decode("ascii")

async def guardar(db, actor, datos):
    cifrada = cifrar_archivo(datos, clave_objeto=_clave(actor.id), dueno=str(actor.id))
    await db.execute(text("""INSERT INTO usuario_fotos_perfil(usuario_id,foto_cifrada)
        VALUES (:uid,:foto) ON CONFLICT(usuario_id) DO UPDATE SET
        foto_cifrada=EXCLUDED.foto_cifrada,actualizado_at=now()"""), {"uid": actor.id, "foto": cifrada})

async def eliminar(db, actor):
    await db.execute(text("DELETE FROM usuario_fotos_perfil WHERE usuario_id=:uid"), {"uid": actor.id})
