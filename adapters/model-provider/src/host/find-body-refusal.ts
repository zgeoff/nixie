import { isRecord } from '@zgeoff/std';
import { buildUpstreamPin } from '../protocol/build-upstream-pin.ts';
import type { ProviderProfile } from '../types.ts';

// What else can send the request to a model or an upstream of its own.
const ROUTING_FIELDS = ['models', 'route', 'fallbacks', 'plugins'];

// Why a guest's request may not go out, or null. A hostile answer can take over the guest that reads
// it, so the host checks that the request goes to the model and the upstream that the user chose.
export function findBodyRefusal(
  profile: Pick<ProviderProfile, 'model' | 'credential'>,
  body: ArrayBuffer | null,
): string | null {
  const asked = parseBody(body);

  if (asked === null) {
    return 'a model request holds a JSON object';
  }

  if (asked['model'] !== profile.model) {
    return 'the request names another model than the one that was chosen';
  }

  if (profile.credential.kind !== 'openrouter_key') {
    return null;
  }

  const upstream = profile.credential.upstream;
  const pinned = upstream === undefined ? undefined : buildUpstreamPin(upstream);
  const isRouted = ROUTING_FIELDS.some((field) => asked[field] !== undefined);

  return isRouted || !Bun.deepEquals(asked['provider'], pinned)
    ? 'the request names another upstream than the one that was chosen'
    : null;
}

function parseBody(body: ArrayBuffer | null): Readonly<Record<string, unknown>> | null {
  if (body === null) {
    return null;
  }

  try {
    const parsed: unknown = JSON.parse(new TextDecoder().decode(body));

    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}
