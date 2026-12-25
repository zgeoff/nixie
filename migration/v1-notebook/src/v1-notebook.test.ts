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
import { notebook } from '@heynixie/notebook';
import { createTestStore } from '@heynixie/storage/test-utils';
import type { StagedStore } from '@heynixie/v1-import/extension';
import { createV1TestSource } from '@heynixie/v1-import/test-utils';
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

  const features = [notebook({ assistantActorID: assistant.id })];

  const plan = {
    features,
    capabilities: buildTestCapabilities(features),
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
    actors: {
      ownerID: owner.id,
      assistantID: assistant.id,
      systemID: 'system/history',
    },
  };

  const readHistory = () => store.withReadTransaction((tx) => log.read(tx, { limit: 10_000 }));

  return {
    eventIDOf,

    countSourceRows: (table: string) => created.source.get(`SELECT count(*) AS rows FROM ${table}`),

    // Stages the history the way the general importer does: one history event per v1 record
    // holding its opened fields, erased where v1 removed the record's key, then check, run and
    // verify.
    importNotebook: async () => {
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
        'notebook.readMarksDropped': 0,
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
      erasedHistory: [],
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
    versions: await started.asOwner('notebook.versions', {
      noteID: 'aaaaaaaa-0000-4000-8000-000000000001',
    }),
    named: await started.resolveShortID('pondliner1'),
  };

  expect(imported).toStrictEqual({
    named: { type: 'notebook.note', id: 'aaaaaaaa-0000-4000-8000-000000000001' },
    versions: {
      kind: 'done',
      value: {
        kind: 'found',
        versions: [
          {
            version: 1,
            eventID: expect.any(String),
            atMs: Date.parse('2030-02-01T09:00:00.000Z'),
            actorID: started.ownerID,
            isPrivate: false,
            title: 'Pond liner',
            body: 'Measure twice.',
            tags: ['pond'],
          },
          {
            version: 2,
            eventID: expect.any(String),
            atMs: Date.parse('2030-02-02T09:00:00.000Z'),
            actorID: started.assistantID,
            isPrivate: false,
            title: 'Pond liner',
            body: 'Four by three metres.',
            tags: ['pond', 'summer'],
          },
        ],
      },
    },
  });
});

test('it hides an imported private note from the owner', async () => {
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

  const read = await started.asOwner('notebook.read', {
    noteID: 'aaaaaaaa-0000-4000-8000-000000000002',
  });

  expect(read).toStrictEqual({ kind: 'done', value: { kind: 'not-found' } });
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

  expect(read).toStrictEqual({
    kind: 'done',
    value: {
      kind: 'found',
      note: {
        noteID: 'aaaaaaaa-0000-4000-8000-000000000002',
        shortID: 'giftlist01',
        state: 'retired',
        version: 1,
        title: 'Gift list',
        body: 'Telescope.',
        tags: ['gifts'],
        isPrivate: true,
        createdAtMs: Date.parse('2030-02-03T09:00:00.000Z'),
        editedAtMs: Date.parse('2030-02-03T09:00:00.000Z'),
        retiredAtMs: Date.parse('2030-02-04T09:00:00.000Z'),
        links: [],
        linkedFrom: [],
      },
    },
  });
});

