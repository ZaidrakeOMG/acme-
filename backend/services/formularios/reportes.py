"""Diseños inmutables y entregables PDF, Excel y Word con historial de envíos."""
import json
from html import escape
from uuid import UUID, uuid4
from typing import Literal
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import text
from starlette.concurrency import run_in_threadpool
from core.errors import ErrorAPI, no_encontrado
from models.formularios import FormularioRespuesta, FormularioVersion
from services import auditoria, correo
from services.almacenamiento import obtener_almacenamiento, dueno_de
from services.formularios import bitacoras, formatos_reporte

Formato = Literal["pdf","xlsx","docx"]
Columna = Literal["folio","tecnico","cliente","unidad","estado_envio","enviado_at","formulario","asignatario","referencia"]
COLUMNAS_DEFAULT = ["folio","tecnico","cliente","unidad","estado_envio"]

class Diseno(BaseModel):
    nombre: str = Field(min_length=1, max_length=100)
    campos: list[str] = Field(max_length=500)
    titulo: str = Field(default="Reporte de servicio ACMA",min_length=1,max_length=140)
    color: str = Field(default="#92203b",pattern=r"^#[0-9a-fA-F]{6}$")
    portada: bool = True
    evidencias: bool = True
    plantilla_id: UUID | None = None
    columnas: list[Columna] = Field(default_factory=lambda: list(COLUMNAS_DEFAULT),max_length=9)

class Envio(Diseno):
    destinatarios: list[EmailStr] = Field(min_length=1, max_length=10)
    asunto: str = Field(min_length=1, max_length=160)
    mensaje: str = Field(max_length=4000, default="Adjuntamos el reporte del servicio.")
    formatos: list[Formato] = Field(default_factory=lambda:["pdf"],min_length=1,max_length=3)

async def contexto(db, actor, rid: UUID):
    d = await bitacoras.detalle(db, actor, rid, incluir_vacios=True)
    r = await db.get(FormularioRespuesta, rid)
    return d, r

def validar_campos(d, diseno):
    disponibles = {c["clave"] for s in d["secciones"] for c in s["campos"]}
    campos = list(dict.fromkeys(diseno.campos))
    if (not campos and not diseno.columnas) or not set(campos) <= disponibles:
        raise ErrorAPI(422, "CAMPOS_INVALIDOS", "Selecciona campos disponibles en esta respuesta")
    return campos

def scope(r):
    return {"fid":r.formulario_id,"tenant":r.tenant_id,"prestador":r.prestador_id}

FILTRO="formulario_id=:fid AND tenant_id IS NOT DISTINCT FROM :tenant AND prestador_id IS NOT DISTINCT FROM :prestador"

def normalizar(p, privadas=()):
    p=dict(p)
    datos=p["campos"]
    if isinstance(datos,list):
        datos={"campos":datos,"version":1}
    return {**p,"campos":[k for k in datos["campos"] if k not in privadas and not bitacoras.es_gps({"clave":k,"etiqueta":datos.get("etiquetas",{}).get(k,"")})],"version":datos.get("version",1),
        "titulo":datos.get("titulo","Reporte de servicio ACMA"),"color":datos.get("color","#92203b"),
        "portada":datos.get("portada",True),"evidencias":datos.get("evidencias",True),
        "columnas":datos.get("columnas",COLUMNAS_DEFAULT),"etiquetas":datos.get("etiquetas",{})}

def configuracion(datos):
    return {"campos":list(dict.fromkeys(datos.campos)),"titulo":datos.titulo.strip(),
        "color":datos.color,"portada":datos.portada,"evidencias":datos.evidencias,"columnas":list(dict.fromkeys(datos.columnas))}

async def opciones(db, actor, rid):
    _, r = await contexto(db,actor,rid)
    version = await db.get(FormularioVersion, r.version_id)
    privadas = bitacoras.claves_gps(version.esquema_json if version else {}, r.respuestas_json)
    plantillas=(await db.execute(text("SELECT id,nombre,campos,creado_at FROM bitacora_diseno_reporte WHERE "+FILTRO+" ORDER BY creado_at DESC LIMIT 100"),scope(r))).mappings().all()
    historial=(await db.execute(text("""SELECT e.id,e.destinatario,e.asunto,e.estado,e.creado_at,e.diseno,u.nombre AS enviado_por
        FROM bitacora_envio_reporte e LEFT JOIN usuarios u ON u.id=e.actor_id WHERE e.respuesta_id=:rid
        ORDER BY e.creado_at DESC LIMIT 100"""),{"rid":rid})).mappings().all()
    sugerencias=[]
    if r.tenant_id is not None:
        sugerencias=(await db.execute(text("""SELECT DISTINCT destinatario FROM bitacora_envio_reporte
          WHERE tenant_id=:tenant AND prestador_id IS NOT DISTINCT FROM :prestador AND estado='enviada'
          ORDER BY destinatario LIMIT 50"""),{"tenant":r.tenant_id,"prestador":r.prestador_id})).scalars().all()
    return {"plantillas":[normalizar(x, privadas) for x in plantillas],"historial":[dict(x) for x in historial],"sugerencias":list(sugerencias)}

