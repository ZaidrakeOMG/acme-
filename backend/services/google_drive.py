"""Integración de Drive de alcance limitado; credenciales cifradas y sin acceso público."""
from __future__ import annotations

import base64
import hashlib
import json
import re
import secrets
from datetime import datetime
from urllib.parse import urlencode, urlsplit

import httpx
from fastapi.concurrency import run_in_threadpool
from core.config import config
from core.errors import ErrorAPI
from services.almacenamiento import obtener_almacenamiento

SCOPE = "https://www.googleapis.com/auth/drive.file"
TOKEN = "https://oauth2.googleapis.com/token"
DRIVE = "https://www.googleapis.com/drive/v3"
UPLOAD = "https://www.googleapis.com/upload/drive/v3"
SHEETS = "https://sheets.googleapis.com/v4/spreadsheets"
FOLDER = "application/vnd.google-apps.folder"
SHEET = "application/vnd.google-apps.spreadsheet"
XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
CREDENTIALS_KEY = "integraciones/google-drive/oauth-v1.json"
ROOT_TAG = "acma-respaldo-raiz-v1"


def configurado() -> bool:
    u = urlsplit(config.google_drive_redirect_uri)
    return bool(config.google_drive_client_id and config.google_drive_client_secret
                and config.google_drive_folder_id and config.google_drive_account_email
                and u.scheme == "https" and u.hostname
                and u.path == "/api/integraciones/google-drive/callback"
                and not u.query and not u.fragment and not u.username and not u.password
                and re.fullmatch(r"[A-Za-z0-9_-]+", config.google_drive_folder_id))


def exigir_config() -> None:
    if not configurado():
        raise ErrorAPI(503, "DRIVE_CONFIG", "Falta configurar Google Drive en el servidor.")


def origen() -> str:
    u = urlsplit(config.google_drive_redirect_uri)
    return f"{u.scheme}://{u.netloc}" if configurado() else ""


def nueva_autorizacion(state: str, verifier: str) -> str:
    exigir_config()
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip("=")
    return "https://accounts.google.com/o/oauth2/v2/auth?" + urlencode({
        "client_id": config.google_drive_client_id,
        "redirect_uri": config.google_drive_redirect_uri,
        "response_type": "code", "scope": SCOPE, "access_type": "offline",
        "prompt": "consent select_account", "login_hint": config.google_drive_account_email,
        "state": state, "code_challenge": challenge, "code_challenge_method": "S256",
    })


async def token_google(**campos) -> dict:
    exigir_config()
    try:
        async with httpx.AsyncClient(timeout=20) as c:
            r = await c.post(TOKEN, data={
                "client_id": config.google_drive_client_id,
                "client_secret": config.google_drive_client_secret, **campos,
            })
        if r.status_code == 400 and r.json().get("error") == "invalid_grant":
            raise ErrorAPI(409, "DRIVE_REAUTORIZAR", "Autoriza de nuevo la cuenta de Google.")
        r.raise_for_status()
        data = r.json()
        if not data.get("access_token"):
            raise ValueError("token ausente")
        return data
    except (httpx.HTTPError, ValueError, TypeError):
        raise ErrorAPI(502, "DRIVE_TOKEN", "Google no pudo completar la autorización.") from None


async def leer_credenciales() -> dict | None:
    try:
        raw = await run_in_threadpool(obtener_almacenamiento().leer, CREDENTIALS_KEY)
    except KeyError:
        return None
    except httpx.HTTPStatusError as e:
        if e.response.status_code == 404:
            return None
        # Supabase Storage puede responder 400 con un 404 en su JSON.
        if e.response.status_code == 400:
            try:
                if str(e.response.json().get("statusCode")) == "404":
                    return None
            except ValueError:
                pass
        raise ErrorAPI(503, "DRIVE_STORAGE", "No se pudo consultar la configuración privada.") from None
    except Exception as e:
        if getattr(e, "code", None) in ("NoSuchKey", "NoSuchObject"):
            return None
        raise ErrorAPI(503, "DRIVE_STORAGE", "No se pudo consultar la configuración privada.") from None
    try:
        data = json.loads(raw)
        if data.get("client_id") != config.google_drive_client_id or data.get("email") != config.google_drive_account_email.strip().lower():
            return None
        return data if data.get("refresh_token") else None
    except (ValueError, TypeError, AttributeError):
        raise ErrorAPI(503, "DRIVE_STORAGE", "Configuración privada inválida.") from None


