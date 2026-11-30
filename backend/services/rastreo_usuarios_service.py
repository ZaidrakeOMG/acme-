"""Ubicacion opt-in del propio usuario, independiente de los folios.

Solo guarda ultima coordenada por usuario, nunca un recorrido. RLS forzada
protege por actor y organizacion; las posiciones caducan despues de 90 s.
"""
from uuid import UUID

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from core.dependencias import Actor
from core.errors import ErrorAPI, prohibido
from models.base import Rol
from services import zonas_gps_service as zonas

ROLES_VISUALIZAN = {Rol.superadmin, Rol.admin_prestador, Rol.mesa_control,
                    Rol.despachador, Rol.admin_empresa, Rol.direccion_prestador}


def _sesion(actor: Actor) -> UUID:
    if actor.sesion_id is None:
        raise prohibido("Necesitas una sesión autenticada para compartir tu GPS")
    return actor.sesion_id


async def iniciar(db: AsyncSession, actor: Actor, dispositivo: str) -> dict:
    sid = _sesion(actor)
    await db.execute(text("""
        INSERT INTO rastreo_usuarios
          (usuario_id, sesion_id, tenant_id, prestador_id, dispositivo,
           lat, lng, precision_m, consentido_at, ultima_at, expira_at)
        VALUES (:id, :sid, :tenant, :prestador, :dispositivo,
                NULL, NULL, NULL, now(), NULL, now() + interval '90 seconds')
        ON CONFLICT (usuario_id) DO UPDATE SET
          sesion_id=EXCLUDED.sesion_id, tenant_id=EXCLUDED.tenant_id,
          prestador_id=EXCLUDED.prestador_id, dispositivo=EXCLUDED.dispositivo,
          lat=NULL, lng=NULL, precision_m=NULL, consentido_at=now(),
          ultima_at=NULL, expira_at=now() + interval '90 seconds'
    """), {"id": actor.id, "sid": sid, "tenant": actor.tenant_id,
           "prestador": actor.prestador_id, "dispositivo": dispositivo})
    return {"compartiendo": True, "ultima_at": None}


async def actualizar(db: AsyncSession, actor: Actor, lat: float, lng: float,
                     precision_m: float | None) -> dict:
    sid = _sesion(actor)
    if lat == 0 and lng == 0:
        raise ErrorAPI(422, "UBICACION_INVALIDA", "Coordenadas no válidas")
    fila = (await db.execute(text("""
        UPDATE rastreo_usuarios
           SET lat=:lat, lng=:lng, precision_m=:precision,
               ultima_at=now(), expira_at=now() + interval '90 seconds'
         WHERE usuario_id=:id AND sesion_id=:sid AND expira_at > now()
     RETURNING ultima_at
    """), {"lat": lat, "lng": lng, "precision": precision_m,
           "id": actor.id, "sid": sid})).first()
    if fila is None:
        raise ErrorAPI(409, "CONSENTIMIENTO_REQUERIDO",
                       "Tu sesión de ubicación venció o fue detenida; vuelve a activarla")
    return {"compartiendo": True, "ultima_at": fila[0]}


async def detener(db: AsyncSession, actor: Actor) -> dict:
    await db.execute(text("""
        DELETE FROM rastreo_usuarios WHERE usuario_id=:id AND sesion_id=:sid
    """), {"id": actor.id, "sid": _sesion(actor)})
    return {"compartiendo": False, "ultima_at": None}


async def mi_estado(db: AsyncSession, actor: Actor) -> dict:
    fila = (await db.execute(text("""
        SELECT ultima_at FROM rastreo_usuarios
         WHERE usuario_id=:id AND sesion_id=:sid AND expira_at > now()
    """), {"id": actor.id, "sid": _sesion(actor)})).first()
    return {"compartiendo": fila is not None, "ultima_at": fila[0] if fila else None}