async def guardar(db, actor, rid, datos, request):
    d,r=await contexto(db,actor,rid)
    validar_campos(d,datos)
    nombre=datos.nombre.strip()
    if not nombre or not datos.titulo.strip():
        raise ErrorAPI(422,"DISENO_INVALIDO","Escribe un nombre y título")
    # Serializa las nuevas versiones de un mismo diseño y no altera anteriores.
    params={**scope(r),"nombre":nombre}
    await db.execute(text("SELECT pg_advisory_xact_lock(hashtext(:clave))"),{"clave":f"{r.formulario_id}/{r.tenant_id}/{r.prestador_id}/{nombre.lower()}"})
    anteriores=(await db.execute(text("SELECT campos FROM bitacora_diseno_reporte WHERE "+FILTRO+" AND lower(nombre)=lower(:nombre)"),params)).scalars().all()
    version=max([len(anteriores)]+[x.get("version",1) for x in anteriores if isinstance(x,dict)])+1
    cfg={**configuracion(datos),"version":version,"etiquetas":{c["clave"]:c["etiqueta"] for s in d["secciones"] for c in s["campos"] if c["clave"] in datos.campos}}
    pid=(await db.execute(text("""INSERT INTO bitacora_diseno_reporte(formulario_id,tenant_id,prestador_id,nombre,campos,creado_por)
        VALUES(:fid,:tenant,:prestador,:nombre,CAST(:campos AS jsonb),:actor) RETURNING id"""),
        {**params,"campos":json.dumps(cfg),"actor":actor.id})).scalar_one()
    await auditoria.registrar_actor(db,actor,"bitacora.diseno_guardado",request,recurso_id=rid,tenant_id=r.tenant_id,prestador_id=r.prestador_id,despues={"id":pid,"nombre":nombre,"version":version})
    await db.commit()
    return {"mensaje":"Diseño guardado","id":pid,"version":version}

async def documento(db,actor,rid,datos):
    d=await bitacoras.detalle(db,actor,rid,incluir_imagenes=datos.evidencias,incluir_vacios=True)
    r=await db.get(FormularioRespuesta,rid)
    version=await db.get(FormularioVersion,r.version_id)
    privadas=bitacoras.claves_gps(version.esquema_json if version else {},r.respuestas_json)
    # Las versiones guardadas no se modifican: se excluye GPS al generar nuevos documentos.
    datos=datos.model_copy(update={"campos":[k for k in datos.campos if k not in privadas and not bitacoras.es_gps({"clave":k})]})
    orden=validar_campos(d,datos)
    secciones=[]
    # Conserva el orden explícito, incluso cuando el usuario intercala secciones.
    campos={c["clave"]:(s["titulo"],c) for s in d["secciones"] for c in s["campos"]}
    for k in orden:
        titulo,c=campos[k]
        if not datos.evidencias: c={**c,"evidencias":[]}
        if not secciones or secciones[-1]["titulo"]!=titulo: secciones.append({"titulo":titulo,"campos":[]})
        secciones[-1]["campos"].append(c)
    d["secciones"]=secciones
    cfg={**configuracion(datos),"nombre":datos.nombre.strip(),"version":None}
    if datos.plantilla_id:
        r=await db.get(FormularioRespuesta,rid)
        p=(await db.execute(text("SELECT id,nombre,campos FROM bitacora_diseno_reporte WHERE "+FILTRO+" AND id=:id"),{**scope(r),"id":datos.plantilla_id})).mappings().one_or_none()
        if p:
            p=normalizar(p, privadas)
            # Una variante editada no se identifica falsamente como una versión guardada.
            if all(p[k]==cfg[k] for k in ("nombre","campos","titulo","color","portada","evidencias","columnas")):
                cfg["version"]=p["version"]
                cfg["plantilla_id"]=str(p["id"])
    if cfg["version"]: cfg["nombre"]+=f" · V{cfg['version']}"
    d["diseno"]=cfg
    return d

