import { timingSafeEqual } from 'node:crypto';

export function authorized(header, secret) {
  const a = Buffer.from(typeof header === 'string' ? header : '');
  const b = Buffer.from('Bearer ' + secret);
  return secret.length >= 32 && a.length === b.length && timingSafeEqual(a, b);
}
export function validMessage(body) {
  return body && typeof body.telefono === 'string' && /^\+[1-9]\d{7,14}$/.test(body.telefono)
    && typeof body.texto === 'string' && body.texto.trim().length > 0 && body.texto.length <= 4096;
}
export function result(status, code, id = '') {
  return { estado: status, codigo_error: code, mensaje_id: id };
}
