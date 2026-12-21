# ACMA: despliegue unificado Astro + React + FastAPI con motor de cálculo Rust para IONOS VPS / otras plataformas Docker.
# Contexto de compilacion: RAIZ del repositorio (no backend/).
# No contiene secretos, ni crea bases de datos, ni ejecuta migraciones.
#
# La SPA compilada se sirve desde FastAPI (core.frontend_integrado).
# El APK Flutter de produccion usa la misma URL HTTPS.

FROM node:24.24.0-alpine AS web
ENV ASTRO_TELEMETRY_DISABLED=1
WORKDIR /build/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

# La extensión usa la ABI estable de CPython 3.12. Solo se empaqueta la biblioteca.
FROM rust:1.100.1-slim-bookworm AS motor
WORKDIR /build/motor
COPY rust/motor/Cargo.toml rust/motor/Cargo.lock ./
COPY rust/motor/src/ ./src/
RUN cargo test --locked && PYO3_NO_PYTHON=1 PYO3_BUILD_EXTENSION_MODULE=1 cargo build --release --locked --features python

FROM python:3.12-slim-bookworm AS python-deps
ENV PIP_NO_CACHE_DIR=1 PIP_DISABLE_PIP_VERSION_CHECK=1
RUN apt-get update && apt-get install -y --no-install-recommends \
        build-essential libffi-dev \
    && rm -rf /var/lib/apt/lists/*
RUN python -m venv /opt/venv
ENV PATH="/opt/venv/bin:$PATH"
COPY backend/requirements.txt /tmp/requirements.txt
# No incluir pruebas de carga ni herramientas de desarrollo en produccion.
RUN grep -viE '^(pip-audit|locust|pytest|pytest-asyncio|aiosmtpd)' \
        /tmp/requirements.txt > /tmp/requirements.prod.txt \
    && pip install -r /tmp/requirements.prod.txt granian==2.8.10

FROM python:3.12-slim-bookworm
RUN apt-get update && apt-get install -y --no-install-recommends \
        libpango-1.0-0 libpangoft2-1.0-0 libcairo2 \
        libgdk-pixbuf-2.0-0 libharfbuzz0b libfribidi0 \
        shared-mime-info fonts-dejavu-core tzdata \
    && rm -rf /var/lib/apt/lists/*
RUN useradd --create-home --uid 10001 acma \
    && mkdir -p /app/backend /app/frontend/dist /var/lib/acma \
    && chown -R acma:acma /app /var/lib/acma
COPY --from=python-deps /opt/venv /opt/venv
COPY --chown=acma:acma backend/ /app/backend/
COPY --from=motor --chown=acma:acma /build/motor/target/release/libacma_motor.so /app/backend/acma_motor.abi3.so
COPY --from=web --chown=acma:acma /build/frontend/dist/ /app/frontend/dist/
WORKDIR /app/backend
USER acma
ENV PATH="/opt/venv/bin:$PATH" \
    PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    ACMA_SERVIDOR=granian \
    ACMA_CALCULOS=comparar \
    TZ=America/Mexico_City
RUN granian --version && python -c "import acma_motor as motor; assert motor.indice(400, 430) == 6880 and motor.impacto([100]*4, [25]*4) == 100 and motor.riesgo(4, 4, 5)[0] == 80 and motor.metros_al_trazo((0,0), [(0,-1), (0,1)]) == 0"
EXPOSE 8000
# Railway entrega PORT y RAILWAY_PUBLIC_DOMAIN; en un VPS Compose entrega PORT y el dominio HTTPS.
# El lanzador configura origen, MFA y pool antes de que FastAPI importe la configuracion.
# Nunca se incluyen JWT_SECRETO, CLAVE_CIFRADO ni SUPABASE_SECRET_KEY en la imagen.
CMD ["python", "railway_start.py"]
