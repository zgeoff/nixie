import { buildBound } from './build-bound.ts';
import { buildCountedStream } from './build-counted-stream.ts';
import { createCounter } from './create-counter.ts';
import { findBodyRefusal } from './find-body-refusal.ts';
import { hasDuplicateKey } from './has-duplicate-key.ts';
import { isRecord } from './is-record.ts';
import { makeStrictFetch } from './make-strict-fetch.ts';
import type { parseConfig } from './parse-config.ts';
import { parseJSONOrNull } from './parse-json-or-null.ts';
import { pickCharge } from './pick-charge.ts';
import { readUsage } from './read-usage.ts';
import { renderAPIError } from './render-api-error.ts';
import type { ChargeReason, GatewayLog, ReadUsage } from './types.ts';

export function createGateway(
  config: ReturnType<typeof parseConfig>,
  send: Parameters<typeof makeStrictFetch>[0],
  clock: () => number,
  writeLine: (line: string) => void = console.error,
) {
  const log: GatewayLog = (entry) => {
    writeLine(JSON.stringify(entry));
  };

  const counter = createCounter(config.store, config.limits, clock, log);
  const forward = makeStrictFetch(send);

  const pending = new Set<(reason: ChargeReason) => void>();

  let stopped = false;

  const answer = async (request: Request) => {
    const url = new URL(request.url);

    if (url.pathname.split('/')[1] !== 'preview') {
      return renderAPIError(
        404,
        'not_found_error',
        `the model gateway has no route for ${url.pathname}`,
      );
    }

    const path = url.pathname.slice('/preview'.length);
    const endpoint = findEndpoint(request.method, path);

    if (!endpoint) {
      return renderAPIError(
        403,
        'permission_error',
        `the model gateway forwards only requests whose spend it can count, so it refuses ${request.method} ${path}`,
      );
    }

    if (request.headers.has('authorization') && request.headers.has('x-api-key')) {
      return refuse(
        'the model gateway takes one credential header, so it refuses a request that holds both authorization and x-api-key',
      );
    }

    const refusal = counter.admit();

    if (refusal) {
      return refusal;
    }

    const input = await readBody(request, endpoint, config.model);

    if (input instanceof Response) {
      return input;
    }

    if (stopped) {
      return renderAPIError(503, 'api_error', 'the model gateway is stopping');
    }

    const bound = input.bound;
    let latest = readUsage({});
    let absent = false;
    const spends = endpoint === 'messages';

    // Shutdown and cancellation can race the last chunk. Only the first to remove the reply charges it.
    const finish = (usage: ReadUsage, complete: boolean, spent: boolean, reason: ChargeReason) => {
      if (!pending.delete(cut)) {
        return;
      }

      if (spent || (complete && usage.isFinal && usage.counts !== null)) {
        const estimated = !complete || !usage.isFinal || usage.counts === null;

        counter.count(pickCharge(config.prices, usage, complete, bound), reason, estimated);
      }
    };

    const cut = (reason: ChargeReason) => {
      finish(latest, false, spends && !absent, reason);
    };

    pending.add(cut);

    const upstream = await forward(config.upstream + path + url.search, {
      method: request.method,
      headers: buildUpstreamHeaders(request.headers),
      body: input.body,
      redirect: 'manual',
    }).catch(() => null);

    if (!upstream) {
      log({ event: 'upstream.failed' });
      cut('upstream_failed');

      return renderAPIError(502, 'api_error', 'the model gateway could not reach the model API');
    }

    const init = {
      status: upstream.status,
      statusText: upstream.statusText,
      headers: buildDownstreamHeaders(upstream.headers),
    };

    if (!upstream.ok || upstream.body === null) {
      pending.delete(cut);

      if (!upstream.ok) {
        log({ event: 'upstream.refused', status: upstream.status });
      }

      const text = upstream.body === null ? null : await upstream.text().catch(() => null);

      return new Response(text, init);
    }

    const type = upstream.headers.get('content-type');

    if (type?.startsWith('text/event-stream') ?? input.stream) {
      const progress = (usage: ReadUsage, noReply: boolean) => {
        latest = usage;
        absent = noReply;
      };

      return new Response(
        buildCountedStream(
          upstream.body,
          (usage, end, noReply, errored) => {
            const complete = end === 'complete';

            if (errored) {
              log({ event: 'upstream.stream_error' });
            }

            if (end === 'failed') {
              log({ event: 'upstream.body_failed' });
            }

            if (noReply) {
              pending.delete(cut);
            } else {
              const reason = complete ? 'no_usage' : 'cut';

              finish(usage, complete, spends || !complete || !usage.isFinal, reason);
            }
          },
          progress,
        ),
        init,
      );
    }

    const text = await upstream.text().catch(() => null);

    if (text === null) {
      log({ event: 'upstream.body_failed' });
      cut('body_failed');

      return renderAPIError(502, 'api_error', 'the model gateway lost the reply of the model API');
    }

    const parsed = parseJSONOrNull(text);
    const usage = isRecord(parsed) ? parsed['usage'] : null;
    const fields = isRecord(usage) ? usage : {};

    finish(readUsage(fields), true, spends, 'no_usage');

    return new Response(text, init);
  };

  const stop = () => {
    stopped = true;

    if (pending.size > 0) {
      log({ event: 'count.cut_off', replies: pending.size });
    }

    for (const cut of pending) {
      cut('shutdown');
    }
  };

  return { answer, stop };
}

