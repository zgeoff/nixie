import type {
  Api,
  CredentialStore,
  Model,
  SimpleStreamOptions,
  Transport,
} from '@earendil-works/pi-ai';
import type { Provider } from '@earendil-works/pi-ai/models';
import { createModels } from '@earendil-works/pi-ai/models';
import type { FrameInput, JSONObject, LoopTurnProfile, ModelAnswer } from '@heynixie/wire/loop';
import type { OutputAPI } from './add-output-format';
import { addOutputFormat } from './add-output-format';
import { addToolShapes } from './add-tool-shapes';
import { buildEventTap } from './build-event-tap';
import { parseAPIError } from './parse-api-error';
import { parseStreamEvent } from './parse-stream-event';
import type { FailureKind } from './pick-failure-kind';
import { pickFailureKind } from './pick-failure-kind';
import { readCappedText } from './read-capped-text';
import { toModelAnswer } from './to-model-answer';
import { toPackageContext } from './to-package-context';
import type { APIError, StreamEvent } from './types';

type SendRequest = (url: string, init: RequestInit) => Promise<Response>;

// What sets one adapter apart: its provider, how its stand-in reaches the package, how it defines
// the model, and how it sends each HTTP request.
export interface PackageRoute {
  readonly provider: Provider;
  readonly outputAPI: OutputAPI;
  readonly defineModel: (listed: Model<Api>, baseURL: string) => Model<Api>;
  readonly send: SendRequest;
  readonly apiKey?: string;
  readonly credentials?: CredentialStore;
  readonly transport?: Transport;
}

export interface ModelRequest {
  readonly input: FrameInput;
  readonly profile: LoopTurnProfile;
  readonly signal: AbortSignal;
  readonly output?: JSONObject | undefined;
}

// A model API's error body is a few hundred bytes of JSON. The last Responses event repeats the
// whole answer, so one event can hold every block of it. A whole answer, its reasoning and its
// calls included, stays well under the response limit, which only a misbehaving API passes.
const responseLimits = {
  errorBodyBytes: 64 * 1024,
  eventLength: 16 * 1024 * 1024,
  responseBytes: 64 * 1024 * 1024,
};

// Each call builds its own models collection, so nothing outlives the request.
export async function requestThroughPackage(
  route: PackageRoute,
  request: ModelRequest,
): Promise<ModelAnswer> {
  const modelsOptions = route.credentials === undefined ? {} : { credentials: route.credentials };
  const models = createModels(modelsOptions);

  models.setProvider(route.provider);

  const pin = request.profile.providerPin;
  const model = request.profile.model;

  // OpenRouter names Claude models with the provider prefix and a dotted version.
  const catalogueID =
    pin !== undefined && model.startsWith('anthropic/claude-')
      ? model.slice('anthropic/'.length).replaceAll('.', '-')
      : model;

  const known = models.getModel(route.provider.id, catalogueID);

  const listed =
    known ??
    (pin === undefined ? undefined : definePinnedModel(request.profile, pin.contextWindow));

  if (listed === undefined) {
    return {
      type: 'failed',
      error: 'model_not_found',
      detail: `the provider package lists no model ${request.profile.model} for ${route.provider.id}`,
    };
  }

  const errorResponses: APIError[] = [];
  const events: StreamEvent[] = [];

  // the failure of a response the guest refused to read on, with its fixed detail
  const refusal: { failure: { readonly error: FailureKind; readonly detail: string } | null } = {
    failure: null,
  };

  let sends = 0;

  const collectEvent = (data: unknown): void => {
    events.push(...parseStreamEvent(data));
  };

  const refuseResponse = (detail: string, error: FailureKind = 'unknown'): never => {
    refusal.failure ??= { error, detail };
    throw new Error(detail);
  };

  // The stream's own events say what the package's answer leaves out. The package's event hook
  // misses an error event on the OpenAI key route, whose SDK throws on it first. A frame sends one
  // request, and a redirect would send its body to a host outside the profile.
  const readRecordedResponse: SendRequest = async (url, init) => {
    sends += 1;

    if (sends > 1) {
      return refuseResponse('the provider package sent a second request for one frame');
    }

    const response = await route.send(url, { ...init, redirect: 'manual' });

    if (response.status >= 300 && response.status < 400) {
      await response.body?.cancel();

      return refuseResponse(
        'the model API answered with a redirect, which the guest never follows',
      );
    }

    if (!response.ok) {
      const body = await readCappedText(response, responseLimits.errorBodyBytes);

      // The status alone still says whether the API refused the input, so a retry never resends it.
      if (body === null) {
        return refuseResponse(
          'the model API sent an error body past the guest limit',
          pickFailureKind({ status: response.status, code: null, message: '' }),
        );
      }

      errorResponses.push(parseAPIError(response.status, body));

      return new Response(body, response);
    }

    if (response.body === null) {
      return response;
    }

    const tap = buildEventTap(collectEvent, responseLimits, () => {
      refusal.failure ??= {
        error: 'unknown',
        detail: 'the model API sent a response past the guest limit',
      };
    });

    return new Response(response.body.pipeThrough(tap), response);
  };

  // An input the model API would refuse never reaches it, and a retry would send it again.
  const writeToolShapes = (payload: unknown): unknown => {
    const shapes = addToolShapes(route.outputAPI, payload, request.input);

    if (shapes.type === 'refused') {
      return refuseResponse(shapes.detail, 'invalid_request');
    }

    return shapes.payload;
  };

  const stream = models.streamSimple(
    route.defineModel(listed, request.profile.baseURL),
    toPackageContext(request.input, request.output !== undefined),
    buildStreamOptions(route, request, readRecordedResponse, writeToolShapes),
  );

  const message = await stream.result();

  const failure = refusal.failure;

  if (failure !== null && !request.signal.aborted) {
    return { type: 'failed', error: failure.error, detail: failure.detail };
  }

  return toModelAnswer(message, {
    model: request.profile.model,
    isAborted: request.signal.aborted,
    events,
    errorResponse: errorResponses.at(-1) ?? null,
  });
}

