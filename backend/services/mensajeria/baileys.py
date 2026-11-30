"""Puente privado experimental. No expone el token o los datos de sesión al navegador."""
import httpx
from core.config import config
from services.mensajeria.base import MensajeSaliente, Resultado

def configurado() -> bool:
    return bool(config.whatsapp_baileys_url and len(config.whatsapp_baileys_token) >= 32)

async def llamar(ruta: str, metodo: str = "GET", datos: dict | None = None):
    if not configurado():
        raise RuntimeError("Puente sin configurar")
    async with httpx.AsyncClient(timeout=25, trust_env=False, follow_redirects=False) as cliente:
        return await cliente.request(metodo, config.whatsapp_baileys_url.rstrip("/") + ruta,
                                     headers={"Authorization": "Bearer " + config.whatsapp_baileys_token},
                                     json=datos)

class ProveedorBaileys:
    nombre = "baileys"

    async def enviar_plantilla(self, m: MensajeSaliente) -> Resultado:
        return await self.enviar_texto(m)

    async def enviar_texto(self, m: MensajeSaliente) -> Resultado:
        if m.canal != "whatsapp":
            return Resultado("rechazado_por_proveedor", codigo_error="CANAL_INVALIDO", permanente=True)
        if not configurado():
            return Resultado("rechazado_por_proveedor", codigo_error="PUENTE_NO_CONFIGURADO", permanente=True)
        cuerpo = m.cuerpo
        if m.plantilla_clave != "codigo_verificacion" and m.enlace and m.enlace not in cuerpo:
            cuerpo += "\n" + m.enlace
        try:
            r = await llamar("/send", "POST", {"telefono": m.telefono, "texto": cuerpo})
            data = r.json()
            codigo = data.get("codigo_error", "")
            mid = data.get("mensaje_id", "")
            if r.status_code == 200 and data.get("estado") == "enviado" and isinstance(mid, str) and 0 < len(mid) <= 120:
                return Resultado("enviado", mensaje_id=mid)
            if r.status_code in (429, 503) and codigo in ("OCUPADO", "WHATSAPP_DESCONECTADO"):
                return Resultado("fallido", codigo_error=codigo)
            return Resultado("rechazado_por_proveedor", codigo_error="ENVIO_NO_CONFIRMADO", permanente=True)
        except (httpx.HTTPError, ValueError, AttributeError, TypeError):
            # Resultado ambiguo: no reenviar automáticamente un mensaje potencialmente aceptado.
            return Resultado("rechazado_por_proveedor", codigo_error="RESULTADO_INCIERTO", permanente=True)

    async def estado(self, mensaje_id: str) -> str | None:
        return None

    def validar_webhook(self, cuerpo: bytes, cabeceras: dict[str, str]) -> bool:
        return False
