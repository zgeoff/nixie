import { expect, onTestFinished, test } from 'bun:test';
import { EVENTS_OWNER, openEventLog, openLocalKeyRing } from '@heynixie/events';
import { importEvents } from '@heynixie/events/import';
import { allowAll, openInstallation, startHost } from '@heynixie/kernel';
import type { ScrubPayload } from '@heynixie/kernel';
import {
  activateImport,
  buildTestCapabilities,
  capabilityAllExcept,
  createTestIDs,
  manualClock,
  stageImport,
} from '@heynixie/kernel/test-utils';
import type { StopOptions } from '@heynixie/kernel/test-utils';
import { MEMORY_ITEM_TYPE } from '@heynixie/memory';
import { MOMENT_TYPE } from '@heynixie/moments/import';
import { notebook } from '@heynixie/notebook';
import { search } from '@heynixie/search';
import { buildFakeKeywordIndex } from '@heynixie/search/test-utils';
import { createTestStore } from '@heynixie/storage/test-utils';
import { threads } from '@heynixie/threads';
import type { StagedStore } from '@heynixie/v1-import/extension';
import { createNoFiles, createV1TestSource } from '@heynixie/v1-import/test-utils';
import invariant from 'tiny-invariant';
import { buildV1NotebookContents } from './test-utils/build-v1-notebook-contents';
import { buildV1NotebookSource } from './test-utils/build-v1-notebook-source';
import type { V1NotebookSource } from './types';
import { v1Notebook } from './v1-notebook';

async function setupTest(data: V1NotebookSource, forgottenAtMs: number | null) {
  const hosts: { readonly stop: (options: StopOptions) => Promise<unknown> }[] = [];

  // Registered before the store's own close, so each host stops before the store closes.
  onTestFinished(async () => {
    for (const host of hosts) {
      await host.stop({ graceMs: 0 });
    }
  });

  const created = createV1TestSource(buildV1NotebookContents(data));

  onTestFinished(() => {
    created.close();
  });

  const store = await createTestStore([EVENTS_OWNER]);

  const keyRing = openLocalKeyRing(crypto.getRandomValues(new Uint8Array(32)));

  const log = openEventLog({
    keyRing,
    ids: { uuid: () => crypto.randomUUID() },
    projections: [],
    inMemory: [],
  });

  const owner = { role: 'owner', id: crypto.randomUUID(), label: 'Owner' };
  const assistant = { role: 'assistant', id: crypto.randomUUID(), label: 'Assistant' };
  const kept = { ...store, close: () => Promise.resolve() };
  const clock = manualClock(Date.parse('2030-03-01T09:00:00.000Z'));

  const opening = {
    keyRing,
    clock,
    ids: createTestIDs(),
    roles: { owner: 'Owner', assistant: 'Assistant' },
  };

  const notes = notebook({
    isOwner: (actor) => actor.id === owner.id,
    threadID: 'home',
    ownerName: 'robin',
    scrubText: (text) => text,
    describeRecord: () => Promise.resolve(null),
    readIsRetired: () => Promise.resolve(false),
    readShortID: () => Promise.resolve(null),
    readThreadModel: () => Promise.resolve(null),
    readZone: () => Promise.resolve('UTC'),
    linksTo: { memory: [MEMORY_ITEM_TYPE], moment: [MOMENT_TYPE], event: [] },
    maxNotes: 250,
    noteChars: 50_000,
  });

  const features = [notes.feature];

  const services = [
    threads.create({
      actorID: assistant.id,
      userID: owner.id,
      operationsFor: () => [],
      isKindNamed: () => true,
      wakeLimit: { times: 4, tells: 'home' },
    }),
    search.create({
      openKeywordIndex: () => buildFakeKeywordIndex(),
      encoder: null,
      report: (failure) => {
        throw new Error(`search failed: ${failure.kind}`);
      },
    }),
  ];

  const plan = {
    features,
    services,
    capabilities: buildTestCapabilities(features, services),
    policy: allowAll,
    policyTimeoutMs: 5000,
    yourActorID: owner.id,
    whenUnknown: { read: 'fail' as const, change: 'ask' as const },
    scrubText: (text: string) => text,
    scrubPayload: (event: Parameters<ScrubPayload>[0]) => event.payload,
    outbox: () => Promise.resolve({ kind: 'delivered' as const }),
    log: () => {},
  };

  // Stages the store as the import does, so the first start finds an imported installation.
  const staged = await stageImport(kept, {
    ...opening,
    features: plan.features,
    services,
    importedActors: [owner, assistant],
  });

  invariant(staged.kind === 'staged', () => `the store stages: ${JSON.stringify(staged)}`);

  await store.withWriteTransaction((tx) => log.bindKeyRing(tx));

  const historyIDPrefix = 'eeeeeeee-0000-4000-8000-';
  const eventIDOf = (sequence: number) => `${historyIDPrefix}${String(sequence).padStart(12, '0')}`;

  const target: StagedStore = {
    write: (work) => store.withWriteTransaction((tx) => work(tx, log)),
    read: (work) => store.withReadTransaction((tx) => work(tx, log)),
    eventIDOf,
    fingerprint: () => '',
    files: createNoFiles(),
    actors: {
      ownerID: owner.id,
      assistantID: assistant.id,
      systemID: 'system/history',
    },
  };

  const readHistory = () => store.withReadTransaction((tx) => log.read(tx, { limit: 10_000 }));

  return {
    eventIDOf,

    readHistory,
    readPayload: (id: string) => target.read((tx, eventLog) => eventLog.readPayload(tx, id)),
    countSourceRows: (table: string) => created.source.get(`SELECT count(*) AS rows FROM ${table}`),

    // Stages the history the way the general importer does: one history event per v1 record
    // holding its opened fields, erased where v1 removed the record's key, then check, run and
    // verify.
    importNotebook: async (momentID?: string) => {
      const records = new Map(data.records.map((record) => [record.sequence, record]));

      const history = await target.write((tx, eventLog) =>
        importEvents(
          tx,
          eventLog,
          Array.from({ length: data.headSequence }, (_unused, index) => {
            const record = records.get(index + 1);
            const fields = record?.sealed.kind === 'open' ? { fields: record.sealed.fields } : {};
            const sealedKind = record?.sealed.kind;
            const keyGone = sealedKind === 'lost' || sealedKind === 'discarded' ? sealedKind : null;
            const isErased = sealedKind === 'forgotten' || keyGone !== null;

            return {
              eventID: eventIDOf(index + 1),
              seq: index + 1,
              atMs: record?.recorded_at ?? Date.parse('2030-01-01T00:00:00.000Z'),
              actorID: target.actors.systemID,
              kind: `history.${record?.kind ?? 'conversation.received'}`,
              subject: { type: 'history.record', id: String(index + 1) },
              clear: keyGone === null ? {} : { v1: { keyGone } },
              content: isErased
                ? { kind: 'erased', erasedAtMs: sealedKind === 'forgotten' ? forgottenAtMs : null }
                : { kind: 'present', payload: fields },
            };
          }),
        ),
      );

      invariant(history.kind === 'imported', () => `history imports: ${JSON.stringify(history)}`);

      if (momentID !== undefined) {
        const result = await target.write((tx, eventLog) =>
          importEvents(tx, eventLog, [
            {
              eventID: crypto.randomUUID(),
              atMs: 1_799_999_999_000,
              actorID: assistant.id,
              kind: 'moments.moment-written',
              subject: { type: MOMENT_TYPE, id: momentID },
              clear: { version: 1 },
              content: { kind: 'present', payload: { body: 'Dug the pond.' } },
            },
          ]),
        );

        invariant(result.kind !== 'refused', 'the linked moment stages');
      }

      const importer = v1Notebook();

      const refusals = await importer.check(created.source);
      const report = await importer.run(created.source, target);
      const mismatches = await importer.verify(created.source, target);
      const events = await readHistory();

      const written = events.filter((event) => event.kind.startsWith('notebook.')).length;

      return { refusals, report, mismatches, written };
    },

    // Activates the staged import and starts the notebook on it, with the imported actors.
    startImported: async () => {
      const activated = await activateImport(
        {
          store: kept,
          clock,
          actors: [
            { role: 'owner', label: 'Owner' },
            { role: 'assistant', label: 'Assistant' },
          ],
        },
        { sourceFingerprint: 'synthetic', manifest: {} },
      );

      invariant(activated.kind === 'activated', () => `activates: ${JSON.stringify(activated)}`);

      const installation = await openInstallation(kept, {
        ...opening,
        rootKeyTexts: [],
        beforeUpgrade: null,
        endUpgrade: null,
      });

      invariant(installation.kind === 'opened', () => `opens: ${JSON.stringify(installation)}`);

      const started = await startHost(installation, plan);

      invariant(
        started.kind === 'started',
        () => `the host did not start: ${JSON.stringify(started)}`,
      );

      hosts.push(started.host);

      const asOwner = capabilityAllExcept(started.host, plan, owner, []);
      const asAssistant = capabilityAllExcept(started.host, plan, assistant, []);

      return {
        ownerID: owner.id,
        assistantID: assistant.id,

        // A done result's kind and value, leaving its action ID, sources and privacy to the
        // notebook's own tests; any other result whole.
        asOwner: async (name: string, input: unknown) => {
          const result = await asOwner.actByName(name, input);

          return result.kind === 'done' ? { kind: result.kind, value: result.value } : result;
        },
        asAssistant: async (name: string, input: unknown) => {
          const result = await asAssistant.actByName(name, input);

          return result.kind === 'done' ? { kind: result.kind, value: result.value } : result;
        },
        readHistory,
        resolveShortID: (shortID: string) => started.host.shortIDs.resolve(shortID),
      };
    },
  };
}

