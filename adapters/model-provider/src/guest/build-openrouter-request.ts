import { isRecord } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { CREDENTIAL_STAND_IN } from '../constants.ts';
import { buildUpstreamPin } from '../protocol/build-upstream-pin.ts';

// A Messages request as OpenRouter takes it: the key in a bearer header, and only the named upstream
// may answer, since each has its own price and its own rules on what it keeps.
export function buildOpenRouterRequest(init: RequestInit, upstream?: string): RequestInit {
  const headers = new Headers(init.headers);

  headers.delete('x-api-key');
  headers.set('authorization', `Bearer ${CREDENTIAL_STAND_IN}`);

  const body: unknown = typeof init.body === 'string' ? JSON.parse(init.body) : null;

  invariant(isRecord(body), 'the provider package sent a Messages request that is not JSON');

  const pin = upstream === undefined ? {} : { provider: buildUpstreamPin(upstream) };

  return { ...init, headers, body: JSON.stringify({ ...toTakenBody(body), ...pin }) };
}

// Some upstreams of other makers refuse a tool result that holds is_error, even as false. Its text says
// what went wrong, so only Claude gets the mark.
function toTakenBody(body: Readonly<Record<string, unknown>>): Readonly<Record<string, unknown>> {
  const model = body['model'];
  const messages: unknown = body['messages'];
  const isClaude = typeof model === 'string' && /^~?anthropic\//u.test(model);

  return isClaude || !Array.isArray(messages)
    ? body
    : { ...body, messages: messages.map((message: unknown) => toUnmarked(message)) };
}

function toUnmarked(message: unknown): unknown {
  if (!isRecord(message) || !Array.isArray(message['content'])) {
    return message;
  }

  const content = message['content'].map((block: unknown) => {
    if (!isRecord(block) || block['type'] !== 'tool_result') {
      return block;
    }

    const { is_error: _isError, ...rest } = block;

    return rest;
  });

  return { ...message, content };
}
