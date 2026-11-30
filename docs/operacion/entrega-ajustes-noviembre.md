# Entrega acumulada ACMA – noviembre
Incluye WhatsApp piloto, Mis Formularios, Bitácoras PDF, modo offline y Folios exclusivos de técnicos.
Gerente de mercado: se utiliza el rol existente Dirección del prestador (direccion_prestador) de consulta de zonas de su propio prestador. No se crea un rol nuevo ni se amplía acceso entre organizaciones. Superadmin, admin prestador y admin empresa conservan alta, edición y eliminación de zonas en sus ámbitos. Otros perfiles no consultan zonas.
Selector Calles / Relieve. Satélite opcional con VITE_MAPA_ARCGIS_TOKEN de acceso autorizado de navegador y atribución Esri; no usar token administrativo.
Base de datos: preferir migraciones 0025 y 0026 con Alembic; SQL alternativo idempotente sql/ACMA_AJUSTES_NOVIEMBRE_0025_0026.sql, solo si ya existe esquema 0024. Antes de actualizar, sincronizar pendientes antiguos por usuario. Probar recepción WhatsApp, descarga PDF y modo avión en dispositivo real.
