"""Entrada ASGI para Granian. Conserva el tratamiento del proxy del lanzador anterior."""
import os

from uvicorn.middleware.proxy_headers import ProxyHeadersMiddleware

from main import app as aplicacion

app = ProxyHeadersMiddleware(aplicacion, trusted_hosts=os.getenv("FORWARDED_ALLOW_IPS", "127.0.0.1"))
