"""Notificaciones multicanal (§6.1, P07): un único punto de entrada `notificar()` que resuelve el canal por evento y por
preferencia del usuario, encola cada envío en `notificaciones` y lo despacha en Celery (o en línea en pruebas).

Canales: `app` (bandeja interna), `push` (web-push de P05), `email` (SMTP de `services/correo.py`) y, desde F2-02,
`whatsapp` y `sms` (`services/mensajeria_service.py`). La bitácora `services/notificaciones.ENVIADAS` de P04–P06 se
conserva por compatibilidad.

F2-02: cuando el usuario pidió WhatsApp o SMS pero el canal no puede usarse —sin consentimiento, teléfono sin
verificar, horario de silencio, tope mensual, canal apagado en el tenant—, la notificación queda `omitida` con el
motivo escrito y el aviso **cae al siguiente canal** (push, correo o bandeja), para que nadie se quede sin enterarse.
"""
import logging
import uuid
from collections.abc import Iterable
from datetime import UTC, datetime
from typing import Any
from uuid import UUID

from sqlalchemy import event, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from core.config import config
from core.rls import SesionRLS
from models.base import EstadoRegistro, Rol
from models.minutas import CanalNotificacion, EstadoNotificacion, Notificacion, NotificacionPreferencia
from models.organizaciones import Prestador
from models.unidades import UsuarioUN
from models.usuarios import Usuario
from services import correo, notificaciones, push_service

log = logging.getLogger("acma.notificaciones")

