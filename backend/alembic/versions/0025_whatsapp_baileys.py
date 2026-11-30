"""Proveedor experimental WhatsApp. Añade un valor, sin modificar datos existentes."""
from core.sql_migracion import ex
revision = "0025"
down_revision = "0024"
branch_labels = None
depends_on = None

def upgrade():
    ex("ALTER TYPE proveedor_mensajeria ADD VALUE IF NOT EXISTS 'baileys'")

def downgrade():
    # PostgreSQL no permite quitar un valor de ENUM sin recrear el tipo.
    # Se conserva el valor para preservar las bitácoras históricas.
    pass
