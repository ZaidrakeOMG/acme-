"""Bandeja de notificaciones y preferencias por evento (§6.1). P07."""
from datetime import UTC, datetime, timedelta
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Request
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import func, select, text

from core.dependencias import DB, Actor, ActorActual, requiere_rol
from core.errors import ErrorAPI, no_encontrado
from models.base import EstadoRegistro, Rol
from models.minutas import CanalNotificacion, Notificacion
from models.usuarios import Usuario
from schemas.comun import RESPUESTAS_ERROR
from schemas.minutas import MarcarLeidasEntrada, NotificacionSalida, PreferenciaEntrada, PreferenciaSalida
from services import auditoria, notificaciones_service

router = APIRouter(prefix="/api/notificaciones", tags=["Notificaciones"], responses=RESPUESTAS_ERROR)


def _salida(n) -> NotificacionSalida:
    return NotificacionSalida(id=n.id, evento=n.evento, canal=n.canal, asunto=n.asunto, cuerpo=n.cuerpo_json.get("cuerpo", ""), datos=n.cuerpo_json.get("datos", {}),
                              estado=n.estado, timestamp=n.timestamp, leida_at=n.leida_at, url=n.url)


@router.get("", response_model=list[NotificacionSalida], summary="Bandeja interna (canal app)")
async def bandeja(db: DB, actor: ActorActual, solo_no_leidas: bool = False, limite: int = Query(default=50, ge=1, le=200)):
    return [_salida(n) for n in await notificaciones_service.bandeja(db, actor.id, solo_no_leidas, limite)]


@router.get("/no-leidas", summary="Conteo de no leídas (campana)")
async def no_leidas(db: DB, actor: ActorActual) -> dict:
    return {"no_leidas": await notificaciones_service.no_leidas(db, actor.id)}


@router.post("/leidas", summary="Marcar como leídas (todas o por ids)")
async def marcar(datos: MarcarLeidasEntrada, db: DB, actor: ActorActual) -> dict:
    n = await notificaciones_service.marcar_leidas(db, actor.id, datos.ids)
    await db.commit()
    return {"marcadas": n}


@router.get("/eventos", summary="Catálogo de eventos notificables y canales disponibles",
            description="Desde F2-02 WhatsApp y SMS son canales normales: `disponible` dice si el prestador o el "
                        "tenant los tiene activos, y `requiere_telefono`, que hace falta verificar el número.")
async def eventos(db: DB, actor: ActorActual) -> dict:
    from services import mensajeria_service
    from services.mensajeria.plantillas import CATALOGO

    cfg = await mensajeria_service.configuracion(db, actor.prestador_id, actor.tenant_id)
    if cfg is None and actor.tenant_id:
        from models.organizaciones import TenantPrestador

        for prestador_id in (await db.execute(select(TenantPrestador.prestador_id).where(
                TenantPrestador.tenant_id == actor.tenant_id))).scalars():
            cfg = await mensajeria_service.configuracion(db, prestador_id, actor.tenant_id)
            if cfg is not None:
                break
    plantillas = {p.evento for p in CATALOGO}
    return {"eventos": [{"clave": k, "nombre": v,
                         "canales_default": notificaciones_service.CANALES_POR_EVENTO.get(k, notificaciones_service.CANALES_POR_DEFECTO),
                         "tiene_plantilla": k in plantillas}
                        for k, v in notificaciones_service.EVENTOS.items()],
            "canales": [{"clave": "app", "nombre": "Bandeja en la app", "disponible": True},
                        {"clave": "push", "nombre": "Push", "disponible": True},
                        {"clave": "email", "nombre": "Correo", "disponible": True},
                        {"clave": "whatsapp", "nombre": "WhatsApp", "requiere_telefono": True,
                         "disponible": bool(cfg and cfg.whatsapp_activo),
                         "modo": mensajeria_service.proveedores.modo_de_canal("whatsapp")},
                        {"clave": "sms", "nombre": "SMS", "requiere_telefono": True,
                         "disponible": bool(cfg and cfg.sms_activo),
                         "modo": mensajeria_service.proveedores.modo_de_canal("sms")}]}


@router.get("/preferencias", response_model=list[PreferenciaSalida], summary="Mis preferencias por evento ('*' = todos)")
async def preferencias(db: DB, actor: ActorActual):
    return [PreferenciaSalida(evento=p.evento, canales=p.canales_json) for p in await notificaciones_service.preferencias(db, actor.id)]


@router.put("/preferencias", response_model=PreferenciaSalida, summary="Guardar preferencia de canales para un evento")
async def guardar_preferencia(datos: PreferenciaEntrada, request: Request, db: DB, actor: ActorActual):
    u = await db.get(Usuario, actor.id)
    p = await notificaciones_service.guardar_preferencia(db, u, datos.evento, [c.value for c in datos.canales])
    await auditoria.registrar_actor(db, actor, "notificaciones.preferencia", request, recurso_tipo="notificacion_preferencia", recurso_id=p.id,
                                    despues={"evento": datos.evento, "canales": p.canales_json})
    await db.commit()
    return PreferenciaSalida(evento=p.evento, canales=p.canales_json)