# F2-02: los canales de mensajería ya no son de Fase 2; su disponibilidad la decide `mensajeria_service.evaluar()`.
MENSAJERIA = {CanalNotificacion.whatsapp, CanalNotificacion.sms}
CANALES_POR_DEFECTO: list[str] = ["app", "push", "email"]
# Canales por evento cuando el usuario no tiene preferencia (los demás eventos usan los tres de Fase 1).
CANALES_POR_EVENTO: dict[str, list[str]] = {
    "folio.nuevo": ["app", "push"],
    "folio.asignado": ["app", "push"],
    "folio.reasignado": ["app", "push"],
    "acma.recordatorio": ["app", "push"],
    "acma.prueba": ["push"],
    "acma.manual": ["app", "push"],
    "rutas.publicada": ["app", "push"],
    "rutas.recalculo_propuesto": ["app", "push"],
    "rutas.recalculo_aplicado": ["app", "push"],
    "folio.estado": ["app", "push"],
    "chat.mensaje": ["app", "push"],
    "minuta.enviada": ["app", "push", "email"],
    "minuta.pendiente_validacion": ["app", "push"],
    "calendario.publicado": ["app", "push", "email"],
    "trabajo_especial.enviado": ["app", "push", "email"],
    "trabajo_especial.programado": ["app", "push", "email"],
    "oc_activo.pendiente": ["app", "push", "email"],
}
EVENTOS: dict[str, str] = {
    "formulario.cancelacion_solicitada": "Solicitud de cancelación de formulario",
    "formulario.cancelacion_resuelta": "Resolución de cancelación de formulario",
    "minuta.enviada": "Minuta del día enviada",
    "minuta.pendiente_validacion": "Minuta pendiente de validación",
    "minuta.respondida": "Minuta respondida por el Admin UN",
    "minuta.vencida": "Minuta vencida sin respuesta",
    "hallazgo.respuesta": "Respuesta a un hallazgo",
    "cotizacion.solicitada": "Cotización solicitada",
    "cotizacion.enviada": "Cotización enviada al cliente",
    "cotizacion.respondida": "Cotización autorizada o rechazada",
    "seguimiento.cambio_estado": "Cambio de estado en un módulo de seguimiento",
    "seguimiento.escalada": "Reprogramación escalada al Admin empresa",
    "presupuesto.recordatorio": "Recordatorio de hallazgos diferidos por presupuesto",
    "clasificacion.pendiente": "Folio no crítico por clasificar",
    "clasificacion.incumplimiento": "Incumplimiento de clasificación del Admin UN",
    "calificacion.bajo_desempeno": "Calificación del Admin UN bajo el umbral",
    "aprobacion.pendiente": "Folio pendiente de tu autorización",
    "aprobacion.bloqueada": "Aprobación bloqueada por tiempo límite",
    "folio.nuevo": "Nuevo folio",
    "folio.asignado": "Trabajo asignado",
    "folio.reasignado": "Trabajo en reasignación",
    "chat.mensaje": "Nuevo mensaje de chat",
    "acma.recordatorio": "Recordatorio de novedades de ACMA",
    "acma.prueba": "Prueba de notificaciones ACMA",
    "acma.manual": "Aviso de ACMA",
    "folio.estado": "Cambio de estado del folio",
    "folio.vencimiento": "Folio próximo a vencer",
    "folio.espera": "Folio en espera de confirmación",
    "folio.revision": "Folio en revisión manual",
    "calendario.publicado": "Calendario de preventivos publicado",
    "autorizacion.solicitada": "Autorización de preventivo solicitada",
    "autorizacion.resuelta": "Autorización de preventivo resuelta",
    "trabajo_especial.urgencia": "Trabajo especial de urgencia creado por el cliente",
    "trabajo_especial.enviado": "Trabajo especial enviado para tu validación",
    "trabajo_especial.aceptado": "Trabajo especial aceptado por el cliente",
    "trabajo_especial.rechazado": "Trabajo especial rechazado por el cliente",
    "trabajo_especial.programado": "Trabajo especial programado (fecha confirmada)",
    "trabajo_especial.cerrado": "Trabajo especial terminado",
    "trabajo_especial.cancelado": "Trabajo especial cancelado",
    "oc_activo.pendiente": "Folio de instalación de activo pendiente de OC",
    "oc_activo.autorizada": "OC de activo autorizada: folio listo para asignar",
    "oc_activo.rechazada": "OC de activo rechazada",
    "oc_activo.equipo_incompleto": "Equipo instalado con ficha incompleta",
    "rutas.publicada": "Ruta de trabajo publicada",
    "rutas.recalculo_propuesto": "Propuesta de reasignación de ruta",
    "rutas.recalculo_aplicado": "Ruta de trabajo actualizada",
    "capacitacion.habilidad_retirada": "Certificación vencida",
    "capacitacion.certificacion_por_vencer": "Certificación próxima a vencer",
    "inventario.stock_negativo": "Inventario: existencia negativa",
    "oc.creada": "Orden de compra pendiente de aprobación",
    "oc.aprobada": "Orden de compra aprobada",
    "oc.recibida": "Orden de compra recibida",
    "alerta": "Alerta del sistema",
}


async def destinatarios_por_rol(db: AsyncSession, roles: Iterable[str | Rol], *, tenant_id: UUID | None = None, prestador_id: UUID | None = None,
                                un_id: UUID | None = None) -> list[UUID]:
    """Usuarios activos de esos roles en el tenant/prestador; para admin_un, los de la UN si se indica."""
    claves = {Rol(r) if isinstance(r, str) else r for r in roles}
    if not claves:
        return []
    consulta = select(Usuario.id, Usuario.rol).where(Usuario.rol.in_(claves), Usuario.estado == EstadoRegistro.activo)
    condiciones = []
    if tenant_id:
        condiciones.append(Usuario.tenant_id == tenant_id)
    if prestador_id:
        condiciones.append(Usuario.prestador_id == prestador_id)
    if condiciones:
        from sqlalchemy import or_

        consulta = consulta.where(or_(*condiciones))
    filas = (await db.execute(consulta)).all()
    if un_id and Rol.admin_un in claves:
        en_un = set((await db.execute(select(UsuarioUN.usuario_id).where(UsuarioUN.unidad_id == un_id))).scalars())
        filas = [f for f in filas if f.rol != Rol.admin_un or f.id in en_un]
    return [f.id for f in filas]


