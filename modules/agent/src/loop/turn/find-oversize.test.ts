import { expect, test } from 'bun:test';
import type { ModelRequest } from '../../types.ts';
import { findOversize } from './find-oversize.ts';

function setupTest() {
  const request: ModelRequest = {
    cacheKey: 'bed',
    system: 'You tend a garden.',
    tools: [],
    messages: [{ role: 'user', text: 'Où?' }],
  };

  return { request, bytes: new TextEncoder().encode(JSON.stringify(request)).length };
}

test('it counts the bytes of the request as JSON, and not its characters', () => {
  const ctx = setupTest();
  const characters = JSON.stringify(ctx.request).length;

  expect(findOversize(ctx.request, characters)).toStrictEqual({
    bytes: characters + 1,
    limitBytes: characters,
  });
});

test('it lets a request through that takes the limit to the byte', () => {
  const ctx = setupTest();

  expect(findOversize(ctx.request, ctx.bytes)).toBeNull();
});

test('it lets any request through to a provider with no limit', () => {
  const ctx = setupTest();

  expect(findOversize(ctx.request, undefined)).toBeNull();
});
