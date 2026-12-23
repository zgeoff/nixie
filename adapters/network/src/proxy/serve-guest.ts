import { isUtf8 } from 'node:buffer';
import type { Socket } from 'node:net';
import type { FindAddressRefusal } from '../address/types.ts';
import type { NetworkOptions } from '../types.ts';
import { answerScanCall } from './answer-scan-call.ts';
import { buildForwardHead } from './build-forward-head.ts';
import { connectChecked } from './connect-checked.ts';
import type { ByteBudget } from './create-byte-budget.ts';
import { createSocketReader } from './create-socket-reader.ts';
import type { SocketReader } from './create-socket-reader.ts';
import { parseProxyHead } from './parse-proxy-head.ts';
import { parseProxyTarget } from './parse-proxy-target.ts';
import type { ProxyTarget } from './parse-proxy-target.ts';
import { pickBodyLength } from './pick-body-length.ts';
import { readScanRefusal } from './read-scan-refusal.ts';
import type { GuestProxyOptions, ProxyHead, ProxyRefusal, ScannedRequest } from './types.ts';

export interface ServedProxy extends GuestProxyOptions {
  readonly findRefusal: FindAddressRefusal;
  readonly resolveHost: NetworkOptions['resolveHost'];

  // What a body's bytes count against. The connection gives them back once it is served.
  readonly budget: ByteBudget;
}

const MAX_HEAD_BYTES = 64 * 1024;
const SCAN_PATH = '/scan';

// Serves one connection of a guest: a plain request, a tunnel, or a call that asks for a scan. It
// takes one request, because a second could leave unscanned.
export async function serveGuest(socket: Socket, proxy: ServedProxy): Promise<void> {
  const client = { socket, reader: createSocketReader(socket) };

  const bytes = await client.reader.readUntil('\r\n\r\n', MAX_HEAD_BYTES);

  if (bytes === null) {
    socket.destroy();

    return;
  }

  const head = parseProxyHead(bytes.toString('latin1'));

  if (head === null) {
    refuse(client, { status: '400 Bad Request', reason: 'the request is malformed' });

    return;
  }

  if (proxy.canTunnel && head.method === 'POST' && head.target === SCAN_PATH) {
    await serveScanCall(client, head, proxy);

    return;
  }

  const target = parseProxyTarget(head.method, head.target);

  if (target === null) {
    refuse(client, { status: '400 Bad Request', reason: 'the request names no host' });

    return;
  }

  const serve = head.method === 'CONNECT' ? serveTunnel : serveRequest;

  await serve(client, { head, target }, proxy);
}

// One connection of a guest, and what reads it.
interface GuestCall {
  readonly socket: Socket;
  readonly reader: SocketReader;
}

function refuse(client: GuestCall, refusal: ProxyRefusal): void {
  respond(client, refusal.status, 'text/plain', refusal.reason);
}

function respond(client: GuestCall, status: string, type: string, body: string): void {
  const lines = [
    `HTTP/1.1 ${status}`,
    `Content-Type: ${type}`,
    `Content-Length: ${String(Buffer.byteLength(body))}`,
    'Connection: close',
  ];

  client.reader.release();
  client.socket.end(`${lines.join('\r\n')}\r\n\r\n${body}`);
  client.socket.resume();
}

// A scanned request arrives as JSON, where one byte can take six.
const MAX_SCAN_CALL_BYTES = 7 * 1024 * 1024;

async function serveScanCall(
  client: GuestCall,
  head: ProxyHead,
  proxy: ServedProxy,
): Promise<void> {
  const body = await readBody(client, head, proxy.budget, MAX_SCAN_CALL_BYTES);

  if (body !== null) {
    const answer = answerScanCall(proxy.scan, body);

    respond(client, answer.status, 'application/json', answer.body);
  }
}

// The whole body, which the proxy holds until the scan passes. Null once it refused the request.
async function readBody(
  client: GuestCall,
  head: ProxyHead,
  budget: ServedProxy['budget'],
  limitBytes?: number,
): Promise<Buffer | null> {
  const length = pickBodyLength(head.headers, limitBytes);

  if (typeof length === 'object') {
    refuse(client, length);

    return null;
  }

  if (budget.take(length) === null) {
    refuse(client, {
      status: '503 Service Unavailable',
      reason: 'the proxy holds too much already',
    });

    return null;
  }

  if (head.headers.some((header) => header.name === 'expect')) {
    client.socket.write('HTTP/1.1 100 Continue\r\n\r\n');
  }

  const body = await client.reader.readBytes(length);

  if (body === null) {
    client.socket.destroy();
  }

  return body;
}

interface AskedSite {
  readonly head: ProxyHead;
  readonly target: ProxyTarget;
}

async function serveTunnel(client: GuestCall, asked: AskedSite, proxy: ServedProxy): Promise<void> {
  if (!proxy.canTunnel) {
    refuse(client, {
      status: '403 Forbidden',
      reason: 'an encrypted tunnel cannot be scanned for a secret',
    });

    return;
  }

  const site = await openSite(client, asked.target, proxy, {
    url: asked.target.url,

    // As the guest wrote it, because the site's name can hide a value that was written out here.
    headers: `CONNECT ${asked.head.target}`,
    body: '',
    isPage: true,
  });

  if (site !== null) {
    client.socket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
    site.write(client.reader.release());
    client.socket.pipe(site);
    site.pipe(client.socket);
  }
}

// The connection to the site, once the scan passed and the address was checked. Null once it
// refused the guest.
async function openSite(
  client: GuestCall,
  target: ProxyTarget,
  proxy: ServedProxy,
  request: ScannedRequest,
): Promise<Socket | null> {
  const refusal = readScanRefusal(proxy.scan, request);

  if (refusal !== null) {
    refuse(client, refusal);

    return null;
  }

  const site = await connectChecked(client.socket, target, proxy);

  if ('reason' in site) {
    refuse(client, site);

    return null;
  }

  return site;
}

async function serveRequest(
  client: GuestCall,
  asked: AskedSite,
  proxy: ServedProxy,
): Promise<void> {
  const body = await readBody(client, asked.head, proxy.budget);

  if (body === null) {
    return;
  }

  const sent = buildForwardHead(asked.head, asked.target);

  // The head as the site gets it, because reading the address can change how it is written.
  const site = await openSite(client, asked.target, proxy, {
    url: asked.target.url,
    headers: toText(Buffer.from(sent, 'latin1')),
    body: toText(body),
    isPage: proxy.canTunnel,
  });

  if (site === null) {
    return;
  }

  site.write(sent, 'latin1');
  site.write(body);
  site.pipe(client.socket);

  // Heard, so that a guest that leaves closes its site's connection, and never forwarded.
  client.reader.release();
  client.socket.resume();
}

// The bytes as UTF-8. A site can read bytes that are no UTF-8 as latin1, which is how a program writes
// a header, so the scan then gets both. No
// value runs over the zero byte between them.
function toText(bytes: Buffer): string {
  const text = bytes.toString('utf8');

  return isUtf8(bytes) ? text : `${text}\0${bytes.toString('latin1')}`;
}