function findEndpoint(method: string, path: string) {
  if (method === 'GET' && /^\/v1\/models(?:\/[^/]+)?$/u.test(path)) {
    return 'models';
  }

  if (method === 'POST' && path === '/v1/messages') {
    return 'messages';
  }

  if (method === 'POST' && path === '/v1/messages/count_tokens') {
    return 'count_tokens';
  }

  return null;
}

function refuse(message: string) {
  return renderAPIError(400, 'invalid_request_error', message);
}

async function readBody(request: Request, endpoint: string, model: string) {
  if (endpoint === 'models') {
    return { body: null, bound: null, stream: false };
  }

  const body = await request.arrayBuffer();

  const text = new TextDecoder().decode(body);

  const parsed = parseJSONOrNull(text);

  if (!isRecord(parsed) || typeof parsed['model'] !== 'string' || !parsed['model']) {
    return refuse(`the model gateway needs a JSON body that names its model for ${endpoint}`);
  }

  if (hasDuplicateKey(text)) {
    return refuse(
      'the model gateway refuses a JSON body that names a key twice, because the model API could read the other value',
    );
  }

  if (parsed['model'] !== model) {
    return refuse(
      `the model gateway prices this route for ${model}, so it refuses a request for ${parsed['model']}`,
    );
  }

  const reason = findBodyRefusal(parsed, model);

  if (reason !== null) {
    return refuse(reason);
  }

  return {
    body,
    bound: endpoint === 'messages' ? buildBound(parsed, body.byteLength) : null,
    stream: parsed['stream'] === true,
  };
}

// hop-by-hop headers, and the ones the proxy sets again for the body it sends on
const REQUEST_HEADERS_DROPPED = [
  'host',
  'connection',
  'keep-alive',
  'proxy-authorization',
  'proxy-connection',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'content-length',
  'accept-encoding',
];

function buildUpstreamHeaders(received: Headers) {
  const headers = new Headers(received);

  for (const name of REQUEST_HEADERS_DROPPED) {
    headers.delete(name);
  }

  // an uncompressed reply lets the proxy read the usage as it passes
  headers.set('accept-encoding', 'identity');

  return headers;
}

const RESPONSE_HEADERS_DROPPED = [
  'connection',
  'keep-alive',
  'transfer-encoding',
  'content-length',
  'content-encoding',
];

function buildDownstreamHeaders(received: Headers): Headers {
  const headers = new Headers(received);

  for (const name of RESPONSE_HEADERS_DROPPED) {
    headers.delete(name);
  }

  return headers;
}
