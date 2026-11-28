import { Tarjeta } from './ui'
import { cambiarTema, useTemaApariencia, type TemaApariencia } from '../services/temaApariencia'

const OPCIONES: { id: TemaApariencia; nombre: string; descripcion: string }[] = [
  { id: 'claro', nombre: 'Claro', descripcion: 'Fondos claros y contraste clásico.' },
  { id: 'oscuro', nombre: 'Oscuro', descripcion: 'Fondos oscuros para menor brillo.' },
  { id: 'sistema', nombre: 'Automático', descripcion: 'Sigue el tema del dispositivo.' },
]
export function SelectorApariencia() {
  const tema = useTemaApariencia()
  return <Tarjeta titulo="Apariencia">
    <fieldset>
      <legend className="sr-only">Tema de la aplicación</legend>
      <p className="mb-4 text-sm text-slate-600">Personaliza el aspecto de ACMA. Tu elección se conserva en este dispositivo.</p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {OPCIONES.map(opcion => <label key={opcion.id} className={'acma-tema-opcion cursor-pointer rounded-xl border p-3 transition-colors ' + (tema === opcion.id ? 'acma-tema-opcion-activa' : 'border-slate-200')}>
          <input className="sr-only" type="radio" name="acma-tema" value={opcion.id} checked={tema === opcion.id} onChange={() => cambiarTema(opcion.id)} />
          <div aria-hidden="true" className={'acma-tema-miniatura acma-tema-miniatura-' + opcion.id}>
            <span /><div><i /><i /><i /></div>
          </div>
          <div className="mt-3 flex items-center justify-between gap-2">
            <span className="text-sm font-bold text-slate-900">{opcion.nombre}</span>
            {tema === opcion.id && <span className="acma-tema-marca" aria-hidden="true">✓</span>}
          </div>
          <p className="mt-1 text-xs text-slate-600">{opcion.descripcion}</p>
        </label>)}
      </div>
    </fieldset>
  </Tarjeta>
}
