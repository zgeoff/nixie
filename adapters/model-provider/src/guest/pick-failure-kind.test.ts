import { expect, test } from 'bun:test';
import { pickFailureKind } from './pick-failure-kind.ts';

test.each([
  {
    status: 400,
    code: 'invalid_request_error',
    message: 'too many images',
    kind: 'invalid_request',
  },
  {
    status: 400,
    code: 'invalid_request_error',
    message: 'prompt is too long: 213462 tokens > 200000 maximum',
    kind: 'overflow',
  },
  {
    status: 400,
    code: 'context_length_exceeded',
    message: 'Your input exceeds the context window of this model.',
    kind: 'overflow',
  },
  {
    status: 400,
    code: 'invalid_request_error',
    message: 'Your input exceeds the context window of this model.',
    kind: 'overflow',
  },
  {
    status: 400,
    code: null,
    message: 'Your input exceeds the context window of this model.',
    kind: 'overflow',
  },
  {
    status: 400,
    code: 'invalid_image',
    message: 'Invalid image in field context_length_exceeded',
    kind: 'invalid_request',
  },
  {
    status: 400,
    code: 'invalid_request_error',
    message: 'the image says prompt is too long',
    kind: 'invalid_request',
  },
  {
    status: 400,
    code: null,
    message: '{"detail":"field context_length_exceeded is not allowed"}',
    kind: 'invalid_request',
  },
  {
    status: 413,
    code: 'request_too_large',
    message: 'Request exceeds the maximum size',
    kind: 'invalid_request',
  },
  { status: 400, code: 'api_error', message: '', kind: 'invalid_request' },
  { status: 400, code: 'overloaded_error', message: '', kind: 'invalid_request' },
  { status: 422, code: 'rate_limit_exceeded', message: '', kind: 'invalid_request' },
  { status: 400, code: 'data_residency_mismatch', message: '', kind: 'account' },
  { status: 401, code: 'authentication_error', message: '', kind: 'auth' },
  { status: 403, code: 'authentication_error', message: '', kind: 'auth' },
  { status: 403, code: 'invalid_api_key', message: '', kind: 'auth' },
  { status: 403, code: 'account_deactivated', message: '', kind: 'auth' },
  { status: 403, code: 'permission_error', message: '', kind: 'model_not_found' },
  { status: 403, code: 'limit_reached', message: '', kind: 'quota' },
  { status: 403, code: null, message: 'your API key is fine', kind: 'model_not_found' },
  { status: null, code: 'invalid_api_key', message: '', kind: 'auth' },
  { status: null, code: 'teapot', message: 'your API key is fine', kind: 'unknown' },
  { status: 402, code: null, message: '', kind: 'billing' },
  { status: 404, code: 'not_found_error', message: '', kind: 'model_not_found' },
  { status: 429, code: 'rate_limit_error', message: '', kind: 'rate_limit' },
  { status: 429, code: 'rate_limit_error', message: 'over your quota', kind: 'rate_limit' },
  { status: 429, code: 'insufficient_quota', message: '', kind: 'quota' },
  { status: 429, code: 'usage_limit_reached', message: '', kind: 'quota' },
  { status: 529, code: 'overloaded_error', message: '', kind: 'overloaded' },
  { status: 500, code: 'api_error', message: '', kind: 'server_error' },
  { status: 409, code: null, message: '', kind: 'unknown' },
  { status: 409, code: 'constructor', message: '', kind: 'unknown' },
])('it reads HTTP $status with the code $code as $kind', (row) => {
  expect(pickFailureKind({ status: row.status, code: row.code, message: row.message })).toBe(
    row.kind,
  );
});

test.each([
  { code: 'invalid_request_error', message: 'Too many images', kind: 'invalid_request' },
  { code: 'invalid_prompt', message: 'Unsupported input', kind: 'invalid_request' },
  { code: 'invalid_image', message: 'Invalid image', kind: 'invalid_request' },
  { code: 'image_too_large', message: 'Image too large', kind: 'invalid_request' },
  { code: 'unsupported_image_media_type', message: 'Bad type', kind: 'invalid_request' },
  { code: 'failed_to_download_image', message: 'No image', kind: 'invalid_request' },
  { code: 'bio_policy', message: 'Refused', kind: 'invalid_request' },
  { code: 'misalignment_policy_violation', message: 'Refused', kind: 'invalid_request' },
  { code: 'data_residency_mismatch', message: 'Wrong region', kind: 'account' },
  { code: 'permission_error', message: 'Not this model', kind: 'model_not_found' },
  { code: 'vector_store_timeout', message: 'Timed out', kind: 'server_error' },
  {
    code: 'invalid_image',
    message: 'Invalid image in field context_length_exceeded',
    kind: 'invalid_request',
  },
  { code: 'context_length_exceeded', message: '', kind: 'overflow' },
  { code: 'overloaded_error', message: 'Overloaded', kind: 'overloaded' },
  { code: 'rate_limit_exceeded', message: 'slow down', kind: 'rate_limit' },
  { code: 'server_error', message: 'the response failed', kind: 'server_error' },
  { code: null, message: 'Anthropic stream ended before message_stop', kind: 'unknown' },
])('it reads a stream that failed with the code $code as $kind', (row) => {
  expect(pickFailureKind({ status: null, code: row.code, message: row.message })).toBe(row.kind);
});
