"""OAuth de Drive y pruebas de respaldo. Solo superadmin puede operar la integración."""
from datetime import UTC, date, datetime
from io import BytesIO
from hmac import compare_digest
import json
import re
import secrets
from uuid import UUID

import httpx
from fastapi import APIRouter, Depends, Query, Request, Response
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import RedirectResponse
from redis.asyncio import Redis
from redis.exceptions import RedisError

from core.config import config
from core.db import nueva_sesion
from core.dependencias import Actor, DB, requiere_rol
from core.errors import ErrorAPI
from core.rls import CONTEXTO_SISTEMA
from models.base import Rol, EstadoRegistro
from models.formularios import FormularioRespuesta
from models.usuarios import Usuario, Sesion
from services import google_drive as svc
from services.formularios import bitacoras

router = APIRouter(prefix="/api/integraciones/google-drive", tags=["Integraciones"])
ADMIN = requiere_rol(Rol.superadmin)
LECTOR = requiere_rol(*bitacoras.ROLES)
COOKIE = "acma_drive_state"
PATH = "/api/integraciones/google-drive/callback"
LOCK = "acma:google-drive:lock:v1"


def redis_cliente():
    return Redis.from_url(config.redis_url, decode_responses=True, socket_timeout=5)


def state_key(state):
    return "acma:google-drive:state:" + state


@router.get("/estado")
async def estado(actor: Actor = Depends(LECTOR)):
    base = {"configurado": svc.configurado(), "autorizado": False, "origen": svc.origen(),
            "carpeta": None, "mensaje": None}
    if not base["configurado"]:
        return estado_visible(base, actor)
    if not await svc.leer_credenciales():
        return estado_visible(base, actor)
    try:
        async with httpx.AsyncClient(timeout=25) as c:
            g = await svc.cliente_autorizado(c)
            base.update(autorizado=True, carpeta=await g.raiz())
    except ErrorAPI as e:
        base["mensaje"] = e.mensaje
    return estado_visible(base, actor)


def estado_visible(base, actor):
    if actor.es_superadmin:
        return base
    # Los usuarios de Bitácoras ven disponibilidad, no identificadores globales,
    # URL de OAuth ni información de la cuenta empresarial.
    carpeta = base.get("carpeta")
    return {"configurado": base["configurado"], "autorizado": base["autorizado"],
            "origen": "", "carpeta": {"lista": bool(carpeta and carpeta.get("lista")),
                                      "id": None, "nombre": None},
            "mensaje": "El respaldo no está disponible." if base.get("mensaje") else None}


@router.post("/autorizar")
async def autorizar(request: Request, response: Response, actor: Actor = Depends(ADMIN)):
    svc.exigir_config()
    if request.url.netloc.lower() != svc.origen().split("://", 1)[1].lower():
        raise ErrorAPI(409, "DRIVE_ORIGEN", "Abre ACMA desde el dominio de autorización indicado.")
    if actor.sesion_id is None:
        raise ErrorAPI(401, "DRIVE_SESION", "Inicia una sesión administrativa vigente.")
    state, verifier = secrets.token_urlsafe(32), secrets.token_urlsafe(64)
    try:
        async with redis_cliente() as r:
            await r.set(state_key(state), json.dumps({"verifier": verifier, "actor": str(actor.id),
                                                     "sid": str(actor.sesion_id)}), ex=600)
    except RedisError:
        raise ErrorAPI(503, "DRIVE_ESTADO", "No se pudo iniciar la autorización.") from None
    response.set_cookie(COOKIE, state, max_age=600, httponly=True, secure=True, samesite="lax", path=PATH)
    return {"url": svc.nueva_autorizacion(state, verifier)}


def salida_callback(resultado):
    r = RedirectResponse("/bitacoras?drive=" + resultado, status_code=303)
    r.delete_cookie(COOKIE, path=PATH, secure=True, httponly=True, samesite="lax")
    r.headers["Cache-Control"] = "no-store"
    return r


