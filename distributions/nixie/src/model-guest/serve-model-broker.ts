import { lstat, unlink } from 'node:fs/promises';
import { createConnection } from 'node:net';
import type { ProviderProfile, SendRequest } from '@heynixie/model-provider';
import { makeBrokerSend } from '@heynixie/model-provider';
import { isRecord } from '@zgeoff/std';

export interface ModelBrokerPlan {
  readonly profile: ProviderProfile;
  readonly readSecret: () => Promise<string>;
  readonly send: SendRequest;

  // the host socket that each model guest's tool route reaches
  readonly socketPath: string;
}

export interface ModelBroker {
  readonly stop: () => Promise<void>;
}

// The host end of a model guest's tool route. A guest request names only a path, which goes to the
// profile's own origin through the provider's broker, so the guest never holds the credential and
// reaches no other host.
export async function serveModelBroker(plan: ModelBrokerPlan): Promise<ModelBroker> {
  await removeStaleSocket(plan.socketPath);

  const origin = new URL(plan.profile.baseURL).origin;

  const brokerSend = makeBrokerSend({
    profile: plan.profile,
    readSecret: plan.readSecret,
    send: plan.send,
  });

  const server = Bun.serve({
    unix: plan.socketPath,

    // Bun closes a connection after 10 s with no bytes, and a model can think longer than that
    // between two parts of a streamed answer.
    idleTimeout: 0,
    fetch: async (request) => {
      const url = new URL(request.url);

      try {
        const response = await brokerSend(`${origin}${url.pathname}${url.search}`, {
          method: request.method,
          headers: pickForwardedHeaders(request.headers),
          body: request.body === null ? null : await request.arrayBuffer(),
          signal: request.signal,
        });

        return new Response(response.body, {
          status: response.status,
          headers: pickRelayedHeaders(response.headers),
        });
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);

        return new Response(reason, { status: 502 });
      }
    },
  });

  return {
    stop: () => server.stop(true),
  };
}

// A broker killed without a stop leaves its socket file, which a new one could not bind. A file
// that is no socket, or a socket that another broker still answers on, stays where it is.
async function removeStaleSocket(socketPath: string): Promise<void> {
  const found = await readPathKind(socketPath);

  if (found === 'none') {
    return;
  }

  if (found === 'other') {
    throw new Error(`${socketPath} is no socket, so the model broker will not replace it`);
  }

  const isAnswered = await probeSocketAnswers(socketPath);

  if (isAnswered) {
    throw new Error(`another model broker answers on ${socketPath}`);
  }

  await unlink(socketPath);
}

async function readPathKind(path: string): Promise<'none' | 'socket' | 'other'> {
  try {
    const found = await lstat(path);

    return found.isSocket() ? 'socket' : 'other';
  } catch (error) {
    if (isRecord(error) && error['code'] === 'ENOENT') {
      return 'none';
    }

    throw error;
  }
}

function probeSocketAnswers(socketPath: string): Promise<boolean> {
  const answered = Promise.withResolvers<boolean>();
  const socket = createConnection(socketPath);

  socket.once('connect', () => {
    socket.destroy();
    answered.resolve(true);
  });

  socket.once('error', () => {
    answered.resolve(false);
  });

  return answered.promise;
}

// The provider's host comes from the profile's URL, and these headers describe only the guest's own
// connection to the broker, so none of them goes on.
const GUEST_ONLY_HEADERS = new Set([
  'connection',
  'content-length',
  'host',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'proxy-connection',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
]);

function pickForwardedHeaders(headers: Headers): Headers {
  const kept = new Headers();

  for (const [name, value] of headers) {
    if (!GUEST_ONLY_HEADERS.has(name)) {
      kept.append(name, value);
    }
  }

  return kept;
}

// fetch has already undone the body's encoding and framing, so the headers that describe them
// would make the guest undo them again.
const DROPPED_HEADERS = new Set(['content-encoding', 'content-length', 'transfer-encoding']);

function pickRelayedHeaders(headers: Headers): Headers {
  const kept = new Headers();

  for (const [name, value] of headers) {
    if (!DROPPED_HEADERS.has(name)) {
      kept.append(name, value);
    }
  }

  return kept;
}
