"""Zonas geográficas corporativas, sin almacenar recorridos."""
from core.sql_migracion import ex
revision = "0021"
down_revision = "0020"
branch_labels = None
depends_on = None

def upgrade() -> None:
    ex("""CREATE TABLE zonas_gps (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID REFERENCES tenants(id),
  prestador_id UUID REFERENCES prestadores(id),
  nombre VARCHAR(120) NOT NULL CHECK (length(trim(nombre)) >= 2),
  lat DOUBLE PRECISION NOT NULL CHECK (lat BETWEEN -90 AND 90),
  lng DOUBLE PRECISION NOT NULL CHECK (lng BETWEEN -180 AND 180),
  radio_m INTEGER NOT NULL CHECK (radio_m BETWEEN 10 AND 10000),
  activa BOOLEAN NOT NULL DEFAULT true,
  CHECK (num_nonnulls(tenant_id, prestador_id) = 1)
);
CREATE INDEX ix_zonas_gps_prestador ON zonas_gps(prestador_id);
CREATE INDEX ix_zonas_gps_tenant ON zonas_gps(tenant_id);
ALTER TABLE zonas_gps ENABLE ROW LEVEL SECURITY;
ALTER TABLE zonas_gps FORCE ROW LEVEL SECURITY;
CREATE POLICY zonas_gps_lectura ON zonas_gps FOR SELECT USING (
  acma_ctx_rol() = 'superadmin'
  OR (acma_ctx_rol() = 'admin_prestador' AND prestador_id = acma_ctx_prestador())
  OR (acma_ctx_rol() = 'admin_empresa' AND tenant_id = acma_ctx_tenant())
);
CREATE POLICY zonas_gps_escritura ON zonas_gps FOR ALL USING (
  acma_ctx_rol() = 'superadmin'
  OR (acma_ctx_rol() = 'admin_prestador' AND prestador_id = acma_ctx_prestador())
  OR (acma_ctx_rol() = 'admin_empresa' AND tenant_id = acma_ctx_tenant())
) WITH CHECK (
  acma_ctx_rol() = 'superadmin'
  OR (acma_ctx_rol() = 'admin_prestador' AND prestador_id = acma_ctx_prestador())
  OR (acma_ctx_rol() = 'admin_empresa' AND tenant_id = acma_ctx_tenant())
);
REVOKE ALL ON zonas_gps FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE ON zonas_gps TO acma_api;
""")

def downgrade() -> None:
    ex("DROP TABLE zonas_gps")
