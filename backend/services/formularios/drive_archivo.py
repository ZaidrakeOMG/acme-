"""Respaldo durable de originales, evidencias y PDFs exactos enviados."""
import json
import re
from types import SimpleNamespace
import httpx
from redis.asyncio import Redis
from redis.exceptions import RedisError
from sqlalchemy import text,select
from starlette.concurrency import run_in_threadpool
from core.config import config
from models.formularios import FormularioRespuesta,FormularioEvidencia
from models.usuarios import Usuario
from services import google_drive as gsvc
from services.formularios import bitacoras, formatos_reporte
from services.almacenamiento import obtener_almacenamiento

SISTEMA=SimpleNamespace(es_superadmin=True)
LOCK="acma:google-drive:lock:v1"

async def carpeta_registro(g,root,d,r):
    tid=str(r.respondido_por); rid=str(r.id)
    t=await g.carpeta(gsvc.nombre_seguro(d["tecnico"])+" · "+tid[:8],"tecnico-"+tid,root)
    anio,mes=gsvc.fecha_carpeta(d["enviado_at"])
    y=await g.carpeta(anio,"anio-"+anio,t["id"])
    m=await g.carpeta(mes,"mes-"+anio+"-"+mes,y["id"])
    f=await g.carpeta(gsvc.nombre_seguro(d.get("folio") or "Sin folio"),"folio-"+str(d.get("referencia") or rid),m["id"])
    return (await g.carpeta(rid,"registro-"+rid,f["id"]))["id"]

async def archivo(g,parent,nombre,tag,mime,contenido):
    fid=await g.archivo(parent,nombre,tag,mime,contenido)
    await g.verificar_archivo(fid,parent,mime)
    return fid

async def respaldar(db,g,root,tipo,uid):
    if tipo=="envio":
        envio=(await db.execute(text("SELECT * FROM bitacora_envio_reporte WHERE id=:id AND estado='enviada'"),{"id":uid})).mappings().one()
        rid=envio["respuesta_id"]
    elif tipo=="cancelacion":
        can=(await db.execute(text("SELECT * FROM formulario_cancelaciones WHERE id=:id AND estado!='pendiente'"),{"id":uid})).mappings().one()
        rid=can["respuesta_id"]
    else:
        rid=uid
    r=await db.get(FormularioRespuesta,rid)
    d=await bitacoras.detalle(db,SISTEMA,rid,incluir_imagenes=tipo=="original")
    parent=await carpeta_registro(g,root,d,r)
    if tipo=="original":
        pdf=await run_in_threadpool(bitacoras.pdf_reporte,d)
        await archivo(g,parent,"bitacora-"+str(rid)+".pdf","pdf-"+str(rid),"application/pdf",pdf)
        ev=await g.carpeta("Evidencias originales","evidencias-"+str(rid),parent)
        filas=(await db.execute(select(FormularioEvidencia).where(FormularioEvidencia.respuesta_id==rid))).scalars().all()
        for e in filas:
            contenido=await run_in_threadpool(obtener_almacenamiento().leer,e.archivo_key)
            mime=e.mime or "application/octet-stream"
            if not re.fullmatch(r"[\w.+-]+/[\w.+-]+",mime):
                mime="application/octet-stream"
            await archivo(g,ev["id"],str(e.id)[:8]+" - "+gsvc.nombre_seguro(e.nombre_original),"evidencia-"+str(e.id),mime,contenido)
        return
    if tipo=="cancelacion":
        folder=await g.carpeta("Cancelaciones","cancelaciones-"+str(rid),parent)
        data={k:str(can[k]) if can[k] is not None else None for k in ("id","respuesta_id","reemplazo_id","estado","motivo","resolucion","solicitado_por","resuelto_por","solicitado_at","resuelto_at")}
        await archivo(g,folder["id"],"CAN-"+str(uid)+".json","cancelacion-"+str(uid),"application/json",json.dumps(data,ensure_ascii=False,indent=2).encode())
        return
    folder=await g.carpeta("Reportes enviados","envios-"+str(rid),parent)
    sub=await g.carpeta("REP-"+str(uid)+" - "+gsvc.nombre_seguro(envio["destinatario"]),"envio-"+str(uid),folder["id"])
    contenido=await run_in_threadpool(obtener_almacenamiento().leer,envio["archivo_key"])
    formato=envio["diseno"].get("formato","pdf")
    await archivo(g,sub["id"],"REP-"+str(uid)+"."+formato,"reporte-"+str(uid),formatos_reporte.MIMES[formato],contenido)
    u=await db.get(Usuario,envio["actor_id"])
    data={"id":"REP-"+str(uid),"folio":d.get("folio"),"respuesta":str(rid),"tecnico":d["tecnico"],
          "enviado_por":u.nombre if u else str(envio["actor_id"]),"actor_id":str(envio["actor_id"]),
          "destinatario":envio["destinatario"],"asunto":envio["asunto"],"fecha_registro":envio["creado_at"].isoformat(),"estado":"aceptado por servidor","diseno":envio["diseno"]}
    await archivo(g,sub["id"],"Registro de envío.json","registro-envio-"+str(uid),"application/json",json.dumps(data,ensure_ascii=False,indent=2).encode())

