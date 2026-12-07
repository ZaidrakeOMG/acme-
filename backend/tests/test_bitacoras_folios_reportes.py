"""Reportes de folios: permisos, compatibilidad de diseños y formatos reales."""
import io
import base64
from services.formularios import formatos_reporte, reportes
from tests.test_formularios import SA, AP, MC, TEC, crear_formulario, publicar

def test_formatos_reales_con_evidencia_y_texto_literal():
    from PIL import Image
    from openpyxl import load_workbook
    from docx import Document
    imagen=io.BytesIO()
    Image.new("RGB",(80,60),"red").save(imagen,format="JPEG")
    data="data:image/jpeg;base64,"+base64.b64encode(imagen.getvalue()).decode()
    d={"id":"ref","folio":"F1","formulario":"Servicio","tecnico":"Técnico","unidad":"UN","codigo_unidad":"123","version":1,
       "enviado_at":"2026-11-25T12:00:00+00:00","diseno":{"titulo":"Reporte V1","nombre":"Cliente · V1","color":"#92203b","portada":False},
       "secciones":[{"titulo":"Datos","campos":[{"clave":"a","etiqueta":"Valor","valor":"=1+2","evidencias":[{"nombre":"foto.jpg","tipo":"foto","etiqueta":"","imagen":data,"nota":""}]}]}]}
    pdf=formatos_reporte.generar(d,"pdf")
    assert pdf.startswith(b"%PDF-") and b"/Subtype /Image" in pdf
    wb=load_workbook(io.BytesIO(formatos_reporte.generar(d,"xlsx")))
    c=next(c for row in wb.active.iter_rows() for c in row if c.value=="=1+2")
    assert c.data_type=="s" and wb.active._images
    doc=Document(io.BytesIO(formatos_reporte.generar(d,"docx")))
    assert any(p.text=="=1+2" for p in doc.paragraphs)
    assert len(doc.inline_shapes)==1

def test_compatibilidad_de_plantillas():
    p=reportes.normalizar({"id":"a","nombre":"Antes","campos":["a"]})
    assert p["version"]==1 and p["campos"]==["a"]
    p=reportes.normalizar({"id":"a","nombre":"Ahora","campos":{"campos":["b"],"version":3,"portada":False}})
    assert p["version"]==3 and not p["portada"]

async def test_bitacoras_folios_roles_y_excluye_independientes(cliente,auth,datos):
    url="/api/formularios/bitacoras-folios"
    assert (await cliente.get(url,headers=await auth(TEC))).status_code==403
    f=await crear_formulario(cliente,auth,SA,prestador_id=str(datos["prestador"]))
    await publicar(cliente,auth,f["id"],SA)
    h=await auth(TEC)
    r=await cliente.post(f"/api/formularios/{f['id']}/respuestas",headers=h,json={"respuestas":{"comentario":"Prueba independiente","ok":True}})
    assert r.status_code==201,r.text
    rid=r.json()["id"]
    r=await cliente.post(f"/api/formularios/respuestas/{rid}/enviar",headers=h)
    assert r.status_code==200,r.text
    for rol in (SA,AP,MC):
        admin=await auth(rol)
        r=await cliente.get(url,headers=admin,params={"buscar":rid})
        assert r.status_code==200,r.text
        assert r.json()["total"]==0
        assert (await cliente.get(f"{url}/{rid}",headers=admin)).status_code==404
