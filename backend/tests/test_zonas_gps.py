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
