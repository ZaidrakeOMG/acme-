"""Cancelación auditada sin editar la respuesta original."""
from uuid import uuid4
from pydantic import BaseModel, Field
from sqlalchemy import text, select
from core.errors import ErrorAPI, no_encontrado
from models.base import Rol, EstadoRegistro
from models.formularios import FormularioRespuesta, EstadoRespuesta, OrigenRespuesta
from models.folios import Folio
from models.usuarios import Usuario
from services import auditoria

class Solicitud(BaseModel):
    motivo: str = Field(min_length=5,max_length=2000)

class Decision(Solicitud):
    aprobar: bool

async def listar(db, actor, rid=None, propias=False):
    q="""SELECT c.id,c.respuesta_id,c.reemplazo_id,c.folio_id,c.motivo,c.estado,c.solicitado_at,c.resolucion,c.resuelto_at,
      r.formulario_id,f.nombre AS formulario,u.nombre AS tecnico,fo.numero_folio AS folio,rr.estado::text AS reemplazo_estado
      FROM formulario_cancelaciones c JOIN formulario_respuestas r ON r.id=c.respuesta_id
      JOIN formularios f ON f.id=r.formulario_id LEFT JOIN usuarios u ON u.id=c.solicitado_por
      LEFT JOIN folios fo ON fo.id=c.folio_id LEFT JOIN formulario_respuestas rr ON rr.id=c.reemplazo_id WHERE true"""
    params={}
    if propias:
        q+=" AND c.solicitado_por=:uid";params["uid"]=actor.id
    elif not actor.es_superadmin:
        q+=" AND c.prestador_id=:p";params["p"]=actor.prestador_id
    if rid:
        q+=" AND (c.respuesta_id=:rid OR c.reemplazo_id=:rid)";params["rid"]=rid
    q+=" ORDER BY c.solicitado_at DESC LIMIT 200"
    return [dict(x) for x in (await db.execute(text(q),params)).mappings().all()]

async def solicitar(db,actor,rid,datos,request):
    r=await db.get(FormularioRespuesta,rid)
    if actor.rol!=Rol.tecnico or not r or r.respondido_por!=actor.id or r.prestador_id!=actor.prestador_id or not r.prestador_id:
        raise no_encontrado("Formulario")
    if r.estado!=EstadoRespuesta.enviado:
        raise ErrorAPI(409,"NO_ENVIADO","Solo se cancelan formularios enviados")
    motivo=datos.motivo.strip()
    if len(motivo)<5:
        raise ErrorAPI(422,"MOTIVO","Escribe el motivo")
    folio_id=None
    if r.origen==OrigenRespuesta.folio_atencion and r.referencia_id:
        f=await db.get(Folio,r.referencia_id)
        if f and f.tenant_id==r.tenant_id and f.prestador_id==r.prestador_id:
            folio_id=f.id
            await db.execute(select(Folio.id).where(Folio.id==f.id).with_for_update())
    cid=uuid4()
    fila=(await db.execute(text("""INSERT INTO formulario_cancelaciones(id,respuesta_id,folio_id,prestador_id,tenant_id,solicitado_por,motivo)
        VALUES(:id,:rid,:folio,:p,:t,:uid,:motivo) ON CONFLICT DO NOTHING RETURNING id"""),
        {"id":cid,"rid":rid,"folio":folio_id,"p":r.prestador_id,"t":r.tenant_id,"uid":actor.id,"motivo":motivo})).scalar_one_or_none()
    if fila is None:
        raise ErrorAPI(409,"CANCELACION_EXISTENTE","Ya existe una solicitud pendiente o aprobada")
    await auditoria.registrar_actor(db,actor,"formulario.cancelacion_solicitada",request,recurso_id=cid,tenant_id=r.tenant_id,prestador_id=r.prestador_id,despues={"respuesta":rid,"motivo":motivo})
    await db.commit()
    return {"id":cid,"estado":"pendiente"}

