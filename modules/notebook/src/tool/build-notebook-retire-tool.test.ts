import { expect, test } from 'bun:test';
import { readTestProjectionDrift } from '@heynixie/log/test-utils';
import invariant from 'tiny-invariant';
import { formatUTC } from '../note/format-utc';
import { buildNotebookToolCaller, pickText, startTestNotebook } from '../test-utils';

async function setupTest() {
  const ctx = await startTestNotebook();

  const write = async (title: string) => {
    const outcome = await ctx.call('notebook.write', { title, body: `Body of ${title}.` });

    invariant(outcome.status === 'ok');

    return pickText(outcome.result['note']);
  };

  const readNoteID = async (shortID: string) => {
    const records = await ctx.readRecords(['notebook.note_written']);

    const found = records.find((entry) => entry.record.payload['shortID'] === shortID);

    return pickText(found?.record.payload['note']);
  };

  const readNotebookRecords = async () => {
    const records = await ctx.readRecords([
      'notebook.note_written',
      'notebook.note_edited',
      'notebook.linked',
      'notebook.unlinked',
      'notebook.note_read',
      'notebook.private_opened',
      'notebook.note_retired',
      'notebook.note_unretired',
      'notebook.note_forgetting',
      'notebook.note_forgotten',
    ]);

    return records.map((entry) => ({ sequence: entry.record.sequence, kind: entry.record.kind }));
  };

  return { ...ctx, write, readNoteID, readNotebookRecords };
}

test('it retires a note and answers its short ID, title, isRetired and retiredAt', async () => {
  const ctx = await setupTest();
  const note = await ctx.write('Boiler notes');
  const noteID = await ctx.readNoteID(note);
  const outcome = await ctx.call('notebook.retire', { note });

  expect(outcome).toStrictEqual({
    status: 'ok',
    result: {
      note,
      title: 'Boiler notes',
      isRetired: true,
      retiredAt: formatUTC(ctx.clock.now()),
    },
    record: { note, isRetired: true },
    hidden: { uuids: { [note]: noteID } },
  });
});

test('it writes no version and changes no link when it retires a note', async () => {
  const ctx = await setupTest();
  const note = await ctx.write('Boiler notes');
  const other = await ctx.write('Heating');

  await ctx.call('notebook.link', { from: other, to: { note }, type: 'related', reason: 'heat' });
  await ctx.call('notebook.link', { from: note, to: { note: other }, type: 'cites' });

  const before = await ctx.call('notebook.read', { note });

  await ctx.call('notebook.retire', { note });

  const history = await ctx.call('notebook.history', { note });
  const after = await ctx.call('notebook.read', { note });

  invariant(before.status === 'ok' && after.status === 'ok' && history.status === 'ok');

  expect({
    versions: history.result['versions'],
    links: after.result['links'],
    backlinks: after.result['backlinks'],
  }).toStrictEqual({
    versions: [expect.objectContaining({ version: 1 })],
    links: before.result['links'],
    backlinks: before.result['backlinks'],
  });
});

test('it unretires a note and answers isRetired false and retiredAt null', async () => {
  const ctx = await setupTest();
  const note = await ctx.write('Boiler notes');

  await ctx.call('notebook.retire', { note });

  const outcome = await ctx.call('notebook.unretire', { note });

  expect(outcome).toStrictEqual({
    status: 'ok',
    result: { note, title: 'Boiler notes', isRetired: false, retiredAt: null },
    record: { note, isRetired: false },
    hidden: { uuids: { [note]: expect.any(String) } },
  });
});

test('it lists an unretired note again in a default find, and reads it as not retired', async () => {
  const ctx = await setupTest();
  const note = await ctx.write('Boiler notes');

  await ctx.call('notebook.retire', { note });
  await ctx.call('notebook.unretire', { note });

  const found = await ctx.call('notebook.find', {});
  const read = await ctx.call('notebook.read', { note });

  invariant(found.status === 'ok' && read.status === 'ok');

  expect({
    found: found.result['notes'],
    isRetired: read.result['isRetired'],
    retiredAt: read.result['retiredAt'],
  }).toStrictEqual({
    found: [expect.objectContaining({ note, title: 'Boiler notes' })],
    isRetired: false,
    retiredAt: null,
  });
});