test('it imports every note with no refusal or mismatch, and counts what it brought', async () => {
  const ctx = await setupTest(
    buildV1NotebookSource(
      [
        {
          noteID: 'aaaaaaaa-0000-4000-8000-000000000001',
          shortID: 'pondliner1',
          versions: [
            {
              atMs: Date.parse('2030-02-01T09:00:00.000Z'),
              isByOwner: true,
              isPrivate: false,
              title: 'Pond liner',
              body: 'Measure twice.',
              tags: ['pond'],
            },
            {
              atMs: Date.parse('2030-02-02T09:00:00.000Z'),
              isByOwner: false,
              isPrivate: false,
              title: 'Pond liner',
              body: 'Four by three metres.',
              tags: ['pond'],
            },
          ],
        },
        {
          noteID: 'aaaaaaaa-0000-4000-8000-000000000002',
          shortID: 'giftlist01',
          versions: [
            {
              atMs: Date.parse('2030-02-03T09:00:00.000Z'),
              isByOwner: false,
              isPrivate: true,
              title: 'Gift list',
              body: 'Telescope.',
              tags: [],
            },
          ],
          retiredAtMs: Date.parse('2030-02-04T09:00:00.000Z'),
        },
        {
          noteID: 'aaaaaaaa-0000-4000-8000-000000000003',
          shortID: 'oldplan001',
          versions: [
            {
              atMs: Date.parse('2030-02-05T09:00:00.000Z'),
              isByOwner: false,
              isPrivate: false,
              title: 'Old plan',
              body: 'Gone.',
              tags: [],
            },
          ],
          isForgotten: true,
        },
      ],
      [
        {
          fromNoteID: 'aaaaaaaa-0000-4000-8000-000000000001',
          to: { note: 'aaaaaaaa-0000-4000-8000-000000000002' },
          type: 'related',
          reason: 'the liner is on the list',
          atMs: Date.parse('2030-02-06T09:00:00.000Z'),
        },
        {
          fromNoteID: 'aaaaaaaa-0000-4000-8000-000000000003',
          to: { note: 'aaaaaaaa-0000-4000-8000-000000000001' },
          type: 'related',
          reason: 'see the pond',
          atMs: Date.parse('2030-02-07T09:00:00.000Z'),
        },
      ],
      3,
    ),
    Date.parse('2030-02-08T09:00:00.000Z'),
  );

  const imported = await ctx.importNotebook();

  expect(imported).toStrictEqual({
    refusals: [],
    report: {
      counts: {
        'notebook.notes': 2,
        'notebook.private': 1,
        'notebook.retired': 1,
        'notebook.forgotten': 1,
        'notebook.versions': 4,
        'notebook.links': 1,
        'notebook.notesSkipped': 0,
        'notebook.versionsSkipped': 0,
        'notebook.linksSkipped': 0,
        'notebook.linkReasonsLost': 0,
      },
      accounted: {
        notebook_notes: { kind: 'rows', imported: 3, skipped: 0, pending: 0, unrepresentable: 0 },
        notebook_versions: {
          kind: 'rows',
          imported: 4,
          skipped: 0,
          pending: 0,
          unrepresentable: 0,
        },
        notebook_links: { kind: 'rows', imported: 1, skipped: 0, pending: 0, unrepresentable: 0 },
      },
      excluded: [],
    },
    mismatches: [],
    written: 7,
  });
});

test('it refuses from run as contradictory and writes nothing when the history says a kept note was forgotten', async () => {
  const ctx = await setupTest(
    {
      ...buildV1NotebookSource(
        [
          {
            noteID: 'aaaaaaaa-0000-4000-8000-000000000001',
            shortID: 'pondliner1',
            versions: [
              {
                atMs: Date.parse('2030-02-01T09:00:00.000Z'),
                isByOwner: true,
                isPrivate: false,
                title: 'Pond liner',
                body: 'Measure twice.',
                tags: ['pond'],
              },
            ],
          },
        ],
        [],
      ),
      records: [
        {
          sequence: 1,
          recorded_at: Date.parse('2030-02-01T09:00:00.000Z'),
          kind: 'notebook.note_written',
          content_source: 'owner',
          payload: JSON.stringify({
            note: 'aaaaaaaa-0000-4000-8000-000000000001',
            shortID: 'pondliner1',
            version: 1,
            isPrivate: false,
          }),
          sealed: { kind: 'forgotten' },
        },
      ],
    },
    Date.parse('2030-02-08T09:00:00.000Z'),
  );

  const imported = await ctx.importNotebook();

  expect(imported).toStrictEqual({
    refusals: [],
    report: {
      counts: {},
      accounted: {
        notebook_notes: { kind: 'rows', imported: 0, skipped: 0, pending: 0, unrepresentable: 0 },
        notebook_versions: {
          kind: 'rows',
          imported: 0,
          skipped: 0,
          pending: 0,
          unrepresentable: 0,
        },
        notebook_links: { kind: 'rows', imported: 0, skipped: 0, pending: 0, unrepresentable: 0 },
      },
      excluded: [],
      refusals: [
        { code: 'note-version-contradictory', detail: expect.stringContaining('was forgotten') },
      ],
    },
    mismatches: [
      { what: 'note-version-contradictory', detail: expect.stringContaining('was forgotten') },
    ],
    written: 0,
  });
});

test('it keeps an imported note ID, short ID, authors and every version', async () => {
  const ctx = await setupTest(
    buildV1NotebookSource(
      [
        {
          noteID: 'aaaaaaaa-0000-4000-8000-000000000001',
          shortID: 'pondliner1',
          versions: [
            {
              atMs: Date.parse('2030-02-01T09:00:00.000Z'),
              isByOwner: true,
              isPrivate: false,
              title: 'Pond liner',
              body: 'Measure twice.',
              tags: ['pond'],
            },
            {
              atMs: Date.parse('2030-02-02T09:00:00.000Z'),
              isByOwner: false,
              isPrivate: false,
              title: 'Pond liner',
              body: 'Four by three metres.',
              tags: ['pond', 'summer'],
            },
          ],
        },
      ],
      [],
    ),
    Date.parse('2030-02-08T09:00:00.000Z'),
  );

  await ctx.importNotebook();

  const started = await ctx.startImported();

  const imported = {
    first: await started.asOwner('notebook.read', {
      noteID: 'aaaaaaaa-0000-4000-8000-000000000001',
      version: 1,
    }),
    versions: await started.asOwner('notebook.versions', {
      noteID: 'aaaaaaaa-0000-4000-8000-000000000001',
    }),
    named: await started.resolveShortID('pondliner1'),
  };

  expect(imported).toMatchObject({
    named: { type: 'notebook.note', id: 'aaaaaaaa-0000-4000-8000-000000000001' },
    first: { kind: 'done', value: { title: 'Pond liner', body: 'Measure twice.', tags: ['pond'] } },
    versions: {
      kind: 'done',
      value: {
        kind: 'versions',
        versions: [
          {
            version: 2,
            atMs: Date.parse('2030-02-02T09:00:00.000Z'),
            actorID: started.assistantID,
            model: 'claude-orchard',
            characters: 21,
          },
          {
            version: 1,
            atMs: Date.parse('2030-02-01T09:00:00.000Z'),
            actorID: started.ownerID,
          },
        ],
      },
    },
  });
});

