"""Prepara el manifiesto Android de RELEASE y comprueba la URL de ACMA IONOS.

La compilacion release usa HTTPS y nunca depende de adb reverse.
Este archivo cambia SOLO el manifiesto Android generado localmente por Flutter.
No modifica Supabase, contraseñas ni ninguna tabla.
"""
from __future__ import annotations

import argparse
import re
from pathlib import Path
import sys
from urllib.parse import urlsplit
from xml.etree import ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
MANIFEST = ROOT / "mobile_flutter" / "android" / "app" / "src" / "main" / "AndroidManifest.xml"
ANDROID = "{http://schemas.android.com/apk/res/android}"
PERMISOS = (
    "android.permission.INTERNET",
    "android.permission.CAMERA",
    "android.permission.ACCESS_FINE_LOCATION",
    "android.permission.ACCESS_COARSE_LOCATION",
    "android.permission.POST_NOTIFICATIONS",
)


def validar_url(url: str) -> str:
    url = url.strip().rstrip("/")
    try:
        partes = urlsplit(url)
        puerto = partes.port
    except ValueError as exc:
        raise ValueError("URL publica invalida.") from exc
    if (
        partes.scheme != "https"
        or not partes.hostname
        or partes.username is not None
        or partes.password is not None
        or partes.path
        or partes.query
        or partes.fragment
        or (puerto is not None and puerto != 443)
    ):
        raise ValueError("La URL de ACMA debe ser solo https://dominio (sin rutas, claves ni puertos HTTP).")
    return url


def preparar_manifest(ruta: Path) -> list[str]:
    if not ruta.is_file():
        raise RuntimeError(
            "No existe el proyecto Android generado. Desde mobile_flutter ejecuta "
            "'flutter create --platforms=android --project-name acma_mobile .' y vuelve a intentar."
        )
    ET.register_namespace("android", "http://schemas.android.com/apk/res/android")
    arbol = ET.parse(ruta)
    raiz = arbol.getroot()
    if raiz.tag != "manifest":
        raise ValueError("AndroidManifest.xml no es un manifiesto Android.")
    aplicacion = raiz.find("application")
    if aplicacion is None:
        raise ValueError("AndroidManifest.xml debe tener application.")
    if aplicacion.get(ANDROID + "label") in {None, "acma_mobile"}:
        aplicacion.set(ANDROID + "label", "ACMA")
    if aplicacion.get(ANDROID + "usesCleartextTraffic") == "true":
        raise ValueError(
            "AndroidManifest principal permite HTTP sin cifrar. "
            "Retira usesCleartextTraffic=true; debe estar solo en src/debug."
        )
    existentes = {
        elemento.get(ANDROID + "name")
        for elemento in raiz.findall("uses-permission")
    }
    nuevos = [permiso for permiso in PERMISOS if permiso not in existentes]
    for indice, permiso in enumerate(nuevos):
        elemento = ET.Element("uses-permission")
        elemento.set(ANDROID + "name", permiso)
        raiz.insert(indice, elemento)
    clave_canal = "com.google.firebase.messaging.default_notification_channel_id"
    meta = next((m for m in aplicacion.findall("meta-data") if m.get(ANDROID + "name") == clave_canal), None)
    if meta is None:
        meta = ET.SubElement(aplicacion, "meta-data", {ANDROID + "name": clave_canal})
    meta.set(ANDROID + "value", "acma_avisos")
    if nuevos or aplicacion.get(ANDROID + "label") == "ACMA" or meta is not None:
        ET.indent(arbol, space="    ")
        arbol.write(ruta, encoding="utf-8", xml_declaration=True)
    return nuevos


