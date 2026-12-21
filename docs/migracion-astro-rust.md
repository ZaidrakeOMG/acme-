# ACMA en Astro y Rust

## Qué ejecuta ahora la aplicación

La imagen unificada sirve los documentos de Astro y las peticiones HTTP y WebSocket mediante Granian. El proceso carga la aplicación ASGI existente en FastAPI. Los inicios de sesión, las políticas por empresa, las transacciones, las notificaciones y los trabajos de fondo conservan sus servicios de Python. La aplicación Android abre el mismo origen.

Astro construye el inicio, las rutas de `MODULOS` y las páginas fijas adicionales. Contratos y cumplimiento comparten una ruta y se distinguen por la consulta. Las URL con identificadores de folios, equipos o formularios usan la entrada genérica. Los documentos son públicos y se generan sin consultar la base. React conserva los componentes interactivos, los permisos de visualización y el estado de navegación.

El módulo Rust `acma_motor` procesa el impacto ponderado, el índice de criticidad, el riesgo de falla y la distancia al trazo. Trabaja en memoria. No recibe credenciales ni escribe en la base. La API conserva las validaciones de entrada, las escalas configurables y los permisos.

## Probar sin usar la base de producción

En un entorno de pruebas, con Node 24 y desde la carpeta `frontend`, ejecutar los siguientes comandos.

```sh
npm ci
npm test
npm run build
npm run preview -- --host 127.0.0.1
```

La vista previa estática permite examinar el acceso y la PWA. Para validar una sesión hace falta una API de pruebas. Usar un perfil de navegador independiente y conservar los datos locales de cualquier cuenta con envíos pendientes. El modo de desarrollo de React sigue disponible con `npm run dev`.

Para probar los cálculos desde la raíz, usar Rust estable y un entorno virtual de CPython 3.12 con las dependencias de `backend/requirements.txt`.

```sh
cargo test --locked --manifest-path rust/motor/Cargo.toml
python -m pip install ./rust/motor
python scripts/test_motor_rust.py
python scripts/test_migracion_sin_db.py
python scripts/test_railway_start.py
```

La imagen de la raíz compila la extensión y empaqueta Granian. El lanzador de Windows conserva Uvicorn y puede funcionar sin compilador de Rust. El despliegue separado con Caddy conserva su propia configuración.

## Control y reversión

| Variable | Comportamiento |
| --- | --- |
| ACMA_SERVIDOR=granian | Servidor en Rust incluido en la imagen unificada. Conserva PORT y UVICORN_WORKERS. |
| ACMA_SERVIDOR=uvicorn | Recupera el servidor anterior al reiniciar el contenedor. |
| ACMA_CALCULOS=comparar | Valor de la imagen unificada. Ejecuta los dos motores, conserva el resultado de Python y registra las discrepancias sin incluir datos del usuario. |
| ACMA_CALCULOS=python | Omite la extensión. Es el valor por defecto fuera de la imagen unificada. |
| ACMA_CALCULOS=rust | Usa los cálculos nativos con respaldo de Python para entradas no admitidas o si falta la extensión. |

La migración no requiere SQL, cambios de esquema, creación de usuarios ni sustitución de secretos. Para revertir la interfaz se puede recuperar la imagen anterior. Para aislar la compilación, `npm run build:vite` sigue produciendo la entrada clásica con el diseño actualizado. No borrar la cola de IndexedDB.

Antes de activar los cálculos nativos como fuente principal, revisar los registros de comparación con casos representativos. Verificar en pruebas un ciclo de folio completo, sesión con segundo factor, cola sin conexión, evidencias, avisos y chat en un dispositivo Android.
