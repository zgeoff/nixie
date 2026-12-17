import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { start } from '@heynixie/core';
import { stageImport } from '@heynixie/core/import';
import { importEvents } from '@heynixie/events/import';
import { buildNixieFeatures, openNixieKeyRing } from '@heynixie/nixie';
import { notebook } from '@heynixie/notebook';
import { openKeywordIndex, openSqliteStore } from '@heynixie/store-sqlite';
import type { StagedStore } from '@heynixie/v1-import/extension';
import { systemClock } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { buildV1NotebookSource } from './test-utils/build-v1-notebook-source';
import { seedV1NotebookSource } from './test-utils/seed-v1-notebook-source';
import type { V1NotebookSource } from './types';
import { v1Notebook } from './v1-notebook';

function setupTest(data: V1NotebookSource, forgottenAtMs: number) {
  const folder = mkdtempSync(join(tmpdir(), 'v1-notebook-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const v1Opened = openSqliteStore(join(folder, 'v1.db'));

  invariant(v1Opened.kind === 'opened', 'the v1 copy opens');

  onTestFinished(() => {
    v1Opened.store.close();
  });

  const source = seedV1NotebookSource(v1Opened.store, data);
  const config = { dataPath: join(folder, 'nixie.db'), rootKeyPath: join(folder, 'root.key') };

  writeFileSync(config.rootKeyPath, crypto.getRandomValues(new Uint8Array(32)));

  const actors = {
    ownerID: crypto.randomUUID(),
    assistantID: crypto.randomUUID(),
    systemID: 'system/history',
  };

  const historyIDs = {
    eventIDOf: (sequence: number) =>
      `00000000-0000-4000-8000-${String(sequence).padStart(12, '0')}`,
  };

  const eventIDOf = historyIDs.eventIDOf;

  // The standard features with the notebook, whether or not the distribution already runs it, the
  // way the import CLI stages them.
  const composition = {
    features: () => {
      const keywordIndex = openKeywordIndex();

      onTestFinished(() => {
        keywordIndex.close();
      });

      const standard = buildNixieFeatures({ keywordIndex });

      return standard.some((feature) => feature.name === 'notebook')
        ? standard
        : [...standard, notebook()];
    },
  };

  return {
    config,
    eventIDOf,

    // Stages a fresh store the way the general importer does: the actors, then one history event
    // per v1 record holding its opened fields, erased where v1 removed the record's key, then
    // check, run and verify.
    importNotebook: async () => {
      const keyRing = openNixieKeyRing(config.rootKeyPath);
      const opened = openSqliteStore(config.dataPath);

      invariant(keyRing.kind === 'opened' && opened.kind === 'opened', 'the target opens');

      onTestFinished(() => {
        opened.store.close();
      });

      const staged = stageImport({
        store: opened.store,
        keyRing: keyRing.keyRing,
        clock: systemClock,
        features: composition.features(),
      });

      invariant(staged.kind === 'staged', 'the target stages');

      const records = new Map(data.records.map((record) => [record.sequence, record]));

      const history = staged.transaction((sql, log) => {
        staged.actor(sql, { actorID: actors.ownerID, role: 'owner' });
        staged.actor(sql, { actorID: actors.assistantID, role: 'assistant' });

        return importEvents(
          sql,
          log,
          Array.from({ length: data.headSequence }, (_unused, index) => {
            const record = records.get(index + 1);
            const fields = record?.sealed.kind === 'open' ? { fields: record.sealed.fields } : {};

            return {
              eventID: eventIDOf(index + 1),
              seq: index + 1,
              atMs: record?.recorded_at ?? Date.parse('2030-01-01T00:00:00.000Z'),
              actorID: actors.systemID,
              kind: `history.${record?.kind ?? 'conversation.received'}`,
              subject: { type: 'history', id: String(index + 1) },
              content:
                record?.sealed.kind === 'forgotten'
                  ? { kind: 'erased', erasedAtMs: forgottenAtMs }
                  : { kind: 'present', payload: fields },
            };
          }),
        );
      });

      invariant(history.kind === 'imported', 'the placeholder history imports');

      const target: StagedStore = {
        transaction: (work) => staged.transaction(work),
        eventIDOf,
        actors,
      };

      const importer = v1Notebook();

      const refusals = await importer.check(source);
      const report = await importer.run(source, target);
      const mismatches = await importer.verify(source, target);

      const written = staged.transaction(
        (sql, log) =>
          log.read(sql, { limit: 10_000 }).filter((event) => event.kind.startsWith('notebook.'))
            .length,
      );

      if (mismatches.length === 0) {
        staged.activate({ sourceFingerprint: 'synthetic', counts: report.counts });
      }

      opened.store.close();

      return { refusals, report, mismatches, written };
    },

    // Starts the standard features with the notebook beside them, while the distribution leaves it out,
    // under a policy that allows every notebook call.
    startImported: async () => {
      const running = await start(async (scope) => {
        const store = await scope.open('store', () => {
          const opened = openSqliteStore(config.dataPath);

          invariant(opened.kind === 'opened', 'the imported store opens');

          return opened.store;
        });

        const keyRing = openNixieKeyRing(config.rootKeyPath);

        invariant(keyRing.kind === 'opened', 'the root key opens');

        return {
          store,
          keyRing: keyRing.keyRing,
          clock: systemClock,
          features: buildNixieFeatures({
            keywordIndex: await scope.open('keyword-index', () => openKeywordIndex()),
          }),
          policy: {
            'notebook.read': () => ({ kind: 'allow' }) as const,
            'notebook.versions': () => ({ kind: 'allow' }) as const,
            'notebook.forget': () => ({ kind: 'allow' }) as const,
          },
        };
      });

      invariant(running.kind === 'running', 'nixie starts');
      onTestFinished(() => running.stop());

      const actorOf = (role: string) => running.actors().find((actor) => actor.role === role);
      const owner = actorOf('owner');
      const assistant = actorOf('assistant');

      invariant(owner !== undefined && assistant !== undefined, 'the imported actors exist');

      const grant = ['notebook.read', 'notebook.versions', 'notebook.forget'] as const;

      return {
        running,
        ownerID: owner.actorID,
        assistantID: assistant.actorID,
        asOwner: running.client(owner, grant),
        asAssistant: running.client(assistant, grant),
      };
    },
  };
}

test('it imports every note with no refusal or mismatch, and counts what it brought', async () => {
  const ctx = setupTest(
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
        'notebook.readMarksDropped': 0,
      },
      erasedHistory: [],
      excluded: [],
    },
    mismatches: [],
    written: 7,
  });
});