// A pinned endpoint speaks Messages for a model outside Anthropic's catalogue. The host
// accounts for usage at the route's prices and enforces the configured context window.
function definePinnedModel(
  profile: LoopTurnProfile,
  contextWindow: number,
): Model<'anthropic-messages'> {
  return {
    id: profile.model,
    name: profile.model,
    provider: 'anthropic',
    api: 'anthropic-messages',
    baseUrl: profile.baseURL,
    reasoning: false,
    input: ['text', 'image'],
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    contextWindow,
    maxTokens: 16_384,
  };
}

// The session ID is the opening record's cache key. Every option that would keep state between
// requests, or send a second request, is off. A check sends no tools, so it takes no tool search
// shapes, and an input with no deferred tool and no load gets no payload hook at all.
function buildStreamOptions(
  route: PackageRoute,
  request: ModelRequest,
  send: SendRequest,
  writeToolShapes: (payload: unknown) => unknown,
): SimpleStreamOptions {
  const onPayload = pickPayloadHook(route, request, writeToolShapes);

  const readPackageResponse = (
    input: string | URL | Request,
    init?: RequestInit,
  ): Promise<Response> => send(readURL(input), init ?? {});

  return {
    ...(route.apiKey === undefined ? {} : { apiKey: route.apiKey }),
    ...(route.transport === undefined ? {} : { transport: route.transport }),
    ...(onPayload === undefined ? {} : { onPayload }),
    maxRetries: 0,
    ...(request.profile.maxTokens === undefined ? {} : { maxTokens: request.profile.maxTokens }),
    cacheRetention: request.profile.cacheLifetime,
    sessionId: request.input.cacheKey,
    disableContinuation: true,
    reasoning: request.profile.effort,
    signal: request.signal,
    fetch: Object.assign(readPackageResponse, { preconnect: fetch.preconnect }),
  };
}

function pickPayloadHook(
  route: PackageRoute,
  request: ModelRequest,
  writeToolShapes: (payload: unknown) => unknown,
): ((payload: unknown) => unknown) | undefined {
  const output = request.output;

  if (output !== undefined) {
    return (payload) => addOutputFormat(route.outputAPI, payload, output);
  }

  return hasToolSearch(request.input) ? writeToolShapes : undefined;
}

function hasToolSearch(input: FrameInput): boolean {
  return (
    input.tools.some((tool) => tool.isDeferred === true) ||
    input.messages.some((message) => message.role === 'result' && (message.loads?.length ?? 0) > 0)
  );
}

function readURL(input: string | URL | Request): string {
  if (typeof input === 'string') {
    return input;
  }

  return input instanceof URL ? input.href : input.url;
}
