import { SendRefusedError } from '@heynixie/kernel';
import type { FeatureNetwork, SealedSecret } from '@heynixie/kernel';
import { SecretRefusedError } from '@heynixie/secrets';
import { DOCS_ORIGIN, SHEETS_ORIGIN } from '../constants.ts';
import { parseRetryAfterMs } from './parse-retry-after-ms.ts';
import { readGoogleError } from './read-google-error.ts';
import type { GoogleError } from './read-google-error.ts';

export interface GoogleRequest {
  // The whole address with no query, such as https://gmail.googleapis.com/gmail/v1/users/me/labels.
  readonly url: string;
  readonly query?: Readonly<Record<string, string | readonly string[]>>;

  // GET when left out.
  readonly method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  readonly headers?: Readonly<Record<string, string>>;
  readonly json?: unknown;

  // A body of another type, in place of json.
  readonly body?: { readonly type: string; readonly text: string };

  // The reply is given up on past this many bytes: 32 MiB when left out.
  readonly maxBytes?: number;
}

export interface GoogleLine {
  readonly network: Pick<FeatureNetwork, 'fetch'>;
  readonly signal: AbortSignal;

  // The sealed sign-in of the account.
  readonly secret: SealedSecret;
  readonly nowMs: number;
}

export type GoogleReply =
  | {
      readonly kind: 'ok';
      readonly type: string;
      readonly bytes: Uint8Array;

      // The parsed body of a JSON answer, or null for any other.
      readonly body: unknown;
    }
  | { readonly kind: 'rate-limited'; readonly retryAfterMs: number | null }
  | { readonly kind: 'ended' }
  | Exclude<GoogleError, { kind: 'rate-limited' }>;

// One request to Google with an account's sign-in. ended says that only a new sign-in helps, and
// unauthorised that Google refused a sign-in that had just renewed. It throws when nobody can tell what
// became of the request, and a SendRefusedError when none left.
export async function callGoogle(line: GoogleLine, request: GoogleRequest): Promise<GoogleReply> {
  const url = new URL(request.url);

  for (const [name, value] of Object.entries(request.query ?? {})) {
    for (const item of typeof value === 'string' ? [value] : value) {
      url.searchParams.append(name, item);
    }
  }

  let response: Response;

  try {
    response = await line.network.fetch(url.href, {
      method: request.method ?? 'GET',
      headers: {
        ...(request.json === undefined ? {} : { 'content-type': 'application/json' }),
        ...(request.body === undefined ? {} : { 'content-type': request.body.type }),
        ...request.headers,
      },
      ...(request.json === undefined ? {} : { body: JSON.stringify(request.json) }),
      ...(request.body === undefined ? {} : { body: request.body.text }),
      ...(request.maxBytes === undefined ? {} : { maxBytes: request.maxBytes }),
      secret: line.secret,
      signal: line.signal,
    });
  } catch (error) {
    if (error instanceof SecretRefusedError) {
      if (error.why === 'ended') {
        return { kind: 'ended' };
      }

      if (
        (url.origin === DOCS_ORIGIN || url.origin === SHEETS_ORIGIN) &&
        error.message ===
          `the bound fetch refused a request to ${url.origin}${url.pathname}, outside the binding's origins and paths`
      ) {
        throw new SendRefusedError(
          'Choose “Sign in again” on the Google page to use this account with Google Docs and Sheets.',
          { changed: 'nothing' },
        );
      }
    }

    throw error;
  }

  const buffer = await response.arrayBuffer();

  const bytes = new Uint8Array(buffer);

  const type = response.headers.get('content-type') ?? '';

  if (response.ok) {
    return { kind: 'ok', type, bytes, body: parseJSON(bytes, type) };
  }

  const error = readGoogleError(response.status, new TextDecoder().decode(bytes));

  return error.kind === 'rate-limited'
    ? {
        kind: 'rate-limited',
        retryAfterMs: parseRetryAfterMs(response.headers.get('retry-after'), line.nowMs),
      }
    : error;
}

function parseJSON(bytes: Uint8Array, type: string): unknown {
  if (!type.includes('json')) {
    return null;
  }

  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return null;
  }
}