test('it closes an imported private note to you until you ask, and shows only that it is private', async () => {
  const ctx = await setupTest(
    buildV1NotebookSource(
      [
        {
          noteID: 'aaaaaaaa-0000-4000-8000-000000000002',
          shortID: 'giftlist01',
          versions: [
            {
              atMs: Date.parse('2030-02-03T09:00:00.000Z'),
              isByOwner: false,
              isPrivate: true,
              title: 'Gift list',
              body: 'Telescope.',
              tags: [],
            },
          ],
        },
      ],
      [],
    ),
    Date.parse('2030-02-08T09:00:00.000Z'),
  );

  await ctx.importNotebook();

  const started = await ctx.startImported();

  const shown = {
    read: await started.asOwner('notebook.read', {
      noteID: 'aaaaaaaa-0000-4000-8000-000000000002',
    }),
    versions: await started.asOwner('notebook.versions', {
      noteID: 'aaaaaaaa-0000-4000-8000-000000000002',
    }),
    listed: await started.asOwner('notebook.list', {}),
    found: await started.asOwner('notebook.find', { query: 'telescope' }),
    broken: await started.asOwner('notebook.list-broken-links', {}),
  };

  expect(JSON.stringify(shown)).not.toMatch(/gift|telescope/iu);

  expect(shown).toMatchObject({
    read: { kind: 'done', value: { kind: 'private' } },
    versions: { kind: 'done', value: { kind: 'private' } },
    listed: { kind: 'done', value: { notes: [] } },
    found: { kind: 'done', value: { notes: [] } },
    broken: { kind: 'done', value: { links: [], total: 0 } },
  });
});

test('it shows an imported private note, retired as v1 retired it, to the assistant', async () => {
  const ctx = await setupTest(
    buildV1NotebookSource(
      [
        {
          noteID: 'aaaaaaaa-0000-4000-8000-000000000002',
          shortID: 'giftlist01',
          versions: [
            {
              atMs: Date.parse('2030-02-03T09:00:00.000Z'),
              isByOwner: false,
              isPrivate: true,
              title: 'Gift list',
              body: 'Telescope.',
              tags: ['gifts'],
            },
          ],
          retiredAtMs: Date.parse('2030-02-04T09:00:00.000Z'),
        },
      ],
      [],
    ),
    Date.parse('2030-02-08T09:00:00.000Z'),
  );

  await ctx.importNotebook();

  const started = await ctx.startImported();

  const read = await started.asAssistant('notebook.read', {
    noteID: 'aaaaaaaa-0000-4000-8000-000000000002',
  });

  expect(read).toMatchObject({
    kind: 'done',
    value: {
      kind: 'note',
      shortID: 'giftlist01',
      isRetired: true,
      version: 1,
      title: 'Gift list',
      body: 'Telescope.',
      tags: ['gifts'],
      isPrivate: true,
      versionAtMs: Date.parse('2030-02-03T09:00:00.000Z'),
      retiredAtMs: Date.parse('2030-02-04T09:00:00.000Z'),
      links: [],
      linkedFrom: [],
    },
  });
});

test('it imports a forgotten note as gone, with no links', async () => {
  const ctx = await setupTest(
    buildV1NotebookSource(
      [
        {
          noteID: 'aaaaaaaa-0000-4000-8000-000000000001',
          shortID: 'pondliner1',
          versions: [
            {
              atMs: Date.parse('2030-02-01T09:00:00.000Z'),
              isByOwner: true,
              isPrivate: false,
              title: 'Pond liner',
              body: 'Measure twice.',
              tags: [],
            },
          ],
        },
        {
          noteID: 'aaaaaaaa-0000-4000-8000-000000000003',
          shortID: 'oldplan001',
          versions: [
            {
              atMs: Date.parse('2030-02-05T09:00:00.000Z'),
              isByOwner: false,
              isPrivate: false,
              title: 'Old plan',
              body: 'Gone.',
              tags: [],
            },
            {
              atMs: Date.parse('2030-02-06T09:00:00.000Z'),
              isByOwner: false,
              isPrivate: true,
              title: 'Old plan',
              body: 'Gone again.',
              tags: [],
            },
          ],
          isForgotten: true,
        },
      ],
      [
        {
          fromNoteID: 'aaaaaaaa-0000-4000-8000-000000000003',
          to: { note: 'aaaaaaaa-0000-4000-8000-000000000001' },
          type: 'related',
          reason: 'see the pond',
          atMs: Date.parse('2030-02-07T09:00:00.000Z'),
        },
      ],
    ),
    Date.parse('2030-02-08T09:00:00.000Z'),
  );

  await ctx.importNotebook();

  const started = await ctx.startImported();

  const reads = {
    stub: await started.asAssistant('notebook.read', {
      noteID: 'aaaaaaaa-0000-4000-8000-000000000003',
    }),
    linkedFrom: await started.asAssistant('notebook.read', {
      noteID: 'aaaaaaaa-0000-4000-8000-000000000001',
    }),
    owner: await started.asOwner('notebook.read', {
      noteID: 'aaaaaaaa-0000-4000-8000-000000000003',
    }),
  };

  const gone = { kind: 'refused', refusal: { kind: 'not-found' } };

  expect(reads).toMatchObject({
    stub: gone,
    linkedFrom: { kind: 'done', value: { kind: 'note', links: [], linkedFrom: [] } },
    owner: gone,
  });
});

test('it verifies a link between writing and editing a note in v1 sequence order', async () => {
  const noteID = 'aaaaaaaa-0000-4000-8000-000000000001';

  const version = {
    atMs: 1_800_000_000_000,
    isByOwner: true,
    isPrivate: false,
    title: 'Pond',
    body: 'Dig.',
    tags: [],
  };

  const data = buildV1NotebookSource(
    [
      {
        noteID,
        shortID: 'pondliner1',
        versions: [version, { ...version, body: 'Fill.', atMs: version.atMs + 2 }],
        retiredAtMs: version.atMs + 3,
      },
    ],
    [
      {
        fromNoteID: noteID,
        to: { event: 1 },
        type: 'cites',
        reason: 'the depth',
        atMs: version.atMs + 1,
      },
    ],
    2,
  );

  // The fixture writes links last. Move the link ahead of the edit and retirement.
  const [write, edit, retire, link] = data.records;
  const [note] = data.notes;
  const [first, second] = data.versions;
  const [row] = data.links;

  invariant(
    write && edit && retire && link && note && first && second && row,
    'the fixture has two versions, a retirement and a link',
  );

  const ctx = await setupTest(
    {
      ...data,
      records: [
        write,
        { ...link, sequence: 3 },
        { ...edit, sequence: 4 },
        { ...retire, sequence: 5 },
      ],
      notes: [{ ...note, text_seq: 4 }],
      versions: [first, { ...second, seq: 4 }],
      links: [{ ...row, reason_seq: 3 }],
    },
    null,
  );

  const imported = await ctx.importNotebook();
  const staged = await ctx.readHistory();

  expect(
    staged.filter((event) => event.subject.id === noteID).map((event) => event.kind),
  ).toStrictEqual([
    'notebook.note-written',
    'notebook.linked',
    'notebook.note-edited',
    'notebook.note-retired',
  ]);

  expect(imported.mismatches).toStrictEqual([]);
});

