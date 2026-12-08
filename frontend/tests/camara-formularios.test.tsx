import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Fotografia } from '../src/components/formularios/campos/evidencias'
import type { Campo } from '../src/types/formularios'

const campo: Campo = { clave: 'foto', tipo: 'fotografia', etiqueta: 'Evidencia', obligatorio: true, condiciones: [], config: { origen: 'camara', cantidad_min: 1, cantidad_max: 5 } }

function preparar() {
  const stop = vi.fn()
  const stream = { getTracks: () => [{ stop }] } as unknown as MediaStream
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: vi.fn().mockResolvedValue(stream) } })
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue()
  return { stop, stream }
}
function montar() {
  return render(<Fotografia campo={campo} valor={null} onChange={vi.fn()} respuestaId="respuesta" evidencias={[]} onEvidencias={vi.fn()} />)
}
afterEach(() => { cleanup(); Reflect.deleteProperty(navigator, 'mediaDevices'); Reflect.deleteProperty(window, 'AcmaPush'); vi.restoreAllMocks() })

describe('Cámara de formularios', () => {
  it('no permite capturar hasta que el video entregue una imagen y libera el recurso al cancelar', async () => {
    const { stop, stream } = preparar()
    const { container } = montar()
    fireEvent.click(screen.getByRole('button', { name: /Tomar foto/ }))
    const capturar = await screen.findByRole('button', { name: 'Capturar' })
    expect(capturar).toBeDisabled()
    const video = container.querySelector('video')!
    await waitFor(() => expect(video.srcObject).toBe(stream))
    Object.defineProperties(video, { readyState: { value: 2 }, videoWidth: { value: 1920 }, videoHeight: { value: 1080 }, paused: { value: false } })
    fireEvent.playing(video)
    expect(capturar).toBeEnabled()
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(stop).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('button', { name: /Tomar foto/ })).toBeEnabled()
  })

  it('conserva el acceso a la cámara del dispositivo si la vista previa falla', async () => {
    preparar()
    vi.mocked(HTMLMediaElement.prototype.play).mockRejectedValue(new Error('Autoplay bloqueado'))
    montar()
    fireEvent.click(screen.getByRole('button', { name: /Tomar foto/ }))
    expect(await screen.findByRole('alert')).toHaveTextContent('No se inició la vista previa')
    expect(screen.getByRole('button', { name: 'Capturar' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Activar vista previa' })).toBeEnabled()
    expect(screen.getByLabelText('Archivo de Evidencia')).toHaveAttribute('capture', 'environment')
  })
})

it('en Android ACMA usa el selector nativo sin iniciar el video integrado', () => {
  const original = navigator.userAgent
  Object.defineProperty(navigator, 'userAgent', { configurable: true, value: 'Android ACMA' })
  Object.defineProperty(window, 'AcmaPush', { configurable: true, value: { postMessage: vi.fn() } })
  preparar()
  try {
    montar()
    const input = screen.getByLabelText('Archivo de Evidencia')
    const abrir = vi.spyOn(input, 'click').mockImplementation(() => {})
    fireEvent.click(screen.getByRole('button', { name: /Tomar foto/ }))
    expect(abrir).toHaveBeenCalledTimes(1)
    expect(navigator.mediaDevices.getUserMedia).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Cámara integrada' })).toBeEnabled()
  } finally {
    Object.defineProperty(navigator, 'userAgent', { configurable: true, value: original })
  }
})

it('espera las evidencias antes de sellar el formulario', async () => {
  const { subirEvidencia, enviarRespuesta, usarTransporte } = await import('../src/services/formularios/respuestas')
  let resolver!: (v: any) => void
  const enviar = vi.fn().mockResolvedValue({})
  const subir = vi.fn(() => new Promise<any>(r => { resolver = r }))
  usarTransporte({ crear: vi.fn(), guardar: vi.fn(), enviar, subirEvidencia: subir, eliminarEvidencia: vi.fn() })
  try {
    const foto = subirEvidencia('respuesta', { archivo: new Blob(['foto']), nombre: 'foto.jpg', campoClave: 'foto' })
    const final = enviarRespuesta('respuesta')
    await Promise.resolve()
    expect(enviar).not.toHaveBeenCalled()
    resolver({ id: 'foto' })
    await foto
    await final
    expect(enviar).toHaveBeenCalledWith('respuesta')
  } finally { usarTransporte(null) }
})