async def canales_de(db: AsyncSession, usuario_id: UUID, evento: str) -> list[str]:
    pref = (await db.execute(select(NotificacionPreferencia.canales_json).where(NotificacionPreferencia.usuario_id == usuario_id,
                                                                                 NotificacionPreferencia.evento == evento))).scalar()
    if pref is None:
        pref = (await db.execute(select(NotificacionPreferencia.canales_json).where(NotificacionPreferencia.usuario_id == usuario_id,
                                                                                     NotificacionPreferencia.evento == "*"))).scalar()
    if pref is not None:
        return [c for c in pref if c in CanalNotificacion.__members__]
    return list(CANALES_POR_EVENTO.get(evento, CANALES_POR_DEFECTO))


async def notificar(db: AsyncSession, evento: str, destinatarios: Iterable[UUID], datos: dict[str, Any] | None = None, *, asunto: str,
                    cuerpo: str = "", url: str | None = None, tenant_id: UUID | None = None, prestador_id: UUID | None = None,
                    canales: Iterable[str] | None = None, adjuntos: list[dict[str, Any]] | None = None, plantilla: str | None = None,
                    enviar_ahora: bool | None = None) -> list[Notificacion]:
    """Encola una notificación por destinatario y canal. `canales` fuerza los canales (p. ej. la minuta siempre va por email);
    si no, se usan las preferencias del usuario. `adjuntos`: [{nombre, clave_almacenamiento | contenido_base64, mime}] solo para email."""
    datos = dict(datos or {})
    ids = list(dict.fromkeys(destinatarios))
    creadas: list[Notificacion] = []
    ahora = datetime.now(UTC)
    for uid in ids:
        lista = [str(c) for c in canales] if canales is not None else await canales_de(db, uid, evento)
        usuario: Usuario | None = None
        usados = list(lista)
        respaldos: list[str] = []
        for canal_txt in lista:
            canal = CanalNotificacion(canal_txt)
            n = Notificacion(id=uuid.uuid4(), usuario_id=uid, tenant_id=tenant_id, prestador_id=prestador_id, evento=evento, canal=canal, asunto=asunto[:300],
                             cuerpo_json={"cuerpo": cuerpo, "datos": datos, "adjuntos": adjuntos or [], "plantilla": plantilla}, url=url, timestamp=ahora)
            if canal in MENSAJERIA:
                from services import mensajeria_service

                if usuario is None:
                    usuario = await db.get(Usuario, uid)
                puede, motivo = ((False, "usuario inexistente") if usuario is None else
                                 await mensajeria_service.evaluar(db, usuario, canal.value, evento, prestador_id=prestador_id,
                                                                  tenant_id=tenant_id, datos=datos))
                if not puede:
                    n.estado, n.proveedor_respuesta = EstadoNotificacion.omitida, motivo[:2000]
                    destino = mensajeria_service.canal_de_respaldo(usados)
                    if destino:
                        usados.append(destino)
                        respaldos.append(destino)
            elif canal == CanalNotificacion.app:
                n.estado, n.enviada_at = EstadoNotificacion.enviada, ahora  # la bandeja interna es inmediata
            db.add(n)
            creadas.append(n)
        for destino in respaldos:
            canal = CanalNotificacion(destino)
            r = Notificacion(id=uuid.uuid4(), usuario_id=uid, tenant_id=tenant_id, prestador_id=prestador_id, evento=evento, canal=canal, asunto=asunto[:300],
                             cuerpo_json={"cuerpo": cuerpo, "datos": {**datos, "respaldo_de": "mensajeria"}, "adjuntos": adjuntos or [],
                                          "plantilla": plantilla}, url=url, timestamp=ahora)
            if canal == CanalNotificacion.app:
                r.estado, r.enviada_at = EstadoNotificacion.enviada, ahora
            db.add(r)
            creadas.append(r)
    await db.flush()
    # Compatibilidad con P04–P06 (pruebas y log).
    notificaciones.enviar(usuarios=ids, tenant_id=tenant_id, prestador_id=prestador_id, titulo=asunto, cuerpo=cuerpo, datos={"evento": evento, **datos},
                          canales=sorted({c.canal.value for c in creadas}) or ["app"])
    pendientes = [n for n in creadas if n.estado == EstadoNotificacion.pendiente]
    if pendientes:
        inline = config.notificaciones_envio_inline if enviar_ahora is None else enviar_ahora
        if inline:
            await procesar(db, [n.id for n in pendientes])
        else:
            _programar_despues_commit(db.sync_session, [str(n.id) for n in pendientes])
    return creadas


