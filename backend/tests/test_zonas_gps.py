"""Zonas GPS: precisión y permisos de cada organización."""
from tests.folios_utiles import AP, SA, TEC, OTRO_AP
from services.zonas_gps_service import clasificar

def test_clasificacion_con_precision():
    z = {"nombre": "Sucursal", "lat": 25.54, "lng": -103.42, "radio_m": 100, "activa": True}
    assert clasificar(25.54, -103.42, 10, [z]) == ("Sucursal", "dentro")
    assert clasificar(25.54, -103.42, 150, [z]) == ("Sucursal", "posible")
    assert clasificar(26.54, -103.42, 10, [z]) == (None, "fuera")
    assert clasificar(None, None, None, [z]) == (None, None)
    assert clasificar(25.54, -103.42, 10, []) == (None, "sin_zonas")

async def test_zonas_gps_por_organizacion(cliente, auth, datos):
    ruta = "/api/operacion/zonas-gps"
    h = await auth(AP)
    otro = await auth(OTRO_AP)
    cuerpo = {"nombre": "Sucursal prueba GPS", "lat": 25.54, "lng": -103.42, "radio_m": 100}
    r = await cliente.post(ruta, headers=h, json=cuerpo)
    assert r.status_code == 201, r.text
    z = r.json()
    assert z["prestador_id"] == str(datos["prestador"])
    assert not any(x["id"] == z["id"] for x in (await cliente.get(ruta, headers=otro)).json())
    assert (await cliente.put(ruta + "/" + z["id"], headers=otro, json=cuerpo)).status_code == 404
    assert (await cliente.post(ruta, headers=await auth(TEC), json=cuerpo)).status_code == 403
    assert any(x["id"] == z["id"] for x in (await cliente.get(ruta, headers=await auth(SA))).json())
    assert (await cliente.put(ruta + "/" + z["id"], headers=h, json={**cuerpo, "activa": False})).status_code == 200


async def test_direccion_consulta_y_solo_admin_elimina(cliente, auth, datos):
    ruta = "/api/operacion/zonas-gps"
    admin = await auth(AP)
    direccion = await auth("direccion@acma.dev")
    otro = await auth(OTRO_AP)
    cuerpo = {"nombre":"Zona permisos GPS","lat":25.54,"lng":-103.42,"radio_m":120}
    alta = await cliente.post(ruta, headers=admin, json=cuerpo)
    assert alta.status_code == 201, alta.text
    z = alta.json()
    url = ruta + "/" + z["id"]
    ver = await cliente.get(ruta, headers=direccion)
    assert ver.status_code == 200, ver.text
    assert any(x["id"] == z["id"] for x in ver.json())
    assert (await cliente.post(ruta, headers=direccion, json=cuerpo)).status_code == 403
    assert (await cliente.put(url, headers=direccion, json=cuerpo)).status_code == 403
    assert (await cliente.delete(url, headers=direccion)).status_code == 403
    assert (await cliente.delete(url, headers=otro)).status_code == 404
    assert (await cliente.get(ruta, headers=await auth(TEC))).status_code == 403
    assert (await cliente.delete(url, headers=admin)).status_code == 200
    assert not any(x["id"] == z["id"] for x in (await cliente.get(ruta,headers=direccion)).json())
    assert (await cliente.delete(url,headers=admin)).status_code == 404


async def test_gps_de_tecnico_se_clasifica_para_direccion(cliente, auth, datos):
    h = await auth(AP)
    tec = await auth(TEC)
    d = await auth("direccion@acma.dev")
    ruta = "/api/operacion/zonas-gps"
    cuerpo = {"nombre":"Zona de clasificación GPS","lat":25.55,"lng":-103.43,"radio_m":80}
    r = await cliente.post(ruta, headers=h, json=cuerpo)
    assert r.status_code == 201, r.text
    zid = r.json()["id"]
    try:
        assert (await cliente.post("/api/mi-ubicacion/iniciar",headers=tec,json={"acepto":True,"dispositivo":"android"})).status_code == 200
        assert (await cliente.put("/api/mi-ubicacion",headers=tec,json={"lat":25.55,"lng":-103.43,"precision_m":5})).status_code == 200
        r = await cliente.get("/api/operacion/usuarios-rastreo",headers=d)
        assert r.status_code == 200, r.text
        uid = (await cliente.get("/api/auth/yo",headers=tec)).json()["id"]
        persona = next(u for u in r.json() if u["usuario_id"] == uid)
        assert persona["gps_activo"] and persona["zona_estado"] == "dentro"
        assert persona["zona_nombre"] == cuerpo["nombre"]
        otro = await cliente.get("/api/operacion/usuarios-rastreo",headers=await auth(OTRO_AP))
        assert all(u["usuario_id"] != uid for u in otro.json())
    finally:
        await cliente.post("/api/mi-ubicacion/detener",headers=tec)
        await cliente.delete(ruta + "/" + zid,headers=h)
