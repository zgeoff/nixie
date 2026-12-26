import { expect, test } from 'bun:test';
import { describeErrorReply } from './describe-error-reply.ts';

test.each([
  [429, '{"error":{"message":"quota used up"}}', 'Gemini answered 429: quota used up'],
  [400, '[{"error":{"message":"unknown key"}}]', 'Gemini answered 400: unknown key'],
  [
    400,
    '{"error":{"message":"it broke the safety rules"}}',
    'Gemini refused the audio: it broke the safety rules',
  ],
  [503, '<h1>busy</h1>', 'Gemini answered 503: no error detail'],
  [500, '{"error":{}}', 'Gemini answered 500: no error detail'],
])('it words the status %i with the reply %s', (status, reply, sentence) => {
  expect(describeErrorReply(status, reply)).toBe(sentence);
});
