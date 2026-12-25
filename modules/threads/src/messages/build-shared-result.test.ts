import { expect, test } from 'bun:test';
import type { ActionID, ActionResult } from '@heynixie/kernel';
import { toTagged } from '@zgeoff/std';
import { buildSharedResult } from './build-shared-result.ts';

test('it leaves out what a private result returned, and keeps what the user changed', () => {
  const shared = buildSharedResult({
    kind: 'done',
    actionID: toTagged<ActionID>('action-1'),
    value: 'peas',
    isPrivate: true,
    edits: [{ path: ['text'], label: 'Text', isPrivate: true }],
  });

  expect(shared).toStrictEqual({
    kind: 'done',
    actionID: toTagged<ActionID>('action-1'),
    value: null,
    isPrivate: true,
    edits: [{ path: ['text'], label: 'Text', isPrivate: true }],
  });
});

test('it keeps a public result whole', () => {
  const result: ActionResult = {
    kind: 'done',
    actionID: toTagged<ActionID>('action-1'),
    value: 'peas',
  };

  expect(buildSharedResult(result)).toStrictEqual(result);
});
