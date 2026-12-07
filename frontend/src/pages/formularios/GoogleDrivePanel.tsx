import { useEffect, useState } from 'react'
import { Aviso, Boton, Tarjeta } from '../../components/ui'
import { api, mensajeDeError } from '../../services/api'

type Carpeta = { lista: boolean; id: string | null; nombre: string | null }
type Estado = { configurado: boolean; autorizado: boolean; origen: string; carpeta: Carpeta | null; mensaje: string | null }
type Prueba = { carpeta_id: string; pdf_id: string; hoja_id: string; excel_id: string }
const carpetaUrl = (id: string) => 'https://drive.google.com/drive/folders/' + encodeURIComponent(id)
const archivoUrl = (id: string) => 'https://drive.google.com/file/d/' + encodeURIComponent(id) + '/view'
const ruta = '/integraciones/google-drive'

export function GoogleDrivePanel({ alCambiar }: { alCambiar: (listo: boolean) => void }) {
  const [estado, setEstado] = useState<Estado | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState('')
  const [prueba, setPrueba] = useState<Prueba | null>(null)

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
          <h2 className="text-base font-semibold">Google Drive</h2>
          <p className="mt-1 text-xs text-slate-500">Respaldo documental · Cuenta empresarial</p>
        </div>
        <span role="status" className={'inline-flex items-center gap-2 text-xs font-medium ' + (listo ? 'text-emerald-700' : 'text-slate-500')}>
          <span aria-hidden="true" className={'h-2 w-2 rounded-full ' + (listo ? 'bg-emerald-600' : 'bg-slate-400')} />
          {!estado ? 'Consultando' : listo ? 'Disponible' : estado.autorizado ? 'Carpeta pendiente' : 'Sin autorizar'}
        </span>
      </div>
      <div className="border-t border-slate-200 pt-3 space-y-2">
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
          <p className="text-xs text-slate-500">Piloto manual. No se respaldan bitácoras automáticamente en esta versión.</p>
          <Boton variante="secundario" disabled={ocupado} onClick={() => void ejecutar('prueba')}>Probar PDF y Excel</Boton>
        </>}
        <div><Boton variante="secundario" disabled={ocupado} onClick={() => void ejecutar('actualizar')}>{ocupado ? 'Procesando…' : 'Actualizar estado'}</Boton></div>
        {error && <Aviso>{error}</Aviso>}
        {prueba && <div className="border-t border-slate-200 pt-3">
          <p className="font-medium text-emerald-700">Prueba verificada correctamente</p>
          <div className="mt-2 flex flex-wrap gap-4">
            <a className="underline" href={carpetaUrl(prueba.carpeta_id)} target="_blank" rel="noreferrer">Carpeta</a>
            <a className="underline" href={archivoUrl(prueba.pdf_id)} target="_blank" rel="noreferrer">PDF</a>
            <a className="underline" href={'https://docs.google.com/spreadsheets/d/' + encodeURIComponent(prueba.hoja_id) + '/edit'} target="_blank" rel="noreferrer">Google Sheets</a>
            <a className="underline" href={archivoUrl(prueba.excel_id)} target="_blank" rel="noreferrer">Excel</a>
          </div>
        </div>}
      </div>
    </section>
  </Tarjeta>
}
