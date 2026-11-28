-- Alternativa manual a Alembic 0023 (no ejecutar ambos).
BEGIN;
SET LOCAL search_path TO acma, public;
CREATE TABLE folio_avisos_vencimiento (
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
COMMIT;
