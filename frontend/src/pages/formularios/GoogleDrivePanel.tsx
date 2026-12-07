import { useEffect, useState } from 'react'
import { Aviso, Boton, Tarjeta } from '../../components/ui'
import { api, mensajeDeError } from '../../services/api'

type Carpeta = { lista: boolean; id: string | null; nombre: string | null }
type Estado = { configurado: boolean; autorizado: boolean; origen: string; carpeta: Carpeta | null; mensaje: string | null }
type Prueba = { carpeta_id: string; pdf_id: string; hoja_id: string; excel_id: string }
const carpetaUrl = (id: string) => 'https://drive.google.com/drive/folders/' + encodeURIComponent(id)
const archivoUrl = (id: string) => 'https://drive.google.com/file/d/' + encodeURIComponent(id) + '/view'
const ruta = '/integraciones/google-drive'

export function GoogleDrivePanel({ administrador, alCambiar }: { administrador: boolean; alCambiar: (listo: boolean) => void }) {
  const [estado, setEstado] = useState<Estado | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState('')
  const [prueba, setPrueba] = useState<Prueba | null>(null)
  const [ajustes, setAjustes] = useState(() => administrador && new URLSearchParams(window.location.search).has('drive'))

  async function actualizar() {
    try {
      const e = await api<Estado>(ruta + '/estado')
      setEstado(e)
      alCambiar(e.autorizado && !!e.carpeta?.lista)
    } catch (e) {
      alCambiar(false)
      setError(mensajeDeError(e))
    }
  }

  useEffect(() => {
    const resultado = new URLSearchParams(window.location.search).get('drive')
    if (resultado && resultado !== 'ok') {
      setError(resultado === 'cuenta' ? 'Selecciona la cuenta empresarial de ACMA.'
        : resultado === 'cancelado' ? 'Autorización cancelada.'
        : 'No se completó la autorización. Intenta nuevamente.')
    }
    if (resultado) window.history.replaceState(null, '', window.location.pathname)
    void actualizar()
  }, [])

  async function ejecutar(accion: 'autorizar' | 'preparar-carpeta' | 'prueba' | 'actualizar') {
    setOcupado(true); setError('')
    try {
      if (accion === 'autorizar') {
        const r = await api<{ url: string }>(ruta + '/autorizar', { metodo: 'POST' })
        window.location.assign(r.url)
        return
      }
      if (accion === 'prueba') setPrueba(await api<Prueba>(ruta + '/prueba', { metodo: 'POST' }))
      if (accion === 'preparar-carpeta') await api<Carpeta>(ruta + '/preparar-carpeta', { metodo: 'POST' })
      await actualizar()
    } catch (e) { setError(mensajeDeError(e)) }
    finally { setOcupado(false) }
  }

  const listo = estado?.autorizado && estado.carpeta?.lista
  return <Tarjeta>
    <section className="space-y-3 text-sm" aria-label="Integración con Google Drive">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2.5">
            <svg width="25" height="25" viewBox="0 0 48 48" aria-hidden="true"><path fill="#0f9d58" d="M17 4 1 32l8 12 16-28z"/><path fill="#fbbc04" d="M17 4h14l16 28H33z"/><path fill="#4285f4" d="M1 32h46l-8 12H9z"/></svg>
            <div><h2 className="text-sm font-semibold text-slate-900">Google Drive</h2>
              <p className="text-xs text-slate-500">Respaldo documental privado</p></div>
          </div>
        </div>
        <span role="status" className={'inline-flex items-center gap-2 text-xs font-medium ' + (listo ? 'text-emerald-700' : 'text-slate-500')}>
          <span aria-hidden="true" className={'h-2 w-2 rounded-full ' + (listo ? 'bg-emerald-600' : 'bg-slate-400')} />
          {!estado ? 'Consultando' : listo ? 'Disponible' : administrador && estado.autorizado ? 'Carpeta pendiente' : 'No disponible'}
        </span>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3">
        <p className="max-w-lg text-xs text-slate-600">{listo ? 'Consulta los respaldos desde el detalle de cada bitácora. No necesitas iniciar sesión en Google.' : 'Los documentos originales siguen disponibles en ACMA.'}</p>
        <div className="flex flex-wrap items-center gap-2">
          <Boton variante="fantasma" disabled={ocupado} onClick={() => void ejecutar('actualizar')}>Actualizar</Boton>
          {administrador && <Boton variante="secundario" aria-expanded={ajustes} onClick={() => setAjustes(v => !v)}>{ajustes ? 'Cerrar ajustes' : 'Configurar'}</Boton>}
        </div>
      </div>
      {error && <Aviso>{error}</Aviso>}
      {administrador && ajustes && <div className="border-t border-slate-200 pt-3 space-y-2">
        {estado && !estado.configurado && <p>Falta configurar las variables privadas de Google Drive en el servidor.</p>}
        {estado?.mensaje && <Aviso>{estado.mensaje}</Aviso>}
        {estado?.configurado && !estado.autorizado && (estado.origen !== window.location.origin
          ? <p>Para autorizar, abre <a className="underline" href={estado.origen + '/bitacoras'}>ACMA en el dominio de conexión</a> e inicia sesión como superadministrador.</p>
          : <Boton disabled={ocupado} onClick={() => void ejecutar('autorizar')}>Conectar Google Drive</Boton>)}
        {estado?.autorizado && !estado.carpeta?.lista && <>
          {estado.carpeta?.id ? <p>En Drive, mueve la carpeta <a className="underline" href={carpetaUrl(estado.carpeta.id)} target="_blank" rel="noreferrer">ACMA - Respaldo autorizado</a> dentro de Acma-Bitácoras. Después actualiza el estado.</p>
            : <p>Google requiere una carpeta autorizada para ACMA. Puedes preparar una carpeta propia de la aplicación sin ampliar los permisos.</p>}
          {!estado.carpeta?.id && <Boton variante="secundario" disabled={ocupado} onClick={() => void ejecutar('preparar-carpeta')}>Preparar carpeta</Boton>}
        </>}
        {listo && estado?.carpeta?.id && <>
          <p>Destino: <a className="font-medium underline" href={carpetaUrl(estado.carpeta.id)} target="_blank" rel="noreferrer">{estado.carpeta.nombre}</a></p>
          <p className="text-xs text-slate-500">Respaldo automático en segundo plano. Los formularios, evidencias y reportes enviados se procesan por el Worker; los fallos se reintentan.</p>
          <Boton variante="secundario" disabled={ocupado} onClick={() => void ejecutar('prueba')}>Probar PDF y Excel</Boton>
        </>}
        {ocupado && <p role="status" className="text-xs text-slate-500">Procesando…</p>}
        {prueba && <div className="border-t border-slate-200 pt-3">
          <p className="font-medium text-emerald-700">Prueba verificada correctamente</p>
          <div className="mt-2 flex flex-wrap gap-4">
            <a className="underline" href={carpetaUrl(prueba.carpeta_id)} target="_blank" rel="noreferrer">Carpeta</a>
            <a className="underline" href={archivoUrl(prueba.pdf_id)} target="_blank" rel="noreferrer">PDF</a>
            <a className="underline" href={'https://docs.google.com/spreadsheets/d/' + encodeURIComponent(prueba.hoja_id) + '/edit'} target="_blank" rel="noreferrer">Google Sheets</a>
            <a className="underline" href={archivoUrl(prueba.excel_id)} target="_blank" rel="noreferrer">Excel</a>
          </div>
        </div>}
      </div>}
    </section>
  </Tarjeta>
}
