"""Configura Firebase Android a partir del JSON público de la app.
No acepta credenciales de cuenta de servicio. Android/iOS se configuran por separado.
"""
import json
import os
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ANDROID = ROOT / "mobile_flutter/android"
ORIGEN = ROOT / "mobile_flutter/firebase/android/google-services.json"
PACKAGE = "com.acmaunai.app"
PROJECT = "acma-cc679"

def preparar():
    gradle = ANDROID / "app/build.gradle.kts"
    s = gradle.read_text(encoding="utf-8")
    s, n = re.subn(r'(?m)^(\s*)applicationId\s*=\s*[^\n]+', lambda m: m[1] + 'applicationId = "' + PACKAGE + '"', s, count=1)
    if n != 1:
        raise ValueError("No se encontró applicationId")
    gradle.write_text(s, encoding="utf-8")
    raw = os.environ.get("ACMA_FIREBASE_ANDROID_JSON", "").strip()
    if not raw and ORIGEN.is_file():
        raw = ORIGEN.read_text(encoding="utf-8")
    if not raw:
        raise ValueError("Falta google-services.json; no se puede generar una APK con FCM.")
    d = json.loads(raw)
    info = d["project_info"]
    if info["project_id"] != PROJECT or "private_key" in d or d.get("type") == "service_account":
        raise ValueError("Configuración Firebase incorrecta")
    clientes = [c for c in d["client"] if c["client_info"]["android_client_info"]["package_name"] == PACKAGE]
    if len(clientes) != 1:
        raise ValueError("Registra exactamente el paquete Android " + PACKAGE)
    c = clientes[0]
    defines = {"FCM_API_KEY": c["api_key"][0]["current_key"], "FCM_APP_ID": c["client_info"]["mobilesdk_app_id"], "FCM_SENDER_ID": info["project_number"], "FCM_PROJECT_ID": PROJECT, "FCM_STORAGE_BUCKET": info.get("storage_bucket", "")}
    if not all(isinstance(v, str) and v for v in defines.values()):
        raise ValueError("Configuración pública incompleta")
    (ANDROID / "app/google-services.json").write_text(json.dumps(d), encoding="utf-8")
    settings = ANDROID / "settings.gradle.kts"
    texto = settings.read_text(encoding="utf-8")
    if 'id("com.google.gms.google-services")' not in texto:
        texto = texto.replace("plugins {", 'plugins {\n    id("com.google.gms.google-services") version "4.4.4" apply false', 1)
        settings.write_text(texto, encoding="utf-8")
    if 'id("com.google.gms.google-services")' not in s:
        s = s.replace("plugins {", 'plugins {\n    id("com.google.gms.google-services")', 1)
        gradle.write_text(s, encoding="utf-8")
    (ROOT / "mobile_flutter/firebase-defines.json").write_text(json.dumps(defines), encoding="utf-8")
    print("Firebase Android configurado para " + PACKAGE)
    return True

if __name__ == "__main__":
    preparar()