_CLAVE_PENDIENTES = "acma.notificaciones.post_commit"


def _programar_despues_commit(sesion: SesionRLS, ids: list[str]) -> None:
    """Acumula IDs en la transacción. No despierta el worker antes del commit."""
    sesion.info.setdefault(_CLAVE_PENDIENTES, set()).update(ids)


@event.listens_for(SesionRLS, "after_commit")
def _despachar_despues_commit(sesion) -> None:
    # Un SAVEPOINT confirmado no es un commit durable de la transacción externa.
    if sesion.in_nested_transaction():
        return
    ids = sesion.info.pop(_CLAVE_PENDIENTES, set())
    if ids:
        _encolar_celery(sorted(ids))


@event.listens_for(SesionRLS, "after_transaction_end")
def _limpiar_pendientes(sesion, transaccion) -> None:
    # Rollback/close de la raíz: no enviar IDs de una transacción abortada.
    # IDs de savepoints abortados son inocuos: el worker solo lee filas persistidas.
    if transaccion.parent is None:
        sesion.info.pop(_CLAVE_PENDIENTES, None)


def _encolar_celery(ids: list[str]) -> None:
    try:
        from workers.tareas.notificaciones import enviar_notificaciones

        # Si el broker falla, el barrido de 5 s recupera los avisos persistidos.
        enviar_notificaciones.apply_async(args=[ids], retry=False, ignore_result=True)
    except Exception as e:  # noqa: BLE001 — sin broker (desarrollo) queda pendiente para la tarea periódica
        log.info("Notificaciones encoladas para la tarea periódica (sin broker: %s)", e)


# ----------------------------------------------------------------- envío

