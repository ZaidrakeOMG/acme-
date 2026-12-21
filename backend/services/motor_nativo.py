"""Adaptador del motor opcional. Solo las cantidades exactas y válidas pasan a Rust."""
import logging
from decimal import Decimal
from functools import lru_cache

from core.config import config

log = logging.getLogger("acma.criticidad")


@lru_cache(maxsize=1)
def _extension():
    try:
        import acma_motor
        return acma_motor
    except (ImportError, OSError):
        log.warning("Extensión acma_motor no disponible. Se conserva el cálculo Python.")
        return None


def _centesimas(valor: Decimal) -> int | None:
    if not valor.is_finite() or not 1 <= valor <= 5:
        return None
    entero = int(valor * 100)
    return entero if Decimal(entero).scaleb(-2) == valor else None


def calcular(operacion: str, valores: list[Decimal], pesos: list[Decimal] | None = None) -> Decimal | None:
    if config.acma_calculos not in ("comparar", "rust"):
        return None
    motor = _extension()
    if motor is None:
        return None
    numeros = [_centesimas(v) for v in valores]
    if None in numeros:
        return None
    try:
        if operacion == "impacto" and pesos is not None:
            if any(not p.is_finite() or not 0 <= p <= 100 or int(p) != p for p in pesos):
                return None
            resultado = motor.impacto(numeros, [int(p) for p in pesos])
        elif operacion == "indice":
            resultado = motor.indice(*numeros)
        else:
            return None
        return None if resultado is None else Decimal(resultado).scaleb(-2)
    except (AttributeError, ValueError, TypeError, OverflowError, RuntimeError):
        log.exception("Fallo del motor Rust en %s. Se conserva Python.", operacion)
        return None


def seleccionar(operacion: str, nativo: Decimal | None, original: Decimal) -> Decimal:
    if nativo is not None and nativo != original:
        log.warning("Discrepancia de criticidad en %s. Se conserva Python.", operacion)
    return original


def ejecutar(operacion, argumentos, referencia, *, tolerancia=0):
    """Evaluación diferida para no duplicar el trabajo en modo Rust o Python."""
    if config.acma_calculos not in ("comparar", "rust"):
        return referencia()
    motor = _extension()
    if motor is None:
        return referencia()
    try:
        resultado = getattr(motor, operacion)(*argumentos())
    except (AttributeError, ValueError, TypeError, OverflowError, RuntimeError):
        log.warning("No se pudo calcular %s en Rust. Se conserva Python.", operacion)
        return referencia()
    if resultado is None:
        return referencia()
    if config.acma_calculos == "rust":
        return resultado
    original = referencia()
    if resultado != original and not (tolerancia and abs(resultado - original) <= tolerancia):
        log.warning("Discrepancia en %s. Se conserva Python.", operacion)
    return original
