import { join, normalize, sep } from 'node:path';
import { CONNECT_PATH } from '../transport/connections/create-connection-route.ts';
import type { ConnectionData, HTTPTransport } from '../transport/types.ts';

export interface NixieServePlan {
  readonly api: Pick<HTTPTransport, 'answerRequest' | 'openConnection' | 'websocket'>;

  // The folder of the web client's build. Unset, nixie serves the API alone.
  readonly webDir?: string;

  // 0 picks a free port.
  readonly port: number;
}

export interface NixieServer {
  readonly url: string;
  readonly stop: () => Promise<void>;
}

// Serves the API at /rpc and the web client's build on the same origin, on loopback only: passkeys,
// the client lock and limits on wrong tokens are not ported, so nothing outside the machine may reach it.
export function serveNixie(plan: NixieServePlan): NixieServer {
  const server = Bun.serve<ConnectionData>({
    hostname: '127.0.0.1',
    port: plan.port,

    // A live stream can sit quiet longer than Bun's 10 s default.
    idleTimeout: 0,
    fetch: (request, bun) =>
      new URL(request.url).pathname.startsWith(CONNECT_PATH)
        ? plan.api.openConnection(request, bun)
        : answerRequest(plan, request),
    websocket: plan.api.websocket,
  });

  return {
    url: `http://127.0.0.1:${String(server.port)}`,
    stop: () => server.stop(true),
  };
}

async function answerRequest(plan: NixieServePlan, request: Request): Promise<Response> {
  const pathname = new URL(request.url).pathname;

  if (pathname === '/rpc' || pathname.startsWith('/rpc/')) {
    return plan.api.answerRequest(request);
  }

  const webDir = plan.webDir;

  if (webDir === undefined) {
    return new Response('this nixie serves no web client; set NIXIE_WEB_DIR to its build folder', {
      status: 404,
    });
  }

  const path = normalize(join(webDir, pathname));
  const asset = Bun.file(path);
  const isInside = path.startsWith(join(webDir, sep)) && pathname !== '/';
  const exists = isInside ? await asset.exists() : false;

  if (exists) {
    return new Response(asset);
  }

  // Every other path is a page of the client, which its router draws.
  return new Response(Bun.file(join(webDir, 'index.html')), {
    headers: { 'cache-control': 'no-store' },
  });
}