async def procesar(db: AsyncSession, ids: list[UUID] | None = None, limite: int = 200) -> dict[str, int]:
    """Envía las notificaciones pendientes (push y email). Idempotente: solo toma las que siguen `pendiente`."""
    consulta = select(Notificacion).where(Notificacion.estado == EstadoNotificacion.pendiente).order_by(Notificacion.timestamp).limit(limite).with_for_update(skip_locked=True)
    if ids is not None:
        if not ids:
            return {"enviadas": 0, "fallidas": 0, "omitidas": 0}
        consulta = consulta.where(Notificacion.id.in_(ids))
    filas = (await db.execute(consulta)).scalars().all()
    resumen = {"enviadas": 0, "fallidas": 0, "omitidas": 0}
    por_usuario: dict[UUID, Usuario | None] = {}
    for n in filas:
        if n.usuario_id not in por_usuario:
            por_usuario[n.usuario_id] = await db.get(Usuario, n.usuario_id)
        u = por_usuario[n.usuario_id]
        if u is None or u.estado != EstadoRegistro.activo:
            await _marcar(db, n, EstadoNotificacion.omitida, "usuario inactivo")
            resumen["omitidas"] += 1
            continue
        try:
            if n.canal == CanalNotificacion.email:
                estado, detalle = await _enviar_email(db, n, u)
            elif n.canal == CanalNotificacion.push:
                if n.evento == "folio.vencimiento":
                    from services import folio_vencimientos
                    if not await folio_vencimientos.vigente_para_envio(db, u.id, n.cuerpo_json.get("datos", {})):
                        await _marcar(db, n, EstadoNotificacion.omitida, "vencimiento no vigente o fuera de alcance")
                        resumen["omitidas"] += 1
                        continue
                if n.evento in ("folio.nuevo", "folio.asignado", "folio.reasignado", "folio.estado"):
                    from models.folios import Folio
                    from services.folio_push_eventos import destinatarios
                    fid = n.cuerpo_json.get("datos", {}).get("folio_id")
                    folio = await db.get(Folio, UUID(fid)) if fid else None
                    if folio is None or u.id not in await destinatarios(folio):
                        await _marcar(db, n, EstadoNotificacion.omitida, "folio fuera de alcance")
                        resumen["omitidas"] += 1
                        continue
                if n.evento == "acma.manual":
                    remitente_id = n.cuerpo_json.get("datos", {}).get("remitente_id")
                    remitente = await db.get(Usuario, UUID(remitente_id)) if remitente_id else None
                    permitido = remitente is not None and remitente.estado == EstadoRegistro.activo and (
                        remitente.rol == Rol.superadmin or
                        (remitente.rol == Rol.admin_prestador and
                         ((remitente.prestador_id is not None and remitente.prestador_id == u.prestador_id)
                          or remitente.id == u.id)))
                    if not permitido:
                        await _marcar(db, n, EstadoNotificacion.omitida, "remitente fuera de alcance")
                        resumen["omitidas"] += 1
                        continue
                if n.evento == "chat.mensaje":
                    from models.chat import ChatParticipante
                    cid = n.cuerpo_json.get("datos", {}).get("chat_id")
                    activo = (await db.execute(select(ChatParticipante.id).where(
                        ChatParticipante.chat_id == UUID(cid), ChatParticipante.usuario_id == u.id,
                        ChatParticipante.activo.is_(True)).limit(1))).scalar_one_or_none() if cid else None
                    if activo is None:
                        await _marcar(db, n, EstadoNotificacion.omitida, "chat fuera de alcance")
                        resumen["omitidas"] += 1
                        continue
                enviados = await push_service.enviar_a_usuarios(db, [u.id], n.asunto, n.cuerpo_json.get("cuerpo", ""), {**n.cuerpo_json.get("datos", {}), "url": n.url or "/notificaciones", "evento": n.evento})
                estado, detalle = ("enviada", f"push:{enviados}") if enviados else ("omitida", "sin suscripción push")
            elif n.canal in MENSAJERIA:  # F2-02
                from services import mensajeria_service

                estado, detalle = await mensajeria_service.enviar_notificacion(db, n, u)
            else:
                estado, detalle = "enviada", ""
        except Exception as e:  # noqa: BLE001
            log.exception("Fallo al enviar la notificación %s", n.id)
            estado, detalle = "fallida", str(e)[:500]
        await _marcar(db, n, EstadoNotificacion(estado), detalle)
        resumen["enviadas" if estado == "enviada" else "fallidas" if estado == "fallida" else "omitidas"] += 1
    await db.flush()
    return resumen


async def _marcar(db: AsyncSession, n: Notificacion, estado: EstadoNotificacion, detalle: str) -> None:
    await db.execute(update(Notificacion).where(Notificacion.id == n.id).values(estado=estado, proveedor_respuesta=detalle[:2000],
                                                                                 enviada_at=datetime.now(UTC) if estado == EstadoNotificacion.enviada else None))
    n.estado, n.proveedor_respuesta = estado, detalle[:2000]


