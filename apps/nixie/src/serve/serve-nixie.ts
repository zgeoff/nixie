import { join } from 'node:path';
import type { HTTPTransport } from '@heynixie/http-surface';
import type { Clock } from '@heynixie/kernel';

export interface NixieServePlan {
  readonly api: Pick<HTTPTransport, 'answerRequest'>;

  // Opens the store for the readiness check, and throws when it can't be read.
  readonly readHeadSeq: () => Promise<number>;

  // Times the readiness check.
  readonly clock: Clock;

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
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: plan.port,

    // A live stream can sit quiet longer than Bun's 10 s default.
    idleTimeout: 0,
    fetch: (request) => answerRequest(plan, request),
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

  // Each answers one status word with v1's status codes, so a probe written for v1 still reads it.
  if (pathname === '/health/live') {
    return Response.json({ status: 'ready' });
  }

  if (pathname === '/health/ready') {
    return readReadiness(plan);
  }

  const webDir = plan.webDir;

  if (webDir === undefined) {
    return new Response('this nixie serves no web client; set NIXIE_WEB_DIR to its build folder', {
      status: 404,
    });
  }

  // The path of a parsed URL starts at the root and holds no climbing segment, so the file is always
  // inside the web folder. A decoded path could climb out of it.
  const asset = Bun.file(join(webDir, pathname));
  const exists = pathname === '/' ? false : await asset.exists();

  if (exists) {
    return new Response(asset);
  }

  // Every other path is a page of the client, which its router draws.
  const page = Bun.file(join(webDir, 'index.html'));

  const isBuilt = await page.exists();

  // Bun answers a missing file with an empty 404, which reads as a wrong address.
  if (!isBuilt) {
    return new Response(
      'the folder in NIXIE_WEB_DIR has no index.html; set NIXIE_WEB_DIR to the build folder of the web client',
      { status: 500, headers: { 'cache-control': 'no-store' } },
    );
  }

  return new Response(page, { headers: { 'cache-control': 'no-store' } });
}

// A store read that takes longer than this answers unready, as v1's health check did.
const READINESS_TIMEOUT_MS = 2000;

async function readReadiness(plan: NixieServePlan): Promise<Response> {
  const timer = new AbortController();

  try {
    const outcome = await Promise.race([
      plan.readHeadSeq().then(() => 'read' as const),
      plan.clock.sleep(READINESS_TIMEOUT_MS, timer.signal).then(() => 'waited' as const),
    ]);

    if (outcome === 'waited') {
      return Response.json({ status: 'unready' }, { status: 503 });
    }

    return Response.json({ status: 'ready' });
  } catch {
    return Response.json({ status: 'unready' }, { status: 503 });
  } finally {
    timer.abort();
  }
}
