import { expect, test } from 'bun:test';
import type { WrittenMessage } from '../../../system/unsent/build-message-send.ts';
import { buildSendInput } from './build-send-input.ts';

function setupTest() {
  const written: WrittenMessage = {
    about: { type: 'threads.thread', id: 'thread-1' },
    text: 'Include a bike.',
    pasted: [],
    files: [],
    zone: 'Europe/Oslo',
    writtenAtMs: 1_800_000_000_000,
  };

  return { written };
}

test('it sends your words to the thread that you wrote them in', () => {
  const ctx = setupTest();

  expect(buildSendInput(ctx.written)).toStrictEqual({
    threadID: 'thread-1',
    message: 'Include a bike.',
    zone: 'Europe/Oslo',
    writtenAtMs: 1_800_000_000_000,
  });
});

test('it sends what you pasted and attached with your words', () => {
  const ctx = setupTest();

  const input = buildSendInput({
    ...ctx.written,
    pasted: [{ start: 0, end: 7, source: 'pasted' }],
    files: ['file-1'],
  });

  expect(input).toStrictEqual({
    threadID: 'thread-1',
    message: 'Include a bike.',
    pasted: [{ start: 0, end: 7, source: 'pasted' }],
    zone: 'Europe/Oslo',
    files: ['file-1'],
    writtenAtMs: 1_800_000_000_000,
  });
});
