import { useEffect, useState } from 'react'
import { Aviso, Boton, Campo, Selector, Tarjeta } from './ui'
import { api, mensajeDeError } from '../services/api'

type Destinatario = { id: string; nombre: string; rol: string }
type Resultado = { id: string; estado: 'pendiente' | 'enviada' | 'omitida' | 'fallida' }

export function EnviarAvisoManual() {
  const [abierto, setAbierto] = useState(false)
  const [usuarios, setUsuarios] = useState<Destinatario[]>([])
  const [destinatario, setDestinatario] = useState('')
  const [asunto, setAsunto] = useState('')
  const [cuerpo, setCuerpo] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [resultado, setResultado] = useState<Resultado | null>(null)

  useEffect(() => {
    if (!abierto) return
    let vigente = true
    void api<Destinatario[]>('/notificaciones/manual/destinatarios')
      .then(u => { if (vigente) setUsuarios(u) })
      .catch(e => { if (vigente) setError(mensajeDeError(e)) })
    return () => { vigente = false }
  }, [abierto])

  useEffect(() => {
    if (!resultado || resultado.estado !== 'pendiente') return
    let vigente = true
    const revisar = () => void api<Resultado>('/notificaciones/manual/' + resultado.id)
      .then(r => { if (vigente) setResultado(r) })
      .catch(e => { if (vigente) setError(mensajeDeError(e)) })
    const id = window.setInterval(revisar, 4000)
    return () => { vigente = false; window.clearInterval(id) }
  }, [resultado?.id, resultado?.estado])

  async function enviar() {
    if (enviando || !destinatario || !asunto.trim() || !cuerpo.trim()) return
    setEnviando(true); setError(null); setResultado(null)
    try {
      setResultado(await api<Resultado>('/notificaciones/manual', {
        metodo: 'POST', cuerpo: { destinatario_id: destinatario, asunto: asunto.trim(), cuerpo: cuerpo.trim() },
      }))
      setAsunto(''); setCuerpo('')
    } catch (e) { setError(mensajeDeError(e)) }
    finally { setEnviando(false) }
  }

  return <Tarjeta titulo="Enviar aviso manual">
    <p className="mb-3 text-sm text-slate-600">Envía una notificación real a un usuario de ACMA. No requiere WhatsApp ni número de celular.</p>
    {!abierto ? <Boton onClick={() => setAbierto(true)}>Nuevo aviso</Boton> :
      <form className="space-y-3" onSubmit={e => { e.preventDefault(); void enviar() }}>
        <Selector etiqueta="Destinatario" value={destinatario} onChange={e => setDestinatario(e.target.value)}
          opciones={[{ valor: '', texto: 'Selecciona un usuario' }, ...usuarios.map(u => ({ valor: u.id, texto: u.nombre + ' · ' + u.rol }))]} />
        <Campo etiqueta="Título del aviso" maxLength={120} value={asunto} onChange={e => setAsunto(e.target.value)} required />
        <label className="block text-sm font-medium text-slate-700">Mensaje
          <textarea className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2" rows={4} maxLength={1000}
            value={cuerpo} onChange={e => setCuerpo(e.target.value)} required />
        </label>
        <p className="text-xs text-slate-500">En pantalla bloqueada aparecerá un aviso genérico; el título y mensaje completos se leen dentro de ACMA.</p>
        <Boton type="submit" disabled={enviando || !destinatario || !asunto.trim() || !cuerpo.trim()}>
          {enviando ? 'Encolando…' : 'Enviar notificación'}
        </Boton>
      </form>}
    {error && <Aviso>{error}</Aviso>}
    {resultado && <div className="mt-3" role="status"><Aviso tipo={resultado.estado === 'enviada' ? 'exito' : resultado.estado === 'fallida' ? 'error' : 'info'}>
      {resultado.estado === 'pendiente' ? 'Aviso guardado en la bandeja. Envío al dispositivo pendiente.' :
        resultado.estado === 'enviada' ? 'Proveedor push aceptó el aviso. La recepción en el teléfono aún debe confirmarse.' :
        resultado.estado === 'omitida' ? 'Aviso en la bandeja; no se pudo enviar a un dispositivo habilitado.' :
        'Aviso en la bandeja; el proveedor push reportó un error.'}
    </Aviso></div>}
  </Tarjeta>
}
