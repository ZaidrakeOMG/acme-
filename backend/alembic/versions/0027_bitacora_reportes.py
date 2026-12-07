"""Diseños de entregables y registro de envío por destinatario."""
from core.sql_migracion import ex
revision = "0027"
down_revision = "0026"
branch_labels = None
depends_on = None
SQL = """CREATE TABLE IF NOT EXISTS bitacora_diseno_reporte (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), formulario_id uuid NOT NULL REFERENCES formularios(id),
 tenant_id uuid REFERENCES tenants(id), prestador_id uuid REFERENCES prestadores(id), nombre varchar(100) NOT NULL,
 campos jsonb NOT NULL, creado_por uuid NOT NULL REFERENCES usuarios(id), creado_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS bitacora_envio_reporte (
 id uuid PRIMARY KEY, respuesta_id uuid NOT NULL REFERENCES formulario_respuestas(id),
 tenant_id uuid REFERENCES tenants(id), prestador_id uuid REFERENCES prestadores(id),
 actor_id uuid NOT NULL REFERENCES usuarios(id), destinatario varchar(254) NOT NULL, asunto varchar(160) NOT NULL,
 diseno jsonb NOT NULL, archivo_key text NOT NULL, estado varchar(16) NOT NULL CHECK (estado IN ('pendiente','enviada','fallida')),
 creado_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_bitacora_diseno_form ON bitacora_diseno_reporte(formulario_id,prestador_id,tenant_id);
CREATE INDEX IF NOT EXISTS ix_bitacora_envio_respuesta ON bitacora_envio_reporte(respuesta_id,creado_at);
ALTER TABLE bitacora_diseno_reporte ENABLE ROW LEVEL SECURITY;
ALTER TABLE bitacora_diseno_reporte FORCE ROW LEVEL SECURITY;
ALTER TABLE bitacora_envio_reporte ENABLE ROW LEVEL SECURITY;
ALTER TABLE bitacora_envio_reporte FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS bitacora_diseno_scope ON bitacora_diseno_reporte;
CREATE POLICY bitacora_diseno_scope ON bitacora_diseno_reporte FOR ALL TO acma_api USING (acma_ctx_rol() = 'superadmin' OR (acma_ctx_rol() IN ('admin_prestador','mesa_control') AND prestador_id = acma_ctx_prestador())) WITH CHECK (acma_ctx_rol() = 'superadmin' OR (acma_ctx_rol() IN ('admin_prestador','mesa_control') AND prestador_id = acma_ctx_prestador()));
DROP POLICY IF EXISTS bitacora_envio_scope ON bitacora_envio_reporte;
CREATE POLICY bitacora_envio_scope ON bitacora_envio_reporte FOR ALL TO acma_api USING (acma_ctx_rol() = 'superadmin' OR (acma_ctx_rol() IN ('admin_prestador','mesa_control') AND prestador_id = acma_ctx_prestador())) WITH CHECK (acma_ctx_rol() = 'superadmin' OR (acma_ctx_rol() IN ('admin_prestador','mesa_control') AND prestador_id = acma_ctx_prestador()));
REVOKE ALL ON bitacora_diseno_reporte, bitacora_envio_reporte FROM PUBLIC;
GRANT SELECT, INSERT ON bitacora_diseno_reporte TO acma_api;
GRANT SELECT, INSERT, UPDATE(estado) ON bitacora_envio_reporte TO acma_api;"""
def upgrade():
    ex(SQL)
def downgrade():
    raise RuntimeError("La reversión automática eliminaría el histórico de entregables.")
