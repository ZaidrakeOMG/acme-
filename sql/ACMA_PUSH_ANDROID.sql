-- Alternativa manual a Alembic 0022; no aplicar ambos.
BEGIN;
SET LOCAL search_path TO acma, public;
CREATE TABLE push_android (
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
COMMIT;
