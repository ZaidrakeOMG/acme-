"""Histórico de entregas vinculadas a folios; referencias y tiempos reales."""
from datetime import datetime, time, timedelta
from sqlalchemy import select, or_, and_, func, cast, String, text, bindparam
from sqlalchemy.orm import aliased
from core.errors import no_encontrado
from models.formularios import Formulario, FormularioRespuesta as R, FormularioVersion, FormularioEvidencia
from models.usuarios import Usuario
from models.organizaciones import Tenant, Prestador
from models.unidades import UnidadNegocio
from models.folios import Folio, FolioFormularioAtencion, FolioFormularioCaptura
from services.formularios import bitacoras, cancelaciones, reportes

def condicion_folio():
    return and_(Folio.tenant_id==R.tenant_id,Folio.prestador_id==R.prestador_id,
        or_(and_(R.origen.in_(["folio_atencion","folio_captura"]),Folio.id==R.referencia_id),
            select(FolioFormularioAtencion.id).where(FolioFormularioAtencion.respuesta_id==R.id,FolioFormularioAtencion.folio_id==Folio.id).correlate(R,Folio).exists(),
            select(FolioFormularioCaptura.id).where(FolioFormularioCaptura.respuesta_id==R.id,FolioFormularioCaptura.folio_id==Folio.id).correlate(R,Folio).exists()))

async def fuentes(db,actor):
    # Un ejemplo por cliente, prestador y formulario; no descarga evidencias.
    q=(bitacoras.consulta(actor).join_from(R,Folio,condicion_folio())
       .join_from(R,Tenant,Tenant.id==R.tenant_id).join_from(R,Prestador,Prestador.id==R.prestador_id).join_from(R,FormularioVersion,FormularioVersion.id==R.version_id)
       .with_only_columns(R.formulario_id,R.tenant_id,R.prestador_id,R.id,Formulario.nombre,Tenant.razon_social,Prestador.razon_social,FormularioVersion.esquema_json,maintain_column_froms=True)
       .distinct(R.formulario_id,R.tenant_id,R.prestador_id)
       .order_by(R.formulario_id,R.tenant_id,R.prestador_id,R.enviado_at.desc(),R.id.desc()).limit(200))
    filas=(await db.execute(q)).all()
    # Consulta por lote: conserva el alcance y el límite por origen sin N+1.
    if not filas:
        return []
    params={}
    scopes=[]
    for i,(fid,tid,pid,*_) in enumerate(filas):
        scopes.append(f"({i},CAST(:f{i} AS uuid),CAST(:t{i} AS uuid),CAST(:p{i} AS uuid))")
        params.update({f"f{i}":fid,f"t{i}":tid,f"p{i}":pid})
    sql="""SELECT s.idx,p.id,p.nombre,p.campos,p.creado_at
        FROM (VALUES """+",".join(scopes)+""") AS s(idx,fid,tid,pid)
        CROSS JOIN LATERAL (
            SELECT id,nombre,campos,creado_at FROM bitacora_diseno_reporte
            WHERE formulario_id=s.fid AND tenant_id IS NOT DISTINCT FROM s.tid
              AND prestador_id IS NOT DISTINCT FROM s.pid
            ORDER BY creado_at DESC,id DESC LIMIT 100
        ) p ORDER BY s.idx,p.creado_at DESC,p.id DESC"""
    por_origen={}
    for p in (await db.execute(text(sql),params)).mappings().all():
        por_origen.setdefault(p["idx"],[]).append({k:v for k,v in p.items() if k!="idx"})
    salida=[]
    for i,(fid,tid,pid,rid,nombre,cliente,prestador,esquema) in enumerate(filas):
        ps=por_origen.get(i,[])
        etiquetas={c["clave"]:c["etiqueta"] for s in esquema.get("secciones",[]) for c in s.get("campos",[])}
        plantillas=[]
        for p in ps:
            diseno=reportes.normalizar(p,bitacoras.claves_gps(esquema))
            diseno["etiquetas"]={**{k:etiquetas.get(k,k) for k in diseno["campos"]},**diseno["etiquetas"]}
            plantillas.append(diseno)
        salida.append({"id":str(rid),"formulario":nombre,"cliente":cliente,"prestador":prestador,"plantillas":plantillas})
    return salida

