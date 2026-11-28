import { useState, type FormEvent } from 'react'
import { Aviso, Boton, Campo, Modal } from '../../../components/ui'
import { api, mensajeDeError } from '../../../services/api'
import type { CatalogoPersonalizado } from '../../../types/formularios'

type Opcion = { valor: string; etiqueta: string; activa: boolean; padre_valor: string | null; existente: boolean; fila: number }
function claveDe(s: string) {
  const limpia = s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '')
  return ( /^[a-z]/.test(limpia) ? limpia : 'cat_' + limpia ).slice(0, 60)
}

export function EditorCatalogoManual({ catalogo, prestadorId, tenantId, cerrar, guardado }: {
  catalogo: CatalogoPersonalizado | null; prestadorId: string; tenantId?: string
  cerrar: () => void; guardado: (c: CatalogoPersonalizado) => Promise<void>
}) {
  const [nombre, setNombre] = useState(catalogo?.nombre ?? '')
  const [opciones, setOpciones] = useState<Opcion[]>(() => (catalogo?.opciones ?? []).map((o, i) => ({
    valor: o.valor, etiqueta: o.etiqueta, activa: o.activa, existente: true, fila: i,
    padre_valor: catalogo?.opciones.find(p => p.id === o.padre_opcion_id)?.valor ?? null,
  })))
  const [contador, setContador] = useState(opciones.length)
  const [etiqueta, setEtiqueta] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)
  function agregar() {
    const texto = etiqueta.trim()
    if (!texto) return
    const valor = claveDe(texto)
    if (opciones.some(o => o.valor === valor)) { setError('Ya existe esa opción. Puedes editarla o reactivarla.'); return }
    setOpciones(prev => [...prev, { valor, etiqueta: texto, activa: true, padre_valor: null, existente: false, fila: contador }])
    setContador(n => n + 1); setEtiqueta(''); setError(null)
  }
  function cambiar(fila: number, datos: Partial<Opcion>) {
    setOpciones(prev => prev.map(o => o.fila === fila ? { ...o, ...datos } : o))
  }
  async function guardar(e: FormEvent) {
    e.preventDefault()
    if (ocupado) return
    setError(null)
    if (nombre.trim().length < 2) return setError('Escribe el nombre del catálogo.')
    if (!opciones.length || opciones.some(o => !o.etiqueta.trim())) return setError('Agrega al menos una opción y completa sus nombres.')
    if (etiqueta.trim()) return setError('Pulsa Agregar opción antes de guardar el catálogo.')
    setOcupado(true)
    try {
      const cuerpo = { nombre: nombre.trim(), clave: catalogo?.clave ?? claveDe(nombre), tenant_id: tenantId ?? null,
        opciones: opciones.map((o, orden) => ({ valor: o.valor, etiqueta: o.etiqueta.trim(), activa: o.activa, padre_valor: o.padre_valor, orden })) }
      const r = await api<CatalogoPersonalizado>(catalogo ? '/formularios/catalogos-personalizados/' + catalogo.id : '/formularios/catalogos-personalizados',
        { metodo: catalogo ? 'PUT' : 'POST', params: catalogo ? undefined : { prestador_id: prestadorId }, cuerpo })
      await guardado(r)
    } catch (e) { setError(mensajeDeError(e)) }
    finally { setOcupado(false) }
  }
  return <Modal titulo={catalogo ? 'Editar catálogo personalizado' : 'Nuevo catálogo manual'} abierto alCerrar={() => { if (!ocupado) cerrar() }}>
    <form onSubmit={guardar} className="space-y-4" data-testid="editor-catalogo-manual">
      <p className="text-sm text-slate-600">{tenantId ? 'Exclusivo del cliente y prestador seleccionados.' : 'General para el prestador seleccionado.'}</p>
      {error && <Aviso>{error}</Aviso>}
      <Campo etiqueta="Nombre del catálogo" required maxLength={120} value={nombre} onChange={e => setNombre(e.target.value)} disabled={ocupado} />
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-40 flex-1"><Campo etiqueta="Nueva opción" maxLength={200} value={etiqueta} onChange={e => setEtiqueta(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); agregar() } }} disabled={ocupado} /></div>
        <Boton type="button" variante="secundario" onClick={agregar} disabled={ocupado || !etiqueta.trim() || opciones.length >= 2000}>Agregar opción</Boton>
      </div>
      <div className="max-h-80 space-y-2 overflow-y-auto">
        {opciones.map(o => <div key={o.fila} className="rounded-xl border border-slate-200 p-3 space-y-2">
          <Campo etiqueta={'Opción ' + (o.fila + 1)} value={o.etiqueta} maxLength={200} onChange={e => cambiar(o.fila, { etiqueta: e.target.value })} disabled={ocupado} />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-slate-500">{o.valor}</span>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={o.activa} onChange={e => cambiar(o.fila, { activa: e.target.checked })} disabled={ocupado} /> Activa</label>
            {!o.existente && <Boton type="button" variante="fantasma" onClick={() => setOpciones(prev => prev.filter(x => x.fila !== o.fila))} disabled={ocupado}>Quitar</Boton>}
          </div>
        </div>)}
      </div>
      <p className="text-xs text-slate-500">Las opciones existentes se desactivan en lugar de borrarse para conservar las referencias de formularios.</p>
      <Boton type="submit" className="w-full" disabled={ocupado}>{ocupado ? 'Guardando…' : 'Guardar catálogo'}</Boton>
    </form>
  </Modal>
}
