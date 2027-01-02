import { expect, test } from 'bun:test';
import { EVENTS_OWNER, openEventLog, openLocalKeyRing } from '@heynixie/events';
import type { AppendDraft, OwnedProjections } from '@heynixie/events';
import {
  seedAttachments,
  seedDamagedPayload,
  seedLostAttachment,
} from '@heynixie/events/test-utils';
import type { Policy } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import type { Store } from '@heynixie/storage';
import { createTestStore } from '@heynixie/storage/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { createLogExport } from './create-log-export.ts';
import type { ExportFile, ExportFileAnswer, ExportRules, ExportValue } from './types.ts';

type Row = Readonly<Record<string, ExportValue>>;

interface Written {
  readonly path: string;
  readonly table: string;
  readonly rows: readonly Row[];
}

async function setupTest(rules: Partial<ExportRules> = {}) {
  const ids = { uuid: () => crypto.randomUUID() };
  const keyRing = openLocalKeyRing(crypto.getRandomValues(new Uint8Array(32)));

  const garden: OwnedProjections = {
    owner: 'garden',
    projections: [
      {
        owner: 'garden',
        name: 'beds',
        version: 1,
        kinds: ['garden.planted'],
        mustForget: false,
        reset: () => Promise.resolve(),
        apply: () => Promise.resolve(),
        forget: () => Promise.resolve(),
      },
    ],
  };

  const store = await createTestStore([EVENTS_OWNER]);

  const log = openEventLog({
    keyRing,
    ids,
    projections: [garden],
    inMemory: [],
  });

  await store.withWriteTransaction((tx) => log.bindKeyRing(tx));

  const written: Written[] = [];
  const removed: string[] = [];

  // Reads every row, as the real writer does, and keeps the file only once it has them all.
  const keepFile = async (file: ExportFile): Promise<ExportFileAnswer> => {
    const rows: Row[] = [];

    for await (const values of file.rows) {
      rows.push(
        Object.fromEntries(
          file.columns.map((column, index) => [column.name, values[index] ?? null]),
        ),
      );
    }

    written.push({ path: file.path, table: file.table, rows });

    return {
      kind: 'written',
      remove: () => {
        removed.push(file.path);
      },
    };
  };

  const ports: {
    store: Pick<Store, 'withReadTransaction'>;
    writeFile: typeof keepFile;
    policy: Policy;
  } = {
    store,
    writeFile: keepFile,
    policy: () =>
      Promise.resolve({ kind: 'allow', reason: { text: 'the test allows it', credits: [] } }),
  };

  const testHost = await startTestHost({
    policy: (wired, input) => ports.policy(wired, input),
    features: [
      createLogExport({
        ports: {
          source: {
            store: { withReadTransaction: (work) => ports.store.withReadTransaction(work) },
            log,
          },
          writeFile: (file) => ports.writeFile(file),
        },
        canHoldSecret: () => false,
        toKeylessPayload: (_event, payload) => payload,
        scrubText: (text) => text,
        ...rules,
      }),
    ],
  });

  const plant = (drafts: readonly Partial<AppendDraft>[]) =>
    store.withWriteTransaction(async (tx) => {
      for (const draft of drafts) {
        await log.append(tx, {
          eventID: ids.uuid(),
          atMs: 1000,
          actorID: 'gardener',
          kind: 'garden.planted',
          subject: { type: 'garden.bed', id: 'north' },
          payload: {},
          ...draft,
        });
      }
    });

  return {
    store,
    writePhoto: (eventID: string) =>
      seedAttachments(store, keyRing, eventID, [{ attachmentID: 'photo', sizeBytes: 5 }]),
    ports,
    keepFile,
    written,
    removed,
    plant,
    host: testHost.host,
    exportLog: () => testHost.capability().act('log.export', { path: '/exports/log.db' }),
    readActivity: () => testHost.capability().act('kernel.activity', {}),
    erase: (eventID: string, why: 'forget' | 'expiry' | 'dropped', atMs: number) =>
      store.withWriteTransaction((tx) =>
        log.erase(tx, { eventID }, { actorID: 'actor-a', atMs, why }),
      ),
  };
}

