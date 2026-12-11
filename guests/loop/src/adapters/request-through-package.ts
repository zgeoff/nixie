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
import { buildEventTap } from './build-event-tap';
import { parseAPIError } from './parse-api-error';
import { parseStreamEvent } from './parse-stream-event';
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

// Each call builds its own models collection, so nothing outlives the request.
export async function requestThroughPackage(
  route: PackageRoute,
  request: ModelRequest,
): Promise<ModelAnswer> {
  const modelsOptions = route.credentials === undefined ? {} : { credentials: route.credentials };
  const models = createModels(modelsOptions);

  models.setProvider(route.provider);

  const listed = models.getModel(route.provider.id, request.profile.model);

  if (listed === undefined) {
    return {
      type: 'failed',
      error: 'model_not_found',
      detail: `the provider package lists no model ${request.profile.model} for ${route.provider.id}`,
    };
  }

  const errorResponses: APIError[] = [];
  const events: StreamEvent[] = [];

  const collectEvent = (data: unknown): void => {
    const parsed = parseStreamEvent(data);

    if (parsed !== null) {
      events.push(parsed);
    }
  };

  // The stream's own events say what the package's answer leaves out. The package's event hook
  // misses an error event on the OpenAI key route, whose SDK throws on it first.
  const readRecordedResponse: SendRequest = async (url, init) => {
    const response = await route.send(url, init);

    if (!response.ok) {
      const body = await response.clone().text();

      errorResponses.push(parseAPIError(response.status, body));

      return response;
    }

    if (response.body === null) {
      return response;
    }

    return new Response(response.body.pipeThrough(buildEventTap(collectEvent)), response);
  };

  const stream = models.streamSimple(
    route.defineModel(listed, request.profile.baseURL),
    toPackageContext(request.input, request.output !== undefined),
    buildStreamOptions(route, request, readRecordedResponse),
  );

  const message = await stream.result();

  return toModelAnswer(message, {
    model: request.profile.model,
    isAborted: request.signal.aborted,
    events,
    errorResponse: errorResponses.at(-1) ?? null,
  });
}

// The session ID is the opening record's cache key. Every option that would keep state between
// requests, or send a second request, is off.
function buildStreamOptions(
  route: PackageRoute,
  request: ModelRequest,
  send: SendRequest,
): SimpleStreamOptions {
  const output = request.output;

  const toOutputPayload = (payload: unknown): unknown =>
    output === undefined ? payload : addOutputFormat(route.outputAPI, payload, output);

  const readPackageResponse = (
    input: string | URL | Request,
    init?: RequestInit,
  ): Promise<Response> => send(readURL(input), init ?? {});

  return {
    ...(route.apiKey === undefined ? {} : { apiKey: route.apiKey }),
    ...(route.transport === undefined ? {} : { transport: route.transport }),
    ...(output === undefined ? {} : { onPayload: toOutputPayload }),
    maxRetries: 0,
    cacheRetention: request.profile.cacheLifetime,
    sessionId: request.input.cacheKey,
    disableContinuation: true,
    reasoning: request.profile.effort,
    signal: request.signal,
    fetch: Object.assign(readPackageResponse, { preconnect: fetch.preconnect }),
  };
}

function readURL(input: string | URL | Request): string {
  if (typeof input === 'string') {
    return input;
  }

  return input instanceof URL ? input.href : input.url;
}
