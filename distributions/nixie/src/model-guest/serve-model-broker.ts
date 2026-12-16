import type { ProviderProfile, SendRequest } from '@heynixie/model-provider';
import { makeBrokerSend } from '@heynixie/model-provider';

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
export function serveModelBroker(plan: ModelBrokerPlan): ModelBroker {
  const origin = new URL(plan.profile.baseURL).origin;

  const brokerSend = makeBrokerSend({
    profile: plan.profile,
    readSecret: plan.readSecret,
    send: plan.send,
  });

  const server = Bun.serve({
    unix: plan.socketPath,
    fetch: async (request) => {
      const url = new URL(request.url);

      try {
        const response = await brokerSend(`${origin}${url.pathname}${url.search}`, {
          method: request.method,
          headers: request.headers,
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
