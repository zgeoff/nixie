import { join, normalize, sep } from 'node:path';
import type { Health } from '@heynixie/kernel';
import { CONNECT_PATH } from '../transport/connections/create-connection-route.ts';
import type { ConnectionData, HTTPTransport } from '../transport/types.ts';

export interface NixieServePlan {
  readonly api: Pick<HTTPTransport, 'answerRequest' | 'openConnection' | 'websocket'>;

  // The folder of the web client's build. Unset, nixie serves the API alone.
  readonly webDir?: string;

  readonly readHealth: () => Promise<Health>;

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

  if (pathname === '/health') {
    return answerHealth(plan);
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

const FAILS_IN_A_ROW = 3;

// Says no more than whether nixie works, because anyone on this machine may ask. Work that keeps failing
// answers 200 as degraded: a restart wouldn't mend an outside service.
async function answerHealth(plan: NixieServePlan): Promise<Response> {
  try {
    const health = await plan.readHealth();

    const isDegraded = health.failing.some((worker) => worker.times >= FAILS_IN_A_ROW);

    return Response.json({ status: isDegraded ? 'degraded' : 'ready' });
  } catch {
    return Response.json({ status: 'unready' }, { status: 503 });
  }
}
