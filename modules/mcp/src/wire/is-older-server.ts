import { isOneOf, isRecord } from '@zgeoff/std';
import { OLDER_VERSIONS } from '../constants.ts';
import type { ReplyError } from './read-reply.ts';
import type { Answer } from './send-request.ts';

// Whether the answer to a listing in the current form says that the server may speak only the older one.
export function isOlderServer(answer: Answer): boolean {
  if (answer.kind === 'result') {
    return false;
  }

  if (answer.kind === 'error') {
    return isOlderError(answer.error);
  }

  const isRequestRefused =
    answer.status >= 400 && answer.status < 500 && answer.status !== 401 && answer.status !== 403;

  return isRequestRefused && (answer.error === null || isOlderError(answer.error));
}

// The errors that only a server of the current form sends: headers that differ from the body, and a
// client that can't do what the server needs.
const CURRENT_CODES: ReadonlySet<number> = new Set([-32_020, -32_021]);

const UNSUPPORTED_VERSION = -32_022;

function isOlderError(error: ReplyError): boolean {
  if (error.code !== UNSUPPORTED_VERSION) {
    return !CURRENT_CODES.has(error.code);
  }

  const supported = isRecord(error.data) ? error.data['supported'] : null;

  return (
    Array.isArray(supported) &&
    supported.some((version) => typeof version === 'string' && isOneOf(version, OLDER_VERSIONS))
  );
}
