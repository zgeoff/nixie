import { expect, test } from 'bun:test';
import type { MemoryKillRead, ModelEvent } from '../types.ts';
import { pickMemoryKillEnd } from './pick-memory-kill-end.ts';

test('it names the memory limit when the kill count rose while the guest failed', () => {
  const end: ModelEvent = {
    kind: 'failed',
    error: 'unknown',
    detail: 'the provider guest closed its channel before it answered',
  };

  expect(
    pickMemoryKillEnd(end, { kind: 'count', kills: 2 }, { kind: 'count', kills: 3 }, 512),
  ).toStrictEqual({
    kind: 'failed',
    error: 'unknown',
    detail: 'the provider guest ran out of memory in its 512 MiB sandbox',
  });
});

test.each<{ name: string; before: MemoryKillRead; after: MemoryKillRead }>([
  {
    name: 'an unchanged count',
    before: { kind: 'count', kills: 2 },
    after: { kind: 'count', kills: 2 },
  },
  { name: 'an unsupported read', before: { kind: 'unsupported' }, after: { kind: 'unsupported' } },
  { name: 'a failed first read', before: { kind: 'failed' }, after: { kind: 'count', kills: 1 } },
  { name: 'a failed second read', before: { kind: 'count', kills: 0 }, after: { kind: 'failed' } },
])('it keeps the guest failure as it is after $name', (row) => {
  const end: ModelEvent = {
    kind: 'failed',
    error: 'unknown',
    detail: 'the provider guest closed its channel before it answered',
  };

  expect(pickMemoryKillEnd(end, row.before, row.after, 512)).toStrictEqual(end);
});

test('it keeps an end that is no failure as it is, even when the kill count rose', () => {
  const end: ModelEvent = {
    kind: 'answer',
    message: {
      role: 'assistant',
      content: [{ type: 'text', text: 'Plant garlic now.' }],
      source: { provider: 'anthropic', api: 'anthropic-messages', model: 'claude-test-1' },
    },
    stop: 'end',
  };

  expect(
    pickMemoryKillEnd(end, { kind: 'count', kills: 0 }, { kind: 'count', kills: 1 }, 512),
  ).toStrictEqual(end);
});
