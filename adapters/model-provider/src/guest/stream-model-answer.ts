import type { Api, Model, SimpleStreamOptions } from '@earendil-works/pi-ai';
import { createModels } from '@earendil-works/pi-ai/models';
import { isRecord } from '@zgeoff/std';
import type {
  APIError,
  FailureKind,
  ModelEvent,
  ModelRequest,
  ProviderProfile,
  SendRequest,
} from '../types.ts';
import { buildEventTap } from './build-event-tap.ts';
import { createRoute } from './create-route.ts';
import type { PackageRoute } from './create-route.ts';
import { defineUnlistedModel } from './define-unlisted-model.ts';
import { parseAPIError } from './parse-api-error.ts';
import { parseStreamEvent } from './parse-stream-event.ts';
import { pickFailureKind } from './pick-failure-kind.ts';
import { pickRetryAtMs } from './pick-retry-at-ms.ts';
import { readCappedText } from './read-capped-text.ts';
import { toPackageContext } from './to-package-context.ts';
import { toProviderEvent } from './to-provider-event.ts';
import type { StreamEvent } from './types.ts';

interface Refusal {
  failure: {
    readonly error: FailureKind;
    readonly detail: string;
    readonly retryAtMs?: number;
  } | null;

  // why the one send failed with no answer
  sendIssue: string | null;
}

interface StreamPlan {
  readonly profile: ProviderProfile;
  readonly request: ModelRequest;
  readonly signal: AbortSignal;
  readonly model: Model<Api>;
}

// The guest half: sends one request through the provider package and streams its deltas, then one
// answer or failure. It keeps no state between requests and holds only the credential stand-in, so
// it can run in a sandbox guest, with send as its one way out.
export async function* streamModelAnswer(
  profile: ProviderProfile,
  request: ModelRequest,
  send: SendRequest,
  signal: AbortSignal,
): AsyncGenerator<ModelEvent> {
  const errorResponses: APIError[] = [];
  const events: StreamEvent[] = [];
  const refusal: Refusal = { failure: null, sendIssue: null };
  const sendOnce = makeRecordedSend(send, { errorResponses, events, refusal });

  const route = await createRoute(profile, sendOnce);

  const modelOptions = route.credentials === undefined ? {} : { credentials: route.credentials };
  const models = createModels(modelOptions);

  models.setProvider(route.provider);

  const listed =
    models.getModel(route.provider.id, profile.model) ??
    (profile.unlisted === undefined
      ? undefined
      : defineUnlistedModel(profile, route.provider.id, profile.unlisted.contextWindow));

  if (listed === undefined) {
    yield {
      kind: 'failed',
      error: 'model_not_found',
      detail: `the provider package lists no model ${profile.model} for ${route.provider.id}`,
    };

    return;
  }

  const plan: StreamPlan = {
    profile,
    request,
    signal,
    model: defineCappedModel(route.defineModel(listed, profile.baseURL), request),
  };

  let maxTokens: number | undefined;

  const stream = models.streamSimple(plan.model, toPackageContext(request), {
    ...buildStreamOptions(route, plan),
    ...(request.toolChoice === undefined ? {} : { toolChoice: request.toolChoice }),
    onPayload: (payload) => {
      if (isRecord(payload)) {
        const limit = payload['max_output_tokens'] ?? payload['max_tokens'];

        if (typeof limit === 'number') {
          maxTokens = limit;
        }
      }
    },
  });

  for await (const event of stream) {
    if (event.type === 'text_delta') {
      yield { kind: 'text-delta', text: event.delta };
    }

    if (event.type === 'thinking_delta') {
      yield { kind: 'reasoning-delta', text: event.delta };
    }
  }

  const message = await stream.result();

  const failure = refusal.failure;

  if (failure !== null && !signal.aborted) {
    yield { kind: 'failed', ...failure };

    return;
  }

  const result = toProviderEvent(message, {
    model: profile.model,
    cacheLifetime: profile.cacheLifetime,
    isAborted: signal.aborted,
    events,
    errorResponse: errorResponses.at(-1) ?? null,
    sendIssue: refusal.sendIssue,
  });

  yield result.kind === 'answer' &&
  maxTokens !== undefined &&
  (request.toolChoice === 'none' || result.stop === 'output_cap')
    ? { ...result, maxTokens }
    : result;
}

interface Recorded {
  readonly errorResponses: APIError[];
  readonly events: StreamEvent[];
  readonly refusal: Refusal;
}

// A model API's error body is a few hundred bytes of JSON. The last Responses event repeats the
// whole answer, so one event can hold every block of it.
const RESPONSE_LIMITS = {
  errorBodyBytes: 64 * 1024,
  eventLength: 16 * 1024 * 1024,
  responseBytes: 64 * 1024 * 1024,
};

