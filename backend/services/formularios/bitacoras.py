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
    """Representación humana compartida por histórico, vista previa y documentos."""
    import re
    campo = campo or {}
    opciones = (campo.get("fuente_opciones") or {}).get("opciones") or []
    etiquetas = {str(o["valor"]): str(o.get("etiqueta") or o["valor"])
                 for o in opciones if isinstance(o, dict) and "valor" in o}
    tipo = campo.get("tipo")
    cfg = campo.get("config") or {}

    def etiqueta(v):
        return etiquetas.get(str(v), str(v))

    def nombre(k):
        return etiquetas.get(str(k), str(k).replace("_", " ").strip().capitalize())

    def fecha(v):
        if not isinstance(v, str):
            return None
        try:
            if re.fullmatch(r"\d{4}-\d{2}-\d{2}", v):
                return date.fromisoformat(v).strftime("%d/%m/%Y")
            if re.match(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}", v):
                dt = datetime.fromisoformat(v.replace("Z", "+00:00"))
                if dt.tzinfo is not None:
                    dt = dt.astimezone(ZONA)
                return dt.strftime("%d/%m/%Y %H:%M")
        except ValueError:
            pass
        return None

    def representar(v):
        if v is None or v == "" or v == [] or v == {}:
            return "Sin respuesta"
        if isinstance(v, bool):
            return cfg.get("etiqueta_si" if v else "etiqueta_no") or ("Sí" if v else "No")
        if isinstance(v, dict):
            if es_gps({}, v):
                return "Ubicación registrada internamente"
            if "valor" in v and "cantidad" in v:
                return f"{etiqueta(v['valor'])}: {representar(v['cantidad'])}"
            if isinstance(v.get("texto"), str):
                return v["texto"]
            if "evidencias" in v and isinstance(v["evidencias"], int):
                n = v["evidencias"]
                return f"{n} evidencia(s) adjunta(s)" if n else "Sin evidencias"
            if "evidencia_id" in v and tipo in ("firma", "fotografia", "dibujo", "audio", "archivo"):
                return "Evidencia adjunta"
            partes = []
            for k, x in v.items():
                if str(k).lower() in {"lat", "lng", "lon", "latitude", "longitude", "lat_original", "lng_original", "precision_m", "geolat", "geolng"} or es_gps({"clave": k}, x):
                    continue
                partes.append(f"{nombre(k)}: {representar(x)}")
            return "\n".join(partes) if partes else "Sin respuesta"
        if isinstance(v, list):
            if tipo == "slider" and len(v) == 2 and cfg.get("modo_rango"):
                return f"{representar(v[0])} – {representar(v[1])}"
            partes = [representar(x) for x in v]
            return ("\n" if any(isinstance(x, (dict, list)) for x in v) else ", ").join(partes)
        return etiquetas.get(str(v), fecha(v) or str(v))

    return representar(valor)

def es_gps(campo, valor=None):
    """GPS es información interna: nunca se publica en bitácoras ni entregables nuevos."""
    import re
    clave = str((campo or {}).get("clave", "")).lower()
    etiqueta = str((campo or {}).get("etiqueta", "")).lower()
    if (campo or {}).get("tipo") == "geolocalizacion":
        return True
    if re.search(r"(^|[_ .-])(gps|geolat|geolng|latitud|longitud|coordenadas|geolocalizaci[oó]n)([_ .-]|$)", clave+" "+etiqueta):
        return True
    return isinstance(valor, dict) and (
        {"lat", "lng"} <= valor.keys() or {"latitude", "longitude"} <= valor.keys()
        or {"latitud", "longitud"} <= valor.keys()
    )

def claves_gps(esquema, respuestas=None):
    respuestas = respuestas or {}
    campos = {c["clave"]: c for s in (esquema or {}).get("secciones", []) for c in s.get("campos", [])}
    return {k for k in set(campos) | set(respuestas)
            if es_gps(campos.get(k, {"clave": k}), respuestas.get(k))}

def secciones_de(esquema, respuestas, evidencias, incluir_vacios=False):
    secciones = []
    conocidos = set()
    privadas = claves_gps(esquema, respuestas)
    for s in esquema.get("secciones", []):
        campos = []
        for c in s.get("campos", []):
            clave = c["clave"]
            conocidos.add(clave)
            if clave in privadas:
                continue
            adjuntos = evidencias.get(clave, [])
            if clave not in respuestas and not adjuntos and (not incluir_vacios or c.get('tipo')=='etiqueta_info'):
                continue
            campos.append({"clave": clave, "etiqueta": c["etiqueta"], "valor": texto(respuestas.get(clave), c) if clave in respuestas else ("Evidencia adjunta" if adjuntos else "Sin respuesta"),
                           "evidencias": adjuntos})
        if campos:
            secciones.append({"titulo": s["titulo"], "campos": campos})
    extras = (set(respuestas) | set(evidencias)) - conocidos - privadas
    extras = {k for k in extras if not es_gps({"clave": k}, respuestas.get(k))}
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

