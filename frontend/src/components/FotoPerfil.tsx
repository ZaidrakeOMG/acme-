import { useRef, useState } from 'react'
import { useAuth } from '../contexts/AuthContext'
import { api, mensajeDeError } from '../services/api'
import { Tarjeta, Boton, Aviso } from './ui'

export function AvatarPerfil({ nombre, foto, className = '' }: { nombre: string; foto?: string | null; className?: string }) {
  const iniciales = nombre.split(/\s+/).filter(Boolean).slice(0, 2).map(p => p[0]?.toUpperCase()).join('')
  return <span className={className + ' relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full'}>
    {foto ? <img src={foto} alt="" className="absolute inset-0 h-full w-full object-cover" /> : iniciales || 'AC'}
  </span>
}

export function FotoPerfil() {
  const { usuario, recargarPerfil } = useAuth()
  const entrada = useRef<HTMLInputElement>(null)
  const [ocupado, setOcupado] = useState(false)
  const [aviso, setAviso] = useState<{ tipo: 'exito' | 'error'; texto: string } | null>(null)
  if (!usuario) return null

  async function cambiar(archivo: File) {
    if (ocupado) return
    setAviso(null)
    if (archivo.size > 5 * 1024 * 1024) {
      setAviso({ tipo: 'error', texto: 'Elige una imagen de hasta 5 MB.' })
      return
    }
    setOcupado(true)
    try {
      const formulario = new FormData()
      formulario.append('archivo', archivo)
      await api('/auth/yo/foto', { metodo: 'PUT', formulario })
      await recargarPerfil()
      setAviso({ tipo: 'exito', texto: 'Fotografía actualizada.' })
    } catch (e) { setAviso({ tipo: 'error', texto: mensajeDeError(e) }) }
    finally { setOcupado(false) }
  }

  async function eliminar() {
    if (ocupado || !window.confirm('¿Eliminar tu fotografía de perfil?')) return
    setOcupado(true)
    setAviso(null)
    try {
      await api('/auth/yo/foto', { metodo: 'DELETE' })
      await recargarPerfil()
      setAviso({ tipo: 'exito', texto: 'Fotografía eliminada.' })
    } catch (e) { setAviso({ tipo: 'error', texto: mensajeDeError(e) }) }
    finally { setOcupado(false) }
  }

  return <Tarjeta titulo="Fotografía de perfil">
    <div className="flex flex-col items-center gap-5 sm:flex-row sm:items-start">
      <AvatarPerfil nombre={usuario.nombre} foto={usuario.foto_perfil} className="h-28 w-28 border-4 border-white bg-[#f8e7eb] text-3xl font-bold text-[#92203b] shadow-md" />
      <div className="min-w-0 flex-1 space-y-3 text-center sm:text-left">
        <div><p className="font-semibold text-slate-900">{usuario.nombre}</p><p className="break-all text-sm text-slate-500">{usuario.email}</p></div>
        <p className="text-sm text-slate-600">Personaliza tu cuenta con una fotografía. JPG, PNG o WebP, hasta 5 MB.</p>
        <input ref={entrada} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" aria-label="Seleccionar fotografía de perfil"
          onChange={e => { const archivo = e.currentTarget.files?.[0]; e.currentTarget.value = ''; if (archivo) void cambiar(archivo) }} />
        <div className="flex flex-wrap justify-center gap-2 sm:justify-start">
          <Boton disabled={ocupado} onClick={() => entrada.current?.click()}>{ocupado ? 'Guardando…' : usuario.foto_perfil ? 'Cambiar fotografía' : 'Agregar fotografía'}</Boton>
          {usuario.foto_perfil && <Boton variante="secundario" disabled={ocupado} onClick={() => void eliminar()}>Eliminar fotografía</Boton>}
        </div>
        {aviso && <Aviso tipo={aviso.tipo}>{aviso.texto}</Aviso>}
      </div>
    </div>
  </Tarjeta>
}