test('it writes each event as one row, with its payload opened and an attachment as its ID and size', async () => {
  const ctx = await setupTest();

  await ctx.plant([
    {
      eventID: 'leeks',
      shortID: 'bed-1',
      references: [{ role: 'follows', target: { type: 'garden.bed', id: 'south' } }],
      clear: { row: 2 },
      payload: { text: 'Leeks in the north bed.' },
    },
  ]);

  await ctx.writePhoto('leeks');

  const result = await ctx.exportLog();

  expect(result).toMatchObject({
    kind: 'done',
    value: { path: '/exports/log.db', events: 1, gaps: 0, withheld: 0 },
  });

  expect(ctx.written).toStrictEqual([
    {
      path: '/exports/log.db',
      table: 'events',
      rows: [
        {
          seq: 1,
          event_id: 'leeks',
          at: '1970-01-01T00:00:01.000Z',
          kind: 'garden.planted',
          origin: 'native',
          actor_id: 'gardener',
          subject_type: 'garden.bed',
          subject_id: 'north',
          short_id: 'bed-1',
          references: '[{"role":"follows","target":{"type":"garden.bed","id":"south"}}]',
          clear: '{"row":2}',
          attachments: '[{"attachmentID":"photo","sizeBytes":5}]',
          payload: '{"text":"Leeks in the north bed."}',
          payload_status: 'present',
          erased_at: null,
          erased_by: null,
        },
      ],
    },
  ]);
});

test('it writes a row for every event of a log longer than a page, and none for an event that lands meanwhile', async () => {
  const ctx = await setupTest();

  await ctx.plant(Array.from({ length: 501 }, () => ({})));

  ctx.ports.writeFile = async (file) => {
    await ctx.plant([{ eventID: 'late' }]);

    return ctx.keepFile(file);
  };

  await ctx.exportLog();

  expect(ctx.written[0]?.rows.map((row) => row['seq'])).toStrictEqual(
    Array.from({ length: 501 }, (_, index) => index + 1),
  );
});

test('it writes a forgotten event as a gap that says when it went, and names an expired one apart', async () => {
  const ctx = await setupTest();

  await ctx.plant([
    { eventID: 'forgotten', payload: { text: 'The key is under the pot.' } },
    { eventID: 'expired', payload: { text: 'Three beds.' } },
  ]);

  await ctx.erase('forgotten', 'forget', 2000);
  await ctx.erase('expired', 'expiry', 3000);

  const result = await ctx.exportLog();

  expect(result).toMatchObject({ kind: 'done', value: { events: 4, gaps: 2, withheld: 0 } });

  expect(ctx.written[0]?.rows.slice(0, 2)).toMatchObject([
    {
      event_id: 'forgotten',
      payload: null,
      payload_status: 'erased',
      erased_at: '1970-01-01T00:00:02.000Z',
      erased_by: 'forget',
    },
    {
      event_id: 'expired',
      payload: null,
      payload_status: 'erased',
      erased_at: '1970-01-01T00:00:03.000Z',
      erased_by: 'expiry',
    },
  ]);
});

test('it writes dropped words as dropped, and as forgotten once a forget took them over', async () => {
  const ctx = await setupTest();

  await ctx.plant([
    { eventID: 'dropped', payload: { text: 'An old page.' } },
    { eventID: 'taken-over', payload: { text: 'A page you forgot.' } },
  ]);

  await ctx.erase('dropped', 'dropped', 2000);
  await ctx.erase('taken-over', 'dropped', 2000);
  await ctx.erase('taken-over', 'forget', 3000);
  await ctx.exportLog();

  expect(ctx.written[0]?.rows.slice(0, 2)).toMatchObject([
    { event_id: 'dropped', payload_status: 'erased', erased_by: 'dropped' },
    { event_id: 'taken-over', payload_status: 'erased', erased_by: 'forget' },
  ]);
});

test('it leaves an expired text as a gap with its own reason and still finishes', async () => {
  const ctx = await setupTest();

  await ctx.plant([
    { eventID: 'expired', payload: { text: 'Three beds.' } },
    { eventID: 'later', payload: { text: 'Four beds.' } },
  ]);

  await ctx.erase('expired', 'expiry', 2000);

  const result = await ctx.exportLog();

  expect({ kind: result.kind, rows: ctx.written[0]?.rows.slice(0, 2) }).toMatchObject({
    kind: 'done',
    rows: [
      { event_id: 'expired', payload: null, erased_by: 'expiry' },
      { event_id: 'later', payload: '{"text":"Four beds."}', erased_by: null },
    ],
  });
});

