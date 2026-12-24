import { expect, test } from 'bun:test';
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