def preparar_cookies_android(manifest: Path) -> None:
    """Añade un puente nativo mínimo al MainActivity generado por Flutter, sin leer tokens."""
    actividades = list((manifest.parent / "kotlin").rglob("MainActivity.kt"))
    if len(actividades) != 1:
        raise RuntimeError("No se encontró MainActivity.kt único para persistir cookies.")
    archivo = actividades[0]
    contenido = archivo.read_text(encoding="utf-8")
    if 'acma/avisos' in contenido:
        return
    # Actualiza también el MainActivity generado por la versión anterior.
    if 'acma/cookies' in contenido:
        anterior = contenido
        inicio = anterior.index("class MainActivity : FlutterActivity() {")
        final = anterior.index("\n}", inicio) + 2
        bloque = anterior[inicio:final]
        if bloque.count("override fun ") != 2 or 'CookieManager.getInstance().flush()' not in bloque:
            raise RuntimeError("MainActivity personalizado: integrar canal ACMA sin sobrescribirlo.")
        contenido = anterior[:inicio] + "class MainActivity : FlutterActivity()" + anterior[final:]
    plantilla = re.search(r"(?m)^class MainActivity[ \t]*:[ \t]*FlutterActivity\(\)(?:[ \t\r\n]*\{[ \t\r\n]*\})?[ \t]*$", contenido)
    if plantilla is None:
        raise RuntimeError("MainActivity personalizado: integrar CookieManager.flush sin sobrescribirlo.")
    nuevo = """class MainActivity : FlutterActivity() {
    override fun configureFlutterEngine(flutterEngine: io.flutter.embedding.engine.FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        crearCanalAcma()
        io.flutter.plugin.common.MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "acma/avisos")
            .setMethodCallHandler { call, result ->
                val nm = (getSystemService(android.content.Context.NOTIFICATION_SERVICE) as android.app.NotificationManager)
                when (call.method) {
                    "estado" -> {
                        val importancia = if (android.os.Build.VERSION.SDK_INT >= 26)
                            nm.getNotificationChannel("acma_avisos")?.importance ?: 0 else 4
                        result.success(mapOf("habilitado" to nm.areNotificationsEnabled(), "importancia" to importancia))
                    }
                    "ajustes" -> {
                        try {
                            val ajustes = if (android.os.Build.VERSION.SDK_INT >= 26)
                                android.content.Intent(android.provider.Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS)
                                    .putExtra(android.provider.Settings.EXTRA_APP_PACKAGE, packageName)
                                    .putExtra(android.provider.Settings.EXTRA_CHANNEL_ID, "acma_avisos")
                            else android.content.Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                                android.net.Uri.parse("package:" + packageName))
                            startActivity(ajustes)
                            result.success(null)
                        } catch (e: Exception) { result.error("AJUSTES", e.javaClass.simpleName, null) }
                    }
                    "mostrar" -> {
                        if (!nm.areNotificationsEnabled()) { result.success(false); return@setMethodCallHandler }
                        try {
                            val abrir = packageManager.getLaunchIntentForPackage(packageName)
                            val pi = if (abrir != null) android.app.PendingIntent.getActivity(this, 0, abrir,
                                android.app.PendingIntent.FLAG_UPDATE_CURRENT or android.app.PendingIntent.FLAG_IMMUTABLE) else null
                            val builder = if (android.os.Build.VERSION.SDK_INT >= 26)
                                android.app.Notification.Builder(this, "acma_avisos") else android.app.Notification.Builder(this)
                            builder.setSmallIcon(android.R.drawable.ic_dialog_info)
                                .setContentTitle(call.argument<String>("titulo") ?: "Aviso ACMA")
                                .setContentText(call.argument<String>("cuerpo") ?: "")
                                .setStyle(android.app.Notification.BigTextStyle().bigText(call.argument<String>("cuerpo") ?: ""))
                                .setVisibility(android.app.Notification.VISIBILITY_PRIVATE)
                                .setAutoCancel(true)
                            if (pi != null) builder.setContentIntent(pi)
                            if (android.os.Build.VERSION.SDK_INT < 26) {
                                builder.setPriority(android.app.Notification.PRIORITY_HIGH)
                                builder.setDefaults(android.app.Notification.DEFAULT_ALL)
                            }
                            nm.notify(call.argument<String>("id")?.hashCode() ?: System.currentTimeMillis().toInt(), builder.build())
                            result.success(true)
                        } catch (e: Exception) { result.error("AVISO", e.javaClass.simpleName, null) }
                    }
                    else -> result.notImplemented()
                }
            }
        io.flutter.plugin.common.MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "acma/cookies")
            .setMethodCallHandler { call, result ->
                if (call.method == "flush") {
                    android.webkit.CookieManager.getInstance().flush()
                    result.success(null)
                } else result.notImplemented()
            }
    }
    private fun crearCanalAcma() {
        if (android.os.Build.VERSION.SDK_INT >= 26) {
            val canal = android.app.NotificationChannel("acma_avisos", "Avisos ACMA", android.app.NotificationManager.IMPORTANCE_HIGH)
            canal.description = "Trabajos, folios, mensajes y recordatorios"
            canal.enableVibration(true)
            canal.lockscreenVisibility = android.app.Notification.VISIBILITY_PRIVATE
            (getSystemService(android.content.Context.NOTIFICATION_SERVICE) as android.app.NotificationManager).createNotificationChannel(canal)
        }
    }
    override fun onPause() {
        android.webkit.CookieManager.getInstance().flush()
        super.onPause()
    }
}"""
    archivo.write_text(contenido[:plantilla.start()] + nuevo + contenido[plantilla.end():], encoding="utf-8")


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("url", help="URL publica HTTPS, ej. https://acma.ejemplo.com")
    opciones = parser.parse_args()
    try:
        url = validar_url(opciones.url)
        cambios = preparar_manifest(MANIFEST)
        preparar_cookies_android(MANIFEST)
        print("[OK] Dominio HTTPS valido para APK.")
        print("[OK] AndroidManifest de release preparado; permisos: " + str(len(PERMISOS)))
        print("[OK] Permisos nuevos: " + str(len(cambios)))
        print("[OK] No se habilito HTTP en release ni se agregaron claves de Supabase.")
        print("[INFO] Compila con: flutter build apk --release --dart-define=ACMA_BASE_URL=" + url)
    except (OSError, ValueError, RuntimeError, ET.ParseError) as exc:
        print("[ERROR APK ACMA] " + str(exc), file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
