"""Recordatorios de resolución SLA para el técnico asignado y el supervisor de su mercado."""
from datetime import UTC, datetime
from math import ceil
from sqlalchemy import select, text, or_
from models.base import Rol, EstadoRegistro
from models.folios import Folio, FolioSLA, EstadoFolio
from models.sla import FolioSLAPausa
from models.usuarios import Usuario
from models.unidades import UsuarioGrupo, GrupoUNMiembro, GrupoUN
from services import notificaciones_service, sla_service

UMBRALES = (60, 30, 15)

def umbrales_alcanzados(restantes: float) -> tuple[int, ...]:
    """Si el proceso arranca tarde, notificar solo el umbral más urgente."""
    if restantes <= 0:
        return ()
    return tuple(u for u in UMBRALES if restantes <= u)

async def destinatarios_vencimiento(db, folio):
    # Mercado = grupos de UN asignados al supervisor, con grupo activo del mismo tenant.
    mercados = (select(UsuarioGrupo.usuario_id)
        .join(GrupoUNMiembro, GrupoUNMiembro.grupo_id == UsuarioGrupo.grupo_id)
        .join(GrupoUN, GrupoUN.id == UsuarioGrupo.grupo_id)
        .where(GrupoUNMiembro.unidad_id == folio.un_id,
               UsuarioGrupo.tenant_id == folio.tenant_id,
               GrupoUNMiembro.tenant_id == folio.tenant_id,
               GrupoUN.tenant_id == folio.tenant_id, GrupoUN.estado == EstadoRegistro.activo))
    return list((await db.execute(select(Usuario.id).where(
        Usuario.estado == EstadoRegistro.activo,
        or_(
            (Usuario.rol == Rol.tecnico) & (Usuario.id == folio.tecnico_id) & (Usuario.prestador_id == folio.prestador_id),
            (Usuario.rol == Rol.supervisor_operadores) & (Usuario.tenant_id == folio.tenant_id) & Usuario.id.in_(mercados),
        )
    ))).scalars())

async def minutos_restantes(db, folio, sla, ahora):
    if (folio.estado in (EstadoFolio.cerrado, EstadoFolio.cancelado)
        or sla.tiempo_inicio is None or sla.tiempo_fin is not None
        or sla.excluir_sla_por_cliente or not sla.limite_sla_min):
        return None
    pausado = (await db.execute(select(FolioSLAPausa.id).where(
        FolioSLAPausa.folio_id == folio.id, FolioSLAPausa.fin.is_(None)).limit(1))).scalar_one_or_none()
    if pausado is not None:
        return None
    pausas = await sla_service.minutos_pausados(db, folio.id, ahora)
    exclusiones = await sla_service.minutos_excluidos(db, folio.id)
    transcurrido = max(0.0, (ahora - sla.tiempo_inicio).total_seconds() / 60 - pausas - exclusiones)
    return sla.limite_sla_min - transcurrido

async def evaluar(db, ahora=None):
    ahora = ahora or datetime.now(UTC)
    # Un solo evaluador por base; la llave única sigue protegiendo los reintentos.
    tomado = (await db.execute(text("SELECT pg_try_advisory_xact_lock(734219063)"))).scalar_one()
    if not tomado:
        return {"revisados": 0, "avisos": 0}
    filas = (await db.execute(select(Folio, FolioSLA).join(FolioSLA, FolioSLA.folio_id == Folio.id)
        .where(Folio.estado.notin_([EstadoFolio.cerrado, EstadoFolio.cancelado]),
               FolioSLA.tiempo_inicio.is_not(None), FolioSLA.tiempo_fin.is_(None),
               FolioSLA.excluir_sla_por_cliente.is_(False), FolioSLA.limite_sla_min > 0))).all()
    avisos = 0
    for folio, sla in filas:
        restantes = await minutos_restantes(db, folio, sla, ahora)
        etapas = umbrales_alcanzados(restantes) if restantes is not None else ()
        if not etapas:
            continue
        ids = await destinatarios_vencimiento(db, folio)
        nuevos = []
        for uid in ids:
            ultima_nueva = False
            for etapa in etapas:
                insertada = (await db.execute(text("""INSERT INTO folio_avisos_vencimiento(folio_id,usuario_id,umbral_min)
                    VALUES (:folio,:usuario,:umbral) ON CONFLICT DO NOTHING RETURNING umbral_min"""),
                    {"folio":folio.id, "usuario":uid, "umbral":etapa})).scalar_one_or_none()
                if etapa == etapas[-1]:
                    ultima_nueva = insertada is not None
            if ultima_nueva:
                nuevos.append(uid)
        if nuevos:
            minutos = ceil(restantes)
            await notificaciones_service.notificar(db, "folio.vencimiento", nuevos,
                {"folio_id":str(folio.id), "umbral_min":etapas[-1], "minutos_restantes":minutos},
                asunto=f"Folio próximo a vencer · {folio.numero_folio}",
                cuerpo=f"Quedan aproximadamente {minutos} minutos del SLA de resolución.",
                url=f"/folio-aviso/{folio.id}", tenant_id=folio.tenant_id, prestador_id=folio.prestador_id,
                canales=["app","push"], enviar_ahora=False)
            avisos += len(nuevos)
    return {"revisados": len(filas), "avisos": avisos}

async def vigente_para_envio(db, usuario_id, datos):
    """Revalidar al despachar: sin avisar a técnicos reasignados ni a mercados retirados."""
    from uuid import UUID
    try:
        id_folio = UUID(datos["folio_id"])
        umbral = int(datos["umbral_min"])
    except (KeyError, ValueError, TypeError):
        return False
    fila = (await db.execute(select(Folio, FolioSLA).join(FolioSLA, FolioSLA.folio_id == Folio.id)
        .where(Folio.id == id_folio))).one_or_none()
    if fila is None or umbral not in UMBRALES:
        return False
    folio, sla = fila
    restantes = await minutos_restantes(db, folio, sla, datetime.now(UTC))
    return (restantes is not None and 0 < restantes <= umbral
        and usuario_id in await destinatarios_vencimiento(db, folio))
