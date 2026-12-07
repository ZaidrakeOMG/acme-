from tests.test_formularios import crear_formulario, publicar, TEC, SA, AP, OTRO_AP
from services.formularios.bitacoras import html_reporte, secciones_de

def test_reporte_conserva_etiquetas_y_escapa_html():
    secciones = secciones_de({"secciones": [{"titulo": "Cierre", "campos": [{"clave": "a", "etiqueta": "Actividad"}]}]},
                            {"a": "<script>alert(1)</script>", "otra": False}, {})
    d = {"id":"id","formulario":"Bitácora","tecnico":"Técnico","unidad":"UN","codigo_unidad":"123",
         "folio":"F1","version":1,"enviado_at":"2026-11-25T12:00:00+00:00","secciones":secciones}
    html = html_reporte(d)
    assert "Actividad" in html and "Información adicional" in html and ">No<" in html
    assert "&lt;script&gt;" in html and "<script>" not in html

async def test_bitacoras_enviadas_y_permisos(cliente, auth, datos):
    f = await crear_formulario(cliente, auth, SA, prestador_id=str(datos["prestador"]))
    await publicar(cliente, auth, f["id"], SA)
    h = await auth(TEC)
    ids = []
    for _ in range(2):
        r = await cliente.post(f"/api/formularios/{f['id']}/respuestas", headers=h,
                                json={"respuestas":{"comentario":"Servicio revisado","ok":True}})
        assert r.status_code == 201, r.text
        ids.append(r.json()["id"])
    rid, borrador = ids
    r = await cliente.post(f"/api/formularios/respuestas/{rid}/enviar", headers=h)
    assert r.status_code == 200, r.text
    url = "/api/formularios/bitacoras"
    assert (await cliente.get(url, headers=h)).status_code == 403
    for rol in (SA, AP):
        admin = await auth(rol)
        r = await cliente.get(url, headers=admin, params={"buscar": f["nombre"]})
        assert r.status_code == 200, r.text
        assert rid in [x["id"] for x in r.json()["filas"]]
        assert borrador not in [x["id"] for x in r.json()["filas"]]
        r = await cliente.get(f"{url}/{rid}", headers=admin)
        assert r.status_code == 200 and "Servicio revisado" in r.text
        assert (await cliente.get(f"{url}/{borrador}", headers=admin)).status_code == 404
    assert (await cliente.get(f"{url}/{rid}", headers=await auth(OTRO_AP))).status_code == 404
    assert (await cliente.get(f"{url}/{rid}/pdf", headers=h)).status_code == 403
    r = await cliente.get(f"{url}/{rid}/pdf", headers=await auth(SA))
    assert r.status_code == 200 and r.content.startswith(b"%PDF-"), r.text[:300]


def test_pdf_con_fotografia_incrustada():
    import base64
    import io
    from PIL import Image
    from services.formularios.bitacoras import pdf_reporte
    archivo = io.BytesIO()
    Image.new("RGB", (100, 80), "red").save(archivo, format="JPEG")
    imagen = "data:image/jpeg;base64," + base64.b64encode(archivo.getvalue()).decode("ascii")
    d = {"id":"foto","formulario":"Bitácora","tecnico":"Técnico","unidad":"UN","codigo_unidad":"123",
         "folio":"F1","version":1,"enviado_at":"2026-11-25T12:00:00+00:00",
         "secciones":[{"titulo":"Evidencia","campos":[{"etiqueta":"Fotografía","valor":"Adjunta","evidencias":[
             {"nombre":"foto.jpg","tipo":"foto","etiqueta":"","imagen":imagen,"nota":""}]}]}]}
    pdf = pdf_reporte(d)
    assert pdf.startswith(b"%PDF-") and b"/Subtype /Image" in pdf


def test_pdf_diseno_corporativo_logo_y_configuracion():
    from services.formularios.bitacoras import html_reporte, pdf_reporte, LOGO_ACMA
    d = {"id":"ref-demo","formulario":"Cierre correctivo","tecnico":"Técnico","unidad":"UN","codigo_unidad":"123",
         "folio":"F-123","version":1,"enviado_at":"2026-12-07T21:58:00+00:00",
         "diseno":{"titulo":"Reporte personalizado","nombre":"V1","color":"#315577","portada":False},
         "secciones":[{"titulo":"Diagnóstico","campos":[{"etiqueta":"Nivel","valor":0,"evidencias":[]},
             {"etiqueta":"Comentario","valor":"<script>alert(1)</script>","evidencias":[]}]}]}
    html = html_reporte(d)
    assert LOGO_ACMA in html and 'class="resumen"' in html and 'class="portada"' not in html
    assert "F-123" in html and "Reporte personalizado" in html and "#315577" in html
    assert ">0<" in html and "&lt;script&gt;" in html and "<script>" not in html
    assert pdf_reporte(d).startswith(b"%PDF-")
    d["diseno"]["portada"] = True
    html = html_reporte(d)
    assert 'class="portada"' in html and html.count(LOGO_ACMA) == 2


def test_gps_no_sale_en_bitacoras_ni_plantillas_publicables():
    from services.formularios import bitacoras, reportes
    esquema={"secciones":[{"titulo":"Servicio","campos":[
        {"clave":"llegada","tipo":"geolocalizacion","etiqueta":"Ubicación de llegada"},
        {"clave":"actividad","tipo":"texto","etiqueta":"Actividad"},
        {"clave":"gps_salida","tipo":"texto","etiqueta":"GPS de salida"}]}]}
    respuestas={"llegada":{"lat":25.123456,"lng":-103.123456},"actividad":"Revisión",
                "gps_salida":"25.654321,-103.654321","ubicacion_anterior":{"lat":25.5,"lng":-103.5}}
    privadas=bitacoras.claves_gps(esquema,respuestas)
    assert privadas=={"llegada","gps_salida","ubicacion_anterior"}
    secciones=bitacoras.secciones_de(esquema,respuestas,{},True)
    assert [c["clave"] for s in secciones for c in s["campos"]]==["actividad"]
    p=reportes.normalizar({"campos":["llegada","actividad","gps_salida"]},privadas)
    assert p["campos"]==["actividad"]
    assert respuestas["llegada"]["lat"]==25.123456


def test_respuestas_de_reporte_sin_json_crudo():
    from services.formularios.bitacoras import texto
    assert texto({"fusible":2,"contactor":1})=="Fusible: 2\nContactor: 1"
    assert texto(["ruido","calor"])=="ruido, calor"
    campo={"tipo":"seleccion_multiple","fuente_opciones":{"opciones":[{"valor":"f","etiqueta":"Fusible"}]}}
    assert texto([{"valor":"f","cantidad":2}],campo)=="Fusible: 2"
    assert texto({"minutos":45,"unidad":"compuesto","texto":"45 min"})=="45 min"
    assert texto({"evidencias":2},{"tipo":"fotografia"})=="2 evidencia(s) adjunta(s)"
    assert texto("2026-12-07T21:58:19.280184+00:00")=="07/12/2026 15:58"
    assert texto(0)=="0" and texto(False)=="No"
    assert texto([])=="Sin respuesta" and texto({})=="Sin respuesta"
    assert "25.123" not in texto({"dato":{"lat":25.123,"lng":-103.456},"resultado":"Resuelto"})
