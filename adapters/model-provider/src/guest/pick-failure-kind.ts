import type { APIError, FailureKind } from '../types.ts';

// The Responses API's codes of a failed response are those of `ResponseError` in the openai
// package's types. A retry sends the same input, so each code that faults the input or a policy it
// breaks is final; the account's data residency is the account's.
const codeKinds: ReadonlyMap<string, FailureKind> = new Map([
  ['invalid_request_error', 'invalid_request'],
  ['invalid_prompt', 'invalid_request'],
  ['request_too_large', 'invalid_request'],
  ['bio_policy', 'invalid_request'],
  ['misalignment_policy_violation', 'invalid_request'],
  ['invalid_image', 'invalid_request'],
  ['invalid_image_format', 'invalid_request'],
  ['invalid_base64_image', 'invalid_request'],
  ['invalid_image_url', 'invalid_request'],
  ['image_too_large', 'invalid_request'],
  ['image_too_small', 'invalid_request'],
  ['image_parse_error', 'invalid_request'],
  ['image_content_policy_violation', 'invalid_request'],
  ['invalid_image_mode', 'invalid_request'],
  ['image_file_too_large', 'invalid_request'],
  ['unsupported_image_media_type', 'invalid_request'],
  ['empty_image_file', 'invalid_request'],
  ['failed_to_download_image', 'invalid_request'],
  ['image_file_not_found', 'invalid_request'],
  ['data_residency_mismatch', 'account'],
  ['vector_store_timeout', 'server_error'],
  ['authentication_error', 'auth'],
  ['permission_error', 'model_not_found'],
  ['overloaded_error', 'overloaded'],
  ['rate_limit_error', 'rate_limit'],
  ['rate_limit_exceeded', 'rate_limit'],
  ['insufficient_quota', 'quota'],
  ['usage_limit_reached', 'quota'],
  ['api_error', 'server_error'],
  ['server_error', 'server_error'],
]);

const transientKinds: ReadonlySet<FailureKind> = new Set([
  'overloaded',
  'rate_limit',
  'server_error',
]);

// The codes that name the key, the sign-in or the account behind it, such as invalid_api_key and
// account_deactivated.
const credentialCodePattern = /api_?key|authentication|account|organi[sz]ation|credential|oauth/iu;

// Picks the kind of a failed request from the API's status and the error's code. A message that
// quotes another code changes nothing.
export function pickFailureKind(error: APIError): FailureKind {
  if (error.status === 401) {
    return 'auth';
  }

  if (error.status === 403) {
    // a model gateway's spending limit, which the next send meets again
    if (error.code === 'limit_reached') {
      return 'quota';
    }

    // a key that works can still be refused one model
    return error.code !== null && credentialCodePattern.test(error.code)
      ? 'auth'
      : 'model_not_found';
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

  if (isOverflow(error)) {
    return 'overflow';
  }

  const kind = error.code === null ? undefined : codeKinds.get(error.code);

  // The API refused the request as the caller's, so a code that names a passing fault is wrong,
  // and a retry would send the refused input again.
  if (error.status === 400 || error.status === 413 || error.status === 422) {
    return kind === undefined || transientKinds.has(kind) ? 'invalid_request' : kind;
  }

  if (error.status === 529 || error.code === 'overloaded_error') {
    return 'overloaded';
  }

  if (error.status !== null && error.status >= 500) {
    return 'server_error';
  }

  if (kind !== undefined) {
    return kind;
  }

  // An error inside a stream has no status of its own, so its code alone names the key.
  return error.status === null && error.code !== null && credentialCodePattern.test(error.code)
    ? 'auth'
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