test('it keeps the short ID of a record beside its payload', async () => {
  const ctx = await setupTest();

  await ctx.plant([
    { eventID: 'named', shortID: 'bed-1', payload: { text: 'Leeks.' } },
    { eventID: 'unnamed', subject: { type: 'garden.bed', id: 'south' } },
  ]);

  await ctx.erase('named', 'expiry', 2000);
  await ctx.exportLog();

  expect(ctx.written[0]?.rows.slice(0, 2)).toMatchObject([
    { event_id: 'named', short_id: 'bed-1', payload: null },
    { event_id: 'unnamed', short_id: null, payload: '{}' },
  ]);
});

test('it writes one damaged row for a payload that fails to open and one for a damaged envelope, and finishes', async () => {
  const ctx = await setupTest();

  await ctx.plant([
    { eventID: 'whole', payload: { text: 'Leeks.' } },
    { eventID: 'bad-payload', payload: { text: 'Peas.' } },
    { eventID: 'bad-envelope' },
    { eventID: 'last', payload: { text: 'Beans.' } },
  ]);

  await seedDamagedPayload(ctx.store, 'bad-payload');

  await ctx.writePhoto('bad-envelope');

  await seedLostAttachment(ctx.store, 'photo');

  const result = await ctx.exportLog();

  expect(result).toMatchObject({ kind: 'done', value: { events: 4, gaps: 2, withheld: 0 } });

  expect(ctx.written[0]?.rows).toMatchObject([
    { event_id: 'whole', payload: '{"text":"Leeks."}', payload_status: 'present' },
    { event_id: 'bad-payload', clear: '{}', payload: null, payload_status: 'damaged' },
    { event_id: 'bad-envelope', clear: null, payload: null, payload_status: 'damaged' },
    { event_id: 'last', payload: '{"text":"Beans."}', payload_status: 'present' },
  ]);
});

test('it fails, and calls no event damaged, when the store itself fails', async () => {
  const ctx = await setupTest();

  await ctx.plant([{}]);

  ctx.ports.store = {
    withReadTransaction: () => Promise.reject(new Error('the disk went away')),
  };

  const result = await ctx.exportLog();

  expect({ result, written: ctx.written }).toStrictEqual({
    result: {
      kind: 'failed',
      actionID: expect.any(String),
      reason: 'prepare failed: the disk went away',
    },
    written: [],
  });
});

test('it leaves out the payload of an event that may hold a secret, and keeps the rest of its row', async () => {
  const ctx = await setupTest({ canHoldSecret: (event) => event.clear['locked'] === true });

  await ctx.plant([
    { eventID: 'locked', clear: { locked: true }, payload: { value: 'shed-code-4471' } },
    { eventID: 'open', payload: { text: 'Leeks.' } },
  ]);

  const result = await ctx.exportLog();

  expect(result).toMatchObject({ kind: 'done', value: { events: 2, gaps: 0, withheld: 1 } });

  expect(ctx.written[0]?.rows).toMatchObject([
    { event_id: 'locked', clear: '{"locked":true}', payload: null, payload_status: 'withheld' },
    { event_id: 'open', payload: '{"text":"Leeks."}', payload_status: 'present' },
  ]);
});

test('it writes a payload without the keys the distribution takes out', async () => {
  const ctx = await setupTest({
    toKeylessPayload: (_event, payload) => ({ name: payload['name'] ?? null }),
  });

  await ctx.plant([{ payload: { name: 'plan.pdf', key: 'c2hlZA==' } }]);
  await ctx.exportLog();

  expect(ctx.written[0]?.rows).toMatchObject([
    { payload: '{"name":"plan.pdf"}', payload_status: 'present' },
  ]);
});