async def guardar_credenciales(email: str, refresh_token: str) -> None:
    data = json.dumps({"client_id": config.google_drive_client_id, "email": email,
                       "refresh_token": refresh_token}).encode()
    try:
        # El adaptador existente cifra el objeto con AES-GCM y lo guarda en el bucket privado.
        await run_in_threadpool(obtener_almacenamiento().guardar, CREDENTIALS_KEY, data,
                                "application/octet-stream")
    except Exception:
        raise ErrorAPI(503, "DRIVE_STORAGE", "No se pudo guardar la autorización privada.") from None


class Google:
    def __init__(self, access_token: str, client: httpx.AsyncClient):
        self.client = client
        self.headers = {"Authorization": f"Bearer {access_token}"}

    async def pedir(self, metodo, url, *, tolerar_404=False, headers=None, **kwargs):
        try:
            r = await self.client.request(metodo, url, headers={**self.headers, **(headers or {})}, **kwargs)
            if tolerar_404 and r.status_code == 404:
                return None
            if r.status_code == 401:
                raise ErrorAPI(409, "DRIVE_REAUTORIZAR", "Autoriza nuevamente Google Drive.")
            if r.status_code == 403:
                raise ErrorAPI(403, "DRIVE_PERMISO", "Google rechazó el permiso de esta operación.")
            r.raise_for_status()
            return r
        except httpx.HTTPError:
            raise ErrorAPI(502, "DRIVE_API", "Google Drive no respondió correctamente.") from None

    async def cuenta(self) -> str:
        r = await self.pedir("GET", DRIVE + "/about", params={"fields": "user(emailAddress)"})
        email = str(r.json().get("user", {}).get("emailAddress", "")).strip().lower()
        if email != config.google_drive_account_email.strip().lower():
            raise ErrorAPI(403, "DRIVE_CUENTA", "Autoriza únicamente la cuenta empresarial configurada.")
        return email

    async def meta(self, file_id):
        r = await self.pedir("GET", DRIVE + "/files/" + file_id, tolerar_404=True,
                             params={"fields": "id,name,mimeType,parents,trashed,capabilities(canAddChildren),size"})
        return r.json() if r is not None else None

    async def buscar(self, tag, parent=None):
        if not re.fullmatch(r"[A-Za-z0-9_-]+", tag):
            raise ValueError("identificador inválido")
        q = "trashed = false and appProperties has { key='acmaTag' and value='" + tag + "' }"
        if parent:
            if not re.fullmatch(r"[A-Za-z0-9_-]+", parent):
                raise ValueError("carpeta inválida")
            q += " and '" + parent + "' in parents"
        page = None
        encontrados = []
        while True:
            r = await self.pedir("GET", DRIVE + "/files", params={
                "q": q, "spaces": "drive", "pageSize": 100,
                "fields": "nextPageToken,files(id,name,mimeType,parents,trashed,capabilities(canAddChildren))",
                **({"pageToken": page} if page else {}),
            })
            data = r.json()
            encontrados.extend(data.get("files", []))
            page = data.get("nextPageToken")
            if not page or len(encontrados) > 1:
                break
        if len(encontrados) > 1:
            raise ErrorAPI(409, "DRIVE_DUPLICADO", "Hay más de un objeto de respaldo con el mismo identificador.")
        return encontrados[0] if encontrados else None

    async def carpeta(self, nombre, tag, parent=None):
        existente = await self.buscar(tag, parent)
        if existente:
            if existente.get("mimeType") != FOLDER:
                raise ErrorAPI(409, "DRIVE_TIPO", "El destino no es una carpeta.")
            return existente
        meta = {"name": nombre, "mimeType": FOLDER, "appProperties": {"acmaTag": tag}}
        if parent:
            meta["parents"] = [parent]
        r = await self.pedir("POST", DRIVE + "/files",
                             params={"fields": "id,name,mimeType,parents"}, json=meta)
        return r.json()

    async def raiz(self, crear=False):
        objetivo = config.google_drive_folder_id
        directa = await self.meta(objetivo)
        if directa and not directa.get("trashed") and directa.get("mimeType") == FOLDER and directa.get("capabilities", {}).get("canAddChildren"):
            return {"lista": True, "id": objetivo, "nombre": directa["name"]}
        alternativa = await self.buscar(ROOT_TAG)
        if not alternativa and crear:
            alternativa = await self.carpeta("ACMA - Respaldo autorizado", ROOT_TAG)
        if alternativa:
            if alternativa.get("mimeType") != FOLDER:
                raise ErrorAPI(409, "DRIVE_TIPO", "El destino alternativo no es una carpeta.")
            actual = await self.meta(alternativa["id"])
            if actual and not actual.get("trashed"):
                lista = objetivo in actual.get("parents", []) and bool(actual.get("capabilities", {}).get("canAddChildren"))
                return {"lista": lista, "id": actual["id"], "nombre": actual["name"]}
        return {"lista": False, "id": None, "nombre": None}

    async def archivo(self, parent, nombre, tag, mime, contenido):
        if not contenido:
            raise ErrorAPI(500, "DRIVE_ARCHIVO", "El documento generado está vacío.")
        existente = await self.buscar(tag, parent)
        if existente:
            if existente.get("mimeType") != mime:
                raise ErrorAPI(409, "DRIVE_TIPO", "El archivo existente tiene otro formato.")
            return existente["id"]
        boundary = "acma_" + secrets.token_hex(20)
        metadata = json.dumps({"name": nombre, "parents": [parent], "mimeType": mime,
                               "appProperties": {"acmaTag": tag}}, ensure_ascii=False).encode()
        sep = ("--" + boundary).encode()
        body = (sep + b"\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n" + metadata + b"\r\n"
                + sep + b"\r\nContent-Type: " + mime.encode() + b"\r\n\r\n" + contenido + b"\r\n"
                + sep + b"--\r\n")
        r = await self.pedir("POST", UPLOAD + "/files",
                             params={"uploadType": "multipart", "fields": "id"},
                             headers={"Content-Type": "multipart/related; boundary=" + boundary},
                             content=body)
        return r.json()["id"]

    async def hoja_prueba(self, parent, pdf):
        existente = await self.buscar("acma-prueba-sheet-v1", parent)
        if existente:
            if existente.get("mimeType") != SHEET:
                raise ErrorAPI(409, "DRIVE_TIPO", "El registro de prueba no es una hoja de cálculo.")
            sid = existente["id"]
        else:
            r = await self.pedir("POST", DRIVE + "/files", params={"fields": "id"}, json={
                "name": "Registro de prueba", "mimeType": SHEET, "parents": [parent],
                "appProperties": {"acmaTag": "acma-prueba-sheet-v1"},
            })
            sid = r.json()["id"]
        # Usar el nombre de pestaña real (el idioma de Google determina su nombre inicial).
        r = await self.pedir("GET", SHEETS + "/" + sid, params={"fields": "sheets(properties(title)" + ")"})
        title = r.json()["sheets"][0]["properties"]["title"]
        from urllib.parse import quote
        rango = quote("'" + title.replace("'", "''") + "'!A1:E2", safe="")
        values = [["ID", "Técnico", "Formulario", "Estado", "PDF"],
                  ["ACMA-PRUEBA-001", "Técnico de prueba", "Inspección ficticia", "Prueba",
                   "https://drive.google.com/file/d/" + pdf + "/view"]]
        await self.pedir("PUT", SHEETS + "/" + sid + "/values/" + rango,
                         params={"valueInputOption": "RAW"}, json={"values": values})
        read = await self.pedir("GET", SHEETS + "/" + sid + "/values/" + rango)
        if read.json().get("values") != values:
            raise ErrorAPI(502, "DRIVE_VERIFICACION", "No coincidieron los datos de la hoja de prueba.")
        export = await self.pedir("GET", DRIVE + "/files/" + sid + "/export", params={"mimeType": XLSX})
        if not export.content.startswith(b"PK"):
            raise ErrorAPI(502, "DRIVE_VERIFICACION", "La exportación Excel no es válida.")
        xid = await self.archivo(parent, "Registro de prueba.xlsx", "acma-prueba-xlsx-v1", XLSX, export.content)
        return sid, xid

    async def pdf_bytes(self, fid):
        meta = await self.meta(fid)
        if (not meta or meta.get("trashed") or meta.get("mimeType") != "application/pdf"
                or not 0 < int(meta.get("size", "0")) <= 40 * 1024 * 1024):
            raise ErrorAPI(409, "DRIVE_ARCHIVO", "El PDF no está disponible o supera el tamaño permitido.")
        # Límite también durante la lectura, no confiar solo en metadatos.
        contenido = bytearray()
        try:
            async with self.client.stream("GET", DRIVE + "/files/" + fid,
                                          params={"alt": "media"}, headers=self.headers) as r:
                r.raise_for_status()
                async for chunk in r.aiter_bytes():
                    contenido.extend(chunk)
                    if len(contenido) > 40 * 1024 * 1024:
                        raise ErrorAPI(413, "DRIVE_ARCHIVO", "El PDF supera el tamaño permitido.")
        except httpx.HTTPError:
            raise ErrorAPI(502, "DRIVE_API", "No se pudo recuperar el PDF respaldado.") from None
        if not contenido.startswith(b"%PDF-"):
            raise ErrorAPI(502, "DRIVE_ARCHIVO", "El respaldo no contiene un PDF válido.")
        return bytes(contenido)

    async def verificar_archivo(self, fid, parent, mime):
        data = await self.meta(fid)
        if (not data or data.get("trashed") or data.get("mimeType") != mime
                or parent not in data.get("parents", []) or int(data.get("size", "0")) <= 0):
            raise ErrorAPI(502, "DRIVE_VERIFICACION", "No se pudo verificar el documento en Drive.")


