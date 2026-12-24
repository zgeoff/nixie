import { expect, test } from 'bun:test';
import { collectOutcomeReferences } from './collect-outcome-references.ts';

test('it goes with each action that the script heard and with each source of its answer, once', () => {
  const note = { type: 'notebook.note', id: 'note-1' };

  const references = collectOutcomeReferences([
    {
      actionID: 'action-1',
      sources: [note],
    },
    {
      actionID: 'action-2',
      sources: [note],
    },
    {
      actionID: null,
      sources: [],
    },
  ]);

  expect(references).toStrictEqual([
    { role: 'quotes', target: { type: 'kernel.action', id: 'action-1' } },
    { role: 'copies', target: note },
    { role: 'quotes', target: { type: 'kernel.action', id: 'action-2' } },
  ]);
});