async def procesar(db):
    if not gsvc.configurado() or not await gsvc.leer_credenciales():
        return {"estado":"sin_autorizacion"}
    await db.execute(text("""INSERT INTO bitacora_drive_trabajos(tipo,recurso_id)
       SELECT 'original',r.id FROM formulario_respuestas r JOIN usuarios u ON u.id=r.respondido_por
       WHERE r.estado='enviado' AND u.rol='tecnico' AND NOT EXISTS(SELECT 1 FROM bitacora_drive_trabajos j WHERE j.tipo='original' AND j.recurso_id=r.id)
       ORDER BY r.enviado_at LIMIT 100 ON CONFLICT DO NOTHING"""))
    await db.execute(text("""INSERT INTO bitacora_drive_trabajos(tipo,recurso_id)
       SELECT 'envio',e.id FROM bitacora_envio_reporte e WHERE e.estado='enviada' AND NOT EXISTS(SELECT 1 FROM bitacora_drive_trabajos j WHERE j.tipo='envio' AND j.recurso_id=e.id)
       LIMIT 100 ON CONFLICT DO NOTHING"""))
    await db.execute(text("""INSERT INTO bitacora_drive_trabajos(tipo,recurso_id)
       SELECT 'cancelacion',c.id FROM formulario_cancelaciones c WHERE c.estado!='pendiente' AND NOT EXISTS(SELECT 1 FROM bitacora_drive_trabajos j WHERE j.tipo='cancelacion' AND j.recurso_id=c.id)
       LIMIT 100 ON CONFLICT DO NOTHING"""))
    await db.commit()
    total=0
    try:
        async with Redis.from_url(config.redis_url,decode_responses=True,socket_timeout=5) as redis, httpx.AsyncClient(timeout=45) as client:
            async with redis.lock(LOCK,timeout=900,blocking_timeout=2):
                g=await gsvc.cliente_autorizado(client)
                raiz=await g.raiz()
                if not raiz.get("lista"):
                    return {"estado":"carpeta_no_autorizada"}
                for _ in range(3):
                    j=(await db.execute(text("""SELECT tipo,recurso_id FROM bitacora_drive_trabajos
                        WHERE estado!='respaldado' AND siguiente_at<=now() ORDER BY siguiente_at LIMIT 1 FOR UPDATE SKIP LOCKED"""))).mappings().one_or_none()
                    if not j:
                        break
                    p=dict(j)
                    try:
                        await respaldar(db,g,raiz["id"],p["tipo"],p["recurso_id"])
                        estado="respaldado";detalle=None;total+=1
                    except Exception as exc:
                        estado="fallido";detalle=type(exc).__name__
                        await db.rollback()
                    await db.execute(text("""UPDATE bitacora_drive_trabajos SET estado=:estado,detalle=:detalle,intentos=intentos+1,
                      actualizado_at=now(),siguiente_at=now()+interval '15 minutes' WHERE tipo=:tipo AND recurso_id=:recurso_id"""),{**p,"estado":estado,"detalle":detalle})
                    await db.commit()
    except RedisError:
        return {"estado":"ocupado","respaldados":total}
    return {"respaldados":total}
