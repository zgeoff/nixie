import type { PushNotice, PushResult, PushSender, PushTarget } from '@heynixie/channels';
import { buildNoticePayload } from '@heynixie/channels';
import { generateRequestDetails } from 'web-push';

export interface WebPushOptions {
  // the VAPID keys of this nixie; the private key signs each request and goes nowhere else
  readonly vapid: {
    readonly subject: string;
    readonly publicKey: string;
    readonly privateKey: string;
  };

  // Posts the request. A subscription's endpoint is the browser's word, so this fetch must resolve
  // the host once and connect to an address it checked as public; a check that is separate from the
  // connection leaves the host free to change its answer between the two.
  readonly fetch: (url: string, init: RequestInit) => Promise<Response>;
}

// Signs and encrypts each notice with the web-push library, and sends it to the browser's push
// service. Every answer becomes a status, and no error, text or header of the library or the push
// service leaves the adapter, so the private key never reaches a log line.
export function buildWebPushSender(options: WebPushOptions): PushSender {
  return {
    send: async (target, notice) => {
      try {
        return await sendNotice(options, target, notice);
      } catch {
        return { status: 'failed' };
      }
    },
  };
}

// A push service keeps a message for an offline browser this long, unless the notice sets its own
// time. A notice that old counts items that may be gone.
const defaultTimeToLiveSeconds = 3600;

async function sendNotice(
  options: WebPushOptions,
  target: PushTarget,
  notice: PushNotice,
): Promise<PushResult> {
  const request = generateRequestDetails(
    { endpoint: target.endpoint, keys: { p256dh: target.p256dh, auth: target.auth } },
    JSON.stringify(buildNoticePayload(notice)),
    {
      vapidDetails: options.vapid,
      TTL: notice.timeToLiveSeconds ?? defaultTimeToLiveSeconds,
      urgency: notice.level === 'loud' ? 'high' : 'low',
    },
  );

  const response = await options.fetch(request.endpoint, {
    method: request.method,
    headers: request.headers,
    ...(request.body === null ? {} : { body: request.body }),
    redirect: 'error',
    signal: AbortSignal.timeout(15_000),
  });

  return toResult(response);
}

function toResult(response: Response): PushResult {
  if (response.ok) {
    return { status: 'sent' };
  }

  if (response.status === 404 || response.status === 410) {
    return { status: 'gone' };
  }

  if (response.status === 429 || response.status >= 500) {
    return { status: 'retry', afterMs: parseRetryAfterMs(response.headers.get('retry-after')) };
  }

  return { status: 'failed' };
}

const defaultRetryMs = 30_000;

function parseRetryAfterMs(header: string | null): number {
  const seconds = Number(header);

  return header !== null && Number.isFinite(seconds) && seconds >= 0
    ? Math.min(seconds * 1000, 300_000)
    : defaultRetryMs;
}