test('it scrubs a known secret from the words and the field names of a payload, and from the envelope', async () => {
  const ctx = await setupTest({
    scrubText: (text) => text.replaceAll('shed-code-4471', '[secret removed]'),
  });

  await ctx.plant([
    {
      subject: { type: 'garden.bed', id: 'shed-code-4471' },
      clear: { note: 'shed-code-4471' },
      payload: { list: [{ 'shed-code-4471': 'It is shed-code-4471.' }] },
    },
  ]);

  await ctx.exportLog();

  expect(JSON.stringify(ctx.written)).not.toContain('shed-code-4471');

  expect(ctx.written[0]?.rows[0]?.['payload']).toBe(
    '{"list":[{"[secret removed]":"It is [secret removed]."}]}',
  );
});

test('it reads no further page once nixie stops, and keeps no file', async () => {
  const ctx = await setupTest();

  await ctx.plant([{}]);

  const ended: string[] = [];
  const isWriting = Promise.withResolvers<void>();

  ctx.ports.writeFile = async (file) => {
    isWriting.resolve();

    await waitFor(() => {
      expect(file.signal.aborted).toBe(true);
    });

    const [kept] = await Promise.allSettled([ctx.keepFile(file)]);

    const outcome = kept.status === 'rejected' ? String(kept.reason) : 'kept';

    ended.push(outcome);

    return { kind: 'written', remove: () => {} };
  };

  const exporting = ctx.exportLog();

  await isWriting.promise;

  await ctx.host.stop({ graceMs: 0 });
  await Promise.allSettled([exporting]);

  expect({ ended, written: ctx.written }).toStrictEqual({
    ended: [expect.stringContaining('AbortError')],
    written: [],
  });
});

test('it removes the written file when nixie stops before the export commits', async () => {
  const ctx = await setupTest();

  await ctx.plant([{}]);

  const stops: Promise<unknown>[] = [];

  // The policy rules a second time as the export commits, once the file is in place.
  ctx.ports.policy = () => {
    if (ctx.written.length > 0) {
      stops.push(ctx.host.stop({ graceMs: 0 }));
    }

    return Promise.resolve({
      kind: 'allow',
      reason: { text: 'the test allows it', credits: [] },
    });
  };

  const result = await ctx.exportLog();

  await Promise.all(stops);

  expect({ result, removed: ctx.removed }).toStrictEqual({
    result: { kind: 'stopped', hasBegun: true },
    removed: ['/exports/log.db'],
  });
});

test('it leaves the written file of an export denied at its commit until nixie stops', async () => {
  const ctx = await setupTest();

  await ctx.plant([{}]);

  ctx.ports.policy = () =>
    Promise.resolve({
      kind: ctx.written.length > 0 ? 'deny' : 'allow',
      reason: { text: 'the test rules it', credits: [] },
    });

  const result = await ctx.exportLog();

  const removedBefore = [...ctx.removed];

  await ctx.host.stop({ graceMs: 0 });

  expect({ kind: result.kind, removedBefore, removed: ctx.removed }).toStrictEqual({
    kind: 'denied',
    removedBefore: [],
    removed: ['/exports/log.db'],
  });
});

test('it keeps the file of a finished export when nixie stops later', async () => {
  const ctx = await setupTest();
  const result = await ctx.exportLog();

  await ctx.host.stop({ graceMs: 0 });

  expect({ kind: result.kind, removed: ctx.removed }).toStrictEqual({ kind: 'done', removed: [] });
});

test("it refuses with the writer's reason", async () => {
  const ctx = await setupTest();

  ctx.ports.writeFile = () =>
    Promise.resolve({
      kind: 'refused',
      refusal: { reason: 'path-exists', detail: '/exports/log.db exists; name a new file' },
    });

  const result = await ctx.exportLog();

  expect(result).toStrictEqual({
    kind: 'refused',
    actionID: expect.any(String),
    refusal: { reason: 'path-exists', detail: '/exports/log.db exists; name a new file' },
    sentence: '/exports/log.db exists; name a new file',
  });
});

test('it says in the activity record where the file went', async () => {
  const ctx = await setupTest();

  await ctx.exportLog();

  const activity = await ctx.readActivity();

  invariant(activity.kind === 'done', `the activity read ended ${activity.kind}`);

  const record = activity.value.records.find((listed) => listed.operation === 'log.export');

  expect(JSON.stringify(record?.summary)).toContain(
    'Export the whole log in clear text to /exports/log.db',
  );
});
