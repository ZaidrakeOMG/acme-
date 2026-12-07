import { useCallback, useEffect, useRef, useState } from 'react'
import { api, mensajeDeError } from '../services/api'

/** GET cancelable; solo la consulta más reciente puede actualizar el estado. */
export function useRecurso<T>(ruta: string | null, params?: Record<string, string | undefined>) {
  const [datos, setDatos] = useState<T | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [cargando, setCargando] = useState(false)
  const actual = useRef<AbortController | null>(null)
  const clave = JSON.stringify(params ?? {})

  const recargar = useCallback(async () => {
    if (!ruta) return
    actual.current?.abort()
    const controlador = new AbortController()
    actual.current = controlador
    setCargando(true)
    setError(null)
    const limite = setTimeout(() => controlador.abort(), 30000)
    try {
      const resultado = await api<T>(ruta, { params: JSON.parse(clave) as Record<string, string>, signal: controlador.signal })
      if (actual.current === controlador && !controlador.signal.aborted) setDatos(resultado)
    } catch (e) {
      if (actual.current === controlador) setError(controlador.signal.aborted ? 'La consulta tardó demasiado. Intenta actualizar.' : mensajeDeError(e))
    } finally {
      clearTimeout(limite)
      if (actual.current === controlador) {
        if (controlador.signal.aborted) setError('La consulta tardó demasiado. Intenta actualizar.')
        actual.current = null
        setCargando(false)
      }
    }
  }, [ruta, clave])

  useEffect(() => {
    if (ruta) void recargar()
    else setCargando(false)
    return () => {
      const anterior = actual.current
      actual.current = null
      anterior?.abort()
    }
  }, [recargar, ruta])

  return { datos, error, cargando, recargar }
}
