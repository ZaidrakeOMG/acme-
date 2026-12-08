"""Notificaciones push PWA (web-push, gratuito). Suscripciones por usuario/dispositivo; con claves VAPID configuradas se
envía con pywebpush en un hilo; sin claves solo se registra en el log y en `notificaciones.ENVIADAS`."""
import asyncio
import json
import logging
from datetime import UTC, datetime
from typing import Any
from uuid import UUID

from sqlalchemy import String, cast, exists, select, text, update
from urllib.parse import urlsplit
from sqlalchemy.ext.asyncio import AsyncSession

from core.config import config
from core.dependencias import Actor
from models.base import Rol
from models.chat import SuscripcionPush
from models.usuarios import Sesion, Usuario
from models.base import EstadoRegistro
from core.errors import ErrorAPI
from models.folios import EstadoFolio, Folio
from services import folio_estados, notificaciones
from services.folio_estados import ActorFolio

log = logging.getLogger("acma.push")
TEXTO_ESTADO = {
    EstadoFolio.en_revision: "está en revisión", EstadoFolio.autorizado: "fue autorizado", EstadoFolio.asignado: "tiene técnico asignado",
    EstadoFolio.en_camino: "el técnico va en camino", EstadoFolio.en_ejecucion: "el técnico llegó y está atendiendo",
    EstadoFolio.pendiente_refaccion: "está pendiente de refacción", EstadoFolio.cerrado: "fue cerrado: responde la encuesta",
    EstadoFolio.cancelado: "fue cancelado", EstadoFolio.pendiente_informacion: "necesita más información tuya",
}


def habilitado() -> bool:
    return bool(config.vapid_clave_publica and config.vapid_clave_privada)


def endpoint_permitido(endpoint: str) -> bool:
    try:
        u = urlsplit(endpoint)
        host = u.hostname or ""
        return (u.scheme == "https" and u.port in (None, 443) and not u.username and not u.password
                and not u.fragment and bool(u.path.strip("/")) and
                (host in ("fcm.googleapis.com", "updates.push.services.mozilla.com")
                 or host.endswith((".push.apple.com", ".notify.windows.com", ".wns.windows.com"))))
    except ValueError:
        return False


def vista_push(titulo: str, cuerpo: str, datos: dict) -> tuple[str, str]:
    """Texto operativo limitado para avisos de SO. No mostrar mensajes privados ni datos de clientes."""
    evento = datos.get("evento", "")
    if datos.get("folio_id") and evento in ("folio.nuevo", "folio.asignado", "folio.reasignado", "folio.estado", "folio.vencimiento"):
        return titulo[:120], (cuerpo or "El estado de tu folio se ha actualizado. Consulta ACMA.")[:250]
    if evento == "acma.recordatorio":
        return "Revisa tus pendientes ACMA", "Consulta tus trabajos asignados, mensajes y novedades en ACMA."
    if evento == "acma.manual":
        return "Aviso de ACMA", "Tienes un nuevo aviso. Abre ACMA para consultar el mensaje."
    if evento == "acma.prueba":
        return "Prueba de notificaciones ACMA", "Esta es una prueba de recepción. No requiere ninguna acción."
    from services.notificaciones_service import EVENTOS
    etiqueta = EVENTOS.get(evento)
    return (etiqueta or "Nuevo aviso de ACMA")[:120], "Tienes una actualización. Abre ACMA para consultar los detalles."


async def registrar(db: AsyncSession, actor: Actor, endpoint: str, claves: dict[str, Any], dispositivo_id: str | None, user_agent: str | None) -> SuscripcionPush:
    if not endpoint_permitido(endpoint) or not claves.get("p256dh") or not claves.get("auth"):
        raise ErrorAPI(422, "PUSH_SUSCRIPCION", "La suscripción del navegador no es válida.")
    from core.db import nueva_sesion
    from core.rls import CONTEXTO_SISTEMA
    # El mismo navegador puede cambiar de cuenta: asociar al usuario y familia de
    # sesión vigente, con exclusión por endpoint para evitar una doble titularidad.
    async with nueva_sesion(CONTEXTO_SISTEMA) as sistema:
        familia = (await sistema.execute(select(Sesion.familia_id).where(
            Sesion.id == actor.sesion_id, Sesion.usuario_id == actor.id,
            Sesion.revocada_at.is_(None), Sesion.expira_at > datetime.now(UTC)))).scalar_one_or_none()
        if familia is None:
            raise ErrorAPI(401, "PUSH_SESION", "Inicia sesión nuevamente.")
        await sistema.execute(text("SELECT pg_advisory_xact_lock(hashtextextended(:endpoint, 0))"), {"endpoint": endpoint})
        anteriores = (await sistema.execute(select(SuscripcionPush).where(SuscripcionPush.endpoint == endpoint))).scalars().all()
        s = next((fila for fila in anteriores if fila.usuario_id == actor.id), None)
        for fila in anteriores:
            if fila is not s:
                fila.activa = False
        if s is None:
            s = SuscripcionPush(usuario_id=actor.id, tenant_id=actor.tenant_id, prestador_id=actor.prestador_id, endpoint=endpoint)
            sistema.add(s)
        s.claves_json, s.dispositivo_id, s.user_agent, s.activa = claves, "sesion:" + str(familia), (user_agent or "")[:300], True
        await sistema.flush()
        await sistema.commit()
        return s