async def listar(db,actor,buscar,desde,hasta,pagina,limite,plantilla_id=None):
    asignado=aliased(Usuario)
    q=bitacoras.consulta(actor).join_from(R,Folio,condicion_folio()).join_from(R,FormularioVersion,FormularioVersion.id==R.version_id).outerjoin_from(Folio,asignado,asignado.id==Folio.tecnico_id)
    q=q.add_columns(Folio,FormularioVersion.numero_version,asignado.nombre,FormularioVersion.esquema_json,Tenant.razon_social).join_from(R,Tenant,Tenant.id==R.tenant_id)
    plantilla=None
    if plantilla_id:
        p=(await db.execute(text('SELECT id,nombre,campos,formulario_id,tenant_id,prestador_id FROM bitacora_diseno_reporte WHERE id=:id'),{'id':plantilla_id})).mappings().one_or_none()
        if not p or (not actor.es_superadmin and p['prestador_id']!=actor.prestador_id):
            raise no_encontrado('Diseño')
        plantilla=reportes.normalizar(p)
        q=q.where(R.formulario_id==p['formulario_id'],R.tenant_id==p['tenant_id'],R.prestador_id==p['prestador_id'])
    if buscar.strip():
        termino="%"+buscar.strip().replace("\\","\\\\").replace("%","\\%").replace("_","\\_")+"%"
        q=q.where(or_(*[c.ilike(termino,escape="\\") for c in (Folio.numero_folio,Formulario.nombre,Usuario.nombre,UnidadNegocio.nombre,UnidadNegocio.codigo,cast(R.id,String),cast(Folio.id,String))]))
    if desde: q=q.where(R.enviado_at>=datetime.combine(desde,time.min,bitacoras.ZONA))
    if hasta: q=q.where(R.enviado_at<datetime.combine(hasta+timedelta(days=1),time.min,bitacoras.ZONA))
    total=(await db.execute(select(func.count()).select_from(q.subquery()))).scalar_one()
    filas=(await db.execute(q.order_by(R.enviado_at.desc(),R.id.desc()).offset((pagina-1)*limite).limit(limite))).all()
    salida=[]
    evidencias={}
    if plantilla and filas:
        ev=await db.execute(select(FormularioEvidencia.respuesta_id,FormularioEvidencia.campo_clave,func.count()).where(FormularioEvidencia.respuesta_id.in_([x[0].id for x in filas]),FormularioEvidencia.campo_clave.in_(plantilla['campos'])).group_by(FormularioEvidencia.respuesta_id,FormularioEvidencia.campo_clave))
        for rid,clave,n in ev:
            evidencias.setdefault(rid,{})[clave]=n
    estados={}
    if filas:
        consulta_estados=text("""SELECT DISTINCT ON (respuesta_id) respuesta_id,estado
            FROM formulario_cancelaciones
            WHERE respuesta_id IN :ids AND estado IN ('pendiente','aprobada')
            ORDER BY respuesta_id,solicitado_at DESC,id DESC""").bindparams(bindparam("ids",expanding=True))
        estados={rid:estado for rid,estado in (await db.execute(consulta_estados,{"ids":list({x[0].id for x in filas})})).all()}
    for row in filas:
        r,_,_,_,_,folio,version,asignatario,esquema,cliente=row
        valores={}
        faltantes=[]
        if plantilla:
            campos={x['clave']:x for s in esquema.get('secciones',[]) for x in s.get('campos',[])}
            privadas=bitacoras.claves_gps(esquema,r.respuestas_json)
            for clave in plantilla['campos']:
                if clave in privadas or bitacoras.es_gps({'clave':clave}):
                    continue
                n=evidencias.get(r.id,{}).get(clave,0)
                if clave not in campos and clave not in r.respuestas_json and not n:
                    faltantes.append(clave)
                    valores[clave]='No disponible'
                else:
                    valor=bitacoras.texto(r.respuestas_json.get(clave),campos.get(clave))
                    valores[clave]=(valor if valor!='Sin respuesta' else '')+(' · ' if valor!='Sin respuesta' and n else '')+(f'{n} evidencia(s)' if n else '') or 'Sin respuesta'
        salida.append({**bitacoras.ficha(row[:5]),"folio":folio.numero_folio,"folio_id":str(folio.id),
            "version":version,"asignatario":asignatario or "", "estado_folio":folio.estado.value,"cliente":cliente,"valores":valores,"faltantes":faltantes,
            "estado_envio":estados.get(r.id,"completado"),
            "recibido_at":r.updated_at.isoformat() if r.updated_at else None,
            "iniciado_at":r.iniciado_at.isoformat()})
    return {"filas":salida,"total":total,"pagina":pagina,"limite":limite,"plantilla_id":str(plantilla_id) if plantilla_id else None}

async def exigir(db,actor,rid):
    q=bitacoras.consulta(actor).join_from(R,Folio,condicion_folio()).where(R.id==rid).add_columns(Folio)
    row=(await db.execute(q.limit(1))).first()
    if row is None: raise no_encontrado("Bitácora de folio")
    return row[0],row[-1]

async def detalle(db,actor,rid):
    r,folio=await exigir(db,actor,rid)
    d=await bitacoras.detalle(db,actor,rid,incluir_vacios=True)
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
