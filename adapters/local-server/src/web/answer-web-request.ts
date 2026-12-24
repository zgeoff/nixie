import { SIGN_IN_RETURN_PATH } from '@heynixie/http-surface';
import type { AcceptSocket } from '@heynixie/http-surface';
import { guardBody } from '@heynixie/logger';
import { PAGE_HEADERS } from '../constants.ts';
import type { AttachedParts } from '../types.ts';
import { readClientFile } from './read-client-file.ts';

interface WebParts {
  // Null while the host starts, and once it stops.
  readonly parts: AttachedParts | null;
  readonly webDir: string | null;

  // Hears why an answer of the API was cut off after its headers went out.
  readonly onFault: (error: unknown) => void;
}

// Answers the API at /rpc and the web client's build on the same origin, and health to anybody in one
// status word. Null once accept has turned a request into a socket.
export async function answerWebRequest(
  web: WebParts,
  request: Request,
  accept: AcceptSocket,
): Promise<Response | null> {
  const url = URL.parse(request.url);

  // Bun builds the address from the Host header, which a client can fill with anything.
  if (url === null) {
    return new Response(null, { status: 400, headers: PAGE_HEADERS });
  }

  const pathname = url.pathname;

  if (pathname === '/health/live') {
    return Response.json({ status: 'ready' });
  }

  if (pathname === '/health/ready') {
    const status = web.parts?.health.readStatus() ?? 'unready';

    return Response.json({ status }, { status: status === 'unready' ? 503 : 200 });
  }

  if (pathname === '/rpc' || pathname.startsWith('/rpc/')) {
    const transport = web.parts?.web ?? null;

    if (transport === null) {
      return Response.json({ status: 'unready' }, { status: 503 });
    }

    if (request.headers.get('upgrade')?.toLowerCase() === 'websocket') {
      const refusal = await transport.answerConnection(request, accept);

      return refusal === null ? null : guardBody(refusal, web.onFault);
    }

    const answer = await transport.answerRequest(request);

    return guardBody(answer, web.onFault);
  }

  if (web.parts === null) {
    return new Response('nixie is starting or stopping; try again in a moment', {
      status: 503,
      headers: { ...PAGE_HEADERS, 'retry-after': '1' },
    });
  }

  // Only a transport that serves features has a sign-in to come back to.
  if (pathname === SIGN_IN_RETURN_PATH && web.parts.web !== null) {
    return web.parts.web.answerRequest(request);
  }

  if (web.webDir === null) {
    return new Response('this nixie serves no web client; set NIXIE_WEB_DIR to its build folder', {
      status: 404,
      headers: PAGE_HEADERS,
    });
  }

  const file = await readClientFile(web.webDir, pathname);

  if (file.kind === 'asset') {
    return new Response(file.file, { headers: { 'cache-control': file.cacheControl } });
  }

  if (file.kind === 'too-long') {
    return new Response('the address of this file is too long', {
      status: 414,
      headers: PAGE_HEADERS,
    });
  }

  // Bun answers a missing file with an empty 404, which reads as a wrong address.
  if (file.kind === 'no-page') {
    return new Response(
      'the folder in NIXIE_WEB_DIR has no index.html; set NIXIE_WEB_DIR to the build folder of the web client',
      { status: 500, headers: PAGE_HEADERS },
    );
  }

  return new Response(file.file, { headers: PAGE_HEADERS });
}
