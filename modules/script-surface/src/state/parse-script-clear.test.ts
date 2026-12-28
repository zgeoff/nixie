import { expect, test } from 'bun:test';
import { UnreadableEventError } from '@heynixie/kernel';
import { parseScriptClear } from './parse-script-clear.ts';

test.each([
  {
    kind: 'scripts.started',
    clear: {
      actionID: 'action-1',
      starterID: 'home',
      startedAtMs: 1,
      cause: [{ type: 'threads.thread', id: 'home' }],
    },
  },
  { kind: 'scripts.fixed', clear: { zone: 'UTC', functions: ['shed.look'], seed: 'a' } },
  {
    kind: 'scripts.fixed',
    clear: {
      zone: 'UTC',
      functions: [{ operation: 'shed.look', area: 'shed', name: 'look' }],
      seed: 'a',
    },
  },
  {
    kind: 'scripts.heard',
    clear: {
      place: 1,
      operation: 'shed.look',
      count: 1,
      kind: 'done',
      actionID: null,
    },
  },
  { kind: 'scripts.reported', clear: { scriptID: 'a', state: 'threw', isTold: true } },
])('it reads what $kind keeps', (event) => {
  expect(parseScriptClear(event.kind, event.clear)).toStrictEqual(
    expect.objectContaining({ clear: event.clear }),
  );
});

test('it reads older script results without carrying their source lists forward', () => {
  const clear = { place: 1, operation: 'shed.look', count: 1, kind: 'done', actionID: null };
  const earlier = { ...clear, sources: [{ type: 'shed.book', id: 'book-1' }] };

  expect(parseScriptClear('scripts.heard', earlier)).toStrictEqual({
    kind: 'scripts.heard',
    clear,
  });
});

test('it refuses an event whose fields do not fit', () => {
  expect(() => parseScriptClear('scripts.fixed', { zone: 'UTC' })).toThrow(UnreadableEventError);
});

test('it refuses a kind of another feature', () => {
  expect(() => parseScriptClear('shed.opened', {})).toThrowWithMessage(
    Error,
    'shed.opened is not a scripts event kind',
  );
});
