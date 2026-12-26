import { expect, test } from 'bun:test';
import { parseAPIError } from './parse-api-error.ts';

test.each([
  {
    name: 'a Messages error type',
    text: '{"type":"error","error":{"type":"invalid_request_error","message":"too many images"}}',
    error: { status: 400, code: 'invalid_request_error', message: 'too many images' },
  },
  {
    name: 'a Responses error code over its type',
    text: '{"error":{"type":"invalid_request_error","code":"context_length_exceeded","message":"too long"}}',
    error: { status: 400, code: 'context_length_exceeded', message: 'too long' },
  },
  {
    name: 'a Responses error type when its code is null',
    text: '{"error":{"type":"invalid_request_error","code":null,"message":"bad image"}}',
    error: { status: 400, code: 'invalid_request_error', message: 'bad image' },
  },
  {
    name: 'no code from text that is not JSON',
    text: 'Bad Gateway',
    error: { status: 400, code: null, message: 'Bad Gateway' },
  },
  {
    name: 'no code from JSON with no error',
    text: '{"detail":"Bad request"}',
    error: { status: 400, code: null, message: '{"detail":"Bad request"}' },
  },
])('it reads $name', (row) => {
  expect(parseAPIError(400, row.text)).toStrictEqual(row.error);
});