test('it keeps a staged moment link when the memory of the same ID is missing and erases all three reasons on forget', async () => {
  const noteID = 'aaaaaaaa-0000-4000-8000-000000000001';

  const version = {
    atMs: 1_800_000_000_000,
    isByOwner: true,
    isPrivate: false,
    title: 'Pond',
    body: 'Dig.',
    tags: [],
  };

  const momentID = 'bbbbbbbb-0000-4000-8000-000000000002';
  const link = { fromNoteID: noteID, type: 'related', atMs: version.atMs + 1 };

  const ctx = await setupTest(
    buildV1NotebookSource(
      [{ noteID, shortID: 'pondliner1', versions: [version] }],
      [
        { ...link, to: { moment: momentID }, reason: 'the first dig' },
        { ...link, to: { memory: momentID }, reason: 'the size' },
        { ...link, to: { moment: 'absent' }, reason: 'the second dig' },
      ],
    ),
    null,
  );

  const imported = await ctx.importNotebook(momentID);

  expect(imported.mismatches).toStrictEqual([]);
  expect(imported.report.accounted['notebook_links']).toMatchObject({ imported: 1, skipped: 2 });

  expect(imported.report.excluded).toMatchObject([
    { table: 'notebook_links', rows: 1, reason: expect.stringContaining('memories') },
    { table: 'notebook_links', rows: 1, reason: expect.stringContaining('moments') },
  ]);

  const events = await ctx.readHistory();

  const kept = events.find((event) => event.kind === 'notebook.linked');

  invariant(kept !== undefined, 'the moment link was written');

  expect(kept.references).toStrictEqual([
    { role: 'links-to', target: { type: MOMENT_TYPE, id: momentID } },
    { role: 'copied-from', target: { type: 'event', id: ctx.eventIDOf(2) } },
  ]);

  const payload = await ctx.readPayload(kept.eventID);

  expect(payload).toMatchObject({
    kind: 'present',
    payload: { reason: 'the first dig' },
  });

  const started = await ctx.startImported();
  const read = await started.asOwner('notebook.read', { noteID });

  expect(read).toMatchObject({
    kind: 'done',
    value: {
      kind: 'note',
      links: [
        {
          to: { type: MOMENT_TYPE, id: momentID },
          type: 'related',
          reason: 'the first dig',
          isGone: false,
        },
      ],
    },
  });

  await started.asOwner('notebook.forget', { noteID, version: 1 });

  const forgotten = await ctx.readHistory();

  expect(
    forgotten
      .filter((event) => event.origin === 'imported' && event.payload.kind === 'erased')
      .map((event) => event.seq),
  ).toStrictEqual([1, 2, 3, 4, 6, 7]);
});

test('it refuses an erased reason on a kept note even when the target moment is missing', async () => {
  const noteID = 'aaaaaaaa-0000-4000-8000-000000000001';

  const version = {
    atMs: 1_800_000_000_000,
    isByOwner: true,
    isPrivate: false,
    title: 'Pond',
    body: 'Dig.',
    tags: [],
  };

  const data = buildV1NotebookSource(
    [{ noteID, shortID: 'pondliner1', versions: [version] }],
    [
      {
        fromNoteID: noteID,
        to: { moment: 'absent' },
        type: 'related',
        atMs: version.atMs + 1,
        reason: 'the first dig',
      },
    ],
  );

  const [write, link] = data.records;

  invariant(write && link, 'the fixture has a note and a link');

  const ctx = await setupTest(
    {
      ...data,
      records: [write, { ...link, sealed: { kind: 'forgotten' } }],
    },
    version.atMs + 2,
  );

  const imported = await ctx.importNotebook();

  expect(imported.report.refusals).toMatchObject([{ code: 'link-reason-lost' }]);
  expect(imported.written).toBe(0);
});

test('it keeps an imported link with its reason, and a link to an earlier event', async () => {
  const ctx = await setupTest(
    buildV1NotebookSource(
      [
        {
          noteID: 'aaaaaaaa-0000-4000-8000-000000000001',
          shortID: 'pondliner1',
          versions: [
            {
              atMs: Date.parse('2030-02-01T09:00:00.000Z'),
              isByOwner: true,
              isPrivate: false,
              title: 'Pond liner',
              body: 'Measure twice.',
              tags: [],
            },
          ],
        },
        {
          noteID: 'aaaaaaaa-0000-4000-8000-000000000004',
          shortID: 'pondpump01',
          versions: [
            {
              atMs: Date.parse('2030-02-02T09:00:00.000Z'),
              isByOwner: true,
              isPrivate: false,
              title: 'Pond pump',
              body: 'Solar.',
              tags: [],
            },
          ],
        },
      ],
      [
        {
          fromNoteID: 'aaaaaaaa-0000-4000-8000-000000000001',
          to: { note: 'aaaaaaaa-0000-4000-8000-000000000004' },
          type: 'related',
          reason: 'the pump sits on the liner',
          atMs: Date.parse('2030-02-03T09:00:00.000Z'),
        },
        {
          fromNoteID: 'aaaaaaaa-0000-4000-8000-000000000001',
          to: { event: 1 },
          type: 'cites',
          reason: null,
          atMs: Date.parse('2030-02-04T09:00:00.000Z'),
        },
      ],
      2,
    ),
    Date.parse('2030-02-08T09:00:00.000Z'),
  );

  await ctx.importNotebook();

  const started = await ctx.startImported();

  const read = await started.asOwner('notebook.read', {
    noteID: 'aaaaaaaa-0000-4000-8000-000000000001',
  });

  expect(read).toMatchObject({
    kind: 'done',
    value: {
      kind: 'note',
      links: [
        {
          item: null,
          to: { type: 'notebook.note', id: 'aaaaaaaa-0000-4000-8000-000000000004' },
          title: 'Pond pump',
          type: 'related',
          reason: 'the pump sits on the liner',
        },
        {
          item: null,
          to: { type: 'history.record', id: '1' },
          type: 'cites',
          reason: null,
          isGone: false,
        },
      ],
    },
  });
});

test('it erases the v1 history records an imported note was copied from when the note is forgotten', async () => {
  const ctx = await setupTest(
    buildV1NotebookSource(
      [
        {
          noteID: 'aaaaaaaa-0000-4000-8000-000000000001',
          shortID: 'pondliner1',
          versions: [
            {
              atMs: Date.parse('2030-02-01T09:00:00.000Z'),
              isByOwner: true,
              isPrivate: false,
              title: 'Pond liner',
              body: 'Measure twice.',
              tags: [],
            },
            {
              atMs: Date.parse('2030-02-02T09:00:00.000Z'),
              isByOwner: true,
              isPrivate: false,
              title: 'Pond liner',
              body: 'Four by three.',
              tags: [],
            },
          ],
        },
        {
          noteID: 'aaaaaaaa-0000-4000-8000-000000000004',
          shortID: 'pondpump01',
          versions: [
            {
              atMs: Date.parse('2030-02-03T09:00:00.000Z'),
              isByOwner: true,
              isPrivate: false,
              title: 'Pond pump',
              body: 'Solar.',
              tags: [],
            },
          ],
        },
      ],
      [
        {
          fromNoteID: 'aaaaaaaa-0000-4000-8000-000000000004',
          to: { note: 'aaaaaaaa-0000-4000-8000-000000000001' },
          type: 'related',
          reason: 'the pump sits on the liner',
          atMs: Date.parse('2030-02-04T09:00:00.000Z'),
        },
      ],
    ),
    Date.parse('2030-02-08T09:00:00.000Z'),
  );

  await ctx.importNotebook();

  const started = await ctx.startImported();

  await started.asOwner('notebook.forget', {
    noteID: 'aaaaaaaa-0000-4000-8000-000000000001',
    version: 2,
  });

  const history = await started.readHistory();

  const erased = history
    .filter((event) => event.kind.startsWith('history.') && event.payload.kind === 'erased')
    .map((event) => event.seq);

  expect(erased).toStrictEqual([1, 2]);
});

test('it erases the record of a left-out link to a v1 memory when its note is forgotten', async () => {
  const ctx = await setupTest(
    buildV1NotebookSource(
      [
        {
          noteID: 'aaaaaaaa-0000-4000-8000-000000000001',
          shortID: 'pondliner1',
          versions: [
            {
              atMs: Date.parse('2030-02-01T09:00:00.000Z'),
              isByOwner: true,
              isPrivate: false,
              title: 'Pond liner',
              body: 'Measure twice.',
              tags: [],
            },
          ],
        },
      ],
      [
        {
          fromNoteID: 'aaaaaaaa-0000-4000-8000-000000000001',
          to: { memory: 'memory-1' },
          type: 'related',
          reason: 'the receipt is in the shed',
          atMs: Date.parse('2030-02-02T09:00:00.000Z'),
        },
      ],
    ),
    Date.parse('2030-02-08T09:00:00.000Z'),
  );

  await ctx.importNotebook();

  const started = await ctx.startImported();

  await started.asOwner('notebook.forget', {
    noteID: 'aaaaaaaa-0000-4000-8000-000000000001',
    version: 1,
  });

  const history = await started.readHistory();

  const erased = history
    .filter((event) => event.kind.startsWith('history.') && event.payload.kind === 'erased')
    .map((event) => event.seq);

  expect(erased).toStrictEqual([1, 2]);
});

