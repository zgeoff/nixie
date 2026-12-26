import { PlaceRefusedError } from '@heynixie/kernel';
import { toSettledResult } from '@zgeoff/std';
import type { FastmailOptions, JMAPAccount, Outside } from '../types.ts';
import { JMAPError } from './jmap-error.ts';
import { JMAP_SCHEMAS } from './jmap-schemas.ts';
import { parseRetryAfterMs } from './parse-retry-after-ms.ts';
import { StatusError } from './status-error.ts';
import { toErrorType } from './to-error-type.ts';

export const SESSION_URL = 'https://api.fastmail.com/jmap/session';
const MAIL = 'urn:ietf:params:jmap:mail';
const USING = ['urn:ietf:params:jmap:core', MAIL, 'urn:ietf:params:jmap:submission'];
const CALL_ID = 'c0';

// Reads the session, which names the account and the places of the API, and gives the calls on it.
export async function openJMAPAccount(
  out: Outside,
  options: Pick<FastmailOptions, 'nowMs' | 'sessionURL'>,
): Promise<JMAPAccount> {
  const sessionURL = options.sessionURL ?? SESSION_URL;

  const request = async (url: string, init: RequestInit = {}): Promise<Response> => {
    const reply = await sendRequest(out, url, init);

    if (!reply.ok) {
      throw toFailure(reply, options.nowMs());
    }

    return reply;
  };

  const opened = await request(sessionURL);
  const answer = await readJSON(opened);

  const session = JMAP_SCHEMAS.session.safeParse(answer);

  if (!session.success) {
    throw new Error('Fastmail answered with a session that nixie cannot read');
  }

  const urls = session.data;
  const accountID = urls.primaryAccounts[MAIL];

  if (accountID === undefined) {
    throw new JMAPError('Fastmail names no mail account for the token');
  }

  return {
    call: async (method, args, schema) => {
      const reply = await request(new URL(urls.apiUrl, sessionURL).href, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          using: USING,
          methodCalls: [[method, { accountId: accountID, ...args }, CALL_ID]],
        }),
      });

      const json = await readJSON(reply);

      const body = JMAP_SCHEMAS.answer.safeParse(json);
      const first = body.success ? body.data.methodResponses[0] : undefined;

      if (first?.[2] === CALL_ID && first[0] === 'error') {
        throw toMethodFailure(method, first[1]);
      }

      const parsed = schema.safeParse(first?.[1]);

      if (first?.[2] !== CALL_ID || first[0] !== method || !parsed.success) {
        throw new Error('Fastmail answered with a reply that nixie cannot read');
      }

      return parsed.data;
    },
    readBlob: async (blobID) => {
      const url = urls.downloadUrl
        .replaceAll('{accountId}', () => encodeURIComponent(accountID))
        .replaceAll('{blobId}', () => encodeURIComponent(blobID))
        .replaceAll('{name}', 'message.eml')
        .replaceAll('{type}', encodeURIComponent('message/rfc822'));

      const reply = await request(new URL(url, sessionURL).href);
      const bytes = await reply.arrayBuffer();

      return new Uint8Array(bytes);
    },
    writeBlob: async (raw) => {
      const url = urls.uploadUrl.replaceAll('{accountId}', () => encodeURIComponent(accountID));

      const reply = await request(new URL(url, sessionURL).href, {
        method: 'POST',
        headers: { 'content-type': 'message/rfc822' },
        body: new Uint8Array(raw),
      });

      const json = await readJSON(reply);

      const uploaded = JMAP_SCHEMAS.upload.safeParse(json);

      if (!uploaded.success) {
        throw new Error('Fastmail answered with a reply that nixie cannot read');
      }

      return uploaded.data.blobId;
    },
  };
}

// The most bytes of a reply that nixie takes, for the largest mail that it reads.
const MOST_REPLY_BYTES = 34 * 1024 * 1024;

// The network's refusal passes as it is. Any other failure shows only its name, because its message can
// quote a URL.
async function sendRequest(out: Outside, url: string, init: RequestInit): Promise<Response> {
  const sent = await toSettledResult(
    out.network.fetch(url, {
      ...init,
      signal: out.signal,
      secret: out.secret,
      maxBytes: MOST_REPLY_BYTES,
    }),
  );

  if (sent.status === 'fulfilled') {
    return sent.value;
  }

  const failure = sent.reason;

  if (failure instanceof PlaceRefusedError) {
    throw failure;
  }

  const name = failure instanceof Error ? failure.name : 'the request failed';

  throw new Error(`Fastmail gave no answer: ${name}`);
}

// Fastmail did nothing for a request that it refused. After any other status nobody knows.
function toFailure(reply: Response, nowMs: number): Error {
  const status = reply.status;
  const retryAfterMs = parseRetryAfterMs(reply.headers, nowMs);

  if (status === 401 || status === 403) {
    return new JMAPError(`Fastmail refused the token (status ${String(status)})`, { retryAfterMs });
  }

  const reason = `Fastmail answered with status ${String(status)}`;

  if (status === 429 || status === 503) {
    return new JMAPError(reason, {
      type: `status-${String(status)}`,
      canClear: true,
      retryAfterMs,
    });
  }

  return status >= 400 && status < 500
    ? new JMAPError(reason, { retryAfterMs })
    : new StatusError(reason, retryAfterMs);
}

async function readJSON(reply: Response): Promise<unknown> {
  try {
    const json: unknown = await reply.json();

    return json;
  } catch {
    return null;
  }
}

const PASSING: ReadonlySet<string> = new Set(['serverUnavailable', 'serverFail', 'rateLimit']);

function toMethodFailure(method: string, args: Record<string, unknown>): Error {
  const parsed = JMAP_SCHEMAS.error.safeParse(args);
  const type = toErrorType(parsed.data?.type);
  const reason = `Fastmail refused ${method}: ${type}`;

  // The one error after which something may have changed.
  return type === 'serverPartialFail'
    ? new Error(reason)
    : new JMAPError(reason, { type, canClear: PASSING.has(type) });
}