async def usuarios_activos(db: AsyncSession, actor: Actor) -> list[dict]:
    if actor.rol not in ROLES_VISUALIZAN:
        raise prohibido("Este perfil no puede ver la ubicación de otros usuarios")
    filas = (await db.execute(text("""
        SELECT r.usuario_id, COALESCE(u.nombre, 'Usuario compartiendo') AS usuario_nombre,
               r.dispositivo, r.lat, r.lng, r.precision_m, r.ultima_at
          FROM rastreo_usuarios r
          LEFT JOIN usuarios u ON u.id = r.usuario_id
         WHERE r.expira_at > now()
           AND r.ultima_at > now() - interval '90 seconds'
           AND r.lat IS NOT NULL AND r.lng IS NOT NULL
           AND (:plataforma
              OR (:prestador_ok AND r.prestador_id=:prestador)
              OR (:tenant_ok AND r.tenant_id=:tenant))
         ORDER BY r.ultima_at DESC LIMIT 300
    """), {"plataforma": actor.es_superadmin,
           "prestador_ok": actor.rol in {Rol.admin_prestador, Rol.mesa_control, Rol.despachador, Rol.direccion_prestador},
           "prestador": actor.prestador_id,
           "tenant_ok": actor.rol == Rol.admin_empresa,
           "tenant": actor.tenant_id})).mappings().all()
    return [dict(f) for f in filas]


async def listar_usuarios_rastreables(db: AsyncSession, actor: Actor) -> list[dict]:
    """Todas las cuentas ACTIVAS visibles para el supervisor, incluso sin GPS.

    El estado activo es de la cuenta; NO afirma que esté conectado ahora.
    Las coordenadas solo se muestran con consentimiento reciente y dentro
    de la organización del supervisor (además de RLS en ambas tablas).
    """
    if actor.rol not in ROLES_VISUALIZAN:
        raise prohibido("No puedes consultar usuarios de otras cuentas")
    filas = (await db.execute(text("""
        SELECT u.id AS usuario_id, u.nombre AS usuario_nombre,
               u.rol::text AS rol, u.email AS correo, u.tenant_id AS zona_tenant_id, u.prestador_id AS zona_prestador_id,
               u.ultimo_acceso_at,
               CASE WHEN r.usuario_id IS NOT NULL THEN r.dispositivo ELSE NULL END AS dispositivo,
               (r.usuario_id IS NOT NULL) AS gps_activo,
               r.lat, r.lng, r.precision_m, r.ultima_at
          FROM usuarios u
          LEFT JOIN rastreo_usuarios r ON r.usuario_id = u.id
             AND r.expira_at > now()
             AND r.ultima_at > now() - interval '90 seconds'
             AND r.lat IS NOT NULL AND r.lng IS NOT NULL
         WHERE u.estado = 'activo'
           AND (:plataforma
             OR (:prestador_ok AND u.prestador_id = :prestador)
             OR (:tenant_ok AND u.tenant_id = :tenant))
         ORDER BY (r.usuario_id IS NOT NULL) DESC, lower(u.nombre), u.id
    """), {
        "plataforma": actor.es_superadmin,
        "prestador_ok": actor.rol in {
            Rol.admin_prestador, Rol.mesa_control, Rol.despachador, Rol.direccion_prestador
        },
        "prestador": actor.prestador_id,
        "tenant_ok": actor.rol == Rol.admin_empresa,
        "tenant": actor.tenant_id,
    })).mappings().all()
    disponibles = await zonas.listar(db, actor) if actor.rol in zonas.ROLES_LECTURA else []
    resultado = []
    for fila in filas:
        u = dict(fila)
        t, p = u.pop('zona_tenant_id'), u.pop('zona_prestador_id')
        if u['gps_activo'] and actor.rol in zonas.ROLES_LECTURA:
            propias = [z for z in disponibles if (t is not None and z['tenant_id'] == t) or (p is not None and z['prestador_id'] == p)]
            u['zona_nombre'], u['zona_estado'] = zonas.clasificar(u['lat'], u['lng'], float(u['precision_m']) if u['precision_m'] is not None else None, propias)
        resultado.append(u)
    return resultado
