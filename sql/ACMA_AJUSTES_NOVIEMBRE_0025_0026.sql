-- Alternativa manual idempotente para bases que YA tienen migración 0024.
-- Preferir Alembic upgrade head. No marcar versiones manualmente.
-- Ejecutar como administrador de base, no como acma_api. Revisar esquema y respaldo.
BEGIN;
SET LOCAL search_path TO acma, public;
ALTER TYPE acma.proveedor_mensajeria ADD VALUE IF NOT EXISTS 'baileys';
DROP POLICY IF EXISTS zonas_gps_lectura ON acma.zonas_gps;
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
);
COMMIT;
