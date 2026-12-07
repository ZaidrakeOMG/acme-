"""Historial de formularios enviados por técnicos. No altera respuestas ni sus evidencias."""
from __future__ import annotations
import base64
import io
import json
from datetime import date, datetime, time, timedelta, UTC
from html import escape
from uuid import UUID
from zoneinfo import ZoneInfo
from sqlalchemy import select, or_, func, cast, String
from core.errors import ErrorAPI, no_encontrado
from models.base import Rol
from models.formularios import Formulario, FormularioRespuesta as R, FormularioVersion, FormularioEvidencia, EstadoRespuesta
from models.usuarios import Usuario
from models.unidades import UnidadNegocio
from models.folios import Folio, FolioFormularioAtencion, FolioFormularioCaptura
from services.almacenamiento import obtener_almacenamiento

ZONA = ZoneInfo("America/Monterrey")
ROLES = (Rol.superadmin, Rol.admin_prestador, Rol.mesa_control)
LIMITE_IMAGENES = 40
LIMITE_BYTES = 24 * 1024 * 1024

def consulta(actor):
    q = (select(R, Formulario.nombre, Usuario.nombre, UnidadNegocio.nombre, UnidadNegocio.codigo)
         .join(Formulario, Formulario.id == R.formulario_id)
         .join(Usuario, Usuario.id == R.respondido_por)
         .outerjoin(UnidadNegocio, UnidadNegocio.id == R.un_id)
         .where(R.estado == EstadoRespuesta.enviado, Usuario.rol == Rol.tecnico))
    # RLS permanece activa; además el prestador nunca ve el trabajo de otro prestador.
    if not actor.es_superadmin:
        q = q.where(R.prestador_id == actor.prestador_id, R.prestador_id.is_not(None))
    return q

def ficha(fila):
    r, formulario, tecnico, unidad, codigo = fila
    return {"id": str(r.id), "formulario": formulario, "tecnico": tecnico,
            "unidad": unidad or "", "codigo_unidad": codigo or "",
            "enviado_at": r.enviado_at.isoformat(), "referencia": str(r.referencia_id or ""),
            "origen": r.origen.value}

async def listar(db, actor, buscar: str, desde: date | None, hasta: date | None, pagina: int, limite: int):
    q = consulta(actor)
    if buscar.strip():
        termino = "%" + buscar.strip().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"
        q = q.where(or_(Formulario.nombre.ilike(termino, escape="\\"),
                        Usuario.nombre.ilike(termino, escape="\\"),
                        UnidadNegocio.nombre.ilike(termino, escape="\\"),
                        UnidadNegocio.codigo.ilike(termino, escape="\\"), cast(R.id, String).ilike(termino, escape="\\"), cast(R.referencia_id, String).ilike(termino, escape="\\")))
    if desde:
        q = q.where(R.enviado_at >= datetime.combine(desde, time.min, ZONA))
    if hasta:
        q = q.where(R.enviado_at < datetime.combine(hasta + timedelta(days=1), time.min, ZONA))
    total = (await db.execute(select(func.count()).select_from(q.subquery()))).scalar_one()
    filas = (await db.execute(q.order_by(R.enviado_at.desc(), R.id.desc()).offset((pagina - 1) * limite).limit(limite))).all()
    return {"filas": [ficha(f) for f in filas], "total": total, "pagina": pagina, "limite": limite}

def texto(valor, campo=None):
    if valor is None or valor == "":
        return "Sin respuesta"
    if isinstance(valor, bool):
        return "Sí" if valor else "No"
    if isinstance(valor, (dict, list)):
        return json.dumps(valor, ensure_ascii=False, indent=2)
    opciones = ((campo or {}).get("fuente_opciones") or {}).get("opciones", [])
    for opcion in opciones:
        if str(opcion.get("valor")) == str(valor):
            return str(opcion.get("etiqueta", valor))
    return str(valor)

def secciones_de(esquema, respuestas, evidencias, incluir_vacios=False):
    secciones = []
    conocidos = set()
    for s in esquema.get("secciones", []):
        campos = []
        for c in s.get("campos", []):
            clave = c["clave"]
            conocidos.add(clave)
            adjuntos = evidencias.get(clave, [])
            if clave not in respuestas and not adjuntos and (not incluir_vacios or c.get('tipo')=='etiqueta_info'):
                continue
            campos.append({"clave": clave, "etiqueta": c["etiqueta"], "valor": texto(respuestas.get(clave), c) if clave in respuestas else ("Evidencia adjunta" if adjuntos else "Sin respuesta"),
                           "evidencias": adjuntos})
        if campos:
            secciones.append({"titulo": s["titulo"], "campos": campos})
    extras = (set(respuestas) | set(evidencias)) - conocidos
    if extras:
        secciones.append({"titulo": "Información adicional", "campos": [
            {"clave": k, "etiqueta": k, "valor": texto(respuestas.get(k)) if k in respuestas else "Evidencia adjunta",
             "evidencias": evidencias.get(k, [])} for k in sorted(extras)]})
    return secciones

