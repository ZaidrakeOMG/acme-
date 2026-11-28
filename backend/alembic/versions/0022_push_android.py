"""Push Android por sesión autenticada."""
from core.sql_migracion import ex
revision = "0022"
down_revision = "0021"
branch_labels = None
depends_on = None
def upgrade():
    ex("""CREATE TABLE push_android (
  token TEXT PRIMARY KEY,
  usuario_id UUID NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  familia_id UUID NOT NULL,
  actualizado_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ix_push_android_usuario ON push_android(usuario_id);
ALTER TABLE push_android ENABLE ROW LEVEL SECURITY;
ALTER TABLE push_android FORCE ROW LEVEL SECURITY;
CREATE POLICY push_android_sistema ON push_android FOR ALL USING (acma_ctx_rol()='sistema') WITH CHECK (acma_ctx_rol()='sistema');
REVOKE ALL ON push_android FROM PUBLIC;
GRANT SELECT,INSERT,UPDATE,DELETE ON push_android TO acma_api;
""")
def downgrade():
    ex("DROP TABLE push_android")
