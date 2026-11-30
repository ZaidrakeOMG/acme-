# WhatsApp no oficial — piloto opt-in

No sustituye Firebase, ni activa SMS, ni confirma entrega/lectura. Baileys no cobra por mensaje, pero Railway puede cobrar infraestructura. Riesgo de suspensión y desconexión; número dedicado, solo destinatarios que consientan. No es apto como único canal crítico.

## Despliegue manual (no publicar el puente en internet)
1. Crear servicio Railway separado en el proyecto y ambiente de ACMA desde este repositorio, raíz /whatsapp-bridge, Dockerfile de esa carpeta, una sola réplica. Sin dominio público.
2. Montar volumen en /data, AUTH_DIR=/data. La sesión en disco contiene claves privadas: restringir acceso, no subir a Git, ni copiar logs. El almacenamiento multifichero se usa únicamente para el piloto; antes de producción sustituir por un almacén robusto.
3. En el puente definir BRIDGE_TOKEN con un secreto aleatorio de al menos 32 caracteres y PORT=8080.
4. En ACMA definir WHATSAPP_BAILEYS_URL=http://NOMBRE_DEL_SERVICIO.railway.internal:8080, WHATSAPP_BAILEYS_TOKEN (mismo secreto), WHATSAPP_PROVEEDOR=baileys, WHATSAPP_MODO=real, SMS_MODO=stub. No pegar secretos en chats ni commits.
5. Desplegar API con migración 0025. En Configuración, como superadmin, abrir Integración WhatsApp (piloto), conectar y escanear QR desde Dispositivos vinculados de WhatsApp.
6. En administración de Mensajería habilitar WhatsApp en el prestador/empresa correspondiente y los eventos deseados; dejar tarifa WhatsApp en cero. Cada empleado verifica su número mediante WhatsApp, consiente el canal y lo agrega a sus preferencias de eventos sin quitar push. No se modifican preferencias existentes.
7. Probar OTP, consentimiento, folio asignado con Firebase y WhatsApp, desconexión, reintento y revocación. La aceptación del socket no prueba entrega efectiva. No se reciben mensajes entrantes ni estados de lectura en este piloto.

Si se revoca la sesión, detener el puente, eliminar de forma segura los archivos de sesión en el volumen y volver a iniciar; revocar el dispositivo desde el teléfono. Para detener los envíos, desactivar WhatsApp en la configuración y volver a WHATSAPP_MODO=stub; no eliminar la bitácora. No escanear un QR que aparezca fuera del panel de superadmin.
