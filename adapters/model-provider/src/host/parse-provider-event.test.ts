import { expect, test } from 'bun:test';
import type { AnswerMessage } from '../types.ts';
import { parseProviderEvent } from './parse-provider-event.ts';

function setupTest() {
  const message: AnswerMessage = {
    role: 'assistant',
    content: [
      { type: 'reasoning', text: 'Think.', signature: 'sig-1' },
      { type: 'text', text: 'Peas.' },
      {
        type: 'tool-use',
        id: 'call-1',
        name: 'notes_write',
        input: { text: 'sow', count: 2, tags: ['a'] },
      },
    ],
    source: { provider: 'anthropic', api: 'anthropic-messages', model: 'claude-haiku-5-5' },
  };

  const answer = {
    kind: 'answer',
    message,
    stop: 'tool_uses',
    usage: {
      inputTokens: 10,
      cacheReadTokens: 0,
      cacheWriteTokens: 5,
      cacheWriteHourTokens: 2,
      outputTokens: 3,
    },
  } as const;

  return { answer };
}

test.each([
  { kind: 'text-delta', text: 'Pe' },
  { kind: 'reasoning-delta', text: 'Th' },
  { kind: 'failed', error: 'rate_limit', detail: 'slow down', retryAtMs: 1_700_000_000_000 },
  { kind: 'failed', error: 'sandbox', detail: 'the guest failed: out of file handles' },
])('it accepts a well-formed $kind frame as it is', (frame) => {
  expect(parseProviderEvent(frame)).toStrictEqual(frame);
});

test('it accepts a well-formed answer frame as it is', () => {
  const ctx = setupTest();

  expect(parseProviderEvent(ctx.answer)).toStrictEqual(ctx.answer);
});

test.each([
  { name: 'a frame that is not an object', frame: 'answer' },
  { name: 'an unknown kind', frame: { kind: 'tool-run', text: 'rm' } },
  { name: 'a delta with no text', frame: { kind: 'text-delta' } },
  {
    name: 'a memory kill that the guest claims',
    frame: { kind: 'failed', error: 'out_of_memory', detail: 'the guest ran out of memory' },
  },
  {
    name: 'a retry time that is not a whole number',
    frame: { kind: 'failed', error: 'rate_limit', detail: '', retryAtMs: 'soon' },
  },
  {
    name: 'a cost that is no mark of a free request',
    frame: { kind: 'failed', error: 'rate_limit', detail: '', isFree: 'yes' },
  },
  { name: 'an unknown failure kind', frame: { kind: 'failed', error: 'teapot', detail: '' } },
])('it refuses $name', (row) => {
  expect(parseProviderEvent(row.frame)).toBeNull();
});

test.each([
  { name: 'an unknown stop', patch: { stop: 'paused' }, messagePatch: {} },
  {
    name: 'a negative token count',
    patch: { usage: { inputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: -1 } },
    messagePatch: {},
  },
  {
    name: 'more cache writes for an hour than cache writes',
    patch: {
      usage: {
        inputTokens: 1,
        cacheReadTokens: 0,
        cacheWriteTokens: 4,
        cacheWriteHourTokens: 5,
        outputTokens: 1,
      },
    },
    messagePatch: {},
  },
  { name: 'a message from the user', patch: {}, messagePatch: { role: 'user' } },
  {
    name: 'a call whose input is not an object',
    patch: {},
    messagePatch: { content: [{ type: 'tool-use', id: 'c', name: 'n', input: [1] }] },
  },
  {
    name: 'an unknown block type',
    patch: {},
    messagePatch: { content: [{ type: 'image', data: '' }] },
  },
])('it refuses an answer with $name', (row) => {
  const ctx = setupTest();

  const frame = {
    ...ctx.answer,
    ...row.patch,
    message: { ...ctx.answer.message, ...row.messagePatch },
  };

  expect(parseProviderEvent(frame)).toBeNull();
});

test('it drops fields the loop does not read', () => {
  expect(parseProviderEvent({ kind: 'text-delta', text: 'Pe', secret: 'x' })).toStrictEqual({
    kind: 'text-delta',
    text: 'Pe',
  });
});
