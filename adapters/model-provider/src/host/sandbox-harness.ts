import type { Harness, SendOut } from '@heynixie/agent';
import { GUEST_TOOL_PORT } from '@heynixie/sandbox';
import type { Clock } from '@zgeoff/std';
import type { ProviderProfile } from '../types.ts';
import { sandboxModelProvider } from './sandbox-model-provider.ts';
import type { GuestChannel } from './sandbox-model-provider.ts';

export interface SandboxHarnessPlan {
  readonly clock: Clock;

  // Starts a fresh guest process in the sandbox of this key.
  readonly startGuest: (key: string) => Promise<GuestChannel>;

  // Where a guest finds its one port. The sandbox's own loopback when left out.
  readonly guestURL?: () => string;
}

export interface SandboxHarness {
  readonly harness: Harness<ProviderProfile>;

  // Give it to the kind of sandbox the guests run in.
  readonly answer: (key: string | null, request: Request) => Promise<Response>;
}

interface OpenRequest {
  readonly key: string;
  readonly base: URL;
  readonly send: SendOut;
}

// These describe only the guest's own connection to nixie.
const GUEST_ONLY = new Set([
  'connection',
  'content-length',
  'host',
  'keep-alive',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
]);

// fetch has already undone the body's encoding and framing.
const UNDONE = new Set(['content-encoding', 'content-length', 'transfer-encoding']);

// Runs each model request in a fresh guest. The request has a random ID for as long as it is open,
// which the guest puts first in the path it asks for, and that ID alone finds where it may go.
export function sandboxHarness(plan: SandboxHarnessPlan): SandboxHarness {
  const open = new Map<string, OpenRequest>();

  return {
    harness: (profile, send) => ({
      async *stream(request, signal) {
        const id = crypto.randomUUID();

        const base = new URL(profile.baseURL);

        const path = base.pathname.replace(/\/+$/u, '');

        open.set(id, { key: request.cacheKey, base, send });

        try {
          yield* sandboxModelProvider({
            profile: {
              ...profile,

              // Read as the request goes to the guest, whose sandbox is awake by then.
              get baseURL() {
                return `${plan.guestURL?.() ?? `http://127.0.0.1:${String(GUEST_TOOL_PORT)}`}/${id}${path}`;
              },
            },
            clock: plan.clock,
            startGuest: () => plan.startGuest(request.cacheKey),
          }).stream(request, signal);
        } finally {
          open.delete(id);
        }
      },
    }),
    answer: async (key, request) => {
      const url = new URL(request.url);

      const [, id = '', ...rest] = url.pathname.split('/');
      const found = open.get(id);
      const pathname = `/${rest.join('/')}`;

      // A sandbox reaches only what its own open request goes to.
      if (found === undefined || found.key !== key || !isUnder(pathname, found.base)) {
        return new Response('nixie has no open request for this', { status: 403 });
      }

      try {
        const reply = await found.send(`${found.base.origin}${pathname}${url.search}`, {
          method: request.method,
          headers: pickHeaders(request.headers, GUEST_ONLY),
          body: request.body === null ? null : await request.arrayBuffer(),
          signal: request.signal,
          redirect: 'manual',
        });

        return new Response(reply.body, {
          status: reply.status,
          headers: pickHeaders(reply.headers, UNDONE),
        });
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);

        return new Response(reason, { status: 502 });
      }
    },
  };
}

function isUnder(pathname: string, base: URL): boolean {
  const path = base.pathname.replace(/\/+$/u, '');

  return path === '' || pathname === path || pathname.startsWith(`${path}/`);
}

function pickHeaders(headers: Headers, dropped: ReadonlySet<string>): Headers {
  return new Headers([...headers].filter(([name]) => !dropped.has(name)));
}
