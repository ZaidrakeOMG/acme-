"""Geocercas circulares de centros de trabajo. No guarda historial de ubicaciones."""
from math import asin, cos, radians, sin, sqrt
from uuid import UUID
from sqlalchemy import text
from core.errors import ErrorAPI, no_encontrado, prohibido
from models.base import Rol
from models.organizaciones import Prestador, Tenant
from services import auditoria

ROLES = (Rol.superadmin, Rol.admin_prestador, Rol.admin_empresa)
ROLES_LECTURA = (*ROLES, Rol.direccion_prestador)

def distancia_m(lat, lng, lat2, lng2):
    a, b = radians(lat), radians(lat2)
    h = sin((b-a)/2)**2 + cos(a)*cos(b)*sin(radians(lng2-lng)/2)**2
    return 6371000 * 2 * asin(sqrt(max(0, min(1, h))))

def clasificar(lat, lng, precision, zonas):
    if lat is None or lng is None:
        return None, None
    if not any(z["activa"] for z in zonas):
        return None, "sin_zonas"
    if precision is None:
        return None, "precision_insuficiente"
    candidatas = []
    for z in zonas:
        if not z["activa"]:
            continue
        d = distancia_m(lat, lng, z["lat"], z["lng"])
        if d + precision <= z["radio_m"]:
            candidatas.append((0, z["radio_m"], d, z["nombre"], "dentro"))
        elif d - precision <= z["radio_m"]:
            candidatas.append((1, z["radio_m"], d, z["nombre"], "posible"))
    if not candidatas:
        return None, "fuera"
    _, _, _, nombre, estado = min(candidatas)
    return nombre, estado

async def listar(db, actor):
    if actor.rol not in ROLES_LECTURA:
        raise prohibido("Solo administración y dirección consultan zonas GPS")
    filas = (await db.execute(text("SELECT * FROM zonas_gps ORDER BY nombre, id"))).mappings().all()
    return [dict(z) for z in filas]

async def guardar(db, actor, datos, request, zona_id=None, tenant_id=None, prestador_id=None):
    if actor.rol not in ROLES:
        raise prohibido("Solo administradores gestionan zonas GPS")
    antes = None
    if zona_id:
        fila = (await db.execute(text("SELECT * FROM zonas_gps WHERE id=:id FOR UPDATE"), {"id": zona_id})).mappings().first()
        if fila is None:
            raise no_encontrado("Zona GPS")
        antes = dict(fila)
        tenant_id, prestador_id = fila["tenant_id"], fila["prestador_id"]
    elif not actor.es_superadmin:
        tenant_id = actor.tenant_id if actor.rol == Rol.admin_empresa else None
        prestador_id = actor.prestador_id if actor.rol == Rol.admin_prestador else None
    if (tenant_id is None) == (prestador_id is None):
        raise ErrorAPI(422, "AMBITO_REQUERIDO", "Selecciona exactamente un cliente o prestador")
    if actor.rol == Rol.admin_empresa and tenant_id != actor.tenant_id or actor.rol == Rol.admin_prestador and prestador_id != actor.prestador_id:
        raise prohibido("Zona de otra organización")
    if tenant_id and await db.get(Tenant, tenant_id) is None or prestador_id and await db.get(Prestador, prestador_id) is None:
        raise no_encontrado("Organización")
    nombre = datos.nombre.strip()
    if len(nombre) < 2:
        raise ErrorAPI(422, "NOMBRE_INVALIDO", "Indica un nombre de zona")
    valores = datos.model_dump() | {"nombre": nombre, "tenant_id": tenant_id, "prestador_id": prestador_id}
    if zona_id:
        q = "UPDATE zonas_gps SET nombre=:nombre, lat=:lat, lng=:lng, radio_m=:radio_m, activa=:activa WHERE id=:id RETURNING *"
        valores["id"] = zona_id
    else:
        q = "INSERT INTO zonas_gps (tenant_id,prestador_id,nombre,lat,lng,radio_m,activa) VALUES (:tenant_id,:prestador_id,:nombre,:lat,:lng,:radio_m,:activa) RETURNING *"
    salida = dict((await db.execute(text(q), valores)).mappings().one())
    def jsonable(z):
        return {k: str(v) if isinstance(v, UUID) else v for k,v in z.items()} if z else None
    await auditoria.registrar_actor(db, actor, "gps.zona_edicion" if zona_id else "gps.zona_alta", request,
        tenant_id=tenant_id, prestador_id=prestador_id, recurso_tipo="zona_gps", recurso_id=salida["id"],
        antes=jsonable(antes), despues=jsonable(salida))
    return salida


async def eliminar(db, actor, zona_id, request):
    if actor.rol not in ROLES:
        raise prohibido("Solo administradores eliminan zonas GPS")
    fila = (await db.execute(text("DELETE FROM zonas_gps WHERE id=:id RETURNING *"), {"id": zona_id})).mappings().first()
    if fila is None:
        raise no_encontrado("Zona GPS")
    antes = {k: str(v) if isinstance(v, UUID) else v for k,v in fila.items()}
    await auditoria.registrar_actor(db, actor, "gps.zona_baja", request,
        tenant_id=fila["tenant_id"], prestador_id=fila["prestador_id"],
        recurso_tipo="zona_gps", recurso_id=fila["id"], antes=antes)
