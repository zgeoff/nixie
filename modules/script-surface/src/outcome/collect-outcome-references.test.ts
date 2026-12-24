import { expect, test } from 'bun:test';
import { collectOutcomeReferences } from './collect-outcome-references.ts';

test('it goes with each action that the script heard and with each source of its answer, once', () => {
  const note = { type: 'notebook.note', id: 'note-1' };

  const references = collectOutcomeReferences([
    {
      operation: 'notebook.read',
      count: 1,
      kind: 'done',
      answer: { ok: true, value: null },
      actionID: 'action-1',
      sources: [note],
      isPrivate: false,
    },
    {
      operation: 'notebook.read',
      count: 2,
      kind: 'done',
      answer: { ok: true, value: null },
      actionID: 'action-2',
      sources: [note],
      isPrivate: false,
    },
    {
      operation: 'scripts.help',
      count: 1,
      kind: 'done',
      answer: { ok: true, value: '' },
      actionID: null,
      sources: [],
      isPrivate: false,
    },
  ]);

  expect(references).toStrictEqual([
    { role: 'quotes', target: { type: 'kernel.action', id: 'action-1' } },
    { role: 'copies', target: note },
    { role: 'quotes', target: { type: 'kernel.action', id: 'action-2' } },
  ]);
});
