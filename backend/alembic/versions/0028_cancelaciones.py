"""Cancelaciones y correcciones."""
from core.sql_migracion import ex
revision = "0028"
down_revision = "0027"
branch_labels = None
depends_on = None
SQL = """CREATE TABLE IF NOT EXISTS formulario_cancelaciones (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), respuesta_id uuid NOT NULL REFERENCES formulario_respuestas(id),
 reemplazo_id uuid UNIQUE REFERENCES formulario_respuestas(id), folio_id uuid REFERENCES folios(id),
 prestador_id uuid NOT NULL REFERENCES prestadores(id), tenant_id uuid REFERENCES tenants(id),
 solicitado_por uuid NOT NULL REFERENCES usuarios(id), motivo text NOT NULL,
 estado varchar(16) NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente','aprobada','rechazada')),
 solicitado_at timestamptz NOT NULL DEFAULT now(), resuelto_por uuid REFERENCES usuarios(id),
 resuelto_at timestamptz, resolucion text, aviso_solicitud boolean NOT NULL DEFAULT false, aviso_resolucion boolean NOT NULL DEFAULT false,
 CHECK ((estado='aprobada') = (reemplazo_id IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_form_cancel_activa ON formulario_cancelaciones(respuesta_id) WHERE estado IN ('pendiente','aprobada');
CREATE INDEX IF NOT EXISTS ix_form_cancel_folio ON formulario_cancelaciones(folio_id);
ALTER TABLE formulario_cancelaciones ENABLE ROW LEVEL SECURITY;
ALTER TABLE formulario_cancelaciones FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS form_cancel_scope ON formulario_cancelaciones;
CREATE POLICY form_cancel_scope ON formulario_cancelaciones FOR ALL TO acma_api
 USING (acma_ctx_rol() IN ('sistema','superadmin') OR (prestador_id=acma_ctx_prestador() AND (acma_ctx_rol() IN ('admin_prestador','mesa_control') OR solicitado_por=acma_ctx_usuario())))
 WITH CHECK (acma_ctx_rol() IN ('sistema','superadmin') OR (prestador_id=acma_ctx_prestador() AND (acma_ctx_rol() IN ('admin_prestador','mesa_control') OR solicitado_por=acma_ctx_usuario())));
GRANT SELECT,INSERT,UPDATE ON formulario_cancelaciones TO acma_api;
REVOKE ALL ON formulario_cancelaciones FROM PUBLIC;"""
def upgrade():
    ex(SQL)
def downgrade():
    raise RuntimeError("No eliminar automáticamente el historial de cancelaciones.")
