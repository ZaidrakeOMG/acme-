# Google Drive — piloto de ACMA

Este piloto NO activa un respaldo automático de datos históricos. El superadmin inicia
la autorización y puede ejecutar una prueba ficticia (PDF, Sheets y XLSX) o respaldar
explícitamente el PDF de una bitácora enviada. El motor de formularios y la base de
datos no se modifican. La credencial de renovación se cifra en el almacenamiento
privado de ACMA; Redis conserva únicamente estados OAuth de 10 minutos y bloqueos.

## Variables del servidor ACMA

- GOOGLE_DRIVE_CLIENT_ID
- GOOGLE_DRIVE_CLIENT_SECRET (privada, nunca en Git)
- GOOGLE_DRIVE_REDIRECT_URI (HTTPS, terminación /api/integraciones/google-drive/callback)
- GOOGLE_DRIVE_FOLDER_ID
- GOOGLE_DRIVE_ACCOUNT_EMAIL (cuenta exacta autorizada)

En Google Cloud, habilitar Drive API y Sheets API; cliente de aplicación web, URI
exacta y permiso drive.file. Mientras Google mantenga la app externa en pruebas,
el token de renovación puede expirar a los siete días. No publicar la carpeta.

## Prueba

1. Iniciar sesión como superadmin desde el origen HTTPS que coincide con la URI.
2. Ir a Bitácoras > Google Drive > Conectar Google Drive. Elegir la cuenta empresarial.
3. Si el permiso drive.file no reconoce la carpeta existente, pulsar Preparar carpeta.
   Se crea una carpeta propia de ACMA en Mi unidad. Moverla manualmente dentro de la
   carpeta empresarial configurada; pulsar Actualizar estado. No se escriben reportes
   antes de comprobar la ubicación.
4. Probar PDF y Excel: se crea ACMA - PRUEBA API con datos ficticios, se verifica el
   PDF, se escriben y leen los datos de una hoja de cálculo y se exporta a XLSX.
5. Opcionalmente respaldar manualmente una bitácora desde la tabla; se conserva su
   UUID y se separan técnicos mediante nombre e identificador estable.

No se modifican permisos de Drive. El piloto no sincroniza todos los campos de
formularios reales a Sheets, no sube evidencias originales separadas, ni encola
trabajos automáticos. Esos pasos requieren una cola persistente con trazabilidad,
reintentos, y validación de aislamiento de clientes antes de activarlos.

Antes de producción: rotar las credenciales expuestas, revisar almacenamiento
privado, OAuth (publicación), tiempos de ejecución, acceso de superadmin y las
pruebas de integración. El destino global se autoriza solo por superadmin.


## Acceso de usuarios

Los usuarios que ya pueden entrar a Bitácoras (superadmin, admin_prestador,
mesa_control, sujetos a su selección de módulos y RLS) ven disponibilidad de
Drive y pueden consultar el estado de una bitácora y descargar su PDF respaldado
a través de ACMA. No necesitan una cuenta de Google. No se exponen IDs de Drive,
credenciales o enlaces directos a usuarios no administradores. La exportación
XLSX usa las filas visibles de ACMA y sus filtros (máximo 5,000); no representa
una sincronización de Google Sheets. Solo superadmin autoriza, configura, prueba
y respalda manualmente. No se amplían roles existentes ni límites entre clientes.

## Diseño

Se conserva React y la identidad de ACMA. El marco de autenticación tiene una
red SVG de partículas decorativas con animación breve, sin CDN ni nuevas
dependencias, compatible con movimiento reducido. Se simplifican superficies,
menú lateral y jerarquía del área de trabajo.
