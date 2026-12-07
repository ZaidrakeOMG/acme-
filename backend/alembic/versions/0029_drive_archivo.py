"""Cola durable de respaldos."""
from core.sql_migracion import ex
revision = "0029"
down_revision = "0028"
branch_labels = None
depends_on = None
SQL = """CREATE TABLE IF NOT EXISTS bitacora_drive_trabajos (
 tipo varchar(16) NOT NULL CHECK (tipo IN ('original','envio','cancelacion')), recurso_id uuid NOT NULL,
 estado varchar(16) NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente','respaldado','fallido')),
 intentos integer NOT NULL DEFAULT 0, siguiente_at timestamptz NOT NULL DEFAULT now(),
 actualizado_at timestamptz NOT NULL DEFAULT now(), detalle text,
 PRIMARY KEY(tipo,recurso_id)
);
ALTER TABLE bitacora_drive_trabajos ENABLE ROW LEVEL SECURITY;
ALTER TABLE bitacora_drive_trabajos FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS bitacora_drive_sistema ON bitacora_drive_trabajos;
CREATE POLICY bitacora_drive_sistema ON bitacora_drive_trabajos FOR ALL TO acma_api USING (acma_ctx_rol() IN ('sistema','superadmin')) WITH CHECK (acma_ctx_rol() IN ('sistema','superadmin'));
GRANT SELECT,INSERT,UPDATE ON bitacora_drive_trabajos TO acma_api;
REVOKE ALL ON bitacora_drive_trabajos FROM PUBLIC;
DROP POLICY IF EXISTS bitacora_envio_sistema ON bitacora_envio_reporte;
CREATE POLICY bitacora_envio_sistema ON bitacora_envio_reporte FOR SELECT TO acma_api USING (acma_ctx_rol()='sistema');"""
def upgrade():
    ex(SQL)
def downgrade():
    raise RuntimeError("No eliminar automáticamente el historial de respaldos.")
