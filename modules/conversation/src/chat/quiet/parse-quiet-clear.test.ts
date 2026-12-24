import { expect, test } from 'bun:test';
import { UnreadableEventError } from '@heynixie/kernel';
import { parseQuietClear } from './parse-quiet-clear.ts';

test('it reads conversation.quiet-armed, and drops a field it does not know', () => {
  const event = parseQuietClear('conversation.quiet-armed', {
    timerKey: 'w-1/t-1',
    afterMs: 1000,
    stale: true,
  });

  expect(event).toStrictEqual({
    kind: 'conversation.quiet-armed',
    clear: { timerKey: 'w-1/t-1', afterMs: 1000 },
  });
});

test('it reads conversation.quiet-cleared, which keeps nothing', () => {
  expect(parseQuietClear('conversation.quiet-cleared', {})).toStrictEqual({
    kind: 'conversation.quiet-cleared',
  });
});

test.each([
  [{}, 'timerKey'],
  [{ timerKey: 7 }, 'timerKey'],
  [{ timerKey: 'w-1/t-1' }, 'afterMs'],
  [null, 'content'],
])('it refuses conversation.quiet-armed with %o, and names the field', (clear, field) => {
  expect(() => parseQuietClear('conversation.quiet-armed', clear)).toThrowWithMessage(
    UnreadableEventError,
    `conversation.quiet-armed has no usable ${field}`,
  );
});

test('it refuses a kind that is no quiet event', () => {
  expect(() => parseQuietClear('conversation.slept', {})).toThrow(
    'conversation.slept is not a quiet event kind',
  );
});
