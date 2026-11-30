import { useEffect, useState } from 'react'
import { Aviso, Boton, Tarjeta } from './ui'
import { mensajeDeError } from '../services/api'
import { eventosNotificables, guardarPreferencia, preferencias } from '../services/minutas'
import type { EventoNotificable } from '../types/minutas'

interface CanalDisponible {
  clave: string
  nombre: string
  disponible?: boolean
  requiere_telefono?: boolean
}

export function PreferenciasNotificaciones() {
  const [abierta, setAbierta] = useState(false)
  return (
    <section className="space-y-2">
      <Boton variante="secundario" aria-expanded={abierta} onClick={() => setAbierta(v => !v)}>
        {abierta ? 'Ocultar preferencias por evento' : 'Preferencias por evento'}
      </Boton>
      {abierta && <EditorPreferencias />}
    </section>
  )
}

function EditorPreferencias() {
  const [eventos, setEventos] = useState<EventoNotificable[]>([])
  const [canales, setCanales] = useState<CanalDisponible[]>([])
  const [prefs, setPrefs] = useState<Record<string, string[]>>({})
  const [error, setError] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const [cargando, setCargando] = useState(true)
  const [guardando, setGuardando] = useState(false)
  useEffect(() => {
    let vigente = true
    void Promise.all([eventosNotificables(), preferencias()]).then(([ev, pr]) => {
      if (!vigente) return
      setEventos(ev.eventos)
      setCanales(ev.canales ?? [])
      setPrefs(Object.fromEntries(pr.map(p => [p.evento, p.canales])))
    }).catch(e => { if (vigente) setError(mensajeDeError(e)) })
      .finally(() => { if (vigente) setCargando(false) })
    return () => { vigente = false }
  }, [])

  async function alternar(evento: string, canal: string, defecto: string[]) {
    setError(null)
    setAviso(null)
    setGuardando(true)
    const actual = prefs[evento] ?? defecto
    try {
      const p = await guardarPreferencia(evento, actual.includes(canal) ? actual.filter(c => c !== canal) : [...actual, canal])
      setPrefs(prev => ({ ...prev, [evento]: p.canales }))
      setAviso('Preferencia guardada')
    } catch (e) { setError(mensajeDeError(e)) }
    finally { setGuardando(false) }
  }
  return (
    <div className="space-y-2">
      {error && <Aviso>{error}</Aviso>}
      {aviso && <Aviso tipo="exito">{aviso}</Aviso>}
      {cargando && <p role="status">Cargando preferencias…</p>}
          <Tarjeta titulo="Preferencias por evento">
            <p className="mb-2 text-xs text-slate-500">Marca por qué canales quieres recibir cada evento.</p>
            <p className="mb-2 text-xs text-amber-700">WhatsApp y SMS requieren un celular verificado, consentimiento y un proveedor activo.</p>
            <ul className="space-y-2 text-sm" data-testid="preferencias">
              {eventos.map((e) => {
                const elegidos = prefs[e.clave] ?? e.canales_default
                return (
                  <li key={e.clave} className="border-b border-slate-100 pb-1">
                    <p className="font-medium text-slate-800">{e.nombre}</p>
                    <div className="flex flex-wrap gap-3">
                      {canales.map((c) => (
                        <label key={c.clave} className="flex items-center gap-1 text-xs">
                          <input type="checkbox" disabled={guardando || cargando} checked={elegidos.includes(c.clave)}
                            onChange={() => void alternar(e.clave, c.clave, e.canales_default)}
                            aria-label={`${e.nombre} por ${c.clave}`} />
                          {c.clave}
                          {c.requiere_telefono && c.disponible === false && (
                            <span className="text-slate-400">(inactivo)</span>
                          )}
                        </label>
                      ))}
                    </div>
                  </li>
                )
              })}
            </ul>
          </Tarjeta>
    </div>
  )
}