# Logo corporativo estático, tomado de frontend/public/icono.svg.
# SVG de confianza incluido en el código: nunca se admite SVG del usuario ni URL externa.
LOGO_ACMA = '''<svg xmlns="http://www.w3.org/2000/svg" viewBox="250 285 755 690" role="img" aria-label="ACMA"><path d="M640,311 630,308 618,309 608,314 598,325 385,719 414,690 458,652 514,610 551,586 626,444 681,550 737,539 772,535 654,324Z M714,649 790,795 918,795 821,626 772,634Z M649,844 649,948 666,948 666,870 713,927 722,927 768,870 769,948 786,948 786,844 769,844 717,908 666,844Z M273,948 292,949 306,925 309,923 379,923 395,949 414,947 352,845 337,844Z M842,948 861,949 877,923 948,923 964,949 984,948 920,844 906,844Z M488,857 474,873 468,892 471,912 476,922 487,934 513,947 543,949 563,944 582,932 573,921 563,928 548,934 525,935 513,932 500,925 490,915 484,897 486,884 491,875 500,866 511,860 527,856 540,856 554,859 572,870 581,859 578,855 555,845 525,843 507,847Z M912,862 936,900 940,910 885,909Z M344,862 371,907 371,910 316,909Z" fill="#222222" fill-rule="evenodd"/><path d="M973,598 944,582 921,573 886,564 846,559 798,559 747,565 688,578 637,594 591,612 537,638 494,663 466,682 435,706 398,740 365,778 341,814 364,792 399,764 436,739 472,718 541,684 648,642 730,617 771,607 827,597 881,592 921,592Z" fill="#ac092a" fill-rule="evenodd"/></svg>'''

