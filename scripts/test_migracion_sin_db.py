"""Pruebas rápidas para integración React y Storage Supabase sin base de datos.

Ejecución: python scripts/test_migracion_sin_db.py
"""
from pathlib import Path
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

import httpx
from fastapi import FastAPI
from fastapi.testclient import TestClient

from core.frontend_integrado import instalar_frontend
from core.csp import politica_csp_para_ruta, CSP_API, CSP_WEB, CSP_DOCS
from core.esquema_postgresql import opciones_conexion
from services.almacenamiento_supabase import AlmacenamientoSupabase


class SmokeSinBase(unittest.TestCase):
    def test_csp_react_permita_scripts_y_api_siga_cerrada(self):
        # Regresión real: default-src 'none' en "/" hacía que ACMA quedara blanca.
        pagina = politica_csp_para_ruta("/", es_produccion=False)
        self.assertEqual(pagina, CSP_WEB)
        self.assertIn("script-src 'self'", pagina)
        self.assertIn("style-src 'self'", pagina)
        self.assertNotIn("script-src 'unsafe-inline'", pagina)
        self.assertIn("worker-src 'self'", pagina)
        for ruta in ("/login", "/folios/nuevo", "/assets/index-demo.js",
                     "/assets/index-demo.css", "/manifest.webmanifest"):
            self.assertEqual(politica_csp_para_ruta(ruta, es_produccion=False), CSP_WEB)
        for ruta in ("/api/salud", "/api/auth/login", "/ws/chat", "/openapi.json"):
            self.assertEqual(politica_csp_para_ruta(ruta, es_produccion=False), CSP_API)
            self.assertIn("default-src 'none'", CSP_API)
        self.assertEqual(politica_csp_para_ruta("/docs", es_produccion=False), CSP_DOCS)
        self.assertEqual(politica_csp_para_ruta("/docs", es_produccion=True), CSP_WEB)

    def test_schema_original_sigue_en_public(self):
        self.assertEqual(opciones_conexion('public'), {})

    def test_supabase_usa_acma_sin_fallback_public(self):
        opciones = opciones_conexion('acma')
        self.assertEqual(opciones['connect_args']['server_settings']['search_path'], 'acma,extensions')

    def test_no_se_admiten_esquemas_arbitrarios(self):
        with self.assertRaises(ValueError):
            opciones_conexion('public; DROP SCHEMA acma')

    def test_frontend_rutas_y_api(self):
        with tempfile.TemporaryDirectory() as tmp:
            carpeta = Path(tmp)
            (carpeta / "index.html").write_text("<main>ACMA</main>", encoding="utf-8")
            (carpeta / "folios.html").write_text("<main>Folios</main>", encoding="utf-8")
            (carpeta / "folios").mkdir()
            (carpeta / "folios" / "nuevo.html").write_text("<main>Nuevo</main>", encoding="utf-8")
            (carpeta / "assets").mkdir()
            (carpeta / "assets" / "app.js").write_text("console.log('acma')", encoding="utf-8")
            app = FastAPI()

            @app.get("/api/salud")
            def salud():
                return {"estado": "ok"}

            self.assertTrue(instalar_frontend(app, carpeta))
            cliente = TestClient(app)
            self.assertEqual(cliente.get("/").status_code, 200)
            self.assertEqual(cliente.get("/folios?estado=asignado").text, "<main>Folios</main>")
            self.assertEqual(cliente.head("/folios").status_code, 200)
            self.assertEqual(cliente.get("/folios/nuevo").text, "<main>Nuevo</main>")
            self.assertEqual(cliente.get("/folios/123").text, "<main>ACMA</main>")
            self.assertEqual(cliente.get("/ws/no-existe").status_code, 404)
            self.assertEqual(cliente.post("/folios").status_code, 405)
            self.assertEqual(cliente.get("/api/salud").json(), {"estado": "ok"})
            self.assertEqual(cliente.get("/api/no-existe").status_code, 404)
            self.assertEqual(cliente.get("/assets/no-existe.js").status_code, 404)
            self.assertEqual(cliente.get("/assets/app.js").status_code, 200)

    def test_header_storage_secret_no_es_jwt(self):
        cliente = AlmacenamientoSupabase(
            url="https://supabase-prueba.example.com",
            key="sb_secret_clave_inventada_para_test",
            bucket="acma",
        )
        self.assertEqual(cliente._headers["apikey"], "sb_secret_clave_inventada_para_test")
        self.assertNotIn("Authorization", cliente._headers)

    def test_storage_rechaza_bucket_publico(self):
        def responder(_peticion):
            return httpx.Response(200, json={"id": "acma", "public": True})

        storage = AlmacenamientoSupabase(
            url="https://supabase-prueba.example.com",
            key="secret_test_servidor", bucket="acma",
            transport=httpx.MockTransport(responder),
        )
        with self.assertRaises(RuntimeError):
            storage.comprobar()

    def test_supabase_privado_lectura_escritura_y_bucket(self):
        solicitudes = []

        def responder(peticion):
            solicitudes.append(peticion)
            if peticion.method == "POST":
                return httpx.Response(200, json={"Key": "pruebas/folio.jpg"})
            if peticion.url.path.startswith("/storage/v1/bucket/"):
                return httpx.Response(200, json={"id": "acma", "name": "acma", "public": False})
            return httpx.Response(200, content=b"contenido_cifrado")

        storage = AlmacenamientoSupabase(
            url="https://supabase-prueba.example.com",
            key="secret_test_servidor",
            bucket="acma",
            transport=httpx.MockTransport(responder),
        )
        storage.guardar("pruebas/folio.jpg", b"contenido_cifrado", "image/jpeg")
        self.assertEqual(storage.leer("pruebas/folio.jpg"), b"contenido_cifrado")
        storage.comprobar()
        self.assertEqual(len(solicitudes), 3)
        self.assertEqual(solicitudes[0].headers["x-upsert"], "true")
        self.assertTrue(all("secret_test_servidor" not in str(p.url) for p in solicitudes))
        with self.assertRaises(ValueError):
            storage.leer("../fuera")


if __name__ == "__main__":
    unittest.main(verbosity=2)