async def _enviar_email(db: AsyncSession, n: Notificacion, u: Usuario) -> tuple[str, str]:
    prestador = await db.get(Prestador, n.prestador_id) if n.prestador_id else None
    marca = {"prestador": prestador.razon_social if prestador else "ACMA", "color_primario": prestador.color_primario if prestador else "#1C3D8F",
             "color_acento": prestador.color_acento if prestador else "#A2C62B"}
    cuerpo = n.cuerpo_json
    base_url = config.app_url_publica.rstrip("/")
    url = f"{base_url}{n.url}" if n.url and n.url.startswith("/") else (n.url or base_url)
    if n.evento == "auth.restablecer_contrasena":
        # Correo transaccional: enlace completo visible para copiar si un lector
        # de Gmail/Outlook bloquea el botón. Nunca registrar el token en logs.
        # Formulario HTML ligero, sin JS ni service worker: compatible con Safari
        # aunque falle la navegación SPA de un navegador embebido.
        # Mantener el enlace SPA como alternativa y nunca registrar el token.
        url_ligera = url.replace("/restablecer?token=", "/restablecer/seguro?token=", 1)
        html = correo.plantilla("restablecer", titulo=n.asunto, cuerpo=cuerpo.get("cuerpo", ""),
                                url=url_ligera, url_spa=url, **marca)
    elif cuerpo.get("plantilla") and cuerpo.get("datos", {}).get("html_valores"):
        html = correo.plantilla(cuerpo["plantilla"], **{"titulo": n.asunto, "url": url, **marca, **cuerpo["datos"]["html_valores"]})
    else:
        detalle = cuerpo.get("datos", {}).get("detalle_html", "")
        html = correo.plantilla("generico", titulo=n.asunto, cuerpo=cuerpo.get("cuerpo", ""), detalle_html=detalle, url=url,
                                texto_boton=cuerpo.get("datos", {}).get("texto_boton", "Abrir en ACMA"), **marca)
    adjuntos = []
    for a in cuerpo.get("adjuntos", []):
        try:
            from services.almacenamiento import obtener_almacenamiento

            contenido = obtener_almacenamiento().leer(a["clave"]) if a.get("clave") else b""
            if contenido:
                adjuntos.append(correo.Adjunto(nombre=a.get("nombre", "adjunto.pdf"), contenido=contenido, mime=a.get("mime", "application/pdf")))
        except Exception as e:  # noqa: BLE001
            log.warning("Adjunto %s no disponible: %s", a, e)
    return await correo.enviar(correo.Correo(destinatarios=[u.email], asunto=n.asunto, html=html, adjuntos=adjuntos))


# ---------------------------------------------------------------- bandeja

async def bandeja(db: AsyncSession, usuario_id: UUID, solo_no_leidas: bool, limite: int) -> list[Notificacion]:
    consulta = select(Notificacion).where(Notificacion.usuario_id == usuario_id, Notificacion.canal == CanalNotificacion.app).order_by(Notificacion.timestamp.desc()).limit(limite)
    if solo_no_leidas:
        consulta = consulta.where(Notificacion.leida_at.is_(None))
    return list((await db.execute(consulta)).scalars())


async def no_leidas(db: AsyncSession, usuario_id: UUID) -> int:
    from sqlalchemy import func

    return (await db.execute(select(func.count()).select_from(Notificacion).where(Notificacion.usuario_id == usuario_id, Notificacion.canal == CanalNotificacion.app,
                                                                                   Notificacion.leida_at.is_(None)))).scalar() or 0


async def marcar_leidas(db: AsyncSession, usuario_id: UUID, ids: list[UUID] | None) -> int:
    consulta = update(Notificacion).where(Notificacion.usuario_id == usuario_id, Notificacion.canal == CanalNotificacion.app, Notificacion.leida_at.is_(None))
    if ids:
        consulta = consulta.where(Notificacion.id.in_(ids))
    r = await db.execute(consulta.values(leida_at=datetime.now(UTC)))
    return r.rowcount or 0


async def preferencias(db: AsyncSession, usuario_id: UUID) -> list[NotificacionPreferencia]:
    return list((await db.execute(select(NotificacionPreferencia).where(NotificacionPreferencia.usuario_id == usuario_id).order_by(NotificacionPreferencia.evento))).scalars())


async def guardar_preferencia(db: AsyncSession, usuario: Usuario, evento: str, canales: list[str]) -> NotificacionPreferencia:
    if evento != "*" and evento not in EVENTOS:
        from core.errors import ErrorAPI

        raise ErrorAPI(422, "EVENTO_DESCONOCIDO", f"Evento {evento} no existe; usa uno del catálogo o '*'")
    validos = [c for c in canales if c in CanalNotificacion.__members__]
    p = (await db.execute(select(NotificacionPreferencia).where(NotificacionPreferencia.usuario_id == usuario.id, NotificacionPreferencia.evento == evento))).scalar_one_or_none()
    if p is None:
        p = NotificacionPreferencia(usuario_id=usuario.id, tenant_id=usuario.tenant_id, prestador_id=usuario.prestador_id, evento=evento, canales_json=validos)
        db.add(p)
    else:
        p.canales_json = validos
    await db.flush()
    return p
