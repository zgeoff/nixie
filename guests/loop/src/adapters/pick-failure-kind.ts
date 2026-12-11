import type { ModelAnswer } from '@heynixie/wire/loop';
import type { APIError } from './types';

export type FailureKind = Exclude<
  Extract<ModelAnswer, { type: 'failed' }>['error'],
  'aborted' | 'guest'
>;

const codeKinds: ReadonlyMap<string, FailureKind> = new Map([
  ['invalid_request_error', 'invalid_request'],
  ['invalid_prompt', 'invalid_request'],
  ['request_too_large', 'invalid_request'],
  ['authentication_error', 'auth'],
  ['permission_error', 'auth'],
  ['overloaded_error', 'overloaded'],
  ['rate_limit_error', 'rate_limit'],
  ['rate_limit_exceeded', 'rate_limit'],
  ['insufficient_quota', 'quota'],
  ['usage_limit_reached', 'quota'],
  ['api_error', 'server_error'],
  ['server_error', 'server_error'],
]);

// Picks the kind of a failed request from the API's status and the error's code. A message that
// quotes another code changes nothing.
export function pickFailureKind(error: APIError): FailureKind {
  if (error.status === 401 || error.status === 403) {
    return 'auth';
  }

  if (error.status === 402) {
    return 'billing';
  }

  if (error.status === 404) {
    return 'model_not_found';
  }

  if (error.status === 429) {
    return error.code !== null && codeKinds.get(error.code) === 'quota' ? 'quota' : 'rate_limit';
  }

  if (error.status === 529 || error.code === 'overloaded_error') {
    return 'overloaded';
  }

  if (error.status !== null && error.status >= 500) {
    return 'server_error';
  }

  if (isOverflow(error)) {
    return 'overflow';
  }

  const kind = error.code === null ? undefined : codeKinds.get(error.code);

  if (kind !== undefined) {
    return kind;
  }

  return error.status === 400 || error.status === 413 || error.status === 422
    ? 'invalid_request'
    : 'unknown';
}

const overflowMessagePattern = /^(?:prompt is too long|your input exceeds the context window)/iu;

// An overflow can carry the type of any refused request, or no code, and say so only at the start
// of its message, as the Messages API's does.
function isOverflow(error: APIError): boolean {
  if (error.code === 'context_length_exceeded') {
    return true;
  }

  return (
    (error.code === null || error.code === 'invalid_request_error') &&
    overflowMessagePattern.test(error.message)
  );
}
