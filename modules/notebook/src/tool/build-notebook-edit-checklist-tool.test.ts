import { expect, test } from 'bun:test';
import { readTestProjectionDrift } from '@heynixie/log/test-utils';
import invariant from 'tiny-invariant';
import { pickText, startTestNotebook } from '../test-utils';
import { buildNotebookTools } from './build-notebook-tools';

async function setupTest() {
  const ctx = await startTestNotebook();

  const created = await ctx.call('notebook.write', {
    title: 'Book fair',
    checklist: [{ text: 'Print tickets', section: 'Desk' }, { text: 'Pick shelves' }],
  });

  invariant(created.status === 'ok');

  return { ...ctx, note: pickText(created.result['note']) };
}

test('it applies a checklist batch to one version and keeps numbers after moving and reopening', async () => {
  const ctx = await setupTest();

  const note = ctx.note;

  const edited = await ctx.call('notebook.edit_checklist', {
    note,
    version: 1,
    changes: [
      { check: 1 },
      { edit: 2, text: 'Pick tables', note: 'At least four' },
      { move: 2, section: 'Hall' },
      { add: 'Buy pens', section: 'Desk' },
    ],
  });

  expect(edited).toMatchObject({ result: { note, version: 2, added: [3] } });

  const normal = await ctx.call('notebook.read', { note });

  expect(normal).toMatchObject({
    result: {
      checkedCount: 1,
      body: '## Hall\n- [ ] 2. Pick tables\n  At least four\n\n## Desk\n- [ ] 3. Buy pens',
    },
  });

  const complete = await ctx.call('notebook.read', { note, includeChecked: true });

  expect(complete).toMatchObject({
    result: { body: expect.stringContaining('- [x] 1. Print tickets') },
  });

  await ctx.call('notebook.edit_checklist', {
    note,
    version: 2,
    changes: [{ uncheck: 1 }, { move: 1, section: null }],
  });

  const reopened = await ctx.call('notebook.read', { note });

  expect(reopened).toMatchObject({
    result: { version: 3, body: expect.stringContaining('- [ ] 1. Print tickets') },
  });

  const original = await ctx.call('notebook.read', { note, version: 1 });

  expect(original).toMatchObject({
    result: { body: expect.stringContaining('2. Pick shelves') },
  });
});

test('it rolls back unknown items, refuses stale changes, and keeps a checklist through metadata edits', async () => {
  const ctx = await setupTest();

  const note = ctx.note;

  const failed = await ctx.call('notebook.edit_checklist', {
    note,
    version: 1,
    changes: [{ check: 2 }, { move: 4, section: 'Desk' }],
  });

  const overwritten = await ctx.call('notebook.edit', { note, version: 1, body: 'Replace all' });
  const retitled = await ctx.call('notebook.edit', { note, version: 1, title: 'School fair' });

  const stale = await ctx.call('notebook.edit_checklist', {
    note,
    version: 1,
    changes: [{ check: 1 }],
  });

  const found = await ctx.call('notebook.find', { query: 'shelves' });

  expect(failed).toMatchObject({ refusalCode: 'UNKNOWN_ITEM' });
  expect(overwritten).toMatchObject({ refusalCode: 'IS_CHECKLIST' });
  expect(retitled).toMatchObject({ result: { version: 2 } });
  expect(stale).toMatchObject({ refusalCode: 'STALE_VERSION' });

  expect(found).toMatchObject({
    result: { notes: [{ note, title: 'School fair', isChecklist: true }] },
  });

  const current = await ctx.call('notebook.read', { note });

  expect(current).toMatchObject({
    result: { checkedCount: 0, version: 2 },
  });
});

