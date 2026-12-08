"""Avisos por folio: solo cuentas con alcance sobre el servicio."""
from sqlalchemy import select, or_
from core.db import nueva_sesion
from core.rls import CONTEXTO_SISTEMA
from models.base import Rol, EstadoRegistro
from models.usuarios import Usuario
from models.unidades import UsuarioUN, UsuarioGrupo, GrupoUNMiembro, GrupoUN
from services import notificaciones_service

async def destinatarios(folio):
    async with nueva_sesion(CONTEXTO_SISTEMA) as db:
        directos=select(UsuarioUN.usuario_id).where(UsuarioUN.unidad_id==folio.un_id, UsuarioUN.tenant_id==folio.tenant_id)
        grupos=select(UsuarioGrupo.usuario_id).join(GrupoUNMiembro, GrupoUNMiembro.grupo_id==UsuarioGrupo.grupo_id).join(GrupoUN, GrupoUN.id==UsuarioGrupo.grupo_id).where(
            GrupoUNMiembro.unidad_id==folio.un_id, UsuarioGrupo.tenant_id==folio.tenant_id,
            GrupoUNMiembro.tenant_id==folio.tenant_id, GrupoUN.tenant_id==folio.tenant_id,
            GrupoUN.estado==EstadoRegistro.activo)
        return list((await db.execute(select(Usuario.id).where(Usuario.estado==EstadoRegistro.activo, or_(
            Usuario.rol==Rol.superadmin,
            (Usuario.rol==Rol.admin_empresa) & (Usuario.tenant_id==folio.tenant_id),
            (Usuario.rol.in_([Rol.admin_un,Rol.operador,Rol.supervisor_operadores])) & (Usuario.tenant_id==folio.tenant_id) & or_(Usuario.id.in_(directos), (Usuario.rol==Rol.supervisor_operadores)&Usuario.id.in_(grupos)),
            (Usuario.rol==Rol.tecnico) & (Usuario.prestador_id==folio.prestador_id) & Usuario.id.in_([x for x in [folio.tecnico_id,folio.capturado_por] if x]),
            (Usuario.rol.in_([Rol.admin_prestador,Rol.mesa_control,Rol.despachador,Rol.direccion_prestador,Rol.supervisor_prestador])) & (Usuario.prestador_id==folio.prestador_id)
        )))).scalars())

async def avisar_folio(db, folio, evento, titulo, cuerpo="Consulta los detalles en ACMA.", *, excluir=None, estado=None):
    if cuerpo == "Consulta los detalles en ACMA.":
        cuerpo = {"nuevo": "Se registró una nueva solicitud de mantenimiento.",
                  "asignado": "Se asignó un técnico a la solicitud de mantenimiento."}.get(evento, cuerpo)
    ids = [uid for uid in await destinatarios(folio) if uid != excluir]
    await notificaciones_service.notificar(db, "folio."+evento, ids, {"folio_id":str(folio.id), "estado":estado},
        asunto=f"{titulo} · {folio.numero_folio}", cuerpo=cuerpo, url=f"/folio-aviso/{folio.id}",
        tenant_id=folio.tenant_id, prestador_id=folio.prestador_id, canales=["app","push"], enviar_ahora=False)
