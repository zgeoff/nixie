import { isRecord } from '@zgeoff/std';
import type { z } from 'zod';
import { buildUpstreamPin } from '../protocol/build-upstream-pin.ts';
import type { ProviderProfile } from '../types.ts';
import { buildMessagesBody } from './build-messages-body.ts';
import { buildResponsesBody } from './build-responses-body.ts';

type ParsedBody =
  | { readonly kind: 'taken'; readonly body: string }
  | { readonly kind: 'refused'; readonly reason: string };

const BODIES = {
  'anthropic-messages': { short: buildMessagesBody('short'), long: buildMessagesBody('long') },
  'openai-responses': { short: buildResponsesBody('short'), long: buildResponsesBody('long') },
} as const;

// The body to send for a guest's request, or why it may not go out, because a hostile answer can take
// over the guest that reads it. The body is written again from what was checked, because a provider
// could read the guest's own bytes another way, such as a field that is there twice.
export function parseModelBody(
  profile: Pick<ProviderProfile, 'api' | 'model' | 'credential' | 'cacheLifetime'>,
  body: ArrayBuffer | null,
): ParsedBody {
  const asked = parseJSON(body);

  if (!isRecord(asked)) {
    return refuse('a model request holds a JSON object');
  }

  if (asked['model'] !== profile.model) {
    return refuse('the request names another model than the one that was chosen');
  }

  if (!Bun.deepEquals(asked['provider'], pickUpstreamPin(profile.credential))) {
    return refuse('the request names another upstream than the one that was chosen');
  }

  const parsed = BODIES[profile.api][profile.cacheLifetime].safeParse(asked);

  return parsed.success
    ? { kind: 'taken', body: JSON.stringify(parsed.data) }
    : refuse(`the request differs at ${renderPlace(parsed.error)} from any that nixie sends`);
}

function parseJSON(body: ArrayBuffer | null): unknown {
  if (body === null) {
    return null;
  }

  try {
    const parsed: unknown = JSON.parse(new TextDecoder().decode(body));

    return parsed;
  } catch {
    return null;
  }
}

function refuse(reason: string): ParsedBody {
  return { kind: 'refused', reason };
}

function pickUpstreamPin(credential: ProviderProfile['credential']) {
  return credential.kind === 'openrouter_key' && credential.upstream !== undefined
    ? buildUpstreamPin(credential.upstream)
    : undefined;
}

const LONGEST_PLACE = 200;

// Where the first difference is, such as tools.0.type. The guest chose the names in it.
function renderPlace(error: z.ZodError): string {
  const [issue] = error.issues;
  const keys = issue?.code === 'unrecognized_keys' ? issue.keys.slice(0, 1) : [];

  return [...(issue?.path ?? []), ...keys].map(String).join('.').slice(0, LONGEST_PLACE);
}
