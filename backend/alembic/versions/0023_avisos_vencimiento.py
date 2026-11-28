"""Deduplicación persistente de alertas de vencimiento por usuario y folio."""
from core.sql_migracion import ex

revision = "0023"
down_revision = "0022"
branch_labels = None
depends_on = None

def upgrade():
    ex("""CREATE TABLE folio_avisos_vencimiento (
    folio_id UUID NOT NULL REFERENCES folios(id) ON DELETE CASCADE,
    usuario_id UUID NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
    umbral_min INTEGER NOT NULL CHECK (umbral_min IN (60,30,15)),
    creado_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (folio_id,usuario_id,umbral_min)
);
ALTER TABLE folio_avisos_vencimiento ENABLE ROW LEVEL SECURITY;
ALTER TABLE folio_avisos_vencimiento FORCE ROW LEVEL SECURITY;
CREATE POLICY folio_avisos_vencimiento_sistema ON folio_avisos_vencimiento FOR ALL
    USING (acma_ctx_rol()='sistema') WITH CHECK (acma_ctx_rol()='sistema');
REVOKE ALL ON folio_avisos_vencimiento FROM PUBLIC;
GRANT SELECT,INSERT ON folio_avisos_vencimiento TO acma_api;
""")

def downgrade():
    ex("DROP TABLE folio_avisos_vencimiento;")
