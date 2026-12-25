import { SendRefusedError } from '@heynixie/kernel';
import type { FeatureNetwork } from '@heynixie/kernel';
import type { PushPayload, Registration } from '../types.ts';
import { buildPushClaims } from './build-push-claims.ts';
import { encryptPush } from './cipher/encrypt-push.ts';
import { pickRetryAfterMs } from './pick-retry-after-ms.ts';

export interface WebPush {
  readonly payload: PushPayload;
  readonly registration: Registration;

  // How long the push service keeps it for a browser that is offline.
  readonly timeToLiveSeconds: number;
  readonly publicKey: string;
  readonly origin: string;
  readonly nowMs: number;
}

interface PostDeps {
  readonly fetch: FeatureNetwork['fetch'];
  readonly sign: (bytes: Uint8Array) => Promise<Uint8Array>;
  readonly signal: AbortSignal;
}

// Encrypts and signs one push, and posts it to the browser's push service. gone: the browser's
// registration has ended. A refusal says nothing of what the service answered but its status.
export async function postWebPush(push: WebPush, deps: PostDeps): Promise<'sent' | 'gone'> {
  const claims = buildPushClaims({
    pushOrigin: push.registration.origin,
    origin: push.origin,
    nowMs: push.nowMs,
  });

  const signature = await deps.sign(new TextEncoder().encode(claims));

  const token = `${claims}.${Buffer.from(signature).toString('base64url')}`;

  const response = await deps.fetch(push.registration.endpoint, {
    method: 'POST',
    headers: {
      authorization: `vapid t=${token}, k=${push.publicKey}`,
      'content-encoding': 'aes128gcm',
      'content-type': 'application/octet-stream',
      ttl: String(push.timeToLiveSeconds),
      urgency: push.payload.isLoud ? 'high' : 'low',
    },
    body: encryptPush(JSON.stringify(push.payload), push.registration),
    signal: deps.signal,
  });

  if (response.ok) {
    return 'sent';
  }

  if (response.status === 404 || response.status === 410) {
    return 'gone';
  }

  const reason = `the push service answered ${String(response.status)}`;

  if (response.status === 429) {
    throw new SendRefusedError(reason, {
      changed: 'nothing',
      canClear: true,
      retryAfterMs: pickRetryAfterMs(response.headers.get('retry-after'), push.nowMs),
    });
  }

  const isRefused = response.status >= 400 && response.status < 500;

  // Any other answer leaves it open whether the push went.
  throw new SendRefusedError(reason, { changed: isRefused ? 'nothing' : 'unknown' });
}
