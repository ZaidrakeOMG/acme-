"""Entregables personalizados sin modificar la respuesta original."""
import json
from html import escape
from uuid import UUID, uuid4
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import text
from starlette.concurrency import run_in_threadpool
from core.errors import ErrorAPI
from models.formularios import FormularioRespuesta
from services import auditoria, correo
from services.almacenamiento import obtener_almacenamiento, dueno_de
from services.formularios import bitacoras

class Diseno(BaseModel):
    nombre: str = Field(min_length=1, max_length=100)
    campos: list[str] = Field(min_length=1, max_length=500)

class Envio(Diseno):
    destinatarios: list[EmailStr] = Field(min_length=1, max_length=10)
    asunto: str = Field(min_length=1, max_length=160)
    mensaje: str = Field(max_length=4000, default="Adjuntamos el reporte del servicio.")

async def contexto(db, actor, rid: UUID):
    d = await bitacoras.detalle(db, actor, rid)
    r = await db.get(FormularioRespuesta, rid)
    return d, r

def validar_campos(d, diseno):
    disponibles = {c["clave"] for s in d["secciones"] for c in s["campos"]}
    campos = set(diseno.campos)
    if not campos or not campos <= disponibles:
        raise ErrorAPI(422, "CAMPOS_INVALIDOS", "Selecciona campos disponibles en esta respuesta")
    return campos

def scope(r):
    return {"fid": r.formulario_id, "tenant": r.tenant_id, "prestador": r.prestador_id}

async def opciones(db, actor, rid):
    _, r = await contexto(db, actor, rid)
    params = scope(r)
    plantillas = (await db.execute(text("""SELECT id,nombre,campos,creado_at FROM bitacora_diseno_reporte
       WHERE formulario_id=:fid AND tenant_id IS NOT DISTINCT FROM :tenant AND prestador_id IS NOT DISTINCT FROM :prestador
       ORDER BY creado_at DESC LIMIT 100"""), params)).mappings().all()
    historial = (await db.execute(text("""SELECT id,destinatario,asunto,estado,creado_at FROM bitacora_envio_reporte
       WHERE respuesta_id=:rid ORDER BY creado_at DESC LIMIT 100"""), {"rid": rid})).mappings().all()
    sugerencias = []
    if r.tenant_id is not None:
        sugerencias = (await db.execute(text("""SELECT DISTINCT destinatario FROM bitacora_envio_reporte
          WHERE tenant_id=:tenant AND prestador_id IS NOT DISTINCT FROM :prestador AND estado='enviada'
          ORDER BY destinatario LIMIT 50"""), {"tenant":r.tenant_id,"prestador":r.prestador_id})).scalars().all()
    return {"plantillas":[dict(x) for x in plantillas],"historial":[dict(x) for x in historial],"sugerencias":list(sugerencias)}

async def guardar(db, actor, rid, datos, request):
    d,r = await contexto(db, actor,rid)
    validar_campos(d,datos)
    await db.execute(text("""INSERT INTO bitacora_diseno_reporte(formulario_id,tenant_id,prestador_id,nombre,campos,creado_por)
        VALUES(:fid,:tenant,:prestador,:nombre,CAST(:campos AS jsonb),:actor)"""),
        {**scope(r),"nombre":datos.nombre.strip(),"campos":json.dumps(datos.campos),"actor":actor.id})
    await auditoria.registrar_actor(db,actor,"bitacora.diseno_guardado",request,recurso_id=rid,tenant_id=r.tenant_id,prestador_id=r.prestador_id,despues=datos.model_dump())
    await db.commit()
    return {"mensaje":"Diseño guardado"}

async def generar(db, actor, rid, datos):
    d = await bitacoras.detalle(db,actor,rid,incluir_imagenes=True)
    campos = validar_campos(d,datos)
    d["secciones"] = [{**s,"campos":[c for c in s["campos"] if c["clave"] in campos]} for s in d["secciones"]]
    d["secciones"] = [s for s in d["secciones"] if s["campos"]]
    return await run_in_threadpool(bitacoras.pdf_reporte,d)

async def enviar(db, actor, rid, datos, request):
    if correo.modo() == "stub" or not correo.recuperacion_configurada():
        raise ErrorAPI(503,"CORREO_NO_CONFIGURADO","Configura un proveedor de correo real")
    if any(x in datos.asunto for x in "\r\n"):
        raise ErrorAPI(422,"ASUNTO_INVALIDO","El asunto no puede contener saltos de línea")
    d,r = await contexto(db,actor,rid)
    if d.get("estado_cancelacion") in ("pendiente","aprobada"):
        raise ErrorAPI(409,"FORMULARIO_EN_CANCELACION","No se puede enviar un formulario cancelado o en revisión; usa la corrección")
    archivo = await generar(db,actor,rid,datos)
    if len(archivo)>15*1024*1024:
        raise ErrorAPI(422,"PDF_GRANDE","El PDF supera 15 MB; selecciona menos evidencias")
    key=f"bitacoras/envios/{rid}/{uuid4()}.pdf"
    await run_in_threadpool(obtener_almacenamiento().guardar,key,archivo,"application/pdf",dueno=dueno_de(r.tenant_id,r.prestador_id))
    filas=[]
    for destinatario in dict.fromkeys(datos.destinatarios):
        eid=uuid4()
        await db.execute(text("""INSERT INTO bitacora_envio_reporte(id,respuesta_id,tenant_id,prestador_id,actor_id,destinatario,asunto,diseno,archivo_key,estado)
           VALUES(:id,:rid,:tenant,:prestador,:actor,:dest,:asunto,CAST(:diseno AS jsonb),:key,'pendiente')"""),
           {"id":eid,"rid":rid,"tenant":r.tenant_id,"prestador":r.prestador_id,"actor":actor.id,"dest":destinatario,
            "asunto":datos.asunto,"diseno":json.dumps({"nombre":datos.nombre,"campos":datos.campos}),"key":key})
        filas.append((eid,destinatario))
    await db.commit()
    resultados=[]
    for eid,destinatario in filas:
        try:
            estado,_=await correo.enviar(correo.Correo(destinatarios=[destinatario],asunto=datos.asunto,
                html="<p>"+escape(datos.mensaje).replace("\n","<br>")+"</p>",texto=datos.mensaje,
                adjuntos=[correo.Adjunto(f"bitacora-{rid}.pdf",archivo)]))
        except Exception:
            estado="fallida"
        estado="enviada" if estado=="enviada" else "fallida"
        await db.execute(text("UPDATE bitacora_envio_reporte SET estado=:estado WHERE id=:id"),{"estado":estado,"id":eid})
        await auditoria.registrar_actor(db,actor,"bitacora.reporte_envio",request,recurso_id=rid,tenant_id=r.tenant_id,prestador_id=r.prestador_id,despues={"envio":eid,"estado":estado})
        await db.commit()
        resultados.append({"destinatario":destinatario,"estado":estado})
    return {"resultados":resultados}
