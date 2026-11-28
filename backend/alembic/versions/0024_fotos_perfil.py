"""Fotografía privada de cada usuario."""
from core.sql_migracion import ex

revision = "0024"
down_revision = "0023"
branch_labels = None
depends_on = None

def upgrade():
    ex("""CREATE TABLE usuario_fotos_perfil (
    usuario_id UUID PRIMARY KEY REFERENCES usuarios(id) ON DELETE CASCADE,
    foto_cifrada BYTEA NOT NULL CHECK (octet_length(foto_cifrada) <= 262144),
    actualizado_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE usuario_fotos_perfil ENABLE ROW LEVEL SECURITY;
ALTER TABLE usuario_fotos_perfil FORCE ROW LEVEL SECURITY;
CREATE POLICY usuario_foto_propia ON usuario_fotos_perfil FOR ALL
    USING (usuario_id = acma_ctx_usuario())
    WITH CHECK (usuario_id = acma_ctx_usuario());
REVOKE ALL ON usuario_fotos_perfil FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE, DELETE ON usuario_fotos_perfil TO acma_api;
""")

def downgrade():
    ex("DROP TABLE usuario_fotos_perfil;")
