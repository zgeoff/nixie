import { join, sep } from 'node:path';
import type { ContractClient, LinkFetch } from '@heynixie/contract';
import { buildRPCLink, clientHeaderName } from '@heynixie/contract';
import { ORPCError, createORPCClient } from '@orpc/client';
import { googleReturnPath, handleGoogleReturn } from './handle-google-return';

export interface WebFetchOptions {
  readonly apiURL: string;

  readonly fetch: LinkFetch;

  readonly clientDir: string;
  readonly startFetch: (request: Request) => Promise<Response> | Response;
}

export function makeWebFetch(options: WebFetchOptions) {
  const probe = buildProbeClient(options.apiURL, options.fetch);

  return async (request: Request): Promise<Response> => {
    const pathname = new URL(request.url).pathname;

    if (pathname === '/health/live') {
      return Response.json({ status: 'live' });
    }

    if (pathname === '/health/ready') {
      return checkReadiness(probe);
    }

    if (pathname === googleReturnPath && request.method === 'GET') {
      return handleGoogleReturn(options.apiURL, options.fetch, request);
    }

    const asset = await readBrowserAsset(options.clientDir, pathname);

    if (asset !== undefined) {
      return asset;
    }

    const page = await options.startFetch(request);

    if (pathname === '/device') {
      return toDeviceResponse(page);
    }

    return toPrivateResponse(page);
  };
}

function buildProbeClient(apiURL: string, send: LinkFetch): ContractClient {
  return createORPCClient<ContractClient>(
    buildRPCLink({ baseURL: apiURL, fetch: send, headers: { [clientHeaderName]: 'web' } }),
  );
}

async function checkReadiness(probe: ContractClient): Promise<Response> {
  const reachable = await probeAPI(probe);

  return reachable
    ? Response.json({ status: 'ready' })
    : Response.json({ status: 'unready', unready: ['api'] }, { status: 503 });
}

// The API answers a call with no session with its typed refusal, which shows that it is up and
// speaks the contract.
async function probeAPI(probe: ContractClient): Promise<boolean> {
  try {
    await probe.sessions.list(undefined, { signal: AbortSignal.timeout(2000) });

    return true;
  } catch (error) {
    return error instanceof ORPCError && error.code === 'UNAUTHORIZED';
  }
}

// These names carry no hash, so the browser keeps each file for an hour only, and an installed
// app picks up a changed manifest or icon.
const publicPaths = new Set([
  '/manifest.webmanifest',
  '/service-worker.js',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon-maskable-512.png',
]);

// The URL parser removes dot segments, and the prefix check refuses any path that still escapes
// the assets folder.
function readBrowserAsset(
  clientDir: string,
  pathname: string,
): Promise<Response | undefined> | undefined {
  if (pathname === '/voice/audio.js' || pathname === '/voice/create-interrupt-detector.js') {
    return readAsset(join(clientDir, pathname), 'no-cache');
  }

  if (publicPaths.has(pathname)) {
    return readAsset(join(clientDir, pathname), 'public, max-age=3600');
  }

  const path = join(clientDir, pathname);

  if (!pathname.startsWith('/assets/') || !path.startsWith(join(clientDir, 'assets') + sep)) {
    return undefined;
  }

  return readAsset(path, 'public, max-age=31536000, immutable');
}

async function readAsset(path: string, cacheControl: string): Promise<Response | undefined> {
  const file = Bun.file(path);

  const exists = await file.exists();

  return exists ? new Response(file, { headers: { 'cache-control': cacheControl } }) : undefined;
}

// The device page runs on a screen in a shared room: it loads its own files only, talks to nixie
// alone, and no other page may frame it. Its frames hold pages of its own origin only, so a page
// cannot navigate itself elsewhere. Its inline scripts are Start's hydration data and the theme.
const deviceContentSecurityPolicy = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob:",
  "connect-src 'self'",
  "frame-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

function toDeviceResponse(response: Response): Response {
  const page = toPrivateResponse(response);

  page.headers.set('content-security-policy', deviceContentSecurityPolicy);

  return page;
}

// The app can open Device view without loading another document, including during a call.
// Its frames load device pages from this origin and inline mail on approval cards.
const privateContentSecurityPolicy = "frame-ancestors 'none'; frame-src about: 'self'";

// A rendered page holds the conversation of the session that asked for it, so no cache between the
// browser and the web server may keep it or serve it to another browser.
// The computer page passes a person's keys to a real desktop, so no page may be framed.
function toPrivateResponse(response: Response): Response {
  const headers = new Headers(response.headers);

  headers.set('cache-control', 'private, no-store');
  headers.append('vary', 'cookie');
  headers.set('content-security-policy', privateContentSecurityPolicy);
  headers.set('x-frame-options', 'DENY');

  return new Response(response.body, {
    headers,
    status: response.status,
    statusText: response.statusText,
  });
}