def miniatura(e, presupuesto):
    # Solo imágenes rasterizadas, nunca SVG o HTML de usuarios; sin red ni URLs externas.
    if e.tipo.value not in ("foto", "firma", "dibujo"):
        return None, "Archivo registrado; no se incrusta en el PDF.", 0
    if e.bytes > min(8 * 1024 * 1024, presupuesto):
        return None, "Imagen omitida por límite de tamaño.", 0
    try:
        from PIL import Image, ImageOps
        raw = obtener_almacenamiento().leer(e.archivo_key)
        if len(raw) > min(8 * 1024 * 1024, presupuesto):
            return None, "Imagen omitida por límite de tamaño.", 0
        with Image.open(io.BytesIO(raw)) as im:
            if im.width * im.height > 24_000_000:
                return None, "Imagen omitida por límite de resolución.", 0
            im = ImageOps.exif_transpose(im)
            im.thumbnail((1500, 1500))
            fondo = Image.new("RGB", im.size, "white")
            if "A" in im.getbands():
                fondo.paste(im, mask=im.getchannel("A"))
            else:
                fondo.paste(im.convert("RGB"))
            buf = io.BytesIO()
            fondo.save(buf, format="JPEG", quality=85)
        return "data:image/jpeg;base64," + base64.b64encode(buf.getvalue()).decode("ascii"), "", len(raw)
    except Exception:
        return None, "No fue posible recuperar esta evidencia.", 0

async def detalle(db, actor, rid: UUID, incluir_imagenes: bool = False, incluir_vacios: bool = False):
    fila = (await db.execute(consulta(actor).where(R.id == rid))).one_or_none()
    if fila is None:
        raise no_encontrado("Bitácora")
    r = fila[0]
    version = await db.get(FormularioVersion, r.version_id)
    if version is None:
        raise no_encontrado("Versión del formulario")
    meta = ficha(fila)
    meta["version"] = version.numero_version
    meta["folio"] = ""
    for vinculo in (FolioFormularioAtencion, FolioFormularioCaptura):
        folio = (await db.execute(select(Folio.numero_folio).join(vinculo, vinculo.folio_id == Folio.id)
                   .where(vinculo.respuesta_id == r.id).limit(1))).scalar_one_or_none()
        if folio:
            meta["folio"] = folio
            break
    if not meta["folio"] and r.referencia_id and r.origen.value in ("folio_atencion", "folio_captura"):
        f = await db.get(Folio, r.referencia_id)
        if f and f.tenant_id == r.tenant_id and f.prestador_id == r.prestador_id:
            meta["folio"] = f.numero_folio
    adjuntos = {}
    filas = (await db.execute(select(FormularioEvidencia).where(FormularioEvidencia.respuesta_id == rid)
             .order_by(FormularioEvidencia.orden, FormularioEvidencia.id))).scalars().all()
    presupuesto, n = LIMITE_BYTES, 0
    for e in filas:
        imagen, nota = None, ""
        if incluir_imagenes:
            if n >= LIMITE_IMAGENES:
                nota = "Imagen no incluida por límite del documento."
            else:
                imagen, nota, usado = miniatura(e, presupuesto)
                presupuesto -= usado
                n += bool(imagen)
        adjuntos.setdefault(e.campo_clave, []).append({"id": str(e.id), "nombre": e.nombre_original, "tipo": e.tipo.value,
            "etiqueta": e.etiqueta or "", "imagen": imagen, "nota": nota})
    from services.formularios.cancelaciones import estado_respuesta
    c=await estado_respuesta(db,r.id)
    meta["estado_cancelacion"]=c["estado"] if c else None
    meta["corrige"]=r.contexto_json.get("corrige")
    return {**meta, "secciones": secciones_de(version.esquema_json, r.respuestas_json, adjuntos, incluir_vacios)}