test('it shows the latest text of a note v1 edited after retiring it', async () => {
  const ctx = await setupTest(
    buildV1NotebookSource(
      [
        {
          noteID: 'aaaaaaaa-0000-4000-8000-000000000001',
          shortID: 'pondliner1',
          versions: [
            {
              atMs: Date.parse('2030-02-01T09:00:00.000Z'),
              isByOwner: true,
              isPrivate: false,
              title: 'Pond liner',
              body: 'Measure twice.',
              tags: [],
            },
            {
              atMs: Date.parse('2030-02-03T09:00:00.000Z'),
              isByOwner: true,
              isPrivate: false,
              title: 'Pond liner',
              body: 'Measure three times.',
              tags: [],
            },
          ],
          retiredAtMs: Date.parse('2030-02-02T09:00:00.000Z'),
          retiredAfterVersion: 1,
        },
      ],
      [],
    ),
    Date.parse('2030-02-08T09:00:00.000Z'),
  );

  const imported = await ctx.importNotebook();
  const started = await ctx.startImported();

  const read = await started.asAssistant('notebook.read', {
    noteID: 'aaaaaaaa-0000-4000-8000-000000000001',
  });

  expect({ mismatches: imported.mismatches, read }).toMatchObject({
    mismatches: [],
    read: {
      kind: 'done',
      value: { kind: 'note', version: 2, body: 'Measure three times.', isRetired: true },
    },
  });
});

test('it keeps a link to a note v1 forgot, which reads as gone with its reason', async () => {
  const ctx = await setupTest(
    buildV1NotebookSource(
      [
        {
          noteID: 'aaaaaaaa-0000-4000-8000-000000000001',
          shortID: 'pondliner1',
          versions: [
            {
              atMs: Date.parse('2030-02-01T09:00:00.000Z'),
              isByOwner: true,
              isPrivate: false,
              title: 'Pond liner',
              body: 'Measure twice.',
              tags: [],
            },
          ],
          isForgotten: true,
        },
        {
          noteID: 'aaaaaaaa-0000-4000-8000-000000000002',
          shortID: 'pondpump01',
          versions: [
            {
              atMs: Date.parse('2030-02-02T09:00:00.000Z'),
              isByOwner: true,
              isPrivate: false,
              title: 'Pond pump',
              body: 'Solar.',
              tags: [],
            },
          ],
        },
        {
          noteID: 'aaaaaaaa-0000-4000-8000-000000000003',
          shortID: 'pondfish01',
          versions: [
            {
              atMs: Date.parse('2030-02-03T09:00:00.000Z'),
              isByOwner: true,
              isPrivate: false,
              title: 'Pond fish',
              body: 'Six goldfish.',
              tags: [],
            },
          ],
        },
      ],
      [
        {
          fromNoteID: 'aaaaaaaa-0000-4000-8000-000000000002',
          to: { note: 'aaaaaaaa-0000-4000-8000-000000000001' },
          type: 'related',
          reason: 'sized to the liner',
          atMs: Date.parse('2030-02-04T09:00:00.000Z'),
        },
        {
          fromNoteID: 'aaaaaaaa-0000-4000-8000-000000000002',
          to: { note: 'aaaaaaaa-0000-4000-8000-000000000003' },
          type: 'related',
          reason: 'keeps the fish alive',
          atMs: Date.parse('2030-02-05T09:00:00.000Z'),
        },
      ],
    ),
    Date.parse('2030-02-08T09:00:00.000Z'),
  );

  const imported = await ctx.importNotebook();
  const started = await ctx.startImported();

  const read = await started.asOwner('notebook.read', {
    noteID: 'aaaaaaaa-0000-4000-8000-000000000002',
    showPrivate: true,
  });

  expect({ mismatches: imported.mismatches, read }).toMatchObject({
    mismatches: [],
    read: {
      kind: 'done',
      value: {
        links: [
          { reason: 'sized to the liner', title: null, isGone: true },
          { reason: 'keeps the fish alive', title: 'Pond fish', isGone: false },
        ],
      },
    },
  });
});

test('it lists the versions of a note that was private once and is not now', async () => {
  const ctx = await setupTest(
    buildV1NotebookSource(
      [
        {
          noteID: 'aaaaaaaa-0000-4000-8000-000000000001',
          shortID: 'pondliner1',
          versions: [
            {
              atMs: Date.parse('2030-02-01T09:00:00.000Z'),
              isByOwner: false,
              isPrivate: true,
              title: 'Pond liner',
              body: 'The cheap one leaks.',
              tags: ['pond'],
            },
            {
              atMs: Date.parse('2030-02-02T09:00:00.000Z'),
              isByOwner: false,
              isPrivate: false,
              title: 'Pond liner',
              body: 'Four by three metres.',
              tags: ['pond'],
            },
          ],
        },
      ],
      [],
    ),
    Date.parse('2030-02-08T09:00:00.000Z'),
  );

  await ctx.importNotebook();

  const started = await ctx.startImported();

  const versions = await started.asOwner('notebook.versions', {
    noteID: 'aaaaaaaa-0000-4000-8000-000000000001',
  });

  expect(versions).toMatchObject({
    kind: 'done',
    value: { kind: 'versions', versions: [{ version: 2 }, { version: 1 }] },
  });
});

test('it imports a note v1 retired and then forgot as forgotten, with no privacy kept', async () => {
  const ctx = await setupTest(
    buildV1NotebookSource(
      [
        {
          noteID: 'aaaaaaaa-0000-4000-8000-000000000001',
          shortID: 'giftlist01',
          versions: [
            {
              atMs: Date.parse('2030-02-03T09:00:00.000Z'),
              isByOwner: false,
              isPrivate: true,
              title: 'Gift list',
              body: 'Telescope.',
              tags: [],
            },
          ],
          retiredAtMs: Date.parse('2030-02-04T09:00:00.000Z'),
          isForgotten: true,
        },
      ],
      [],
    ),
    Date.parse('2030-02-08T09:00:00.000Z'),
  );

  await ctx.importNotebook();

  const started = await ctx.startImported();
  const listed = await started.asAssistant('notebook.list', { include: 'all' });

  expect(listed).toStrictEqual({ kind: 'done', value: { notes: [], next: null } });
});

