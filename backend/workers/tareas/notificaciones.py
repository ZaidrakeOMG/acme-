"""Envío en background de las notificaciones encoladas por `services/notificaciones_service.notificar()` (P07)."""
import asyncio
import logging
from time import monotonic
from uuid import UUID

from services import notificaciones_service
from workers.celery_app import celery_app
from workers.tareas import sesion_tarea

log = logging.getLogger("acma.tareas.notificaciones")
_ultima_revision_recordatorios: float | None = None


async def enviar_notificaciones_async(ids: list[str] | None = None, url: str | None = None) -> dict:
    async with sesion_tarea(url=url) as db:
        resumen = await notificaciones_service.procesar(db, [UUID(i) for i in ids] if ids else None)
        await db.commit()
    return resumen


@celery_app.task(name="acma.enviar_notificaciones")
def enviar_notificaciones(ids: list[str] | None = None) -> dict:
    resumen = asyncio.run(enviar_notificaciones_async(ids))
    log.info("enviar_notificaciones: %s", resumen)
    return resumen


@celery_app.task(name="acma.enviar_notificaciones_pendientes")
def enviar_notificaciones_pendientes() -> dict:
    """Barrido periódico: lo que quedó pendiente sin broker o tras un fallo transitorio."""
    global _ultima_revision_recordatorios
    ahora = monotonic()
    revisar = _ultima_revision_recordatorios is None or ahora - _ultima_revision_recordatorios >= 60
    if revisar:
        _ultima_revision_recordatorios = ahora
    return asyncio.run(ciclo_notificaciones_async(revisar_recordatorios=revisar))


async def ciclo_notificaciones_async(url: str | None = None, *, revisar_recordatorios: bool = True) -> dict:
    # Los avisos pendientes se revisan cada 5 segundos; los recordatorios solo cada minuto.
    # Los horarios y la deduplicación por usuario/ventana se conservan.
    if revisar_recordatorios:
        from datetime import UTC, datetime
        from services.recordatorios_push import generar_recordatorios, ventana_recordatorio
        ahora = datetime.now(UTC)
        if ventana_recordatorio(ahora) is not None:
            try:
                async with sesion_tarea(url=url) as db:
                    cantidad = await generar_recordatorios(db, ahora=ahora)
                    await db.commit()
                    if cantidad:
                        log.info("Recordatorios ACMA encolados: %s", cantidad)
            except Exception:
                log.exception("No se pudieron generar recordatorios ACMA")
    return await enviar_notificaciones_async(None, url=url)