async def cliente_autorizado(client):
    datos = await leer_credenciales()
    if not datos:
        raise ErrorAPI(409, "DRIVE_AUTORIZAR", "Conecta primero la cuenta empresarial de Google.")
    t = await token_google(grant_type="refresh_token", refresh_token=datos["refresh_token"])
    if SCOPE not in t.get("scope", SCOPE).split():
        raise ErrorAPI(403, "DRIVE_PERMISO", "Falta el permiso limitado de Drive.")
    g = Google(t["access_token"], client)
    await g.cuenta()
    if t.get("refresh_token"):
        await guardar_credenciales(datos["email"], t["refresh_token"])
    return g


def nombre_seguro(s: str) -> str:
    return re.sub(r"[\x00-\x1f/\\]", "_", s).strip()[:100] or "Sin nombre"


def fecha_carpeta(fecha: str) -> tuple[str, str]:
    from services.formularios.bitacoras import ZONA
    d = datetime.fromisoformat(fecha).astimezone(ZONA)
    return str(d.year), f"{d.month:02d}"


async def respaldo_pdf(g, root, detalle, tecnico_id, pdf):
    rid = str(detalle["id"])
    tid = str(tecnico_id)
    tecnico = await g.carpeta(nombre_seguro(detalle["tecnico"]) + " · " + tid[:8],
                              "tecnico-" + tid, root)
    anio, mes = fecha_carpeta(detalle["enviado_at"])
    y = await g.carpeta(anio, "anio-" + anio, tecnico["id"])
    m = await g.carpeta(mes, "mes-" + anio + "-" + mes, y["id"])
    folio = await g.carpeta(nombre_seguro(detalle.get("folio") or "Sin folio"), "folio-" + str(detalle.get("referencia") or rid), m["id"])
    f = await g.carpeta(rid, "registro-" + rid, folio["id"])
    fid = await g.archivo(f["id"], "bitacora-" + rid + ".pdf", "pdf-" + rid, "application/pdf", pdf)
    await g.verificar_archivo(fid, f["id"], "application/pdf")
    return {"archivo_id": fid, "carpeta_id": f["id"]}