CSS = """
@page {
  size: A4; margin: 15mm 16mm 19mm;
  @bottom-left { content: "ACMA  /  MANTENIMIENTO"; font: bold 8pt sans-serif; color: #92203b; border-top: .5pt solid #dce1e7; padding-top: 3mm; }
  @bottom-right { content: "Página " counter(page) " de " counter(pages); font: 8pt sans-serif; color: #536579; border-top: .5pt solid #dce1e7; padding-top: 3mm; }
}
* { box-sizing: border-box; }
body { margin: 0; font: 10pt sans-serif; line-height: 1.45; color: #243348; }
.cabecera { display: table; width: 100%; border-bottom: 2pt solid #92203b; padding-bottom: 4mm; margin-bottom: 7mm; }
.logotipo { display: table-cell; width: 26mm; vertical-align: middle; }
.logotipo svg { width: 23mm; height: 21mm; }
.identidad { display: table-cell; padding-left: 4mm; vertical-align: middle; }
.marca { font-size: 11pt; font-weight: bold; color: #243348; letter-spacing: 1.2pt; }
.micro { font-size: 8pt; color: #536579; letter-spacing: .8pt; }
.documento { display: table-cell; text-align: right; vertical-align: middle; font-size: 8pt; color: #536579; }
.hero { background: #243348; color: white; border-left: 5pt solid #92203b; padding: 8mm; margin-bottom: 5mm; border-radius: 2mm; }
.hero .micro { color: #e1e6ee; }
h1 { font-size: 23pt; line-height: 1.18; margin: 2mm 0 2mm; overflow-wrap: anywhere; }
.sub { font-size: 12pt; margin: 0; color: #e1e6ee; overflow-wrap: anywhere; }
.folio { background: #f3f5f8; border: .6pt solid #dce1e7; border-radius: 2mm; padding: 4mm 5mm; margin: 0 0 5mm; }
.folio strong { display: block; font-size: 15pt; color: #92203b; overflow-wrap: anywhere; }
.metadatos { width: 100%; border-collapse: collapse; table-layout: fixed; margin: 0 0 5mm; }
.metadatos td { width: 50%; vertical-align: top; padding: 3mm 4mm; border: .5pt solid #dce1e7; overflow-wrap: anywhere; }
.metadatos tr { break-inside: avoid; }
.etiqueta { font-size: 8pt; font-weight: bold; color: #536579; }
.meta-valor { font-size: 10pt; color: #243348; margin-top: 1mm; overflow-wrap: anywhere; }
.portada { break-after: page; }
.portada .hero { padding: 12mm 8mm; }
.portada .folio { margin-top: 9mm; }
.portada .metadatos { margin-top: 6mm; }
.portada .metadatos td { padding: 4mm; }
.intro { font-size: 9pt; color: #536579; border-top: .5pt solid #dce1e7; padding-top: 3mm; margin-top: 8mm; }
h2 { font-size: 14pt; color: #243348; margin: 0 0 4mm; break-after: avoid; }
.seccion { margin: 0 0 5mm; }
h3 { margin: 0; font-size: 11pt; color: #243348; background: #edf0f4; border-left: 3pt solid #92203b; padding: 2.5mm 3mm; break-after: avoid; overflow-wrap: anywhere; }
.campo { display: block; padding: 2mm 3mm; border-bottom: .5pt solid #dce1e7; }
.fila-datos { display: table; width: 100%; table-layout: fixed; }
.fila-datos .etiqueta { display: table-cell; width: 40%; padding-right: 3mm; vertical-align: top; overflow-wrap: anywhere; }
.valor { display: table-cell; width: 60%; vertical-align: top; white-space: pre-wrap; overflow-wrap: anywhere; }
.vacio { color: #536579; font-style: italic; }
.evidencia { break-inside: avoid; margin: 3mm 0 2mm; border: .5pt solid #dce1e7; padding: 3mm; border-radius: 2mm; }
.evidencia img { display: block; max-width: 145mm; max-height: 85mm; object-fit: contain; margin: 2mm auto; }
.nota { font-size: 8pt; color: #536579; overflow-wrap: anywhere; margin: 0; }
.leyenda { color: #536579; font-size: 8pt; margin-top: 3mm; }
"""
def html_reporte(d):
    def e(v): return escape(str(v if v is not None and v != "" else "—"))
    fecha = datetime.fromisoformat(d["enviado_at"]).astimezone(ZONA).strftime("%d/%m/%Y %H:%M %Z")
    metadatos = [("Formulario", d["formulario"]), ("Técnico", d["tecnico"]),
                 ("Unidad de negocio", d["unidad"]), ("Número de unidad", d["codigo_unidad"]),
                 ("Fecha de envío", fecha), ("Versión", d["version"]),
                 ("Referencia ACMA", d["id"])]
    if d.get("estado_cancelacion"):
        metadatos.append(("Cancelación", d["estado_cancelacion"]))
    if d.get("corrige"):
        metadatos.append(("Corrige referencia", d["corrige"]))
    cfg = d.get("diseno", {})
    if cfg.get("nombre"):
        metadatos.append(("Diseño", cfg["nombre"]))
    import re
    color = cfg.get("color", "#92203b")
    if not re.fullmatch(r"#[0-9a-fA-F]{6}", color): color = "#92203b"
    css = CSS.replace("#92203b", color)
    titulo = e(cfg.get("titulo", "Bitácora de servicio"))
    meta = ['<table class="metadatos">']
    for i in range(0, len(metadatos), 2):
        meta.append("<tr>")
        for k, v in metadatos[i:i+2]:
            meta.append(f'<td><div class="etiqueta">{e(k)}</div><div class="meta-valor">{e(v)}</div></td>')
        if i + 1 == len(metadatos): meta.append("<td></td>")
        meta.append("</tr>")
    meta.append("</table>")
    cabecera = ('<div class="cabecera"><div class="logotipo">'+LOGO_ACMA+'</div>'
                '<div class="identidad"><div class="marca">ACMA MANTENIMIENTO</div>'
                '<div class="micro">GESTIÓN DE SERVICIOS</div></div>'
                '<div class="documento">REPORTE DE SERVICIO<br>REGISTRO DOCUMENTAL</div></div>')
    portada = 'portada' if cfg.get("portada", True) else 'resumen'
    partes = ['<!doctype html><html lang="es"><head><meta charset="utf-8"><style>'+css+'</style></head><body>',
              '<section class="'+portada+'">'+cabecera,
              '<div class="hero"><div class="micro">DOCUMENTACIÓN DE MANTENIMIENTO</div><h1>'+titulo+'</h1><p class="sub">'+e(d["formulario"])+'</p></div>',
              '<div class="folio"><div class="etiqueta">FOLIO DE SERVICIO</div><strong>'+e(d.get("folio"))+'</strong></div>',
              ''.join(meta)]
    if cfg.get("portada", True):
        partes.append('<p class="intro">Información registrada en ACMA. Los datos y evidencias de este documento corresponden a los campos seleccionados del formulario.</p>')
    partes.append('</section>')
    if cfg.get("portada", True): partes.append(cabecera)
    partes.append('<h2>Información del formulario</h2>')
    for s in d["secciones"]:
        partes.append(f'<section class="seccion"><h3>{e(s["titulo"])}</h3>')
        for c in s["campos"]:
            clase = "valor vacio" if c["valor"] == "Sin respuesta" else "valor"
            partes.append(f'<div class="campo"><div class="fila-datos"><div class="etiqueta">{e(c["etiqueta"])}</div><div class="{clase}">{e(c["valor"])}</div></div>')
            for a in c["evidencias"]:
                partes.append(f'<div class="evidencia"><p class="nota">{e(a["tipo"])} · {e(a["etiqueta"] or a["nombre"])}</p>')
                if (a.get("imagen") or "").startswith("data:image/jpeg;base64,"):
                    partes.append(f'<img src="{e(a["imagen"])}" alt="Evidencia">')
                if a.get("nota"):
                    partes.append(f'<p class="nota">{e(a["nota"])}</p>')
                partes.append('</div>')
            partes.append('</div>')
        partes.append('</section>')
    partes.append("</body></html>")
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
