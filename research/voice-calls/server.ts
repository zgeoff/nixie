import { openGrok, type Call } from './grok';

const key = (await Bun.stdin.text()).trim();
if (!key) throw new Error('Pipe the speech API key to the server on stdin.');
const port = 27465;
const local = 'http://127.0.0.1:' + port;
const origin = process.env.TRIAL_ORIGIN ?? local;
const user = process.env.TRIAL_USER;
if (origin !== local && (!user || new URL(origin).protocol !== 'https:'))
  throw new Error('Set an HTTPS origin and the allowed login for the private proxy.');
let active = false;
let remaining = process.env.TRIAL_SINGLE_CALL === '1' ? 1 : 5;
const files = new Map([
  ['/', 'index.html'],
  ['/call.js', 'call.js'],
  ['/audio.js', 'audio.js'],
  ['/interrupt.js', 'interrupt.js'],
]);
const server = Bun.serve<{ call: Call | null }>({
  hostname: '127.0.0.1',
  port,
  fetch(req, server) {
    const path = new URL(req.url).pathname;
    if (
      req.method !== 'GET' ||
      req.headers.get('host') !== new URL(origin).host ||
      (origin !== local && req.headers.get('tailscale-user-login') !== user)
    )
      return new Response(null, { status: 403 });
    const file = files.get(path);
    if (file)
      return new Response(Bun.file(import.meta.dir + '/' + file), {
        headers: {
          'Cache-Control': 'no-store',
          'Referrer-Policy': 'no-referrer',
          'Content-Security-Policy':
            "default-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'; object-src 'none'; connect-src 'self' " +
            origin.replace(/^http/, 'ws'),
        },
      });
    if (path !== '/call' || req.headers.get('origin') !== origin)
      return new Response(null, { status: 403 });
    if (active || remaining === 0) return new Response(null, { status: 409 });
    if (server.upgrade(req, { data: { call: null } })) {
      active = true;
      remaining--;
      return;
    }
    return new Response(null, { status: 400 });
  },
  websocket: {
    maxPayloadLength: 960,
    idleTimeout: 20,
    open(ws) {
      ws.data.call = openGrok(key, ws);
    },
    message(ws, data) {
      if (data === 'overlap' || data === 'quiet' || data === 'drained') {
        ws.data.call?.signal(data);
        return;
      }
      if (typeof data === 'string' || data.length !== 960) {
        ws.close();
        return;
      }
      ws.data.call?.send(data);
    },
    close(ws) {
      ws.data.call?.close();
      active = false;
    },
  },
});
console.log('Voice trial listening on port', server.port);
setTimeout(async () => {
  await server.stop(true);
  process.exit(0);
}, 3600000);
