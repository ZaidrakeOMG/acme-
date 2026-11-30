-- ACMA: solo zonas GPS, sin cambios de WhatsApp.
-- Requiere esquema acma existente, migraciones hasta 0024 y respaldo.
-- Alternativa manual a Alembic upgrade head. Ejecutar como propietario/administrador.
BEGIN;
SET LOCAL search_path TO acma, public;
DROP POLICY IF EXISTS zonas_gps_lectura ON zonas_gps;
CREATE POLICY zonas_gps_lectura ON zonas_gps FOR SELECT USING (
  acma_ctx_rol() = 'superadmin'
  OR (acma_ctx_rol() IN ('admin_prestador','direccion_prestador') AND prestador_id = acma_ctx_prestador())
  OR (acma_ctx_rol() = 'admin_empresa' AND tenant_id = acma_ctx_tenant())
);
GRANT DELETE ON zonas_gps TO acma_api;
DROP POLICY IF EXISTS rastreo_usuarios_lectura ON rastreo_usuarios;
CREATE POLICY rastreo_usuarios_lectura ON rastreo_usuarios FOR SELECT USING (
  usuario_id = acma_ctx_usuario()
  OR acma_es_plataforma()
  OR (acma_ctx_rol() IN ('admin_prestador','despachador','mesa_control','direccion_prestador')
      AND prestador_id IS NOT NULL AND prestador_id = acma_ctx_prestador())
  OR (acma_ctx_rol() = 'admin_empresa'
      AND tenant_id IS NOT NULL AND tenant_id = acma_ctx_tenant())
);
COMMIT;
