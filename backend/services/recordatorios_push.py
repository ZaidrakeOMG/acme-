"""Avisos operativos de revisión de cuenta, sin información de clientes en pantalla bloqueada."""
from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo

from sqlalchemy import select, text

from models.minutas import Notificacion
from services import notificaciones_service

EVENTO = "acma.recordatorio"
ZONA = ZoneInfo("America/Mexico_City")


def ventana_recordatorio(ahora: datetime):
    local = ahora.astimezone(ZONA)
    # Dos avisos al día entre semana; la ventana permite reinicios del worker.
    if local.weekday() >= 5 or local.hour not in (8, 16):
        return None
    inicio = local.replace(minute=0, second=0, microsecond=0).astimezone(UTC)
    return inicio, inicio + timedelta(hours=1)


async def generar_recordatorios(db, ahora=None):
    ventana = ventana_recordatorio(ahora or datetime.now(UTC))
    if ventana is None:
        return 0
    inicio, fin = ventana
    if not (await db.execute(text("SELECT pg_try_advisory_xact_lock(734219064)"))).scalar_one():
        return 0
    usuarios = (await db.execute(text("""SELECT DISTINCT u.id, u.tenant_id, u.prestador_id
        FROM usuarios u JOIN push_android p ON p.usuario_id=u.id
        WHERE u.estado='activo' AND EXISTS (
            SELECT 1 FROM sesiones s WHERE s.familia_id=p.familia_id AND s.usuario_id=u.id
            AND s.revocada_at IS NULL AND s.rotada_at IS NULL AND s.expira_at > now())
        """))).all()
    enviados = 0
    for u in usuarios:
        existe = (await db.execute(select(Notificacion.id).where(
            Notificacion.usuario_id == u.id, Notificacion.evento == EVENTO,
            Notificacion.timestamp >= inicio, Notificacion.timestamp < fin).limit(1))).scalar_one_or_none()
        if existe:
            continue
        canales = [c for c in await notificaciones_service.canales_de(db, u.id, EVENTO) if c in ("app", "push")]
        if "push" not in canales:
            continue
        await notificaciones_service.notificar(db, EVENTO, [u.id],
            asunto="Revisa tus pendientes ACMA",
            cuerpo="Consulta tus trabajos asignados, mensajes y novedades en ACMA.",
            url="/notificaciones", tenant_id=u.tenant_id, prestador_id=u.prestador_id,
            canales=canales, enviar_ahora=False)
        enviados += 1
    return enviados