// The stream's own events say what the package's answer leaves out. A request sends once, and a
// redirect would send its body to a host the profile never named.
function makeRecordedSend(send: SendRequest, recorded: Recorded): SendRequest {
  let sends = 0;

  const refuse = (detail: string, error: FailureKind = 'unknown', retry = {}): never => {
    recorded.refusal.failure ??= { error, detail, ...retry };
    throw new Error(detail);
  };

  const sendNoted: SendRequest = async (url, init) => {
    try {
      return await send(url, init);
    } catch (error) {
      recorded.refusal.sendIssue = error instanceof Error ? error.message : String(error);
      throw error;
    }
  };

  return async (url, init) => {
    sends += 1;

    if (sends > 1) {
      return refuse('the provider package sent a second request for one model request');
    }

    const response = await sendNoted(url, { ...init, redirect: 'manual' });

    if (response.status >= 300 && response.status < 400) {
      await response.body?.cancel();

      return refuse('the model API answered with a redirect, which nixie never follows');
    }

    if (!response.ok) {
      const body = await readCappedText(response, RESPONSE_LIMITS.errorBodyBytes);

      const retryAtMs = pickRetryAtMs(response.headers, Date.now());
      const retry = retryAtMs === null ? {} : { retryAtMs };

      // The status alone still says whether the API refused the input, so a retry never resends it.
      if (body === null) {
        return refuse(
          'the model API sent an error body past the limit',
          pickFailureKind({ status: response.status, code: null, message: '' }),
          retry,
        );
      }

      recorded.errorResponses.push({ ...parseAPIError(response.status, body), ...retry });

      return new Response(body, response);
    }

    if (response.body === null) {
      return response;
    }

    const tap = buildEventTap(
      (data) => {
        recorded.events.push(...parseStreamEvent(data));
      },
      RESPONSE_LIMITS,
      () => {
        recorded.refusal.failure ??= {
          error: 'unknown',
          detail: 'the model API sent a response past the limit',
        };
      },
    );

    return new Response(response.body.pipeThrough(tap), response);
  };
}

// The package adds a thinking budget on top of the output limit, up to the limit of the model itself.
function defineCappedModel(model: Model<Api>, request: ModelRequest): Model<Api> {
  return request.maxTokens === undefined
    ? model
    : { ...model, maxTokens: Math.min(model.maxTokens, request.maxTokens) };
}

// The session ID is the transcript's cache key. Every option that would keep state between
// requests, or send a second request, is off.
function buildStreamOptions(route: PackageRoute, plan: StreamPlan): SimpleStreamOptions {
  const sendThroughRoute = (input: string | URL | Request, init?: RequestInit): Promise<Response> =>
    route.send(readURL(input), init ?? {});

  return {
    ...(route.apiKey === undefined ? {} : { apiKey: route.apiKey }),
    ...(route.transport === undefined ? {} : { transport: route.transport }),
    maxRetries: 0,
    ...pickMaxTokens(plan),
    cacheRetention: plan.profile.cacheLifetime,
    sessionId: plan.request.cacheKey,
    disableContinuation: true,
    ...(hasRoomToThink(plan) ? { reasoning: plan.profile.effort } : {}),
    signal: plan.signal,
    fetch: Object.assign(sendThroughRoute, { preconnect: fetch.preconnect }),
  };
}

function readURL(input: string | URL | Request): string {
  if (typeof input === 'string') {
    return input;
  }

  return input instanceof URL ? input.href : input.url;
}

// A request may ask for less than the profile allows, and never for more.
function pickMaxTokens(plan: StreamPlan): Pick<SimpleStreamOptions, 'maxTokens'> {
  const limits = [plan.profile.maxTokens, plan.request.maxTokens].filter(
    (limit) => limit !== undefined,
  );

  return limits.length === 0 ? {} : { maxTokens: Math.min(...limits) };
}

// The least a thinking budget may be, and the room that the package leaves for the answer.
const LEAST_THINKING_ROOM = 2048;

// A Messages model that thinks to a budget refuses a request whose limit is no larger than the budget.
function hasRoomToThink(plan: StreamPlan): boolean {
  const isBudgeted =
    plan.profile.api === 'anthropic-messages' &&
    !(
      plan.model.compat !== undefined &&
      'forceAdaptiveThinking' in plan.model.compat &&
      plan.model.compat.forceAdaptiveThinking === true
    );

  return !isBudgeted || (plan.request.maxTokens ?? Infinity) >= LEAST_THINKING_ROOM;
}
