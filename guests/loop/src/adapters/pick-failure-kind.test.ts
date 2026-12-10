import { expect, test } from 'bun:test';
import { pickFailureKind } from './pick-failure-kind';

test.each([
  {
    status: 400,
    body: '{"type":"error","error":{"type":"invalid_request_error","message":"too many images"}}',
    kind: 'invalid_request',
  },
  {
    status: 400,
    body: '{"type":"error","error":{"type":"invalid_request_error","message":"prompt is too long: 213462 tokens > 200000 maximum"}}',
    kind: 'overflow',
  },
  {
    status: 400,
    body: '{"error":{"code":"context_length_exceeded","message":"Your input exceeds the context window of this model."}}',
    kind: 'overflow',
  },
  {
    status: 413,
    body: '{"type":"error","error":{"type":"request_too_large","message":"Request exceeds the maximum size"}}',
    kind: 'invalid_request',
  },
  { status: 401, body: '{"error":{"type":"authentication_error"}}', kind: 'auth' },
  { status: 403, body: '{"error":{"type":"permission_error"}}', kind: 'auth' },
  { status: 402, body: '{}', kind: 'billing' },
  { status: 404, body: '{"error":{"type":"not_found_error"}}', kind: 'model_not_found' },
  { status: 429, body: '{"error":{"type":"rate_limit_error"}}', kind: 'rate_limit' },
  { status: 429, body: '{"error":{"code":"insufficient_quota"}}', kind: 'quota' },
  { status: 529, body: '{"error":{"type":"overloaded_error"}}', kind: 'overloaded' },
  { status: 500, body: '{"error":{"type":"api_error"}}', kind: 'server_error' },
  { status: 409, body: '{}', kind: 'unknown' },
])('it reads HTTP $status with $body as $kind', (row) => {
  expect(pickFailureKind({ status: row.status, body: row.body }, 'the request failed')).toBe(
    row.kind,
  );
});

test.each([
  {
    detail: '{"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}',
    kind: 'overloaded',
  },
  { detail: 'rate_limit_exceeded: slow down', kind: 'rate_limit' },
  { detail: 'server_error: the response failed', kind: 'server_error' },
  { detail: 'Anthropic stream ended before message_stop', kind: 'unknown' },
])('it reads a stream that failed with $detail as $kind', (row) => {
  expect(pickFailureKind(null, row.detail)).toBe(row.kind);
});
