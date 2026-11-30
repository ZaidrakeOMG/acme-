import { useEffect, useState } from 'react'
import { api, mensajeDeError } from '../services/api'
import { Aviso, Boton, Tarjeta } from './ui'

type Estado = { estado: string; qr: string | null }
const etiquetas: Record<string, string> = {
  sin_configurar: 'Pendiente de configurar en Railway', no_disponible: 'Puente no disponible',
  desconectado: 'Desconectado', conectando: 'Conectando', esperando_qr: 'Escanea el QR',
  conectado: 'Conectado', sesion_revocada: 'Sesión revocada: requiere intervención del administrador del servidor',
  error_sesion: 'Error de sesión',
}

export function ConexionWhatsApp() {
  const [abierto, setAbierto] = useState(false)
  const [estado, setEstado] = useState<Estado | null>(null)
  const [error, setError] = useState('')
  const [ocupado, setOcupado] = useState(false)
  useEffect(() => {
    if (!abierto) return
    let vigente = true
    let consultando = false
    async function leer() {
      if (consultando) return
      consultando = true
      try {
        const r = await api<Estado>('/mensajeria/whatsapp/conexion')
        if (vigente) { setEstado(r); setError('') }
      } catch (e) { if (vigente) { setEstado(null); setError(mensajeDeError(e)) } }
      finally { consultando = false }
    }
    void leer()
    const id = window.setInterval(() => void leer(), 3000)
    return () => { vigente = false; window.clearInterval(id) }
  }, [abierto])
  async function conectar() {
    setOcupado(true)
    setError('')
    try { setEstado(await api<Estado>('/mensajeria/whatsapp/conexion', { metodo: 'POST', cuerpo: {} })) }
    catch (e) { setError(mensajeDeError(e)) }
    finally { setOcupado(false) }
  }
  return <Tarjeta titulo="Integración WhatsApp (piloto)">
    <p className="mb-3 text-sm text-slate-600">Canal experimental no oficial. Firebase seguirá funcionando por separado.</p>
    <Boton variante="secundario" onClick={() => { setAbierto(!abierto); setEstado(null) }}>{abierto ? 'Ocultar conexión' : 'Administrar conexión'}</Boton>
    {abierto && <div className="mt-4 space-y-3">
      {error && <Aviso>{error}</Aviso>}
      <p role="status" className="text-sm font-medium">{estado ? etiquetas[estado.estado] || estado.estado : 'Consultando estado…'}</p>
      {estado?.qr && <div>
        <img src={estado.qr} alt="QR privado de vinculación WhatsApp" className="h-64 w-64 max-w-full object-contain" />
        <p className="text-sm">WhatsApp → Dispositivos vinculados → Vincular un dispositivo. No compartas este QR.</p>
      </div>}
      {estado && ['desconectado', 'error_sesion'].includes(estado.estado) && <Boton disabled={ocupado} onClick={() => void conectar()}>Conectar WhatsApp</Boton>}
    </div>}
  </Tarjeta>
}
