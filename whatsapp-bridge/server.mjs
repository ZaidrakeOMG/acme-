import { createServer } from 'node:http';
import { mkdir, access } from 'node:fs/promises';
import { join } from 'node:path';
import makeWASocket, { DisconnectReason, useMultiFileAuthState } from '@whiskeysockets/baileys';
import pino from 'pino';
import QRCode from 'qrcode';
import { authorized, validMessage, result } from './protocol.mjs';

process.umask(0o077);
const secret = process.env.BRIDGE_TOKEN || '';
if (secret.length < 32) throw Error('BRIDGE_TOKEN must have at least 32 characters');
const dir = process.env.AUTH_DIR || '/data';
await mkdir(dir, { recursive: true, mode: 0o700 });
const logger = pino({ level: 'silent' });
let socket, phase = 'desconectado', qr = null, starting = false, timer = null, busy = false;
let attempts = 0, generation = 0, qrUntil = 0;
function reconnect() {
  if (timer || attempts >= 6) return;
  timer = setTimeout(() => { timer = null; void connect(); }, Math.min(60000, 2000 * 2 ** attempts++));
}
async function connect() {
  if (starting || socket || phase === 'conectado') return;
  starting = true;
  phase = 'conectando';
  qr = null;
  try {
    const { state, saveCreds } = await useMultiFileAuthState(dir);
    const current = makeWASocket({ auth: state, logger, syncFullHistory: false,
      markOnlineOnConnect: false, printQRInTerminal: false });
    socket = current;
    const g = ++generation;
    current.ev.on('creds.update', () => { void saveCreds().catch(() => { phase = 'error_sesion'; }); });
    current.ev.on('connection.update', async update => {
      if (g !== generation || socket !== current) return;
      if (update.qr) {
        const image = await QRCode.toDataURL(update.qr, { width: 320, margin: 2 }).catch(() => null);
        if (g === generation && socket === current && phase !== 'conectado') {
          qr = image; qrUntil = Date.now() + 45000; phase = 'esperando_qr';
        }
      }
      if (update.connection === 'open') {
        qr = null; phase = 'conectado'; attempts = 0;
      } else if (update.connection === 'close') {
        qr = null; socket = null; generation++;
        const code = update.lastDisconnect?.error?.output?.statusCode;
        if (code === DisconnectReason.loggedOut || code === DisconnectReason.connectionReplaced) {
          phase = 'sesion_revocada';
        } else {
          phase = 'desconectado'; reconnect();
        }
      }
    });
  } catch { phase = 'error_sesion'; socket = null; reconnect(); }
  finally { starting = false; }
}
function send(res, code, data) {
  res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff' });
  res.end(JSON.stringify(data));
}
async function read(req) {
  let size = 0; const chunks = [];
  for await (const part of req) {
    size += part.length;
    if (size > 24000) throw Error('too large');
    chunks.push(part);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
const server = createServer(async (req, res) => {
  if (!authorized(req.headers.authorization, secret)) return send(res, 401, { error: 'NO_AUTORIZADO' });
  const route = req.url;
  if (req.method === 'GET' && route === '/status') return send(res, 200, {
    estado: phase, qr: phase === 'esperando_qr' && Date.now() < qrUntil ? qr : null
  });
  if (req.method === 'POST' && route === '/connect') {
    if (phase === 'sesion_revocada') return send(res, 409, { estado: phase, qr: null });
    if (timer) { clearTimeout(timer); timer = null; }
    attempts = 0; void connect();
    return send(res, 200, { estado: phase, qr: null });
  }
  if (req.method !== 'POST' || route !== '/send') return send(res, 404, { error: 'NO_ENCONTRADO' });
  let body;
  try { body = await read(req); } catch { return send(res, 400, result('rechazado_por_proveedor', 'CUERPO_INVALIDO')); }
  if (!validMessage(body)) return send(res, 400, result('rechazado_por_proveedor', 'DESTINO_O_TEXTO_INVALIDO'));
  if (!socket || phase !== 'conectado') return send(res, 503, result('fallido', 'WHATSAPP_DESCONECTADO'));
  if (busy) return send(res, 429, result('fallido', 'OCUPADO'));
  busy = true;
  try {
    const current = socket;
    const [contact] = await current.onWhatsApp(body.telefono.slice(1));
    if (!contact?.exists || !contact.jid) return send(res, 422, result('rechazado_por_proveedor', 'NUMERO_NO_REGISTRADO'));
    if (current !== socket || phase !== 'conectado') return send(res, 503, result('fallido', 'WHATSAPP_DESCONECTADO'));
    const sent = await current.sendMessage(contact.jid, { text: body.texto });
    if (!sent?.key?.id) return send(res, 502, result('rechazado_por_proveedor', 'RESULTADO_INCIERTO'));
    return send(res, 200, result('enviado', '', sent.key.id));
  } catch { return send(res, 502, result('rechazado_por_proveedor', 'RESULTADO_INCIERTO')); }
  finally { busy = false; }
});
server.requestTimeout = 30000;
server.listen(Number(process.env.PORT || 8080), '::');
try { await access(join(dir, 'creds.json')); void connect(); } catch { /* first link is explicit */ }