@router.get("/callback", include_in_schema=False)
async def callback(request: Request, state: str = "", code: str = "", error: str = ""):
    cookie = request.cookies.get(COOKIE, "")
    if (not svc.configurado() or not re.fullmatch(r'[A-Za-z0-9_-]{43}', state)
            or not re.fullmatch(r'[A-Za-z0-9_-]{43}', cookie) or not compare_digest(state, cookie)):
        return salida_callback("estado_invalido")
    try:
        async with redis_cliente() as r:
            raw = await r.getdel(state_key(state))
            if not raw:
                return salida_callback("estado_invalido")
            if error or not code:
                return salida_callback("cancelado")
            data = json.loads(raw)
            # Verificar nuevamente que el usuario y la sesión que iniciaron OAuth siguen autorizados.
            async with nueva_sesion(CONTEXTO_SISTEMA) as db:
                u = await db.get(Usuario, UUID(data["actor"]))
                s = await db.get(Sesion, UUID(data["sid"]))
                if (not u or u.rol != Rol.superadmin or u.estado != EstadoRegistro.activo
                        or not s or s.usuario_id != u.id or s.revocada_at is not None
                        or s.expira_at <= datetime.now(UTC)):
                    return salida_callback("estado_invalido")
            async with r.lock(LOCK, timeout=180, blocking_timeout=2):
                t = await svc.token_google(grant_type="authorization_code", code=code,
                                           redirect_uri=config.google_drive_redirect_uri,
                                           code_verifier=data["verifier"])
                if svc.SCOPE not in t.get("scope", "").split() or not t.get("refresh_token"):
                    return salida_callback("permiso")
                async with httpx.AsyncClient(timeout=25) as c:
                    email = await svc.Google(t["access_token"], c).cuenta()
                await svc.guardar_credenciales(email, t["refresh_token"])
        return salida_callback("ok")
    except ErrorAPI as e:
        return salida_callback("cuenta" if e.codigo == "DRIVE_CUENTA" else "error")
    except Exception:
        # No registrar query, código, tokens ni secretos de Google.
        return salida_callback("error")


@router.post("/preparar-carpeta")
async def preparar_carpeta(actor: Actor = Depends(ADMIN)):
    svc.exigir_config()
    try:
        async with redis_cliente() as r, httpx.AsyncClient(timeout=25) as c:
            async with r.lock(LOCK, timeout=180, blocking_timeout=2):
                g = await svc.cliente_autorizado(c)
                return await g.raiz(crear=True)
    except RedisError:
        raise ErrorAPI(503, "DRIVE_OCUPADO", "Hay otra operación en curso o Redis no está disponible.") from None


def exigir_raiz(raiz):
    if not raiz.get("lista"):
        raise ErrorAPI(409, "DRIVE_CARPETA", "Prepara la carpeta y muévela al destino empresarial indicado.")
    return raiz["id"]


def pdf_prueba():
    return bitacoras.pdf_reporte({
        "id": "ACMA-PRUEBA-001", "formulario": "Inspección ficticia",
        "tecnico": "Técnico de prueba", "unidad": "DEMO", "codigo_unidad": "DEMO",
        "enviado_at": "2026-01-01T12:00:00+00:00", "referencia": "", "origen": "libre",
        "version": 1, "folio": "", "secciones": [{"titulo": "Prueba técnica",
            "campos": [{"etiqueta": "Observación", "valor": "Documento ficticio sin datos reales.", "evidencias": []}]}],
    })


@router.post("/prueba")
async def prueba(actor: Actor = Depends(ADMIN)):
    svc.exigir_config()
    pdf = await run_in_threadpool(pdf_prueba)
    try:
        async with redis_cliente() as r, httpx.AsyncClient(timeout=30) as c:
            async with r.lock(LOCK, timeout=300, blocking_timeout=2):
                g = await svc.cliente_autorizado(c)
                root = exigir_raiz(await g.raiz())
                p = await g.carpeta("ACMA - PRUEBA API", "acma-prueba-v1", root)
                t = await g.carpeta("Técnico de prueba", "acma-prueba-tecnico-v1", p["id"])
                f = await g.carpeta("ACMA-PRUEBA-001", "acma-prueba-registro-v1", t["id"])
                fid = await g.archivo(f["id"], "ACMA-PRUEBA-001.pdf", "acma-prueba-pdf-v1",
                                      "application/pdf", pdf)
                await g.verificar_archivo(fid, f["id"], "application/pdf")
                sid, xid = await g.hoja_prueba(p["id"], fid)
                await g.verificar_archivo(xid, p["id"], svc.XLSX)
                return {"carpeta_id": p["id"], "pdf_id": fid, "hoja_id": sid, "excel_id": xid}
    except RedisError:
        raise ErrorAPI(503, "DRIVE_OCUPADO", "Hay otra operación en curso o Redis no está disponible.") from None


@router.post("/respaldar/{rid}")
async def respaldar(rid: UUID, db: DB, actor: Actor = Depends(ADMIN)):
    """Respaldo manual explícito; nunca modifica el formulario enviado."""
    svc.exigir_config()
    detalle = await bitacoras.detalle(db, actor, rid, incluir_imagenes=True)
    respuesta = await db.get(FormularioRespuesta, rid)
    if not respuesta:
        raise ErrorAPI(404, "NO_ENCONTRADO", "Bitácora no encontrada.")
    tecnico_id = respuesta.respondido_por
    pdf = await run_in_threadpool(bitacoras.pdf_reporte, detalle)
    try:
        async with redis_cliente() as r, httpx.AsyncClient(timeout=45) as c:
            async with r.lock(LOCK, timeout=300, blocking_timeout=2):
                g = await svc.cliente_autorizado(c)
                root = exigir_raiz(await g.raiz())
                return await svc.respaldo_pdf(g, root, detalle, tecnico_id, pdf)
    except RedisError:
        raise ErrorAPI(503, "DRIVE_OCUPADO", "Hay otra operación en curso o Redis no está disponible.") from None


