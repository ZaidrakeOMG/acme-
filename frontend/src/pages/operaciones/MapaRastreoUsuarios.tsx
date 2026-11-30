import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { useEffect, useMemo, useRef } from 'react'
import { CENTRO_POR_DEFECTO, ZOOM_POR_DEFECTO, proveedorRastreo, type TipoMapaRastreo } from '../../services/mapas'
import { textoZona, type UsuarioRastreable, type ZonaGps } from '../../services/rastreoUsuarios'

type Props = {
  tipoMapa?: TipoMapaRastreo
  usuarios: UsuarioRastreable[]
  seleccionadoId: string | null
  alSeleccionar: (id: string) => void
  zonas?: ZonaGps[]
  borrador?: { lat: number; lng: number; radio_m: number } | null
  alPunto?: (lat: number, lng: number) => void
}

/** Solo ubicaciones voluntarias de USUARIOS. Aquí no hay folios, jornadas ni rutas. */
export default function MapaRastreoUsuarios({ usuarios, seleccionadoId, alSeleccionar, zonas = [], borrador, alPunto, tipoMapa = 'calles' }: Props) {
  const contenedor = useRef<HTMLDivElement | null>(null)
  const mapa = useRef<L.Map | null>(null)
  const marcadores = useRef<Map<string, L.Marker>>(new Map())
  const primerAjuste = useRef(false)
  const capaZonas = useRef<L.LayerGroup | null>(null)
  const puntoRef = useRef(alPunto)
  puntoRef.current = alPunto
  const proveedor = useMemo(() => proveedorRastreo(tipoMapa), [tipoMapa])
  const capaBase = useRef<L.TileLayer | null>(null)

  useEffect(() => {
    if (mapa.current || !contenedor.current) return
    const m = L.map(contenedor.current, {
      center: CENTRO_POR_DEFECTO,
      zoom: ZOOM_POR_DEFECTO,
      preferCanvas: false,
    })
    mapa.current = m
    capaZonas.current = L.layerGroup().addTo(m)
    m.on('click', e => puntoRef.current?.(e.latlng.lat, e.latlng.lng))
    return () => {
      try { m.remove() } catch { /* desmontaje después de HMR */ }
      capaBase.current = null
      mapa.current = null
      capaZonas.current = null
      marcadores.current.clear()
      primerAjuste.current = false
    }
  }, [])

  useEffect(() => {
    const m = mapa.current
    if (!m) return
    capaBase.current?.remove()
    const capa = L.tileLayer(proveedor.url, { attribution: proveedor.atribucion, maxZoom: proveedor.maxZoom, maxNativeZoom: tipoMapa === 'relieve' ? 15 : proveedor.maxZoom }).addTo(m)
    capaBase.current = capa
    return () => { capa.remove(); if (capaBase.current === capa) capaBase.current = null }
  }, [proveedor, tipoMapa])

  useEffect(() => {
    const m = mapa.current
    if (!m) return
    const visibles = usuarios.filter(u => u.gps_activo && u.lat != null && u.lng != null)
    const ids = new Set(visibles.map(u => u.usuario_id))
    for (const u of visibles) {
      const coord: [number, number] = [u.lat!, u.lng!]
      const seleccionado = u.usuario_id === seleccionadoId
      const texto = document.createElement('span')
      texto.textContent = u.usuario_nombre + ' · GPS compartido · ' + (u.dispositivo ?? 'dispositivo') + (textoZona(u) ? ' · ' + textoZona(u) : '')
      // Los iconos HTML evitan el canvas de Leaflet: también funcionan en
      // WebView, Safari y entornos de prueba sin API de lienzo.
      const icono = L.divIcon({
        className: 'acma-gps-persona',
        html: '<span aria-hidden="true" style="display:block;width:100%;height:100%;border-radius:50%;background:#10b981;border:3px solid #047857;box-shadow:0 2px 12px #065f4666"></span>',
        iconSize: seleccionado ? [27, 27] : [20, 20],
        iconAnchor: seleccionado ? [13, 13] : [10, 10],
      })
      const anterior = marcadores.current.get(u.usuario_id)
      if (anterior) {
        anterior.setLatLng(coord)
        anterior.setTooltipContent(texto)
        anterior.setIcon(icono)
      } else {
        const marcador = L.marker(coord, { icon: icono })
        marcador.bindTooltip(texto, { direction: 'top' })
        marcador.on('click', () => alSeleccionar(u.usuario_id))
        marcador.addTo(m)
        marcadores.current.set(u.usuario_id, marcador)
      }
    }
    for (const [id, marcador] of marcadores.current) {
      if (!ids.has(id)) { marcador.remove(); marcadores.current.delete(id) }
    }
    const elegido = visibles.find(u => u.usuario_id === seleccionadoId)
    if (elegido && !puntoRef.current) {
      m.setView([elegido.lat!, elegido.lng!], 16, { animate: true })
    } else if (!primerAjuste.current && visibles.length > 0) {
      const limites = L.latLngBounds(visibles.map(u => [u.lat!, u.lng!] as [number, number]))
      m.fitBounds(limites.pad(0.25), { maxZoom: 14 })
      primerAjuste.current = true
    }
  }, [usuarios, seleccionadoId, alSeleccionar])

  useEffect(() => {
    const capa = capaZonas.current
    if (!capa) return
    capa.clearLayers()
    for (const z of zonas.filter(z => z.activa)) {
      const nombre = document.createElement('span'); nombre.textContent = z.nombre
      L.circle([z.lat, z.lng], { radius: z.radio_m, color: '#2563eb', fillOpacity: .12, interactive: false }).addTo(capa).bindTooltip(nombre, { permanent: true, direction: 'center' })
    }
    const m = mapa.current
    if (m && !primerAjuste.current && !usuarios.some(u => u.gps_activo) && zonas.some(z => z.activa)) {
      m.fitBounds(L.latLngBounds(zonas.filter(z => z.activa).map(z => [z.lat, z.lng] as [number, number])).pad(.15), { maxZoom: 16 })
      primerAjuste.current = true
    }
    if (borrador) L.circle([borrador.lat, borrador.lng], { radius: borrador.radio_m, color: '#a70d2d', dashArray: '5 5', fillOpacity: .18, interactive: false }).addTo(capa)
  }, [zonas, borrador])

  return (
    <div className="relative h-[380px] w-full overflow-hidden rounded-2xl bg-slate-100 sm:h-[550px]">
      <div ref={contenedor} role="application" aria-label="Mapa de ubicación de usuarios autorizados"
        className="h-full w-full" />
      {usuarios.every(u => !u.gps_activo) && (
        <p className="pointer-events-none absolute left-3 top-3 z-[400] rounded-xl bg-white/95 p-3 text-xs text-slate-700 shadow">
          Sin ubicaciones compartidas. Los marcadores aparecen cuando cada usuario activa su GPS.
        </p>
      )}
    </div>
  )
}
