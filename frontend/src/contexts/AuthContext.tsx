import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { api, ErrorAPI, refrescar, sesion } from '../services/api'
import { syncEngine } from '../services/syncEngine'
import { seleccionarCuentaLocal } from '../services/db'
import { borrarPerfilLocal, guardarPerfilLocal, leerPerfilLocal } from '../services/offline/sesionLocal'
import { cargarMisFormularios, limpiarCacheOpciones } from '../services/formularios/respuestas'
import { iniciarPushAndroid } from '../services/pushAndroid'
import type { PerfilConTema, Tema, Tokens } from '../types/api'

const ROLES_CAMPO = new Set(['operador', 'tecnico', 'admin_un'])

interface EstadoAuth {
  usuario: PerfilConTema | null
  cargando: boolean
  esperandoConexion: boolean
  modoOffline: boolean
  reintentarSesion: () => Promise<void>
  iniciarSesionCon: (tokens: Tokens) => Promise<void>
  cerrarSesion: () => Promise<void>
  recargarPerfil: () => Promise<void>
}

const AuthContext = createContext<EstadoAuth | null>(null)

export function aplicarTema(tema: Pick<Tema, 'color_primario' | 'color_acento'>) {
  const raiz = document.documentElement.style
  // Identidad anterior por defecto (también presente en perfiles offline).
  // Conservar los colores personalizados que no correspondan a la pareja histórica.
  const anterior = tema.color_primario.toUpperCase() === '#1C3D8F' && tema.color_acento.toUpperCase() === '#A2C62B'
  raiz.setProperty('--color-primario', anterior ? '#AC1833' : tema.color_primario)
  raiz.setProperty('--color-acento', anterior ? '#DA425A' : tema.color_acento)
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [usuario, setUsuario] = useState<PerfilConTema | null>(null)
  const [cargando, setCargando] = useState(true)
  const [esperandoConexion, setEsperandoConexion] = useState(false)
  const usuarioRestaurado = useRef(false)
  const [modoOffline, setModoOffline] = useState(false)
  const localRef = useRef(false)
  const restaurando = useRef<Promise<void> | null>(null)
  const marcarLocal = (valor: boolean) => { localRef.current = valor; sesion.modoLocal(valor); setModoOffline(valor) }
  const restaurarLocal = useCallback(async () => {
    const p = sesion.tieneRefresh() ? leerPerfilLocal() : null
    if (!p) return false
    sesion.modoLocal(true)
    await syncEngine.pausarSesion(true)
    if (!sesion.tieneRefresh()) { sesion.modoLocal(false); return false }
    seleccionarCuentaLocal(p)
    aplicarTema(p.tema)
    marcarLocal(true)
    setUsuario(p)
    usuarioRestaurado.current = true
    setEsperandoConexion(false)
    return true
  }, [])
  useEffect(() => { if (usuario?.id) return iniciarPushAndroid() }, [usuario?.id])

  const recargarPerfil = useCallback(async () => {
    const perfil = await api<PerfilConTema>('/auth/yo')
    await syncEngine.pausarSesion()
    if (!sesion.tieneRefresh()) return
    seleccionarCuentaLocal(perfil)
    limpiarCacheOpciones()
    guardarPerfilLocal(perfil, Date.now(), sesion.venceServidor())
    marcarLocal(false)
    await syncEngine.habilitarSesion()
    aplicarTema(perfil.tema)
    setUsuario(perfil)
    usuarioRestaurado.current = true
    setEsperandoConexion(false)
    if (ROLES_CAMPO.has(perfil.rol)) {
      // P05: paquete de catálogos en segundo plano y suscripción push (sin bloquear el inicio de sesión).
      void syncEngine.refrescarCatalogos().catch(() => undefined)
      if (perfil.modulos_habilitados == null || perfil.modulos_habilitados.includes('mis_formularios')) void cargarMisFormularios().catch(() => undefined)
      // El permiso Push no se solicita durante restauración de sesión.
      // Se registra después de la aprobación explícita en pantalla.
    }
  }, [])

  const iniciarSesionCon = useCallback(
    async (tokens: Tokens) => {
      sesion.guardar(tokens)
      setEsperandoConexion(false)
      await recargarPerfil()
    },
    [recargarPerfil],
  )

  const cerrarSesion = useCallback(async () => {
    await syncEngine.pausarSesion()
    borrarPerfilLocal()
    marcarLocal(false)
    try {
      await api('/auth/logout', { metodo: 'POST' })
    } catch {
      /* la sesión local se limpia de todos modos */
    }
    sesion.limpiar()
    seleccionarCuentaLocal(null)
    limpiarCacheOpciones()
    usuarioRestaurado.current = false
    setEsperandoConexion(false)
    setUsuario(null)
  }, [])

  const reintentarSesion = useCallback((): Promise<void> => {
    if (restaurando.current) return restaurando.current
    restaurando.current = (async () => {
    if (!sesion.tieneRefresh()) {
      borrarPerfilLocal()
      marcarLocal(false)
      usuarioRestaurado.current = false
      setUsuario(null)
      setEsperandoConexion(false)
      setCargando(false)
      return
    }
    if (!localRef.current) setCargando(true)
    try {
      if (typeof navigator !== 'undefined' && !navigator.onLine && await restaurarLocal()) return
      if (await refrescar()) {
        await recargarPerfil()
        setEsperandoConexion(false)
      } else if (sesion.tieneRefresh()) {
        // Offline, timeout o error 5xx: no mostrar login ni pedir contraseña.
        if (!await restaurarLocal()) setEsperandoConexion(true)
      } else {
        usuarioRestaurado.current = false
        setUsuario(null)
        setEsperandoConexion(false)
      }
    } catch (error) {
      if (error instanceof ErrorAPI && (error.estado === 401 || error.estado === 403)) {
        void syncEngine.pausarSesion().then(() => seleccionarCuentaLocal(null))
        sesion.limpiar()
        borrarPerfilLocal()
        marcarLocal(false)
        usuarioRestaurado.current = false
        setUsuario(null)
        setEsperandoConexion(false)
      } else {
        // Conserva la cookie httpOnly y la marca al perder Internet en iPhone/Android.
        if (!await restaurarLocal()) setEsperandoConexion(true)
      }
    } finally {
      setCargando(false)
    }
    })().finally(() => { restaurando.current = null })
    return restaurando.current
  }, [recargarPerfil, restaurarLocal])

  useEffect(() => {
    sesion.alExpirar(() => {
      sesion.limpiar()
      borrarPerfilLocal()
      marcarLocal(false)
      void syncEngine.pausarSesion()
      usuarioRestaurado.current = false
      setEsperandoConexion(false)
      setUsuario(null)
    })
    void reintentarSesion()

    const alRecuperarConexion = () => {
      if (!sesion.tieneRefresh()) return
      if (localRef.current) { if (navigator.onLine) void reintentarSesion(); return }
      if (usuarioRestaurado.current) {
        // iPhone/Android pueden reanudar después de horas en segundo plano.
        // Renueva el acceso vencido sin recargar la WebView ni perder formularios.
        if (sesion.accesoPorVencer()) void refrescar().then(ok => { if (!ok && sesion.tieneRefresh()) void restaurarLocal() })
      } else {
        void reintentarSesion()
      }
    }
    const alVolverVisible = () => {
      if (document.visibilityState === 'visible') alRecuperarConexion()
    }
    const enOtraPestana = (evento: StorageEvent) => {
      if (evento.key === 'acma.sesion' && evento.newValue !== '1') {
        // Otra pestaña cerró sesión: no reabrir el perfil de forma accidental.
        sesion.limpiar(false)
        borrarPerfilLocal()
        marcarLocal(false)
        void syncEngine.pausarSesion()
        usuarioRestaurado.current = false
        setEsperandoConexion(false)
        setUsuario(null)
      }
    }
    const alPerderConexion = () => { void restaurarLocal() }
    window.addEventListener('offline', alPerderConexion)
    window.addEventListener('pageshow', alRecuperarConexion)
    window.addEventListener('focus', alRecuperarConexion)
    window.addEventListener('online', alRecuperarConexion)
    window.addEventListener('acma:resume', alRecuperarConexion)
    window.addEventListener('storage', enOtraPestana)
    document.addEventListener('visibilitychange', alVolverVisible)
    return () => {
      window.removeEventListener('offline', alPerderConexion)
      window.removeEventListener('pageshow', alRecuperarConexion)
      window.removeEventListener('focus', alRecuperarConexion)
      window.removeEventListener('online', alRecuperarConexion)
      window.removeEventListener('acma:resume', alRecuperarConexion)
      window.removeEventListener('storage', enOtraPestana)
      document.removeEventListener('visibilitychange', alVolverVisible)
    }
  }, [reintentarSesion, restaurarLocal])

  useEffect(() => {
    if (!modoOffline) return
    const id = window.setInterval(() => {
      if (!leerPerfilLocal()) { setUsuario(null); setEsperandoConexion(true); void syncEngine.pausarSesion(true) }
    }, 30_000)
    return () => window.clearInterval(id)
  }, [modoOffline])

  const valor = useMemo(
    () => ({ usuario, cargando, esperandoConexion, modoOffline, reintentarSesion, iniciarSesionCon, cerrarSesion, recargarPerfil }),
    [usuario, cargando, esperandoConexion, modoOffline, reintentarSesion, iniciarSesionCon, cerrarSesion, recargarPerfil],
  )
  return <AuthContext.Provider value={valor}>{children}</AuthContext.Provider>
}

export function useAuth(): EstadoAuth {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth debe usarse dentro de AuthProvider')
  return ctx
}