test('it refuses through verify and writes nothing when a kept note text is erased in history', async () => {
  const ctx = setupTest(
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
    report: { counts: {}, excluded: [] },
    mismatches: [{ what: 'note-version-lost', detail: expect.stringContaining('pondliner1') }],
    written: 0,
  });
});

test('it keeps an imported note ID, short ID, authors and every version', async () => {
  const ctx = setupTest(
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
  const versions = await started.asOwner.call('notebook.versions', { noteID: 'pondliner1' });

  expect(versions).toStrictEqual({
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
  });
});

test('it hides an imported private note from the owner', async () => {
  const ctx = setupTest(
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
  const read = await started.asOwner.call('notebook.read', { noteID: 'giftlist01' });

  expect(read).toStrictEqual({ kind: 'done', value: { kind: 'not-found' } });
});

test('it shows an imported private note, retired as v1 retired it, to the assistant', async () => {
  const ctx = setupTest(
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
  const read = await started.asAssistant.call('notebook.read', { noteID: 'giftlist01' });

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
  const ctx = setupTest(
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
    stub: await started.asAssistant.call('notebook.read', { noteID: 'oldplan001' }),
    linkedFrom: await started.asAssistant.call('notebook.read', { noteID: 'pondliner1' }),
    owner: await started.asOwner.call('notebook.read', { noteID: 'oldplan001' }),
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
  const ctx = setupTest(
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
  const read = await started.asOwner.call('notebook.read', { noteID: 'pondliner1' });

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
  const ctx = setupTest(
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
  const pond = await started.asOwner.call('notebook.read', { noteID: 'pondliner1' });

  const version = pond.kind === 'done' && pond.value.kind === 'found' ? pond.value.note.version : 0;

  await started.asOwner.call('notebook.forget', { noteID: 'pondliner1', version });

  const erased = started.running
    .history({ limit: 1000 })
    .filter((event) => event.kind.startsWith('history.') && event.payload.kind === 'erased')
    .map((event) => event.seq);

  expect(erased).toStrictEqual([1, 2, 4]);
});

test('it erases the record of a left-out link to a v1 memory when its note is forgotten', async () => {
  const ctx = setupTest(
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
  const pond = await started.asOwner.call('notebook.read', { noteID: 'pondliner1' });

  const version = pond.kind === 'done' && pond.value.kind === 'found' ? pond.value.note.version : 0;

  await started.asOwner.call('notebook.forget', { noteID: 'pondliner1', version });

  const erased = started.running
    .history({ limit: 1000 })
    .filter((event) => event.kind.startsWith('history.') && event.payload.kind === 'erased')
    .map((event) => event.seq);

  expect(erased).toStrictEqual([1, 2]);
});

test('it hides from the owner an imported link to a v1 record of a private note', async () => {
  const ctx = setupTest(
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
  const read = await started.asOwner.call('notebook.read', { noteID: 'weekplan01' });

  expect(read).toMatchObject({ kind: 'done', value: { kind: 'found', note: { links: [] } } });
});

test('it erases an imported link to a v1 record of a note when that note is forgotten', async () => {
  const ctx = setupTest(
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
  const pond = await started.asOwner.call('notebook.read', { noteID: 'pondliner1' });

  const version = pond.kind === 'done' && pond.value.kind === 'found' ? pond.value.note.version : 0;

  await started.asOwner.call('notebook.forget', { noteID: 'pondliner1', version });

  const read = await started.asAssistant.call('notebook.read', { noteID: 'pondpump01' });

  expect(read).toMatchObject({ kind: 'done', value: { kind: 'found', note: { links: [] } } });
});

test('it shows the latest text of a note v1 edited after retiring it', async () => {
  const ctx = setupTest(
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
  const read = await started.asAssistant.call('notebook.read', { noteID: 'pondliner1' });

  expect({ mismatches: imported.mismatches, read }).toMatchObject({
    mismatches: [],
    read: {
      kind: 'done',
      value: { kind: 'found', note: { version: 2, body: 'Measure three times.' } },
    },
  });
});

test('it erases the history of a link to a note v1 forgot, and keeps the history of another link', async () => {
  const ctx = setupTest(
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

  const linkHistory = started.running
    .history({ limit: 1000 })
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
