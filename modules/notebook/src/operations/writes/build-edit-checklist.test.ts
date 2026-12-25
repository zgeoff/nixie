import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { startNotebookTestHost } from '../../test-utils/start-notebook-test-host.ts';

async function setupTest() {
  const ctx = await startNotebookTestHost({ noteChars: 60 });

  const list = await ctx.asAssistant('notebook.write', {
    title: 'Jobs',
    checklist: [{ text: 'Sow' }, { text: 'Weed', section: 'Beds' }],
  });

  return { ...ctx, noteID: list.noteID };
}

test('it makes one version of a batch, gives the numbers it added, and hides checked items', async () => {
  const ctx = await setupTest();

  const noteID = ctx.noteID;

  const changed = await ctx.asAssistant('notebook.edit-checklist', {
    noteID,
    version: 1,
    changes: [{ check: 1 }, { add: 'Prune' }, { move: 2, section: null }],
  });

  const open = await ctx.asAssistant('notebook.read', { noteID });
  const all = await ctx.asAssistant('notebook.read', { noteID, includeChecked: true });

  const openRead =
    open.kind === 'note'
      ? { body: open.body, checkedCount: open.checkedCount, isChecklist: open.isChecklist }
      : null;

  const allRead = all.kind === 'note' ? { body: all.body } : null;

  expect({
    changed: { version: changed.version, added: changed.added, isPrivate: changed.isPrivate },
    open: openRead,
    all: allRead,
  }).toStrictEqual({
    changed: { version: 2, added: [3], isPrivate: false },
    open: { body: '- [ ] 2. Weed\n- [ ] 3. Prune', checkedCount: 1, isChecklist: true },
    all: { body: '- [x] 1. Sow\n- [ ] 2. Weed\n- [ ] 3. Prune' },
  });
});

test('it gives each field of a new item a line of its own on the card, so an edit fits the field', async () => {
  const ctx = await startNotebookTestHost();

  const list = await ctx.asAssistant('notebook.write', {
    title: 'Jobs',
    checklist: [{ text: 'Sow' }],
  });

  ctx.hold('notebook.edit-checklist');

  await ctx.assistant().act('notebook.edit-checklist', {
    noteID: list.noteID,
    version: 1,
    changes: [{ add: 'Prune', detail: 'the plum', section: 'Trees' }],
  });

  const [question] = await ctx.readOpenQuestions();

  invariant(question?.description.kind === 'drawn', 'the change waits on a card');

  expect(question.description.value.fields).toStrictEqual([
    { label: 'Note', value: 'Jobs' },
    { label: 'Add (1)', value: 'Prune', edit: { path: ['changes', 0, 'add'], kind: 'text' } },
    {
      label: 'Detail (1)',
      value: 'the plum',
      edit: { path: ['changes', 0, 'detail'], kind: 'text' },
    },
    {
      label: 'Section (1)',
      value: 'Trees',
      edit: { path: ['changes', 0, 'section'], kind: 'text' },
    },
  ]);
});

test('it takes more than 50 changes in one version', async () => {
  const ctx = await startNotebookTestHost();

  const list = await ctx.asAssistant('notebook.write', {
    title: 'Jobs',
    checklist: [{ text: 'Sow' }],
  });

  const changed = await ctx.asAssistant('notebook.edit-checklist', {
    noteID: list.noteID,
    version: 1,
    changes: Array.from({ length: 51 }, (_, index) => ({ add: `Row ${String(index)}` })),
  });

  expect({ version: changed.version, added: changed.added.length }).toStrictEqual({
    version: 2,
    added: 51,
  });
});

test('it counts an emoji as one character of the limit', async () => {
  const ctx = await setupTest();

  const changed = await ctx.asAssistant('notebook.edit-checklist', {
    noteID: ctx.noteID,
    version: 1,
    changes: [{ add: '🌱'.repeat(10) }],
  });

  expect(changed.version).toBe(2);
});

test.each([
  ['a stale version', { version: 2, changes: [{ check: 9 }] }, { kind: 'stale', version: 1 }],
  [
    'an item that is not there, and makes no change of the batch',
    { version: 1, changes: [{ check: 1 }, { check: 9 }] },
    { kind: 'no-item', item: 9 },
  ],
  ['changes that change nothing', { version: 1, changes: [{ uncheck: 1 }] }, { kind: 'unchanged' }],
  [
    'more characters than a note holds, checked items counted',
    { version: 1, changes: [{ add: 'x'.repeat(50) }, { check: 3 }] },
    { kind: 'too-long', maxChars: 60 },
  ],
] as const)('it refuses %s', async (_what, input, refusal) => {
  const ctx = await setupTest();

  const refused = await ctx.asAssistantRefused('notebook.edit-checklist', {
    noteID: ctx.noteID,
    version: input.version,
    changes: [...input.changes],
  });

  const read = await ctx.asAssistant('notebook.read', { noteID: ctx.noteID });

  const version = read.kind === 'note' ? read.version : null;

  expect({ refused, version }).toStrictEqual({ refused: refusal, version: 1 });
});

test('it refuses a text note, and an edit of the text of a checklist', async () => {
  const ctx = await setupTest();
  const note = await ctx.asAssistant('notebook.write', { title: 'Beds', body: 'Sow.' });

  expect({
    note: await ctx.asAssistantRefused('notebook.edit-checklist', {
      noteID: note.noteID,
      version: 1,
      changes: [{ check: 1 }],
    }),
    list: await ctx.asAssistantRefused('notebook.edit', { noteID: ctx.noteID, append: 'x' }),
  }).toStrictEqual({ note: { kind: 'not-checklist' }, list: { kind: 'is-checklist' } });
});
