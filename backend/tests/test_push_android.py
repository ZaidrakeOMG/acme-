"""Registro nativo y revocación de sesión, sin enviar mensajes reales."""
import uuid
from sqlalchemy import text
from core.db import nueva_sesion
from core.rls import CONTEXTO_SISTEMA
from tests.conftest import iniciar_sesion, csrf

async def test_token_android_vinculado_a_sesion(cliente_factory, datos):
    token = "test-only-" + uuid.uuid4().hex
    async with cliente_factory() as c:
        r = await c.post("/api/push/android", json={"token": token})
        assert r.status_code == 401
        tokens = await iniciar_sesion(c, "operador@acma.dev", datos["contrasena"])
        h = {"Authorization": "Bearer " + tokens["access_token"]}
        r = await c.post("/api/push/android", headers=h, json={"token": token})
        assert r.status_code == 201, r.text
        assert (await c.post("/api/push/android", headers=h, json={"token": token})).status_code == 201
        yo = (await c.get("/api/auth/yo", headers=h)).json()
        async with nueva_sesion(CONTEXTO_SISTEMA) as db:
            fila = (await db.execute(text("SELECT usuario_id FROM push_android WHERE token=:t"), {"t":token})).scalar_one()
            assert str(fila) == yo["id"]
        r = await c.post("/api/auth/logout", headers=h | csrf(c))
        assert r.status_code == 200, r.text
        assert (await c.post("/api/push/android", headers=h, json={"token":token})).status_code == 401
        async with nueva_sesion(CONTEXTO_SISTEMA) as db:
            vigentes = (await db.execute(text("""SELECT count(*) FROM push_android p JOIN sesiones s ON s.familia_id=p.familia_id
                WHERE p.token=:t AND s.revocada_at IS NULL AND s.rotada_at IS NULL AND s.expira_at > now()"""), {"t":token})).scalar_one()
            assert vigentes == 0
            await db.execute(text("DELETE FROM push_android WHERE token=:t"), {"t":token})
            await db.commit()



def test_texto_push_operativo_y_privado():
    from services.push_service import vista_push
    assert vista_push("Folio asignado · ACMA-1", "Se asignó un técnico.", {"evento": "folio.asignado", "folio_id": "1"}) == ("Folio asignado · ACMA-1", "Se asignó un técnico.")
    asunto, cuerpo = vista_push("Mensaje de cliente", "Contenido privado", {"evento": "chat.mensaje"})
    assert "privado" not in cuerpo
    assert "cliente" not in asunto.lower()


def test_endpoint_push_solo_proveedores_conocidos():
    from services.push_service import endpoint_permitido
    assert endpoint_permitido("https://fcm.googleapis.com/fcm/send/demo")
    assert endpoint_permitido("https://updates.push.services.mozilla.com/wpush/v2/demo")
    assert not endpoint_permitido("http://fcm.googleapis.com/demo")
    assert not endpoint_permitido("https://fcm.googleapis.com.evil.example/demo")
    assert not endpoint_permitido("https://127.0.0.1/demo")



def test_recordatorios_ventana_laboral_y_texto():
    from datetime import datetime, UTC
    from services.recordatorios_push import ventana_recordatorio
    from services.push_service import vista_push
    assert ventana_recordatorio(datetime(2026, 12, 8, 14, 30, tzinfo=UTC)) is not None
    assert ventana_recordatorio(datetime(2026, 12, 8, 22, 10, tzinfo=UTC)) is not None
    assert ventana_recordatorio(datetime(2026, 12, 8, 18, 0, tzinfo=UTC)) is None
    assert ventana_recordatorio(datetime(2026, 12, 12, 14, 30, tzinfo=UTC)) is None
    assert vista_push("privado", "privado", {"evento": "acma.recordatorio"})[0] == "Revisa tus pendientes ACMA"
    assert "trabajos asignados" in vista_push("privado", "privado", {"evento": "acma.recordatorio"})[1]
    assert "prueba" in vista_push("privado", "privado", {"evento": "acma.prueba"})[0].lower()


async def test_aviso_manual_rol_alcance_y_bandeja(cliente, auth, datos, monkeypatch):
    from services import notificaciones_service
    from tests.folios_utiles import SA, AP, TEC, OTRO_AP
    monkeypatch.setattr(notificaciones_service, "_encolar_celery", lambda ids: None)
    ruta = "/api/notificaciones/manual"
    h = await auth(SA)
    htec = await auth(TEC)
    assert (await cliente.get(ruta + "/destinatarios", headers=htec)).status_code == 403
    usuarios = (await cliente.get(ruta + "/destinatarios", headers=h)).json()
    tec = (await cliente.get("/api/auth/yo", headers=htec)).json()["id"]
    assert tec in {u["id"] for u in usuarios}
    payload = {"destinatario_id": tec, "asunto": "Aviso operativo", "cuerpo": "Consulta tu jornada."}
    assert (await cliente.post(ruta, headers=htec, json=payload)).status_code == 403
    assert (await cliente.post(ruta, headers=await auth(OTRO_AP), json=payload)).status_code == 404
    r = await cliente.post(ruta, headers=await auth(AP), json=payload)
    assert r.status_code == 201, r.text
    id_aviso = r.json()["id"]
    assert (await cliente.get(ruta + "/" + id_aviso, headers=h)).status_code == 404
    assert (await cliente.get(ruta + "/" + id_aviso, headers=await auth(AP))).json()["estado"] == "pendiente"
    bandeja = (await cliente.get("/api/notificaciones", headers=htec)).json()
    assert any(n["asunto"] == "Aviso operativo" and n["evento"] == "acma.manual" for n in bandeja)


def test_encolar_push_solo_despues_de_commit(monkeypatch):
    from core.rls import SesionRLS
    from services import notificaciones_service as svc
    enviados = []
    monkeypatch.setattr(svc, "_encolar_celery", lambda ids: enviados.append(ids))
    with SesionRLS() as sesion:
        sesion.begin()
        svc._programar_despues_commit(sesion, ["a", "a"])
        with sesion.begin_nested():
            svc._programar_despues_commit(sesion, ["b"])
        assert enviados == []
        sesion.commit()
        assert enviados == [["a", "b"]]
        sesion.begin()
        svc._programar_despues_commit(sesion, ["c"])
        sesion.rollback()
        sesion.begin()
        sesion.commit()
        assert enviados == [["a", "b"]]


def test_barrido_push_rapido_y_sin_acumulacion():
    from workers.celery_app import celery_app
    tarea = celery_app.conf.beat_schedule["enviar-notificaciones-pendientes"]
    assert tarea["schedule"] == 5.0
    assert tarea["options"]["expires"] == 5
    assert tarea["options"]["ignore_result"] is True