CSS = """
@page { size: A4; margin: 17mm 17mm 20mm; @bottom-right { content: "ACMA | " counter(page) " / " counter(pages); font-size: 9pt; color: #536579; } }
body { font: 10.5pt sans-serif; color: #172d47; }
h1 { font-size: 32pt; margin: 12mm 0 5mm; } h2 { font-size: 15pt; color: #172d47; border-bottom: 2px solid #92203b; padding-bottom: 2mm; break-after: avoid; }
.marca { color: #92203b; font-size: 18pt; font-weight: bold; letter-spacing: 2pt; }
.portada { page-break-after: always; padding-top: 22mm; } .sub { color: #536579; font-size: 13pt; margin-bottom: 16mm; }
.meta { border-top: 1px solid #c7d0dc; padding: 4mm 0; overflow-wrap: anywhere; } .etiqueta { color: #536579; font-size: 9pt; font-weight: bold; }
.campo { margin: 0 0 4mm; } .valor { margin: 1mm 0; white-space: pre-wrap; overflow-wrap: anywhere; }
.evidencia { break-inside: avoid; margin: 3mm 0 5mm; } img { max-width: 155mm; max-height: 100mm; object-fit: contain; }
.nota { color: #536579; font-size: 9pt; overflow-wrap: anywhere; }
"""
def html_reporte(d):
    def e(v): return escape(str(v or "—"))
    fecha = datetime.fromisoformat(d["enviado_at"]).astimezone(ZONA).strftime("%d/%m/%Y %H:%M %Z")
    metadatos = [("Referencia ACMA", d["id"]), ("Formulario", d["formulario"]), ("Técnico", d["tecnico"]),
                 ("Unidad de negocio", d["unidad"]), ("Número de unidad", d["codigo_unidad"]),
                 ("Folio", d["folio"]), ("Fecha de envío", fecha), ("Versión", d["version"])]
    if d.get("estado_cancelacion"):
        metadatos.append(("Cancelación", d["estado_cancelacion"]))
    if d.get("corrige"):
        metadatos.append(("Corrige referencia", d["corrige"]))
    cfg=d.get("diseno", {})
    if cfg.get("nombre"): metadatos.append(("Diseño",cfg["nombre"]))
    meta = "".join(f'<div class="meta"><div class="etiqueta">{e(k)}</div>{e(v)}</div>' for k,v in metadatos)
    import re
    color=cfg.get("color", "#92203b")
    if not re.fullmatch(r"#[0-9a-fA-F]{6}",color): color="#92203b"
    css=CSS.replace("#92203b",color)
    portada='portada' if cfg.get('portada',True) else 'meta'
    titulo=e(cfg.get('titulo','Bitácora de servicio'))
    partes = ['<!doctype html><html lang="es"><head><meta charset="utf-8"><style>'+css+'</style></head><body>',
              '<section class="'+portada+'"><div class="marca">ACMA MANTENIMIENTO</div><h1>'+titulo+'</h1><div class="sub">'+e(d["formulario"])+'</div>'+meta+'</section>',
              '<div class="marca">ACMA</div><h2>Información del formulario</h2>']
    for s in d["secciones"]:
        partes.append(f'<h2>{e(s["titulo"])}</h2>')
        for c in s["campos"]:
            partes.append(f'<div class="campo"><div class="etiqueta">{e(c["etiqueta"])}</div><p class="valor">{e(c["valor"])}</p>')
            for a in c["evidencias"]:
                partes.append(f'<div class="evidencia"><p class="nota">{e(a["tipo"])} · {e(a["etiqueta"] or a["nombre"])}</p>')
                if a.get("imagen", "") and a["imagen"].startswith("data:image/jpeg;base64,"):
                    partes.append(f'<img src="{e(a["imagen"])}" alt="Evidencia">')
                if a["nota"]:
                    partes.append(f'<p class="nota">{e(a["nota"])}</p>')
                partes.append('</div>')
            partes.append('</div>')
    partes.append('</body></html>')
    return "".join(partes)

def pdf_reporte(d):
    # No degradar silenciosamente a un PDF que pierda fotografías o portada.
    from weasyprint import HTML
    # API moderna (WeasyPrint 68+). Bloquea acceso a disco, red y redirecciones.
    try:
        from weasyprint.urls import URLFetcher
    except ImportError:
        # Compatibilidad con instalaciones previas a 68.
        from weasyprint import default_url_fetcher
        def solo_datos(url):
            if not url.startswith("data:image/jpeg;base64,"):
                raise ValueError("Recurso externo no permitido")
            return default_url_fetcher(url)
        fetcher = solo_datos
    else:
        class SoloImagenes(URLFetcher):
            def fetch(self, url, headers=None):
                if not url.startswith("data:image/jpeg;base64,"):
                    raise ValueError("Recurso externo no permitido")
                return super().fetch(url, headers=headers)
        fetcher = SoloImagenes(allowed_protocols={"data"}, allow_redirects=False)
    return HTML(string=html_reporte(d), url_fetcher=fetcher).write_pdf()