async def eliminar(db: AsyncSession, actor: Actor, endpoint: str) -> bool:
    s = (await db.execute(select(SuscripcionPush).where(SuscripcionPush.usuario_id == actor.id, SuscripcionPush.endpoint == endpoint))).scalar_one_or_none()
    if s is None:
        return False
    s.activa = False
    await db.flush()
    return True


def _enviar_sync(s: SuscripcionPush, carga: dict[str, Any]) -> str:
    from pywebpush import WebPushException, webpush

    if not endpoint_permitido(s.endpoint):
        return "invalido"
    try:
        webpush(subscription_info={"endpoint": s.endpoint, "keys": s.claves_json}, data=json.dumps(carga),
                vapid_private_key=config.vapid_clave_privada, vapid_claims={"sub": config.vapid_contacto}, ttl=3600)
        return "ok"
    except WebPushException as e:
        estado = getattr(getattr(e, "response", None), "status_code", None)
        log.warning("Push de navegador rechazado (%s)", estado)
        return "invalido" if estado in (404, 410) else "fallo"
    except Exception:
        log.warning("Push de navegador no entregado")
        return "fallo"


async def enviar_a_usuarios(db: AsyncSession, usuarios: list[UUID], titulo: str, cuerpo: str = "", datos: dict[str, Any] | None = None) -> int:
    """Las suscripciones son de otros usuarios (RLS "propio"), así que el envío y su marca se hacen en una sesión de sistema,
    independiente de la transacción de la petición."""
    from core.db import nueva_sesion
    from core.rls import CONTEXTO_SISTEMA

    usuarios = [u for u in usuarios if u]
    if not usuarios:
        return 0
    notificaciones.enviar(usuarios=usuarios, titulo=titulo, cuerpo=cuerpo, datos=datos or {}, canales=["push"])
    datos = datos or {}
    asunto, mensaje = vista_push(titulo, cuerpo, datos)
    carga = {"titulo": asunto, "cuerpo": mensaje, "datos": {"url": datos.get("url") or "/notificaciones"}}
    enviados = 0
    async with nueva_sesion(CONTEXTO_SISTEMA) as sistema:
        suscripciones = (await sistema.execute(select(SuscripcionPush).where(
            SuscripcionPush.usuario_id.in_(usuarios), SuscripcionPush.activa.is_(True),
            exists(select(Sesion.id).where(Sesion.usuario_id == SuscripcionPush.usuario_id,
                SuscripcionPush.dispositivo_id == "sesion:" + cast(Sesion.familia_id, String),
                Sesion.revocada_at.is_(None), Sesion.rotada_at.is_(None), Sesion.expira_at > datetime.now(UTC))),
            exists(select(Usuario.id).where(Usuario.id == SuscripcionPush.usuario_id,
                Usuario.estado == EstadoRegistro.activo))))).scalars().all()
        for s in suscripciones:
            if not habilitado():
                log.info("Push de navegador no configurado")
                continue
            else:
                ok = await asyncio.to_thread(_enviar_sync, s, carga)
            if ok == "ok":
                s.ultimo_envio_at = datetime.now(UTC)
                enviados += 1
            elif ok == "invalido":
                s.activa = False
        await sistema.commit()
    from services import push_android_service
    try:
        enviados += await push_android_service.enviar(usuarios, titulo, cuerpo, datos or {})
    except Exception:
        if not enviados:
            raise
        log.warning("Envío Android fallido; el canal web sí aceptó el aviso")
    return enviados


@folio_estados.suscribir
async def _push_por_transicion(db: AsyncSession, folio: Folio, anterior: EstadoFolio, nuevo: EstadoFolio, actor: ActorFolio, contexto: dict) -> None:
    """Persistir los avisos en la misma transacción que el folio; Celery los envía tras el commit."""
    from services.folio_push_eventos import avisar_folio
    if nuevo == EstadoFolio.asignado:
        await avisar_folio(db, folio, "asignado", "Trabajo asignado")
    elif nuevo == EstadoFolio.reasignado:
        await avisar_folio(db, folio, "reasignado", "Trabajo en reasignación",
                           "Se está actualizando la asignación del trabajo.")
    elif nuevo in TEXTO_ESTADO:
        await avisar_folio(db, folio, "estado", "Actualización de folio",
                           f"El folio {TEXTO_ESTADO[nuevo]}. Consulta ACMA.",
                           excluir=getattr(actor, "id", None), estado=nuevo.value)


@folio_estados.suscribir_creacion
async def _push_creacion(db, folio, actor):
    from services.folio_push_eventos import avisar_folio
    await avisar_folio(db, folio, 'nuevo', 'Nuevo folio')