test('it leaves out a kept note whose newest text is lost, with its links, and accounts for each row', async () => {
  const source = buildV1NotebookSource(
    [
      {
        noteID: 'aaaaaaaa-0000-4000-8000-000000000001',
        shortID: 'pondliner1',
        versions: [
          {
            atMs: Date.parse('2030-02-01T09:00:00.000Z'),
            isByOwner: true,
            isPrivate: false,
            title: 'Pond liner',
            body: 'Measure twice.',
            tags: [],
          },
          {
            atMs: Date.parse('2030-02-02T09:00:00.000Z'),
            isByOwner: true,
            isPrivate: true,
            title: 'Pond liner',
            body: 'Ask about the cheaper one.',
            tags: [],
          },
        ],
      },
      {
        noteID: 'aaaaaaaa-0000-4000-8000-000000000002',
        shortID: 'pondpump02',
        versions: [
          {
            atMs: Date.parse('2030-02-03T09:00:00.000Z'),
            isByOwner: true,
            isPrivate: false,
            title: 'Pond pump',
            body: 'Solar.',
            tags: [],
          },
        ],
      },
    ],
    [
      {
        fromNoteID: 'aaaaaaaa-0000-4000-8000-000000000002',
        to: { note: 'aaaaaaaa-0000-4000-8000-000000000001' },
        type: 'related',
        reason: 'the pump sits on the liner',
        atMs: Date.parse('2030-02-04T09:00:00.000Z'),
      },
      {
        fromNoteID: 'aaaaaaaa-0000-4000-8000-000000000001',
        to: { note: 'aaaaaaaa-0000-4000-8000-000000000002' },
        type: 'related',
        reason: null,
        atMs: Date.parse('2030-02-05T09:00:00.000Z'),
      },
    ],
  );

  const lostEdit = source.records.find((record) => record.kind === 'notebook.note_edited');

  invariant(lostEdit !== undefined, 'the liner has its edit record');

  const ctx = await setupTest(
    {
      ...source,
      records: [
        ...source.records.filter((record) => record !== lostEdit),
        { ...lostEdit, sealed: { kind: 'lost' } },
      ],
    },
    null,
  );

  const imported = await ctx.importNotebook();

  expect({
    refusals: imported.refusals,
    runRefusals: imported.report.refusals,
    mismatches: imported.mismatches,
    accounted: imported.report.accounted,
    excluded: imported.report.excluded,
    skipped: [
      imported.report.counts['notebook.notesSkipped'],
      imported.report.counts['notebook.versionsSkipped'],
      imported.report.counts['notebook.linksSkipped'],
    ],
  }).toStrictEqual({
    refusals: [],
    runRefusals: undefined,
    mismatches: [],
    accounted: {
      notebook_notes: { kind: 'rows', imported: 1, skipped: 1, pending: 0, unrepresentable: 0 },
      notebook_versions: { kind: 'rows', imported: 1, skipped: 2, pending: 0, unrepresentable: 0 },
      notebook_links: { kind: 'rows', imported: 0, skipped: 2, pending: 0, unrepresentable: 0 },
    },
    excluded: [
      {
        table: 'notebook_notes',
        rows: 1,
        reason:
          'note pondliner1 (aaaaaaaa-0000-4000-8000-000000000001) lost the text of its newest version with its v1 key, so it is left out; its readable versions stay in the imported history, and the stopped v1 source keeps its notebook_notes row',
      },
      {
        table: 'notebook_versions',
        rows: 2,
        reason:
          'note pondliner1 (aaaaaaaa-0000-4000-8000-000000000001) lost the text of its newest version with its v1 key, so it is left out, with all 2 of its versions; the stopped v1 source keeps them as its notebook_versions rows with note_id aaaaaaaa-0000-4000-8000-000000000001',
      },
      {
        table: 'notebook_links',
        rows: 2,
        reason:
          'note pondliner1 (aaaaaaaa-0000-4000-8000-000000000001) lost the text of its newest version with its v1 key, so it is left out, with the links from it or to it; the stopped v1 source keeps them in notebook_links',
      },
    ],
    skipped: [1, 2, 2],
  });
});

test('it brings back no older text for a note whose newest text is lost, and keeps the other note', async () => {
  const source = buildV1NotebookSource(
    [
      {
        noteID: 'aaaaaaaa-0000-4000-8000-000000000001',
        shortID: 'pondliner1',
        versions: [
          {
            atMs: Date.parse('2030-02-01T09:00:00.000Z'),
            isByOwner: true,
            isPrivate: false,
            title: 'Pond liner',
            body: 'Measure twice.',
            tags: [],
          },
          {
            atMs: Date.parse('2030-02-02T09:00:00.000Z'),
            isByOwner: true,
            isPrivate: true,
            title: 'Pond liner',
            body: 'Ask about the cheaper one.',
            tags: [],
          },
        ],
      },
      {
        noteID: 'aaaaaaaa-0000-4000-8000-000000000002',
        shortID: 'pondpump02',
        versions: [
          {
            atMs: Date.parse('2030-02-03T09:00:00.000Z'),
            isByOwner: true,
            isPrivate: false,
            title: 'Pond pump',
            body: 'Solar.',
            tags: [],
          },
        ],
      },
    ],
    [
      {
        fromNoteID: 'aaaaaaaa-0000-4000-8000-000000000002',
        to: { note: 'aaaaaaaa-0000-4000-8000-000000000001' },
        type: 'related',
        reason: 'the pump sits on the liner',
        atMs: Date.parse('2030-02-04T09:00:00.000Z'),
      },
      {
        fromNoteID: 'aaaaaaaa-0000-4000-8000-000000000001',
        to: { note: 'aaaaaaaa-0000-4000-8000-000000000002' },
        type: 'related',
        reason: null,
        atMs: Date.parse('2030-02-05T09:00:00.000Z'),
      },
    ],
  );

  const lostEdit = source.records.find((record) => record.kind === 'notebook.note_edited');

  invariant(lostEdit !== undefined, 'the liner has its edit record');

  const ctx = await setupTest(
    {
      ...source,
      records: [
        ...source.records.filter((record) => record !== lostEdit),
        { ...lostEdit, sealed: { kind: 'lost' } },
      ],
    },
    null,
  );

  await ctx.importNotebook();

  const started = await ctx.startImported();

  const read = {
    liner: await started.asOwner('notebook.versions', {
      noteID: 'aaaaaaaa-0000-4000-8000-000000000001',
    }),
    pump: await started.asOwner('notebook.versions', {
      noteID: 'aaaaaaaa-0000-4000-8000-000000000002',
    }),
  };

  expect(read).toMatchObject({
    liner: { kind: 'refused', refusal: { kind: 'not-found' } },
    pump: {
      kind: 'done',
      value: {
        kind: 'versions',
        versions: [{ version: 1, atMs: Date.parse('2030-02-03T09:00:00.000Z') }],
      },
    },
  });
});

test('it keeps the readable versions of a note it left out as history', async () => {
  const source = buildV1NotebookSource(
    [
      {
        noteID: 'aaaaaaaa-0000-4000-8000-000000000001',
        shortID: 'pondliner1',
        versions: [
          {
            atMs: Date.parse('2030-02-01T09:00:00.000Z'),
            isByOwner: true,
            isPrivate: false,
            title: 'Pond liner',
            body: 'Measure twice.',
            tags: [],
          },
          {
            atMs: Date.parse('2030-02-02T09:00:00.000Z'),
            isByOwner: true,
            isPrivate: true,
            title: 'Pond liner',
            body: 'Ask about the cheaper one.',
            tags: [],
          },
        ],
      },
      {
        noteID: 'aaaaaaaa-0000-4000-8000-000000000002',
        shortID: 'pondpump02',
        versions: [
          {
            atMs: Date.parse('2030-02-03T09:00:00.000Z'),
            isByOwner: true,
            isPrivate: false,
            title: 'Pond pump',
            body: 'Solar.',
            tags: [],
          },
        ],
      },
    ],
    [
      {
        fromNoteID: 'aaaaaaaa-0000-4000-8000-000000000002',
        to: { note: 'aaaaaaaa-0000-4000-8000-000000000001' },
        type: 'related',
        reason: 'the pump sits on the liner',
        atMs: Date.parse('2030-02-04T09:00:00.000Z'),
      },
      {
        fromNoteID: 'aaaaaaaa-0000-4000-8000-000000000001',
        to: { note: 'aaaaaaaa-0000-4000-8000-000000000002' },
        type: 'related',
        reason: null,
        atMs: Date.parse('2030-02-05T09:00:00.000Z'),
      },
    ],
  );

  const lostEdit = source.records.find((record) => record.kind === 'notebook.note_edited');

  invariant(lostEdit !== undefined, 'the liner has its edit record');

  const ctx = await setupTest(
    {
      ...source,
      records: [
        ...source.records.filter((record) => record !== lostEdit),
        { ...lostEdit, sealed: { kind: 'lost' } },
      ],
    },
    null,
  );

  await ctx.importNotebook();

  const started = await ctx.startImported();
  const history = await started.readHistory();

  const states = history
    .filter((event) => event.kind.startsWith('history.notebook.note_'))
    .map((event) => ({ seq: event.seq, kind: event.kind, payload: event.payload.kind }));

  expect(states).toStrictEqual([
    { seq: 1, kind: 'history.notebook.note_written', payload: 'present' },
    { seq: 2, kind: 'history.notebook.note_edited', payload: 'erased' },
    { seq: 3, kind: 'history.notebook.note_written', payload: 'present' },
  ]);
});

