import { expect, test } from 'bun:test';
import type { MemoryKillRead } from '@heynixie/sandbox';
import { pickMemoryKillEnd } from './pick-memory-kill-end';
import type { RequestEnd } from './run-loop-request';

test('it names the memory limit when the kill count rose while the guest failed', () => {
  const end: RequestEnd = {
    kind: 'guest_failed',
    detail: 'the guest closed its channel with no answer',
    usage: null,
  };

  expect(
    pickMemoryKillEnd(end, { kind: 'count', kills: 2 }, { kind: 'count', kills: 3 }, 768),
  ).toStrictEqual({
    kind: 'guest_failed',
    detail: 'the guest ran out of memory in its 768 MiB sandbox',
    usage: null,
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
  const end: RequestEnd = {
    kind: 'guest_failed',
    detail: 'the guest closed its channel with no answer',
    usage: null,
  };

  expect(pickMemoryKillEnd(end, row.before, row.after, 768)).toStrictEqual(end);
});

test('it keeps an end that is no guest failure as it is, even when the kill count rose', () => {
  const end: RequestEnd = { kind: 'aborted', usage: null };

  expect(
    pickMemoryKillEnd(end, { kind: 'count', kills: 0 }, { kind: 'count', kills: 1 }, 768),
  ).toStrictEqual(end);
});