async def registro_visible(db, actor, rid):
    # Reutilizar exactamente la consulta de Bitácoras (incluye RLS y prestador).
    fila = (await db.execute(bitacoras.consulta(actor).where(
        FormularioRespuesta.id == rid))).one_or_none()
    if fila is None:
        raise ErrorAPI(404, "NO_ENCONTRADO", "Bitácora no encontrada.")
    return fila[0], await bitacoras.detalle(db,actor,rid)


async def pdf_privado(g, registro, ficha):
    root = exigir_raiz(await g.raiz())
    return await svc.localizar_pdf(g, root, ficha, registro.respondido_por)


@router.get("/documentos/{rid}/estado")
async def estado_documento(rid: UUID, db: DB, actor: Actor = Depends(LECTOR)):
    registro, ficha = await registro_visible(db, actor, rid)
    if not svc.configurado() or not await svc.leer_credenciales():
        return {"estado": "no_disponible"}
    async with httpx.AsyncClient(timeout=25) as c:
        g = await svc.cliente_autorizado(c)
        fid = await pdf_privado(g, registro, ficha)
        return {"estado": "respaldado" if fid else "pendiente"}


@router.get("/documentos/{rid}/pdf")
async def descargar_respaldo(rid: UUID, db: DB, actor: Actor = Depends(LECTOR)):
    registro, ficha = await registro_visible(db, actor, rid)
    svc.exigir_config()
    async with httpx.AsyncClient(timeout=45) as c:
        g = await svc.cliente_autorizado(c)
        fid = await pdf_privado(g, registro, ficha)
        if not fid:
            raise ErrorAPI(404, "DRIVE_SIN_RESPALDO", "Todavía no existe un PDF respaldado.")
        archivo = await g.pdf_bytes(fid)
    # Se entrega por ACMA, nunca se devuelve un enlace directo ni un token Google.
    return Response(archivo, media_type="application/pdf", headers={
        "Content-Disposition": f'attachment; filename="bitacora-{rid}.pdf"',
        "Cache-Control": "no-store",
    })


def construir_excel(filas):
    from openpyxl import Workbook
    from openpyxl.styles import Font, PatternFill, Alignment
    from openpyxl.utils import get_column_letter
    wb = Workbook()
    ws = wb.active
    ws.title = "Bitácoras"
    ws.append(["ID", "Formulario", "Técnico", "Unidad", "Código unidad", "Fecha de envío (local)", "Origen"])
    for celda in ws[1]:
        celda.font = Font(bold=True, color="FFFFFF")
        celda.fill = PatternFill("solid", fgColor="29313B")
    for ficha in filas:
        valores = [ficha["id"], ficha["formulario"], ficha["tecnico"], ficha["unidad"],
                   ficha["codigo_unidad"],
                   datetime.fromisoformat(ficha["enviado_at"]).astimezone(bitacoras.ZONA).strftime("%Y-%m-%d %H:%M:%S"),
                   ficha["origen"]]
        ws.append([str(v or "") for v in valores])
        for celda in ws[ws.max_row]:
            # Evita fórmulas inyectadas mediante nombres o texto capturado.
            celda.data_type = "s"
            celda.alignment = Alignment(vertical="top", wrap_text=True)
    ws.freeze_panes = "A2"
    ws.auto_filter.ref = ws.dimensions
    for i, ancho in enumerate([38, 36, 30, 30, 18, 26, 22], 1):
        ws.column_dimensions[get_column_letter(i)].width = ancho
    buffer = BytesIO()
    wb.save(buffer)
    return buffer.getvalue()


@router.get("/exportar")
async def exportar_registro(db: DB, actor: Actor = Depends(LECTOR),
                            buscar: str = Query("", max_length=150),
                            desde: date | None = None, hasta: date | None = None):
    # Exportar únicamente las filas que el actor puede consultar en ACMA.
    resultado = await bitacoras.listar(db, actor, buscar, desde, hasta, 1, 5001)
    if resultado["total"] > 5000:
        raise ErrorAPI(422, "BITACORAS_LIMITE", "Acota los filtros para exportar hasta 5,000 registros.")
    contenido = await run_in_threadpool(construir_excel, resultado["filas"])
    return Response(contenido, media_type=svc.XLSX, headers={
        "Content-Disposition": 'attachment; filename="bitacoras.xlsx"',
        "Cache-Control": "no-store",
    })
