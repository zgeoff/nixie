import { expect, test } from 'bun:test';
import { startNotebookTestHost } from '../test-utils/start-notebook-test-host.ts';

function setupTest() {
  return startNotebookTestHost({ startMs: Date.parse('2031-05-02T08:00:00.000Z') });
}

test.each([
  ['notebook.edit', 'nothing to change', { noteID: 'n-1' }, /^set at least one of/u],
  [
    'notebook.edit',
    'an unknown field',
    { noteID: 'n-1', colour: 'red' },
    /^remove colour; edit takes only/u,
  ],
  ['notebook.edit', 'a blank title', { noteID: 'n-1', title: '  ' }, /^set title/u],
  [
    'notebook.edit',
    'a title of 201 characters',
    { noteID: 'n-1', title: 'a'.repeat(201) },
    /at most 200/u,
  ],
  [
    'notebook.edit',
    'a body of 20001 characters',
    { noteID: 'n-1', body: 'a'.repeat(20_001) },
    /at most 20000/u,
  ],
  ['notebook.edit', 'a tag list that is text', { noteID: 'n-1', tags: 'garden' }, /^set tags/u],
  [
    'notebook.edit',
    '21 tags',
    { noteID: 'n-1', tags: Array.from({ length: 21 }, (_tag, index) => `t${index}`) },
    /at most 20/u,
  ],
  ['notebook.edit', 'a text isPrivate', { noteID: 'n-1', isPrivate: 'yes' }, /^set isPrivate/u],
  ['notebook.edit', 'a version of zero', { noteID: 'n-1', version: 0, body: 'x' }, /^set version/u],
  [
    'notebook.edit',
    'a version that is text',
    { noteID: 'n-1', version: '2', body: 'x' },
    /^set version/u,
  ],
  [
    'notebook.edit',
    'a version with nothing to change',
    { noteID: 'n-1', version: 2 },
    /^set at least one of/u,
  ],
  ['notebook.write', 'no title', { body: 'x' }, /^set title/u],
  [
    'notebook.write',
    'an unknown field',
    { title: 'x', body: 'y', colour: 'red' },
    /^remove colour; write takes only/u,
  ],
  ['notebook.find', 'neither text nor tag', { include: 'all' }, /^set text, tag or both/u],
  ['notebook.find', 'blank text', { text: '  ' }, /^set text to 1 to 200/u],
  ['notebook.find', 'an unknown include', { text: 'rye', include: 'retired' }, /^set include/u],
  ['notebook.find', 'an unknown field', { query: 'rye' }, /^remove query/u],
  [
    'notebook.forget',
    'no version',
    { noteID: 'n-1' },
    /^set version to the version notebook.read returned$/u,
  ],
  [
    'notebook.forget',
    'a version of zero',
    { noteID: 'n-1', version: 0 },
    /^set version to the version notebook.read returned$/u,
  ],
  [
    'notebook.forget',
    'a fractional version',
    { noteID: 'n-1', version: 1.5 },
    /^set version to the version notebook.read returned$/u,
  ],
  [
    'notebook.forget',
    'an extra field',
    { noteID: 'n-1', version: 1, extra: true },
    /^remove extra; send only noteID and version$/u,
  ],
  [
    'notebook.link',
    'a target of another kind',
    { fromNoteID: 'n-1', to: { kind: 'memory', noteID: 'm' }, type: 'related' },
    /^set to/u,
  ],
  [
    'notebook.link',
    'a note target with an extra field',
    { fromNoteID: 'n-1', to: { kind: 'note', noteID: 'n-2', why: 1 }, type: 'related' },
    /^set to/u,
  ],
  [
    'notebook.link',
    'a note target that names an event',
    { fromNoteID: 'n-1', to: { kind: 'note', eventID: 'e-1' }, type: 'related' },
    /^set to/u,
  ],
  [
    'notebook.link',
    'an unknown type',
    { fromNoteID: 'n-1', to: { kind: 'note', noteID: 'n-2' }, type: 'likes' },
    /^set type to one of related, cites/u,
  ],
  [
    'notebook.link',
    'a blank reason',
    { fromNoteID: 'n-1', to: { kind: 'note', noteID: 'n-2' }, type: 'related', reason: ' ' },
    /^set reason/u,
  ],
  ['notebook.list', 'a limit of zero', { limit: 0 }, /^set limit/u],
  ['notebook.list', 'a limit over 200', { limit: 201 }, /^set limit/u],
  ['notebook.list', 'a fractional limit', { limit: 2.5 }, /^set limit/u],
  [
    'notebook.list',
    'a cursor with an extra field',
    { after: { editedAtMs: 7, noteID: 'n-1', title: 'x' } },
    /^set after/u,
  ],
  ['notebook.list', 'an unknown include', { include: 'retired' }, /^set include/u],
  ['notebook.list', 'an unknown field', { page: 2 }, /^remove page; list takes only/u],
  [
    'notebook.read',
    'no noteID',
    {},
    /^set noteID to the ID that notebook\.write, notebook\.list or notebook\.find returned$/u,
  ],
  [
    'notebook.read',
    'a noteID that is a number',
    { noteID: 7 },
    /^set noteID to the ID that notebook\.write, notebook\.list or notebook\.find returned$/u,
  ],
  [
    'notebook.read',
    'a blank noteID',
    { noteID: '  ' },
    /^set noteID to the ID that notebook\.write, notebook\.list or notebook\.find returned$/u,
  ],
  [
    'notebook.link',
    'no fromNoteID',
    { to: { kind: 'note', noteID: 'n-2' }, type: 'related' },
    /^set fromNoteID to the ID that notebook\.write/u,
  ],
  [
    'notebook.link',
    'a note target with a blank noteID',
    { fromNoteID: 'n-1', to: { kind: 'note', noteID: ' ' }, type: 'related' },
    /^set to/u,
  ],
  ['notebook.list', 'a cursor with no noteID', { after: { editedAtMs: 7 } }, /^set after/u],
])('it refuses to %s with %s, saying how to fix the input', async (name, _case, input, issue) => {
  const ctx = await setupTest();
  const result = await ctx.owner().actUnchecked(name, input);

  expect(result).toMatchObject({
    kind: 'invalid',
    issues: [{ message: expect.stringMatching(issue) }],
  });
});
