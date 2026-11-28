-- Alternativa manual a Alembic 0024; no ejecutar ambos.
BEGIN;
SET LOCAL search_path TO acma, public;
CREATE TABLE usuario_fotos_perfil (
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
COMMIT;
