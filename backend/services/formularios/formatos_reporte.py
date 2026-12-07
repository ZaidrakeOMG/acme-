"""Renderizadores de entregables; nunca modifican el formulario original."""
from io import BytesIO
from base64 import b64decode
from datetime import datetime
from services.formularios import bitacoras

MIMES = {
    "pdf": "application/pdf",
    "xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
}

def meta(d):
    return [("Referencia", d["id"]), ("Folio", d.get("folio") or "—"),
            ("Formulario", d["formulario"]), ("Versión del formulario", d["version"]),
            ("Técnico", d["tecnico"]), ("Unidad", d["unidad"]), ("Código", d["codigo_unidad"]),
            ("Enviado", datetime.fromisoformat(d["enviado_at"]).astimezone(bitacoras.ZONA).strftime("%d/%m/%Y %H:%M")),
            ("Diseño", d.get("diseno", {}).get("nombre", "")),
            ("Cancelación", d.get("estado_cancelacion") or "—"), ("Corrige", d.get("corrige") or "—")]

def imagen(a):
    v = a.get("imagen") or ""
    if v.startswith("data:image/jpeg;base64,"):
        return BytesIO(b64decode(v.split(",", 1)[1]))
    return None

def excel(d):
    from openpyxl import Workbook
    from openpyxl.styles import Font, PatternFill, Alignment
    from openpyxl.drawing.image import Image
    wb=Workbook()
    ws=wb.active; ws.title="Reporte"
    ws.sheet_view.showGridLines=False
    ws.column_dimensions["A"].width=36
    ws.column_dimensions["B"].width=80
    ws.column_dimensions["C"].width=24
    config=d.get("diseno", {})
    color=config.get("color","#92203b").lstrip("#")
    def fila(valores, cabecera=False):
        ws.append([str(v if v is not None else "")[:32767] for v in valores])
        for c in ws[ws.max_row]:
            c.data_type="s"  # valores del usuario: nunca fórmulas Excel
            c.alignment=Alignment(wrap_text=True,vertical="top")
            if cabecera:
                c.fill=PatternFill("solid",fgColor=color)
                c.font=Font(color="FFFFFF",bold=True)
        ws.row_dimensions[ws.max_row].height=24 if cabecera else 38
    fila([config.get("titulo","Reporte de servicio ACMA"),""],True)
    for k,v in meta(d): fila([k,v])
    for s in d["secciones"]:
        fila([s["titulo"],"Respuesta"],True)
        for c in s["campos"]:
            fila([c["etiqueta"],c["valor"]])
            for a in c["evidencias"]:
                fila(["Evidencia",a["etiqueta"] or a["nombre"],a.get("nota","")])
                raw=imagen(a)
                if raw:
                    im=Image(raw)
                    escala=min(1,450/im.width,220/im.height)
                    im.width*=escala; im.height*=escala
                    fila(["Vista de evidencia",""])
                    ws.add_image(im,f"B{ws.max_row}")
                    ws.row_dimensions[ws.max_row].height=max(36,im.height*.75+8)
    ws.freeze_panes="B2"
    ws.print_options.horizontalCentered=True
    ws.sheet_properties.pageSetUpPr.fitToPage=True
    ws.page_setup.fitToWidth=1; ws.page_setup.fitToHeight=0
    buf=BytesIO(); wb.save(buf); return buf.getvalue()

def word(d):
    from docx import Document
    from docx.shared import Inches, RGBColor, Pt
    doc=Document()
    cfg=d.get("diseno",{})
    normal=doc.styles["Normal"]; normal.font.name="Calibri"; normal.font.size=Pt(11)
    color=RGBColor.from_string(cfg.get("color","#92203b").lstrip("#").upper())
    def titulo(v,n):
        p=doc.add_heading(str(v),n)
        for run in p.runs: run.font.color.rgb=color
    titulo(cfg.get("titulo","Reporte de servicio ACMA"),0)
    doc.add_paragraph("ACMA · Mantenimiento")
    t=doc.add_table(rows=0,cols=2); t.style="Light Shading Accent 1"
    for k,v in meta(d):
        a,b=t.add_row().cells
        a.text=str(k); b.text=str(v or "—")
    for s in d["secciones"]:
        titulo(s["titulo"],1)
        for c in s["campos"]:
            p=doc.add_paragraph(); p.add_run(c["etiqueta"]).bold=True
            doc.add_paragraph(c["valor"])
            for a in c["evidencias"]:
                doc.add_paragraph("Evidencia: "+(a["etiqueta"] or a["nombre"]))
                raw=imagen(a)
                if raw:
                    from PIL import Image
                    with Image.open(raw) as im:
                        w,h=im.size
                    raw.seek(0)
                    ancho=min(5.8,3.9*w/max(h,1))
                    doc.add_picture(raw,width=Inches(ancho))
                if a.get("nota"): doc.add_paragraph(a["nota"])
    doc.sections[0].footer.paragraphs[0].text="ACMA · Reporte de servicio"
    buf=BytesIO(); doc.save(buf); return buf.getvalue()

def generar(d, formato):
    return {"pdf":bitacoras.pdf_reporte,"xlsx":excel,"docx":word}[formato](d)