test('it refuses from run as contradictory when the history says v1 cleanup discarded the key of a kept note', async () => {
  const ctx = await setupTest(
    {
      ...buildV1NotebookSource(
        [
          {
            noteID: 'aaaaaaaa-0000-4000-8000-000000000001',
            shortID: 'pondliner1',
            versions: [
              {
                atMs: Date.parse('2030-02-01T09:00:00.000Z'),
                isByOwner: true,
                isPrivate: false,
                title: 'Pond liner',
                body: 'Measure twice.',
                tags: ['pond'],
              },
            ],
          },
        ],
        [],
      ),
      records: [
        {
          sequence: 1,
          recorded_at: Date.parse('2030-02-01T09:00:00.000Z'),
          kind: 'notebook.note_written',
          content_source: 'owner',
          payload: JSON.stringify({
            note: 'aaaaaaaa-0000-4000-8000-000000000001',
            shortID: 'pondliner1',
            version: 1,
            isPrivate: false,
          }),
          sealed: { kind: 'discarded' },
        },
      ],
    },
    null,
  );

  const imported = await ctx.importNotebook();

  expect(imported).toStrictEqual({
    refusals: [],
    report: {
      counts: {},
      accounted: {
        notebook_notes: { kind: 'rows', imported: 0, skipped: 0, pending: 0, unrepresentable: 0 },
        notebook_versions: {
          kind: 'rows',
          imported: 0,
          skipped: 0,
          pending: 0,
          unrepresentable: 0,
        },
        notebook_links: { kind: 'rows', imported: 0, skipped: 0, pending: 0, unrepresentable: 0 },
      },
      excluded: [],
      refusals: [
        { code: 'note-version-contradictory', detail: expect.stringContaining('was discarded') },
      ],
    },
    mismatches: [
      { what: 'note-version-contradictory', detail: expect.stringContaining('was discarded') },
    ],
    written: 0,
  });
});

test('it refuses from run as damaged when the history erased a kept note at no time and gives no reason', async () => {
  const ctx = await setupTest(
    {
      ...buildV1NotebookSource(
        [
          {
            noteID: 'aaaaaaaa-0000-4000-8000-000000000001',
            shortID: 'pondliner1',
            versions: [
              {
                atMs: Date.parse('2030-02-01T09:00:00.000Z'),
                isByOwner: true,
                isPrivate: false,
                title: 'Pond liner',
                body: 'Measure twice.',
                tags: ['pond'],
              },
            ],
          },
        ],
        [],
      ),
      records: [
        {
          sequence: 1,
          recorded_at: Date.parse('2030-02-01T09:00:00.000Z'),
          kind: 'notebook.note_written',
          content_source: 'owner',
          payload: JSON.stringify({
            note: 'aaaaaaaa-0000-4000-8000-000000000001',
            shortID: 'pondliner1',
            version: 1,
            isPrivate: false,
          }),
          sealed: { kind: 'forgotten' },
        },
      ],
    },
    null,
  );

  const imported = await ctx.importNotebook();

  expect(imported).toStrictEqual({
    refusals: [],
    report: {
      counts: {},
      accounted: {
        notebook_notes: { kind: 'rows', imported: 0, skipped: 0, pending: 0, unrepresentable: 0 },
        notebook_versions: {
          kind: 'rows',
          imported: 0,
          skipped: 0,
          pending: 0,
          unrepresentable: 0,
        },
        notebook_links: { kind: 'rows', imported: 0, skipped: 0, pending: 0, unrepresentable: 0 },
      },
      excluded: [],
      refusals: [
        { code: 'note-version-damaged', detail: expect.stringContaining('cannot be opened') },
      ],
    },
    mismatches: [
      { what: 'note-version-damaged', detail: expect.stringContaining('cannot be opened') },
    ],
    written: 0,
  });
});

test('it keeps the title and tags of an imported note as v1 wrote them when an edit changes only its body', async () => {
  const ctx = await setupTest(
    buildV1NotebookSource(
      [
        {
          noteID: 'aaaaaaaa-0000-4000-8000-000000000001',
          shortID: 'pondliner1',
          versions: [
            {
              atMs: Date.parse('2030-02-01T09:00:00.000Z'),
              isByOwner: true,
              isPrivate: false,
              title: ' Pond liner',
              body: 'Measure twice.',
              tags: ['Pond'],
            },
          ],
        },
      ],
      [],
    ),
    Date.parse('2030-02-08T09:00:00.000Z'),
  );

  await ctx.importNotebook();

  const started = await ctx.startImported();

  await started.asAssistant('notebook.edit', {
    noteID: 'aaaaaaaa-0000-4000-8000-000000000001',
    version: 1,
    body: 'Four by three metres.',
  });

  const read = await started.asAssistant('notebook.read', {
    noteID: 'aaaaaaaa-0000-4000-8000-000000000001',
  });

  expect(read).toMatchObject({
    kind: 'done',
    value: {
      kind: 'note',
      version: 2,
      title: ' Pond liner',
      body: 'Four by three metres.',
      tags: ['Pond'],
    },
  });
});

test('it accounts for every row of each notebook table, with a left-out link as skipped', async () => {
  const ctx = await setupTest(
    buildV1NotebookSource(
      [
        {
          noteID: 'aaaaaaaa-0000-4000-8000-000000000001',
          shortID: 'pondliner1',
          versions: [
            {
              atMs: Date.parse('2030-02-01T09:00:00.000Z'),
              isByOwner: true,
              isPrivate: false,
              title: 'Pond liner',
              body: 'Measure twice.',
              tags: [],
            },
            {
              atMs: Date.parse('2030-02-02T09:00:00.000Z'),
              isByOwner: true,
              isPrivate: false,
              title: 'Pond liner',
              body: 'Four by three metres.',
              tags: [],
            },
          ],
        },
        {
          noteID: 'aaaaaaaa-0000-4000-8000-000000000002',
          shortID: 'pondpump02',
          versions: [
            {
              atMs: Date.parse('2030-02-03T09:00:00.000Z'),
              isByOwner: true,
              isPrivate: false,
              title: 'Pond pump',
              body: 'Solar.',
              tags: [],
            },
          ],
        },
        {
          noteID: 'aaaaaaaa-0000-4000-8000-000000000003',
          shortID: 'oldplans03',
          isForgotten: true,
          versions: [
            {
              atMs: Date.parse('2030-02-04T09:00:00.000Z'),
              isByOwner: false,
              isPrivate: false,
              title: 'Old plans',
              body: 'Gone.',
              tags: [],
            },
          ],
        },
      ],
      [
        {
          fromNoteID: 'aaaaaaaa-0000-4000-8000-000000000001',
          to: { note: 'aaaaaaaa-0000-4000-8000-000000000002' },
          type: 'related',
          reason: null,
          atMs: Date.parse('2030-02-05T09:00:00.000Z'),
        },
        {
          fromNoteID: 'aaaaaaaa-0000-4000-8000-000000000001',
          to: { memory: 'memory-1' },
          type: 'related',
          reason: null,
          atMs: Date.parse('2030-02-06T09:00:00.000Z'),
        },
        {
          fromNoteID: 'aaaaaaaa-0000-4000-8000-000000000003',
          to: { note: 'aaaaaaaa-0000-4000-8000-000000000001' },
          type: 'related',
          reason: 'see the liner',
          atMs: Date.parse('2030-02-07T09:00:00.000Z'),
        },
      ],
    ),
    Date.parse('2030-02-08T09:00:00.000Z'),
  );

  const imported = await ctx.importNotebook();

  const sourceRows = ['notebook_notes', 'notebook_versions', 'notebook_links'].map((table) =>
    ctx.countSourceRows(table),
  );

  expect(sourceRows).toStrictEqual([{ rows: 3 }, { rows: 4 }, { rows: 2 }]);

  expect(imported.report.accounted).toStrictEqual({
    notebook_notes: { kind: 'rows', imported: 3, skipped: 0, pending: 0, unrepresentable: 0 },
    notebook_versions: { kind: 'rows', imported: 4, skipped: 0, pending: 0, unrepresentable: 0 },
    notebook_links: { kind: 'rows', imported: 1, skipped: 1, pending: 0, unrepresentable: 0 },
  });
});

