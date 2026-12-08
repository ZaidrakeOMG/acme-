import { render, screen, waitFor, cleanup } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AuthProvider, useAuth } from '../src/contexts/AuthContext'
import { sesion } from '../src/services/api'
import { usarBaseLocal, baseLocal } from '../src/services/db'
import { guardarPerfilLocal, leerPerfilLocal, borrarPerfilLocal, VIGENCIA_OFFLINE_MS } from '../src/services/offline/sesionLocal'
import { syncEngine } from '../src/services/syncEngine'
import { cargarMisFormularios, obtenerFormulario, obtenerRespuesta, obtenerEvidencias } from '../src/services/formularios/respuestas'
import { transporteHibrido } from '../src/services/offline/transporteRespuestas'
import { perfil, TOKENS, simularApi } from './utilidades'

let contador = 0
beforeEach(() => {
  usarBaseLocal('sesion-offline-test-' + ++contador)
  sesion.modoLocal(false)
  sesion.guardar(TOKENS)
  syncEngine.simularSinConexion(null)
})
afterEach(async () => {
  cleanup()
  sesion.modoLocal(false)
  borrarPerfilLocal()
  await syncEngine.pausarSesion(false)
  syncEngine.simularSinConexion(true)
})
function Estado() {
  const { usuario, modoOffline, cargando } = useAuth()
  return <p>{cargando?'cargando':usuario?usuario.nombre+' '+(modoOffline?'local':'validada'):'sin acceso'}</p>
}
describe('Sesión offline acotada', () => {
  it('no guarda tokens y expira después de 24 horas, conserva permisos de campo', () => {
    const p = perfil('tecnico', {modulos_habilitados:['mis_formularios','usuarios']})
    guardarPerfilLocal(p, 1000)
    expect(leerPerfilLocal(1001)?.modulos_habilitados).toEqual(['mis_formularios'])
    expect(leerPerfilLocal(1000 + VIGENCIA_OFFLINE_MS)).toBeNull()
    expect(leerPerfilLocal(999)).toBeNull()
    expect(localStorage.getItem('acma.perfil-campo.v1')).not.toContain(TOKENS.access_token + '"')
    guardarPerfilLocal(perfil('superadmin'),1000)
    expect(leerPerfilLocal(1001)).toBeNull()
  })
  it('reabre con sesión previamente validada y reconecta con autorización nueva', async () => {
    const p = perfil('tecnico')
    guardarPerfilLocal(p)
    vi.spyOn(navigator,'onLine','get').mockReturnValue(false)
    vi.spyOn(globalThis,'fetch').mockRejectedValue(new TypeError('sin red'))
    render(<AuthProvider><Estado/></AuthProvider>)
    await screen.findByText('Persona Prueba local')
    vi.spyOn(navigator,'onLine','get').mockReturnValue(true)
    simularApi({
      'POST /api/auth/refresh':()=>({json:TOKENS}),
      'GET /api/auth/yo':()=>({json:p}),
      'GET /api/sync/catalogos':()=>({json:{servidor_at:new Date().toISOString()}}),
      'GET /api/formularios/mis-formularios':()=>({json:[]}),
    })
    window.dispatchEvent(new Event('online'))
    await screen.findByText('Persona Prueba validada')
  })
  it('recupera formulario, borrador y evidencia local tras perder red', async () => {
    const f = {id:'f1',nombre:'Servicio',tipo:'libre',esquema_json:{secciones:[]}}
    simularApi({'GET /api/formularios/mis-formularios':()=>({json:[{formulario:f,en_progreso:[],enviados:0}]})})
    await cargarMisFormularios()
    syncEngine.simularSinConexion(true)
    expect((await obtenerFormulario('f1')).nombre).toBe('Servicio')
    const r = await transporteHibrido.crear('f1','independiente',{})
    await transporteHibrido.guardar(r.id,{actividad:'Revisión'})
    await transporteHibrido.subirEvidencia(r.id,{archivo:new Blob(['foto'],{type:'image/jpeg'}),nombre:'foto.jpg',campoClave:'fotos'})
    expect((await cargarMisFormularios())[0]?.en_progreso[0]?.id).toBe(r.id)
    expect((await obtenerRespuesta(r.id)).respuestas_json).toEqual({actividad:'Revisión'})
    expect(await obtenerEvidencias(r.id)).toHaveLength(1)
    const enviada = await transporteHibrido.enviar(r.id)
    expect(enviada.pendiente_sync).toBe(true)
    expect(await baseLocal.evidencias_pendientes.count()).toBe(1)
  })
  it('sube evidencias antes de finalizar el formulario pendiente', async () => {
    syncEngine.simularSinConexion(true)
    const r=await transporteHibrido.crear('f1','independiente',{})
    await transporteHibrido.guardar(r.id,{actividad:'Revisión'})
    await transporteHibrido.subirEvidencia(r.id,{archivo:new Blob(['foto'],{type:'image/jpeg'}),nombre:'foto.jpg',campoClave:'fotos'})
    await transporteHibrido.enviar(r.id)
    const eventos:string[]=[]
    simularApi({
      'POST /api/sync/mutaciones':cuerpo=>({json:(cuerpo as {mutaciones:{tipo:string;id_cliente:string}[]}).mutaciones.map(m=>{eventos.push(m.tipo);return {id_cliente:m.id_cliente,resultado:'aplicada',entidad_id:'remoto'}})}),
      'POST /api/sync/evidencias/iniciar':()=>{eventos.push('evidencia');return {json:{estado:'existente',evidencia_id:'e1',subir_a:null}}},
    })
    syncEngine.simularSinConexion(false)
    await syncEngine.procesar()
    await syncEngine.procesar()
    await waitFor(()=>expect(eventos).toEqual(['guardar_respuesta','evidencia','enviar_respuesta']))
  })
})


it('la visibilidad del asistente se conserva por usuario en el dispositivo', async () => {
  const { leerAsistenteVisible, guardarAsistenteVisible } = await import('../src/services/asistenteBurbuja')
  guardarAsistenteVisible('cuenta-prueba-1', false)
  expect(leerAsistenteVisible('cuenta-prueba-1')).toBe(false)
  expect(leerAsistenteVisible('cuenta-prueba-2')).toBe(true)
  guardarAsistenteVisible('cuenta-prueba-1', true)
  expect(leerAsistenteVisible('cuenta-prueba-1')).toBe(true)
})