async def localizar_pdf(g, root, detalle, tecnico_id):
    """Buscar sin crear nada, verificando cada padre desde la raíz autorizada."""
    rid, tid = str(detalle["id"]), str(tecnico_id)
    anio, mes = fecha_carpeta(detalle["enviado_at"])
    parent = root
    for tag in ("tecnico-" + tid, "anio-" + anio, "mes-" + anio + "-" + mes):
        f = await g.buscar(tag, parent)
        if not f:
            return None
        if f.get("mimeType") != FOLDER or parent not in f.get("parents", []):
            raise ErrorAPI(409, "DRIVE_TIPO", "Estructura de respaldo inválida.")
        parent = f["id"]
    folio = await g.buscar("folio-" + str(detalle.get("referencia") or rid), parent)
    nuevo = await g.buscar("registro-" + rid, folio["id"]) if folio and folio.get("mimeType")==FOLDER else None
    registro = nuevo or await g.buscar("registro-" + rid, parent)
    if not registro or registro.get("mimeType")!=FOLDER:
        return None
    parent=registro["id"]
    f = await g.buscar("pdf-" + rid, parent)
    if not f:
        return None
    if f.get("mimeType") != "application/pdf" or parent not in f.get("parents", []):
        raise ErrorAPI(409, "DRIVE_TIPO", "El respaldo no corresponde al documento esperado.")
    await g.verificar_archivo(f["id"], parent, "application/pdf")
    return f["id"]
