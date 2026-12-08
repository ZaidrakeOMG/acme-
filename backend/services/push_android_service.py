"""FCM para APK Android. Tokens vinculados a familia de sesión, no a temas públicos."""
import asyncio
import json
import logging
from threading import Lock
from datetime import timedelta
from sqlalchemy import text
from core.config import config
from core.db import nueva_sesion
from core.rls import CONTEXTO_SISTEMA
from core.errors import prohibido

log = logging.getLogger(__name__)
_lock = Lock()

async def registrar(actor, token):
    async with nueva_sesion(CONTEXTO_SISTEMA) as db:
        familia = (await db.execute(text("""SELECT familia_id FROM sesiones WHERE id=:sid AND usuario_id=:uid
             AND revocada_at IS NULL AND expira_at > now()"""), {"sid": actor.sesion_id, "uid": actor.id})).scalar_one_or_none()
        if familia is None:
            raise prohibido("Sesión no vigente")
        await db.execute(text("""INSERT INTO push_android(token,usuario_id,familia_id)
            VALUES (:token,:uid,:familia) ON CONFLICT(token) DO UPDATE SET
            usuario_id=EXCLUDED.usuario_id,familia_id=EXCLUDED.familia_id,actualizado_at=now()"""),
            {"token":token,"uid":actor.id,"familia":familia})
        await db.commit()

def _enviar(token, titulo, cuerpo, datos):
    import firebase_admin
    from firebase_admin import credentials, messaging
    with _lock:
        try:
            app = firebase_admin.get_app("acma-android")
        except ValueError:
            app = firebase_admin.initialize_app(credentials.Certificate(json.loads(config.firebase_service_account_json)), name="acma-android")
    # Mismo resumen operativo que web; los detalles privados requieren sesión.
    from services.push_service import vista_push
    asunto, mensaje = vista_push(titulo, cuerpo, datos)
    try:
        identificador = messaging.send(messaging.Message(token=token,
            notification=messaging.Notification(title=asunto, body=mensaje),
            data={k:str(datos[k]) for k in ("folio_id", "evento") if datos.get(k) is not None},
            android=messaging.AndroidConfig(priority="high", ttl=timedelta(hours=6),
                notification=messaging.AndroidNotification(channel_id="acma_avisos", sound="default", priority="high", visibility="private"))), app=app)
        log.info("FCM aceptó mensaje %s para evento %s", identificador, datos.get("evento", ""))
        return "ok"
    except messaging.UnregisteredError:
        return "invalido"

async def enviar(usuarios, titulo, cuerpo, datos):
    if not usuarios:
        return 0
    if not config.firebase_service_account_json:
        log.warning("FCM no configurado")
        return 0
    enviados = 0
    fallos = []
    async with nueva_sesion(CONTEXTO_SISTEMA) as db:
        tokens=(await db.execute(text("""SELECT p.token FROM push_android p JOIN usuarios u ON u.id=p.usuario_id
          WHERE p.usuario_id = ANY(CAST(:ids AS uuid[])) AND u.estado='activo'
          AND EXISTS (SELECT 1 FROM sesiones s WHERE s.familia_id=p.familia_id AND s.usuario_id=p.usuario_id
          AND s.revocada_at IS NULL AND s.rotada_at IS NULL AND s.expira_at > now())"""), {"ids": list(usuarios)})).scalars().all()
        for token in tokens:
            try:
                r=await asyncio.to_thread(_enviar, token, titulo, cuerpo, datos)
                if r=="ok": enviados+=1
                elif r=="invalido":
                    await db.execute(text("DELETE FROM push_android WHERE token=:token"), {"token":token})
            except Exception as e:
                fallos.append(type(e).__name__)
                log.warning("FCM no entregado: %s", type(e).__name__)
        await db.commit()
    log.info("FCM: evento=%s dispositivos=%d aceptados=%d errores=%d", datos.get("evento", ""), len(tokens), enviados, len(fallos))
    if fallos and not enviados:
        raise RuntimeError("FCM rechazó el envío: " + ", ".join(sorted(set(fallos))))
    return enviados
