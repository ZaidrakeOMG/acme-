"""Histórico de entregas vinculadas a folios; referencias y tiempos reales."""
from datetime import datetime, time, timedelta
from sqlalchemy import select, or_, and_, func, cast, String
from sqlalchemy.orm import aliased
from core.errors import no_encontrado
from models.formularios import Formulario, FormularioRespuesta as R, FormularioVersion, FormularioEvidencia
from models.usuarios import Usuario
from models.unidades import UnidadNegocio
from models.folios import Folio, FolioFormularioAtencion, FolioFormularioCaptura
from services.formularios import bitacoras, cancelaciones

def condicion_folio():
    return and_(Folio.tenant_id==R.tenant_id,Folio.prestador_id==R.prestador_id,
        or_(and_(R.origen.in_(["folio_atencion","folio_captura"]),Folio.id==R.referencia_id),
            select(FolioFormularioAtencion.id).where(FolioFormularioAtencion.respuesta_id==R.id,FolioFormularioAtencion.folio_id==Folio.id).exists(),
            select(FolioFormularioCaptura.id).where(FolioFormularioCaptura.respuesta_id==R.id,FolioFormularioCaptura.folio_id==Folio.id).exists()))

async def listar(db,actor,buscar,desde,hasta,pagina,limite):
    asignado=aliased(Usuario)
    q=bitacoras.consulta(actor).join(Folio,condicion_folio()).join(FormularioVersion,FormularioVersion.id==R.version_id).outerjoin(asignado,asignado.id==Folio.tecnico_id)
    q=q.add_columns(Folio,FormularioVersion.numero_version,asignado.nombre)
    if buscar.strip():
        termino="%"+buscar.strip().replace("\\","\\\\").replace("%","\\%").replace("_","\\_")+"%"
        q=q.where(or_(*[c.ilike(termino,escape="\\") for c in (Folio.numero_folio,Formulario.nombre,Usuario.nombre,UnidadNegocio.nombre,UnidadNegocio.codigo,cast(R.id,String),cast(Folio.id,String))]))
    if desde: q=q.where(R.enviado_at>=datetime.combine(desde,time.min,bitacoras.ZONA))
    if hasta: q=q.where(R.enviado_at<datetime.combine(hasta+timedelta(days=1),time.min,bitacoras.ZONA))
    total=(await db.execute(select(func.count()).select_from(q.subquery()))).scalar_one()
    filas=(await db.execute(q.order_by(R.enviado_at.desc(),R.id.desc()).offset((pagina-1)*limite).limit(limite))).all()
    salida=[]
    for row in filas:
        r,_,_,_,_,folio,version,asignatario=row
        c=await cancelaciones.estado_respuesta(db,r.id)
        salida.append({**bitacoras.ficha(row[:5]),"folio":folio.numero_folio,"folio_id":str(folio.id),
            "version":version,"asignatario":asignatario or "", "estado_folio":folio.estado.value,
            "estado_envio":c["estado"] if c else "completado",
            "recibido_at":r.updated_at.isoformat() if r.updated_at else None,
            "iniciado_at":r.iniciado_at.isoformat()})
    return {"filas":salida,"total":total,"pagina":pagina,"limite":limite}

async def exigir(db,actor,rid):
    q=bitacoras.consulta(actor).join(Folio,condicion_folio()).where(R.id==rid).add_columns(Folio)
    row=(await db.execute(q.limit(1))).first()
    if row is None: raise no_encontrado("Bitácora de folio")
    return row[0],row[-1]

async def detalle(db,actor,rid):
    r,folio=await exigir(db,actor,rid)
    d=await bitacoras.detalle(db,actor,rid)
    asignado=await db.get(Usuario,folio.tecnico_id) if folio.tecnico_id else None
    d.update(folio=folio.numero_folio,folio_id=str(folio.id),estado_folio=folio.estado.value,
        asignatario=asignado.nombre if asignado else "",recibido_at=r.updated_at.isoformat() if r.updated_at else None,
        iniciado_at=r.iniciado_at.isoformat())
    d["cancelaciones"]=await cancelaciones.listar(db,actor,rid)
    return d

async def evidencia(db,actor,rid,eid):
    await exigir(db,actor,rid)
    e=await db.get(FormularioEvidencia,eid)
    if not e or e.respuesta_id!=rid: raise no_encontrado("Evidencia")
    return e
