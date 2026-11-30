"""Zonas GPS: dirección consulta; administradores eliminan bajo RLS."""
from core.sql_migracion import ex
revision = "0026"
down_revision = "0025"
branch_labels = None
depends_on = None

def upgrade():
    ex("""DROP POLICY IF EXISTS zonas_gps_lectura ON acma.zonas_gps;
CREATE POLICY zonas_gps_lectura ON acma.zonas_gps FOR SELECT USING (
  acma.acma_ctx_rol() = 'superadmin'
  OR (acma.acma_ctx_rol() IN ('admin_prestador','direccion_prestador') AND prestador_id = acma.acma_ctx_prestador())
  OR (acma.acma_ctx_rol() = 'admin_empresa' AND tenant_id = acma.acma_ctx_tenant())
);
GRANT DELETE ON acma.zonas_gps TO acma_api;
DROP POLICY IF EXISTS rastreo_usuarios_lectura ON acma.rastreo_usuarios;
CREATE POLICY rastreo_usuarios_lectura ON acma.rastreo_usuarios FOR SELECT USING (
  usuario_id = acma.acma_ctx_usuario()
  OR acma.acma_es_plataforma()
  OR (acma.acma_ctx_rol() IN ('admin_prestador','despachador','mesa_control','direccion_prestador')
      AND prestador_id IS NOT NULL AND prestador_id = acma.acma_ctx_prestador())
  OR (acma.acma_ctx_rol() = 'admin_empresa'
      AND tenant_id IS NOT NULL AND tenant_id = acma.acma_ctx_tenant())
);""")

def downgrade():
    ex("""DROP POLICY IF EXISTS zonas_gps_lectura ON acma.zonas_gps;
CREATE POLICY zonas_gps_lectura ON acma.zonas_gps FOR SELECT USING (
  acma.acma_ctx_rol() = 'superadmin'
  OR (acma.acma_ctx_rol() = 'admin_prestador' AND prestador_id = acma.acma_ctx_prestador())
  OR (acma.acma_ctx_rol() = 'admin_empresa' AND tenant_id = acma.acma_ctx_tenant())
);
REVOKE DELETE ON acma.zonas_gps FROM acma_api;
DROP POLICY IF EXISTS rastreo_usuarios_lectura ON acma.rastreo_usuarios;
CREATE POLICY rastreo_usuarios_lectura ON acma.rastreo_usuarios FOR SELECT USING (
  usuario_id = acma.acma_ctx_usuario()
  OR acma.acma_es_plataforma()
  OR (acma.acma_ctx_rol() IN ('admin_prestador','despachador','mesa_control')
      AND prestador_id IS NOT NULL AND prestador_id = acma.acma_ctx_prestador())
  OR (acma.acma_ctx_rol() = 'admin_empresa'
      AND tenant_id IS NOT NULL AND tenant_id = acma.acma_ctx_tenant())
);""")
