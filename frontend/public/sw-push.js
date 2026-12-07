// Push web: título y resumen del servidor, nunca HTML ni navegación externa.
self.addEventListener('push', (evento) => {
  let carga = {}
  try { carga = evento.data ? evento.data.json() : {} } catch { /* aviso genérico */ }
  const titulo = typeof carga.titulo === 'string' && carga.titulo ? carga.titulo : 'ACMA'
  const cuerpo = typeof carga.cuerpo === 'string' && carga.cuerpo ? carga.cuerpo : 'Tienes un nuevo aviso. Abre ACMA.'
  evento.waitUntil(Promise.all([
    self.registration.showNotification(titulo, { body: cuerpo, icon: '/icono-192.png', badge: '/icono-192.png', data: carga.datos || {} }),
    self.clients.matchAll({type: 'window', includeUncontrolled: true}).then(lista => lista.forEach(c => c.postMessage({tipo: 'acma:aviso'}))),
  ]))
})
self.addEventListener('notificationclick', (evento) => {
  evento.notification.close()
  let url = new URL('/notificaciones', self.location.origin)
  try {
    const destino = new URL(evento.notification.data?.url || '/notificaciones', self.location.origin)
    if (destino.origin === self.location.origin && !destino.pathname.startsWith('/api/')) url = destino
  } catch { /* bandeja por defecto */ }
  evento.waitUntil(self.clients.openWindow(url.href))
})