test('it imports a kept note from the version after its lost one, and accounts for the versions it skipped', async () => {
  const source = buildV1NotebookSource(
    [
      {
        noteID: 'aaaaaaaa-0000-4000-8000-000000000001',
        shortID: 'pondliner1',
        versions: [
          {
            atMs: Date.parse('2030-02-01T09:00:00.000Z'),
            isByOwner: true,
            isPrivate: false,
            title: 'Pond liner',
            body: 'Measure twice.',
            tags: [],
          },
          {
            atMs: Date.parse('2030-02-02T09:00:00.000Z'),
            isByOwner: true,
            isPrivate: false,
            title: 'Pond liner',
            body: 'Four by three.',
            tags: [],
          },
          {
            atMs: Date.parse('2030-02-03T09:00:00.000Z'),
            isByOwner: false,
            isPrivate: false,
            title: 'Pond liner',
            body: 'Order it in March.',
            tags: ['pond'],
          },
        ],
      },
    ],
    [],
  );

  const [written, lostEdit, lastEdit] = source.records;

  invariant(
    written !== undefined && lostEdit !== undefined && lastEdit !== undefined,
    'the note has its three version records',
  );

  const ctx = await setupTest(
    { ...source, records: [written, { ...lostEdit, sealed: { kind: 'lost' } }, lastEdit] },
    Date.parse('2030-02-08T09:00:00.000Z'),
  );

  const imported = await ctx.importNotebook();

  expect({
    refusals: imported.refusals,
    mismatches: imported.mismatches,
    skipped: imported.report.counts['notebook.versionsSkipped'],
    accounted: imported.report.accounted['notebook_versions'],
    excluded: imported.report.excluded,
  }).toStrictEqual({
    refusals: [],
    mismatches: [],
    skipped: 2,
    accounted: { kind: 'rows', imported: 1, skipped: 2, pending: 0, unrepresentable: 0 },
    excluded: [
      {
        table: 'notebook_versions',
        rows: 2,
        reason:
          'note aaaaaaaa-0000-4000-8000-000000000001 lost the text of a version with its v1 key, so it starts at version 3; versions 1 to 2 stay in the stopped v1 source as its notebook_versions rows with note_id aaaaaaaa-0000-4000-8000-000000000001',
      },
    ],
  });
});

test('it keeps the number of the version after a lost one, and counts only the versions that came', async () => {
  const source = buildV1NotebookSource(
    [
      {
        noteID: 'aaaaaaaa-0000-4000-8000-000000000001',
        shortID: 'pondliner1',
        versions: [
          {
            atMs: Date.parse('2030-02-01T09:00:00.000Z'),
            isByOwner: true,
            isPrivate: false,
            title: 'Pond liner',
            body: 'Measure twice.',
            tags: [],
          },
          {
            atMs: Date.parse('2030-02-02T09:00:00.000Z'),
            isByOwner: true,
            isPrivate: false,
            title: 'Pond liner',
            body: 'Four by three.',
            tags: [],
          },
          {
            atMs: Date.parse('2030-02-03T09:00:00.000Z'),
            isByOwner: false,
            isPrivate: false,
            title: 'Pond liner',
            body: 'Order it in March.',
            tags: ['pond'],
          },
        ],
      },
    ],
    [],
  );

  const [written, lostEdit, lastEdit] = source.records;

  invariant(
    written !== undefined && lostEdit !== undefined && lastEdit !== undefined,
    'the note has its three version records',
  );

  const ctx = await setupTest(
    { ...source, records: [written, { ...lostEdit, sealed: { kind: 'lost' } }, lastEdit] },
    Date.parse('2030-02-08T09:00:00.000Z'),
  );

  await ctx.importNotebook();

  const started = await ctx.startImported();

  const versions = await started.asOwner('notebook.versions', {
    noteID: 'aaaaaaaa-0000-4000-8000-000000000001',
  });

  const read = await started.asOwner('notebook.read', {
    noteID: 'aaaaaaaa-0000-4000-8000-000000000001',
  });

  expect({ versions, read }).toMatchObject({
    versions: {
      kind: 'done',
      value: {
        kind: 'versions',
        versions: [{ version: 3, atMs: Date.parse('2030-02-03T09:00:00.000Z') }],
      },
    },
    read: { kind: 'done', value: { version: 3, newestVersion: 3, versionCount: 1 } },
  });
});

test('it erases the history of the versions it skipped when the note is forgotten', async () => {
  const source = buildV1NotebookSource(
    [
      {
        noteID: 'aaaaaaaa-0000-4000-8000-000000000001',
        shortID: 'pondliner1',
        versions: [
          {
            atMs: Date.parse('2030-02-01T09:00:00.000Z'),
            isByOwner: true,
            isPrivate: false,
            title: 'Pond liner',
            body: 'Measure twice.',
            tags: [],
          },
          {
            atMs: Date.parse('2030-02-02T09:00:00.000Z'),
            isByOwner: true,
            isPrivate: false,
            title: 'Pond liner',
            body: 'Four by three.',
            tags: [],
          },
          {
            atMs: Date.parse('2030-02-03T09:00:00.000Z'),
            isByOwner: false,
            isPrivate: false,
            title: 'Pond liner',
            body: 'Order it in March.',
            tags: ['pond'],
          },
        ],
      },
    ],
    [],
  );

  const [written, lostEdit, lastEdit] = source.records;

  invariant(
    written !== undefined && lostEdit !== undefined && lastEdit !== undefined,
    'the note has its three version records',
  );

  const ctx = await setupTest(
    { ...source, records: [written, { ...lostEdit, sealed: { kind: 'lost' } }, lastEdit] },
    Date.parse('2030-02-08T09:00:00.000Z'),
  );

  await ctx.importNotebook();

  const started = await ctx.startImported();

  await started.asOwner('notebook.forget', {
    noteID: 'aaaaaaaa-0000-4000-8000-000000000001',
    version: 3,
  });

  const history = await started.readHistory();

  const erased = history
    .filter((event) => event.kind.startsWith('history.') && event.payload.kind === 'erased')
    .map((event) => event.seq);

  expect(erased).toStrictEqual([1, 2, 3]);
});

test('it keeps the parts of a note that only the new notebook shows: a checklist, a link from an item, a date to retire on, and when it was last read and opened', async () => {
  const list = 'aaaaaaaa-0000-4000-8000-000000000001';
  const liner = 'aaaaaaaa-0000-4000-8000-000000000002';

  const ctx = await setupTest(
    buildV1NotebookSource(
      [
        {
          noteID: list,
          shortID: 'pondjobs01',
          versions: [
            {
              atMs: Date.parse('2030-02-01T09:00:00.000Z'),
              isByOwner: false,
              isPrivate: true,
              title: 'Pond jobs',
              body: [
                { text: 'Dig the hole', checked: true },
                { text: 'Lay the liner', section: 'Liner', note: 'Two people', checked: false },
              ],
              tags: [],
              retireAtMs: Date.parse('2031-01-01T00:00:00.000Z'),
            },
          ],
          readAtMs: Date.parse('2030-02-05T09:00:00.000Z'),
          openedAtMs: Date.parse('2030-02-06T09:00:00.000Z'),
        },
        {
          noteID: liner,
          shortID: 'pondliner1',
          versions: [
            {
              atMs: Date.parse('2030-02-02T09:00:00.000Z'),
              isByOwner: false,
              isPrivate: false,
              title: 'Pond liner',
              body: 'Four by three metres.',
              tags: [],
            },
          ],
        },
      ],
      [
        {
          fromNoteID: list,
          item: 2,
          to: { note: liner },
          type: 'cites',
          reason: 'the size',
          atMs: Date.parse('2030-02-03T09:00:00.000Z'),
        },
      ],
    ),
    null,
  );

  const imported = await ctx.importNotebook();
  const started = await ctx.startImported();
  const shown = await started.asOwner('notebook.read', { noteID: list, showPrivate: true });
  const read = await started.asAssistant('notebook.read', { noteID: list });
  const versions = await started.asAssistant('notebook.versions', { noteID: list });

  expect({ mismatches: imported.mismatches, shown, read, versions }).toMatchObject({
    mismatches: [],
    shown: {
      value: {
        kind: 'note',
        body: null,
        readAtMs: Date.parse('2030-02-05T09:00:00.000Z'),
        privateOpenedAtMs: Date.parse('2030-02-06T09:00:00.000Z'),
      },
    },
    read: {
      value: {
        isChecklist: true,
        checkedCount: 1,
        body: expect.stringContaining('Two people'),
        retireAtMs: Date.parse('2031-01-01T00:00:00.000Z'),
        links: [{ item: 2, type: 'cites', reason: 'the size', title: 'Pond liner' }],
      },
    },
    versions: {
      value: { versions: [{ model: 'claude-orchard', characters: expect.any(Number) }] },
    },
  });
});