test('it answers the current state and appends no notebook record for a retire of a retired note', async () => {
  const ctx = await setupTest();
  const note = await ctx.write('Boiler notes');
  const first = await ctx.call('notebook.retire', { note });

  ctx.clock.advance(60_000);

  const before = await ctx.readNotebookRecords();
  const second = await ctx.call('notebook.retire', { note });
  const after = await ctx.readNotebookRecords();
  const read = await ctx.call('notebook.read', { note });

  invariant(first.status === 'ok' && read.status === 'ok');

  expect({
    records: after,
    second,
    readRetiredAt: read.result['retiredAt'],
  }).toStrictEqual({
    records: before,
    second: first,
    readRetiredAt: first.result['retiredAt'],
  });
});

test('it answers the current state and appends no notebook record for an unretire of an active note', async () => {
  const ctx = await setupTest();
  const note = await ctx.write('Boiler notes');
  const before = await ctx.readNotebookRecords();
  const outcome = await ctx.call('notebook.unretire', { note });
  const after = await ctx.readNotebookRecords();
  const read = await ctx.call('notebook.read', { note });

  invariant(outcome.status === 'ok' && read.status === 'ok');

  expect({
    records: after,
    result: outcome.result,
    readRetiredAt: read.result['retiredAt'],
  }).toStrictEqual({
    records: before,
    result: { note, title: 'Boiler notes', isRetired: false, retiredAt: null },
    readRetiredAt: null,
  });
});

test('it appends one record for 2 retires at once', async () => {
  const ctx = await setupTest();
  const note = await ctx.write('Boiler notes');

  await Promise.all([ctx.call('notebook.retire', { note }), ctx.call('notebook.retire', { note })]);

  const records = await ctx.readRecords(['notebook.note_retired']);

  expect(records).toHaveLength(1);
});

test.each([
  { tool: 'notebook.retire', id: 'unknown' },
  { tool: 'notebook.retire', id: 'forgotten' },
  { tool: 'notebook.retire', id: 'uuid' },
  { tool: 'notebook.unretire', id: 'unknown' },
  { tool: 'notebook.unretire', id: 'forgotten' },
  { tool: 'notebook.unretire', id: 'uuid' },
])(
  'it refuses an unknown note, a forgotten note and a UUID with UNKNOWN_NOTE: $tool of a $id ID',
  async (row) => {
    const ctx = await setupTest();
    const kept = await ctx.write('Boiler notes');
    const forgotten = await ctx.write('Old boiler notes');
    const uuid = await ctx.readNoteID(kept);

    await ctx.forget({ note: forgotten });

    const ids: Record<string, string> = { unknown: 'zzzzzzzzzz', forgotten, uuid };
    const note = ids[row.id] ?? '';

    const before = await ctx.readNotebookRecords();
    const outcome = await ctx.call(row.tool, { note });
    const after = await ctx.readNotebookRecords();

    expect({ outcome, records: after }).toStrictEqual({
      outcome: {
        status: 'ok',
        result: { refused: 'UNKNOWN_NOTE', message: `no note has the ID ${note}` },
        record: { refused: 'UNKNOWN_NOTE' },
        refusalCode: 'UNKNOWN_NOTE',
      },
      records: before,
    });
  },
);

test('it keeps a note retired after the notebook starts again from the log', async () => {
  const ctx = await setupTest();
  const note = await ctx.write('Boiler notes');

  await ctx.call('notebook.retire', { note });

  const restarted = await ctx.start();

  const call = buildNotebookToolCaller(() => restarted);

  const read = await call('notebook.read', { note });
  const found = await call('notebook.find', { includeRetired: true });

  invariant(read.status === 'ok' && found.status === 'ok');

  expect({
    isRetired: read.result['isRetired'],
    found: found.result['notes'],
  }).toStrictEqual({
    isRetired: true,
    found: [expect.objectContaining({ note, isRetired: true })],
  });
});

test('it rebuilds the retired flag from the log', async () => {
  const ctx = await setupTest();
  const retired = await ctx.write('Boiler notes');
  const unretired = await ctx.write('Heating');

  await ctx.call('notebook.retire', { note: retired });
  await ctx.call('notebook.retire', { note: unretired });
  await ctx.call('notebook.unretire', { note: unretired });

  const drift = await readTestProjectionDrift(ctx.log);

  expect(drift).toStrictEqual([]);
});