test('it keeps links from two checklist items to one page distinct', async () => {
  const ctx = await setupTest();
  const page = await ctx.call('notebook.write', { title: 'Hall map', body: 'Keep exits clear.' });

  invariant(page.status === 'ok');

  const note = pickText(page.result['note']);

  const link = (item: number) => ({
    from: { checklist: ctx.note, item },
    to: { note },
    type: 'cites',
  });

  await ctx.call('notebook.link', link(1));
  await ctx.call('notebook.link', link(2));

  const missing = await ctx.call('notebook.link', link(3));

  expect(missing).toMatchObject({ refusalCode: 'UNKNOWN_ITEM' });

  const before = await ctx.call('notebook.read', { note });

  expect(before).toMatchObject({ result: { backlinkCount: 2 } });

  await ctx.call('notebook.unlink', link(1));

  const after = await ctx.call('notebook.read', { note });

  expect(after).toMatchObject({
    result: { backlinks: [{ from: ctx.note, item: 2 }] },
  });

  const forward = await ctx.call('notebook.read', { note: ctx.note });

  expect(forward).toMatchObject({
    result: { links: [{ item: 2, to: { note } }] },
  });
});

test('it rejects mixing a page with a checklist and keeps ordinary pages unstructured', async () => {
  const ctx = await startTestNotebook();

  const mixed = await ctx.call('notebook.write', {
    title: 'Delivery',
    body: 'Arrives soon.',
    checklist: [],
  });

  const missing = await ctx.call('notebook.write', { title: 'Delivery' });
  const page = await ctx.call('notebook.write', { title: 'Delivery', body: 'Arrives soon.' });

  invariant(page.status === 'ok');

  const edit = await ctx.call('notebook.edit_checklist', {
    note: pickText(page.result['note']),
    version: 1,
    changes: [{ add: 'Open box' }],
  });

  const records = await ctx.readRecords(['notebook.note_written']);

  expect(mixed.status).toBe('error');
  expect(missing.status).toBe('error');
  expect(edit).toMatchObject({ refusalCode: 'NOT_CHECKLIST' });
  expect(records).toHaveLength(1);
});

test('it counts checked items towards the note limit and leaves their text out of tool records', async () => {
  const ctx = await startTestNotebook({ settings: { noteChars: 20 } });
  const created = await ctx.call('notebook.write', { title: 'Sketches', checklist: [] });

  invariant(created.status === 'ok');

  const note = pickText(created.result['note']);
  const changes = [{ add: 'Choose inks' }, { check: 1 }];

  const edited = await ctx.call('notebook.edit_checklist', { note, version: 1, changes });

  const tooLong = await ctx.call('notebook.edit_checklist', {
    note,
    version: 2,
    changes: [{ add: 'Ink' }],
  });

  const tools = buildNotebookTools(() => ctx.notebook);
  const edit = tools.find((tool) => tool.name === 'notebook.edit_checklist');
  const write = tools.find((tool) => tool.name === 'notebook.write');

  expect(edited).toMatchObject({ result: { added: [1], version: 2 } });
  expect(tooLong).toMatchObject({ refusalCode: 'NOTE_TOO_LONG' });
  expect(edit?.recordInput?.({ note, version: 1, changes })).toStrictEqual({ note, version: 1 });

  expect(
    write?.recordInput?.({ title: 'Sketches', checklist: [{ text: 'Choose inks' }] }),
  ).toStrictEqual({});
});

test('it replays item links and keeps a broken link removable by its exact source', async () => {
  const ctx = await setupTest();
  const page = await ctx.call('notebook.write', { title: 'Price list', body: 'Await delivery.' });

  invariant(page.status === 'ok');

  const note = pickText(page.result['note']);
  const link = { from: { checklist: ctx.note, item: 2 }, to: { note }, type: 'cites' };

  await ctx.call('notebook.link', link);
  await ctx.forget({ note, by: 'user' });

  const check = await ctx.call('notebook.check', {});
  const unlinked = await ctx.call('notebook.unlink', link);
  const drift = await readTestProjectionDrift(ctx.log);

  expect(check).toMatchObject({ result: { dangling: [link] } });
  expect(unlinked).toMatchObject({ result: { unlinked: true } });
  expect(drift).toStrictEqual([]);
});