@router.post("/procesar", summary="Enviar ahora las pendientes (operación / pruebas)")
async def procesar(db: DB, actor: Actor = Depends(requiere_rol(Rol.superadmin, Rol.admin_prestador))) -> dict:
    r = await notificaciones_service.procesar(db)
    await db.commit()
    return r


# Envío operativo manual: un destinatario explícito, sin WhatsApp, SMS ni datos de tokens.
class AvisoManualEntrada(BaseModel):
    destinatario_id: UUID
    asunto: str = Field(min_length=1, max_length=120)
    cuerpo: str = Field(min_length=1, max_length=1000)

    @field_validator("asunto", "cuerpo")
    @classmethod
    def limpiar(cls, valor: str) -> str:
        valor = valor.strip()
        if not valor:
            raise ValueError("Escribe un mensaje")
        return valor


def _destinatarios_manuales(actor: Actor):
    consulta = select(Usuario).where(Usuario.estado == EstadoRegistro.activo)
    if actor.rol != Rol.superadmin:
        consulta = consulta.where(Usuario.prestador_id == actor.prestador_id) if actor.prestador_id else consulta.where(Usuario.id == actor.id)
    return consulta


@router.get("/manual/destinatarios", summary="Destinatarios activos permitidos para avisos manuales")
async def destinatarios_manuales(db: DB, actor: Actor = Depends(requiere_rol(Rol.superadmin, Rol.admin_prestador))):
    usuarios = (await db.execute(_destinatarios_manuales(actor).order_by(Usuario.nombre))).scalars().all()
    return [{"id": u.id, "nombre": u.nombre, "rol": u.rol.value} for u in usuarios]


@router.post("/manual", status_code=201, summary="Enviar un aviso real a una cuenta de ACMA")
async def enviar_manual(datos: AvisoManualEntrada, request: Request, db: DB,
                        actor: Actor = Depends(requiere_rol(Rol.superadmin, Rol.admin_prestador))):
    u = (await db.execute(_destinatarios_manuales(actor).where(Usuario.id == datos.destinatario_id))).scalar_one_or_none()
    if u is None:
        raise no_encontrado("Destinatario")
    # Evita envíos masivos accidentales y dobles solicitudes concurrentes por administrador.
    await db.execute(text("SELECT pg_advisory_xact_lock(hashtextextended(:clave, 0))"), {"clave": "aviso-manual:" + str(actor.id)})
    recientes = (await db.execute(select(func.count(Notificacion.id)).where(
        Notificacion.evento == "acma.manual", Notificacion.canal == CanalNotificacion.push,
        Notificacion.cuerpo_json["datos"]["remitente_id"].astext == str(actor.id),
        Notificacion.timestamp >= datetime.now(UTC) - timedelta(minutes=1)))).scalar_one()
    if recientes >= 5:
        raise ErrorAPI(429, "LIMITE_AVISOS", "Máximo cinco avisos manuales por minuto.")
    filas = await notificaciones_service.notificar(db, "acma.manual", [u.id],
        {"remitente_id": str(actor.id)}, asunto=datos.asunto, cuerpo=datos.cuerpo,
        url="/notificaciones", tenant_id=u.tenant_id, prestador_id=u.prestador_id,
        canales=["app", "push"], enviar_ahora=False)
    push = next(n for n in filas if n.canal == CanalNotificacion.push)
    await auditoria.registrar_actor(db, actor, "notificacion.manual", request,
        recurso_tipo="notificacion", recurso_id=push.id,
        despues={"destinatario_id": str(u.id)})
    await db.commit()
    # Tras el commit el worker puede ver la fila; el barrido periódico es el respaldo.
    notificaciones_service._encolar_celery([str(push.id)])
    return {"id": push.id, "estado": push.estado.value}


@router.get("/manual/{aviso_id}", summary="Consultar resultado del aviso enviado por esta cuenta")
async def estado_manual(aviso_id: UUID, db: DB,
                        actor: Actor = Depends(requiere_rol(Rol.superadmin, Rol.admin_prestador))):
    n = (await db.execute(select(Notificacion).where(
        Notificacion.id == aviso_id, Notificacion.evento == "acma.manual",
        Notificacion.canal == CanalNotificacion.push,
        Notificacion.cuerpo_json["datos"]["remitente_id"].astext == str(actor.id)))).scalar_one_or_none()
    if n is None:
        raise no_encontrado("Aviso")
    return {"id": n.id, "estado": n.estado.value}