async def decidir(db,actor,cid,datos,request):
    c=(await db.execute(text("SELECT * FROM formulario_cancelaciones WHERE id=:id FOR UPDATE"),{"id":cid})).mappings().one_or_none()
    if not c or (not actor.es_superadmin and c["prestador_id"]!=actor.prestador_id):
        raise no_encontrado("Cancelación")
    if c["estado"]!="pendiente":
        raise ErrorAPI(409,"YA_RESUELTA","Esta solicitud ya fue resuelta")
    motivo=datos.motivo.strip()
    if len(motivo)<5:
        raise ErrorAPI(422,"MOTIVO","Escribe la razón de la decisión")
    r=await db.get(FormularioRespuesta,c["respuesta_id"])
    nuevo=None
    if datos.aprobar:
        if not r or r.estado!=EstadoRespuesta.enviado:
            raise ErrorAPI(409,"RESPUESTA_INVALIDA","No está disponible el original")
        u=await db.get(Usuario,r.respondido_por)
        if not u or u.estado!=EstadoRegistro.activo or u.rol!=Rol.tecnico or u.prestador_id!=r.prestador_id:
            raise ErrorAPI(409,"TECNICO_INVALIDO","El técnico original debe estar activo")
        nuevo=uuid4()
        db.add(FormularioRespuesta(id=nuevo,formulario_id=r.formulario_id,version_id=r.version_id,
            tenant_id=r.tenant_id,prestador_id=r.prestador_id,un_id=r.un_id,equipo_id=r.equipo_id,
            origen=r.origen,referencia_id=r.referencia_id,respondido_por=r.respondido_por,respuestas_json={},
            contexto_json={"sistema":r.contexto_json.get("sistema",{}),"sellos":{},"corrige":str(r.id)},dispositivo_json={}))
        await db.flush()
    estado="aprobada" if datos.aprobar else "rechazada"
    await db.execute(text("""UPDATE formulario_cancelaciones SET estado=:estado,reemplazo_id=:nuevo,
        resolucion=:motivo,resuelto_por=:uid,resuelto_at=now() WHERE id=:id"""),
        {"estado":estado,"nuevo":nuevo,"motivo":motivo,"uid":actor.id,"id":cid})
    await auditoria.registrar_actor(db,actor,"formulario.cancelacion_"+estado,request,recurso_id=cid,tenant_id=c["tenant_id"],prestador_id=c["prestador_id"],despues={"respuesta":c["respuesta_id"],"reemplazo":nuevo,"motivo":motivo})
    await db.commit()
    return {"estado":estado,"reemplazo_id":nuevo}

async def estado_respuesta(db,rid):
    return (await db.execute(text("""SELECT id,estado,reemplazo_id FROM formulario_cancelaciones
        WHERE respuesta_id=:rid AND estado IN ('pendiente','aprobada') ORDER BY solicitado_at DESC LIMIT 1"""),{"rid":rid})).mappings().one_or_none()

async def vigente(db,rid):
    vistos=set()
    while rid not in vistos:
        vistos.add(rid)
        c=await estado_respuesta(db,rid)
        if not c or c["estado"]!="aprobada":
            return rid
        r=await db.get(FormularioRespuesta,c["reemplazo_id"])
        if not r or r.estado!=EstadoRespuesta.enviado:
            return rid
        rid=r.id
    return rid

async def avisos(db):
    from services import notificaciones_service as n
    filas=(await db.execute(text("""SELECT * FROM formulario_cancelaciones
        WHERE NOT aviso_solicitud OR (estado!='pendiente' AND NOT aviso_resolucion)
        ORDER BY solicitado_at LIMIT 30 FOR UPDATE SKIP LOCKED"""))).mappings().all()
    for c in filas:
        if not c["aviso_solicitud"]:
            ids=(await db.execute(select(Usuario.id).where(Usuario.estado==EstadoRegistro.activo,
                (Usuario.rol==Rol.superadmin)|((Usuario.rol.in_([Rol.admin_prestador,Rol.mesa_control]))&(Usuario.prestador_id==c["prestador_id"]))))).scalars().all()
            await n.notificar(db,"formulario.cancelacion_solicitada",ids,{"cancelacion_id":str(c["id"])},
                asunto="Solicitud de cancelación de formulario",cuerpo="Hay una solicitud pendiente de revisión.",url="/cancelaciones-formularios",
                prestador_id=c["prestador_id"],tenant_id=c["tenant_id"],canales=["app","push"],enviar_ahora=False)
            await db.execute(text("UPDATE formulario_cancelaciones SET aviso_solicitud=true WHERE id=:id"),{"id":c["id"]})
        if c["estado"]!="pendiente" and not c["aviso_resolucion"]:
            await n.notificar(db,"formulario.cancelacion_resuelta",[c["solicitado_por"]],{"cancelacion_id":str(c["id"])},
                asunto="Cancelación de formulario "+c["estado"],cuerpo="Consulta Mis formularios para ver la resolución.",url="/mis-formularios",
                prestador_id=c["prestador_id"],tenant_id=c["tenant_id"],canales=["app","push"],enviar_ahora=False)
            await db.execute(text("UPDATE formulario_cancelaciones SET aviso_resolucion=true WHERE id=:id"),{"id":c["id"]})
    await db.commit()
    return len(filas)