async def generar(db, actor, rid, datos, formato="pdf"):
    d=await documento(db,actor,rid,datos)
    return await run_in_threadpool(formatos_reporte.generar,d,formato)

async def historico_archivo(db,actor,rid,eid):
    await contexto(db,actor,rid)
    row=(await db.execute(text("SELECT archivo_key,diseno FROM bitacora_envio_reporte WHERE id=:id AND respuesta_id=:rid"),{"id":eid,"rid":rid})).mappings().one_or_none()
    if not row: raise no_encontrado("Reporte enviado")
    formato=row["diseno"].get("formato","pdf")
    if formato not in formatos_reporte.MIMES: raise no_encontrado("Formato")
    contenido=await run_in_threadpool(obtener_almacenamiento().leer,row["archivo_key"])
    return contenido,formato

async def enviar(db, actor, rid, datos, request):
    if correo.modo()=="stub" or not correo.recuperacion_configurada():
        raise ErrorAPI(503,"CORREO_NO_CONFIGURADO","Configura un proveedor de correo real")
    if any(x in datos.asunto for x in "\r\n"):
        raise ErrorAPI(422,"ASUNTO_INVALIDO","El asunto no puede contener saltos de línea")
    d,r=await contexto(db,actor,rid)
    if d.get("estado_cancelacion") in ("pendiente","aprobada"):
        raise ErrorAPI(409,"FORMULARIO_EN_CANCELACION","No se puede enviar un formulario cancelado o en revisión; usa la corrección")
    d=await documento(db,actor,rid,datos)
    grupo=uuid4()
    archivos=[]
    for formato in dict.fromkeys(datos.formatos):
        archivo=await run_in_threadpool(formatos_reporte.generar,d,formato)
        mime=formatos_reporte.MIMES[formato]
        key=f"bitacoras/envios/{rid}/{grupo}.{formato}"
        archivos.append((formato,archivo,mime,key))
    if sum(len(a[1]) for a in archivos)>15*1024*1024:
        raise ErrorAPI(422,"ADJUNTOS_GRANDES","Los adjuntos superan 15 MB; selecciona menos evidencias o formatos")
    for formato,archivo,mime,key in archivos:
        await run_in_threadpool(obtener_almacenamiento().guardar,key,archivo,mime,dueno=dueno_de(r.tenant_id,r.prestador_id))
    filas=[]
    for destinatario in dict.fromkeys(datos.destinatarios):
        ids=[]
        for formato,archivo,mime,key in archivos:
            eid=uuid4()
            await db.execute(text("""INSERT INTO bitacora_envio_reporte(id,respuesta_id,tenant_id,prestador_id,actor_id,destinatario,asunto,diseno,archivo_key,estado)
               VALUES(:id,:rid,:tenant,:prestador,:actor,:dest,:asunto,CAST(:diseno AS jsonb),:key,'pendiente')"""),
               {"id":eid,"rid":rid,"tenant":r.tenant_id,"prestador":r.prestador_id,"actor":actor.id,"dest":destinatario,
                "asunto":datos.asunto,"diseno":json.dumps({**d["diseno"],"formato":formato,"grupo_envio":str(grupo)}),"key":key})
            ids.append(eid)
        filas.append((ids,destinatario))
    await db.commit()
    resultados=[]
    for ids,destinatario in filas:
        try:
            estado,_=await correo.enviar(correo.Correo(destinatarios=[destinatario],asunto=datos.asunto,
                html="<p>"+escape(datos.mensaje).replace("\n","<br>")+"</p>",texto=datos.mensaje,
                adjuntos=[correo.Adjunto(f"reporte-{rid}.{fmt}",archivo,mime) for fmt,archivo,mime,_ in archivos]))
        except Exception:
            estado="fallida"
        estado="enviada" if estado=="enviada" else "fallida"
        for eid in ids:
            await db.execute(text("UPDATE bitacora_envio_reporte SET estado=:estado WHERE id=:id"),{"estado":estado,"id":eid})
            await auditoria.registrar_actor(db,actor,"bitacora.reporte_envio",request,recurso_id=rid,tenant_id=r.tenant_id,prestador_id=r.prestador_id,despues={"envio":eid,"estado":estado})
        await db.commit()
        resultados.append({"destinatario":destinatario,"estado":estado})
    return {"resultados":resultados}