test('it imports a forgotten note as a stub with no content and no links', async () => {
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

  expect(reads).toStrictEqual({
    stub: {
      kind: 'done',
      value: {
        kind: 'found',
        note: {
          noteID: 'aaaaaaaa-0000-4000-8000-000000000003',
          shortID: 'oldplan001',
          state: 'forgotten',
          version: 2,
          createdAtMs: Date.parse('2030-02-05T09:00:00.000Z'),
          editedAtMs: Date.parse('2030-02-06T09:00:00.000Z'),
          forgottenAtMs: Date.parse('2030-02-08T09:00:00.000Z'),
        },
      },
    },
    linkedFrom: {
      kind: 'done',
      value: {
        kind: 'found',
        note: expect.objectContaining({ links: [], linkedFrom: [] }),
      },
    },
    owner: { kind: 'done', value: { kind: 'not-found' } },
  });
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

  expect(read).toStrictEqual({
    kind: 'done',
    value: {
      kind: 'found',
      note: expect.objectContaining({
        links: [
          {
            linkID: expect.any(String),
            fromNoteID: 'aaaaaaaa-0000-4000-8000-000000000001',
            to: { kind: 'note', noteID: 'aaaaaaaa-0000-4000-8000-000000000004' },
            toNoteID: 'aaaaaaaa-0000-4000-8000-000000000004',
            type: 'related',
            reason: 'the pump sits on the liner',
            atMs: Date.parse('2030-02-03T09:00:00.000Z'),
          },
          {
            linkID: expect.any(String),
            fromNoteID: 'aaaaaaaa-0000-4000-8000-000000000001',
            to: { kind: 'event', eventID: ctx.eventIDOf(1) },
            toNoteID: null,
            type: 'cites',
            reason: null,
            atMs: Date.parse('2030-02-04T09:00:00.000Z'),
          },
        ],
      }),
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

  expect(erased).toStrictEqual([1, 2, 4]);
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

test('it hides from the owner an imported link to a v1 record of a private note', async () => {
  const ctx = await setupTest(
    buildV1NotebookSource(
      [
        {
          noteID: 'aaaaaaaa-0000-4000-8000-000000000001',
          shortID: 'giftlist01',
          versions: [
            {
              atMs: Date.parse('2030-02-01T09:00:00.000Z'),
              isByOwner: false,
              isPrivate: true,
              title: 'Gift list',
              body: 'Telescope.',
              tags: [],
            },
          ],
        },
        {
          noteID: 'aaaaaaaa-0000-4000-8000-000000000004',
          shortID: 'weekplan01',
          versions: [
            {
              atMs: Date.parse('2030-02-02T09:00:00.000Z'),
              isByOwner: true,
              isPrivate: false,
              title: 'Week plan',
              body: 'Errands.',
              tags: [],
            },
          ],
        },
      ],
      [
        {
          fromNoteID: 'aaaaaaaa-0000-4000-8000-000000000004',
          to: { event: 1 },
          type: 'cites',
          reason: 'buy the gift on Friday',
          atMs: Date.parse('2030-02-03T09:00:00.000Z'),
        },
      ],
    ),
    Date.parse('2030-02-08T09:00:00.000Z'),
  );

  await ctx.importNotebook();

  const started = await ctx.startImported();

  const read = await started.asOwner('notebook.read', {
    noteID: 'aaaaaaaa-0000-4000-8000-000000000004',
  });

  expect(read).toMatchObject({ kind: 'done', value: { kind: 'found', note: { links: [] } } });
});

test('it erases an imported link to a v1 record of a note when that note is forgotten', async () => {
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
          fromNoteID: 'aaaaaaaa-0000-4000-8000-000000000004',
          to: { event: 1 },
          type: 'cites',
          reason: 'sized to the liner',
          atMs: Date.parse('2030-02-03T09:00:00.000Z'),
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

  const read = await started.asAssistant('notebook.read', {
    noteID: 'aaaaaaaa-0000-4000-8000-000000000004',
  });

  expect(read).toMatchObject({ kind: 'done', value: { kind: 'found', note: { links: [] } } });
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
      value: { kind: 'found', note: { version: 2, body: 'Measure three times.' } },
    },
  });
});

test('it erases the history of a link to a note v1 forgot, and keeps the history of another link', async () => {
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
  const history = await started.readHistory();

  const linkHistory = history
    .filter((event) => event.seq === 4 || event.seq === 5)
    .map((event) => ({ seq: event.seq, payload: event.payload.kind }));

  expect({ mismatches: imported.mismatches, linkHistory }).toStrictEqual({
    mismatches: [],
    linkHistory: [
      { seq: 4, payload: 'erased' },
      { seq: 5, payload: 'present' },
    ],
  });
});

test('it hides the text of an older private version from the owner', async () => {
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

  expect(versions).toStrictEqual({
    kind: 'done',
    value: {
      kind: 'found',
      versions: [
        {
          version: 1,
          atMs: Date.parse('2030-02-01T09:00:00.000Z'),
          actorID: started.assistantID,
        },
        {
          version: 2,
          eventID: expect.any(String),
          atMs: Date.parse('2030-02-02T09:00:00.000Z'),
          actorID: started.assistantID,
          isPrivate: false,
          title: 'Pond liner',
          body: 'Four by three metres.',
          tags: ['pond'],
        },
      ],
    },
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

  expect(listed).toStrictEqual({
    kind: 'done',
    value: [
      {
        noteID: 'aaaaaaaa-0000-4000-8000-000000000001',
        shortID: 'giftlist01',
        state: 'forgotten',
        version: 1,
        title: null,
        tags: [],
        isPrivate: false,
        editedAtMs: Date.parse('2030-02-03T09:00:00.000Z'),
      },
    ],
  });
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

  expect(read).toStrictEqual({
    liner: { kind: 'done', value: { kind: 'not-found' } },
    pump: {
      kind: 'done',
      value: {
        kind: 'found',
        versions: [
          {
            version: 1,
            eventID: expect.any(String),
            atMs: Date.parse('2030-02-03T09:00:00.000Z'),
            actorID: started.ownerID,
            isPrivate: false,
            title: 'Pond pump',
            body: 'Solar.',
            tags: [],
          },
        ],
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
    body: 'Four by three metres.',
  });

  const read = await started.asAssistant('notebook.read', {
    noteID: 'aaaaaaaa-0000-4000-8000-000000000001',
  });

  expect(read).toMatchObject({
    kind: 'done',
    value: {
      kind: 'found',
      note: { version: 2, title: ' Pond liner', body: 'Four by three metres.', tags: ['Pond'] },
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

test('it keeps the number of the version after a lost one when a kept note starts there', async () => {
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

  expect(versions).toStrictEqual({
    kind: 'done',
    value: {
      kind: 'found',
      versions: [
        {
          version: 3,
          eventID: expect.any(String),
          atMs: Date.parse('2030-02-03T09:00:00.000Z'),
          actorID: started.assistantID,
          isPrivate: false,
          title: 'Pond liner',
          body: 'Order it in March.',
          tags: ['pond'],
        },
      ],
    },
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
