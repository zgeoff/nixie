import { expect, onTestFinished, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCoding } from '@heynixie/coding';
import { createStandInService } from '@heynixie/coding/test-utils';
import { openEventLog, openLocalKeyRing } from '@heynixie/events';
import { secrets } from '@heynixie/secrets';
import { threads } from '@heynixie/threads';
import { buildBench } from '@heynixie/threads/test-utils';
import { runImport } from '@heynixie/v1-import';
import type { FeatureImporter } from '@heynixie/v1-import/extension';
import {
  buildV1Record,
  createKernelTestTarget,
  createV1Source,
  createV1TestSource,
  openTargetStore,
} from '@heynixie/v1-import/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { buildV1CodingSQL } from './test-utils/build-v1-coding-sql.ts';
import type { V1CodingContents } from './test-utils/build-v1-coding-sql.ts';
import { v1Coding } from './v1-coding.ts';

interface SeededRecord {
  readonly sequence: number;
  readonly kind: string;
  readonly thread: string;
  readonly payload: Readonly<Record<string, unknown>>;

  // what v1 sealed, for a record that has a sealed part
  readonly sealed?: Readonly<Record<string, unknown>>;
}

function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'v1-coding-import-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const outside = createStandInService();

  const buildParts = (assistantID: string, userID: string) => {
    const bench = buildBench({ runStep: () => Promise.resolve() });

    const threading = threads.create({
      actorID: assistantID,
      userID,
      operationsFor: () => [],
      isKindNamed: () => true,
      wakeLimit: { times: 4, tells: 'conversation' },
    });

    const coding = createCoding({
      service: outside.service,
      wakeLimit: () => Promise.resolve(4),
      readRecord: threading.readRecord,
    });

    return { bench, threading, coding };
  };

  // The bench of the newest start, whose thread stands for the conversation.
  const held: { bench: ReturnType<typeof buildBench> | null } = { bench: null };

  const kernel = createKernelTestTarget({
    build: (actors) => {
      const parts = buildParts(actors.assistant.id, actors.owner.id);

      held.bench = parts.bench;

      return {
        features: [parts.coding.feature, parts.bench.feature],
        services: [secrets.create({ alsoKnown: new Set() }), parts.threading],
      };
    },
  });

  const targetPath = join(folder, 'v2', 'nixie.db');
  const targetKeyFile = join(folder, 'root.key');
  const keyRing = openLocalKeyRing(new Uint8Array(32).fill(3));

  mkdirSync(join(folder, 'v2'));
  writeFileSync(targetKeyFile, new Uint8Array(32).fill(3), { mode: 0o600 });

  return {
    outside,

    // Imports a stopped synthetic v1 with these sessions through the general importer.
    importV1: async (contents: V1CodingContents, records: readonly SeededRecord[]) => {
      const built = records.map((seeded) => ({
        content: seeded.sealed,
        keyID: `a1a10000-0000-4000-8000-${String(seeded.sequence).padStart(12, '0')}`,
        record: buildV1Record({
          sequence: seeded.sequence,
          kind: seeded.kind,
          thread: seeded.thread,
          payload: JSON.stringify(seeded.payload),
        }),
      }));

      const files = await createV1Source(folder, {
        deploymentKeyText: Buffer.from(new Uint8Array(32).fill(7)).toString('base64'),
        withErasure: true,
        extraRecords: built.filter((one) => one.content === undefined).map((one) => one.record),
        extraSealedRecords: built
          .filter((one) => one.content !== undefined)
          .map((one) => ({
            record: one.record,
            keyID: one.keyID,
            content: JSON.stringify(one.content),
          })),
        extraSQL: buildV1CodingSQL(contents),
      });

      // Stands for the importers that claim the rows this one reads beside its own.
      const others: FeatureImporter = {
        name: 'others',
        tables: ['tasks', 'trigger_sources'],
        check: () => Promise.resolve([]),
        run: () => {
          const none = { kind: 'rows', imported: 0, pending: 0, unrepresentable: 0 } as const;

          return Promise.resolve({
            counts: {},
            accounted: {
              tasks: { ...none, skipped: contents.sessions.length },
              trigger_sources: { ...none, skipped: contents.cursor === undefined ? 0 : 1 },
            },
            excluded: [],
          });
        },
        verify: () => Promise.resolve([]),
      };

      return runImport(
        { ...files, targetPath, targetKeyFile },
        [v1Coding(), others],
        kernel.target,
      );
    },

    // Starts the imported store as nixie start does, with the conversation open, and acts as you.
    startImported: async () => {
      const opened = await openTargetStore(targetPath);

      invariant(opened.kind === 'opened', 'the imported store opens');

      const store = opened.store;

      const started = await kernel.startImported(store, keyRing);

      invariant(started.kind === 'started', () => `no start: ${JSON.stringify(started)}`);

      const host = started.host;
      const bench = held.bench;

      onTestFinished(async () => {
        await host.stop({ graceMs: 0 });
      });

      const owner = host.actors.get('owner');

      invariant(owner !== undefined && bench !== null, 'the import kept an owner');

      await host.writePorts((wired) => bench.work.open(wired, { id: 'conversation', cause: [] }));

      const you = host.capability(owner, [
        'coding.connect',
        'coding.list',
        'coding.open',
        'coding.forget',
      ]);

      const log = openEventLog({
        keyRing,
        ids: { uuid: () => crypto.randomUUID() },
        projections: [],
        inMemory: [],
      });

      const list = async (ended: boolean) => {
        const listed = await you.act('coding.list', { ended });

        invariant(listed.kind === 'done', () => `no list: ${JSON.stringify(listed)}`);

        return listed.value.sessions;
      };

      return {
        list,

        // The page of the one session that is at work, or over.
        openOnly: async (ended: boolean) => {
          const [session] = await list(ended);

          invariant(session !== undefined, 'nixie has a session');

          const page = await you.act('coding.open', { codingID: session.codingID });

          invariant(page.kind === 'done', () => `no page: ${JSON.stringify(page)}`);

          return page.value;
        },
        forgetOnly: async () => {
          const [session] = await list(true);

          invariant(session !== undefined, 'nixie has a session that is over');

          return you.act('coding.forget', { codingID: session.codingID });
        },

        connect: async () => {
          const connected = await you.act('coding.connect', {
            url: 'https://coding.example',
            key: 'pear-pear-pear-pear',
            principal: 'nixie',
            targets: ['studio/default'],
          });

          invariant(connected.kind === 'done', () => `not connected: ${JSON.stringify(connected)}`);
        },

        // Lets each worker that is due go around.
        advance: () => {
          kernel.clock.advance(1000);
        },

        // What the sessions told the conversation, oldest first.
        readHeard: async () => {
          const messages = await host.readPorts((wired) =>
            bench.work.readRecord(wired, 'conversation', { limit: 100 }),
          );

          return messages
            .filter((message) => message.sender === 'coding')
            .map((message) => ({ value: message.value, isWaking: message.wakesAtMs !== null }));
        },

        // What a short ID stands for in the imported store.
        resolveShortID: (shortID: string) =>
          store.withReadTransaction((tx) => log.resolveShortID(tx, shortID)),

        // Whether each v1 record still opens in the imported history.
        readHistory: (sequences: readonly number[]) =>
          store.withReadTransaction(async (tx) => {
            const events = await log.read(tx, { limit: 200 });

            const found: string[] = [];

            for (const event of events.filter((one) => sequences.includes(one.seq))) {
              const payload = await log.readPayload(tx, event.eventID);

              found.push(payload.kind);
            }

            return found;
          }),
      };
    },
  };
}

test('it keeps an open session followed, with its brief, its repository and its history', async () => {
  const ctx = setupTest();

  const outcome = await ctx.importV1(
    {
      sessions: [{ taskID: 'tgate00001', sessionID: 'gate' }],
      shortIDs: { gate: 's2gate', shed: 's2shed' },
      cursor: '7',
      startCursors: ['3'],
    },
    [
      {
        sequence: 10,
        kind: 'task.created',
        thread: 'tgate00001',
        payload: { taskID: 'tgate00001', briefMessageID: 'message-1' },
        sealed: { name: 'Fix the gate' },
      },
      {
        sequence: 11,
        kind: 'task_message',
        thread: 'tgate00001',
        payload: { messageID: 'message-1', from: 'conversation' },
        sealed: { body: 'Make the gate close.' },
      },
      {
        sequence: 12,
        kind: 'action.queued',
        thread: 'tgate00001',
        payload: { actionID: 'action-1', tool: 'coding.spawn' },
        sealed: {
          arguments: {
            name: 'Fix the gate',
            prompt: 'Make the gate close.',
            repo: { url: 'https://code.example/garden/gate.git', ref: 'main' },
            target: { daemon: 'studio', target: 'default' },
          },
        },
      },
      {
        sequence: 13,
        kind: 'coding.session_bound',
        thread: 'tgate00001',
        payload: { actionID: 'action-1', wake: ['waiting', 'blocked'], state: 'running' },
      },
      {
        sequence: 14,
        kind: 'trigger.task_input',
        thread: 'tgate00001',
        payload: {
          source: 'coding:yard',
          dedupeKey: 'old-1',
          occurredAt: '1970-01-01T00:00:13.500Z',
          wake: false,
          facts: { kind: 'note', label: 'progress' },
        },
        sealed: { event: { kind: 'note', text: 'The hinge is off.' } },
      },
      {
        sequence: 15,
        kind: 'trigger.task_input',
        thread: 'tgate00001',
        payload: {
          source: 'coding:yard',
          dedupeKey: 'old-2',
          occurredAt: '1970-01-01T00:00:14.500Z',
          wake: true,
          facts: { kind: 'state', state: 'waiting' },
        },
        sealed: { event: { kind: 'state', state: 'waiting', question: 'Oak or pine?' } },
      },
    ],
  );

  invariant(outcome.kind === 'imported', () => `no import: ${JSON.stringify(outcome)}`);

  const started = await ctx.startImported();
  const page = await started.openOnly(false);
  const named = await started.resolveShortID('s2gate');

  expect({
    named,
    counts: outcome.manifest.counts,
    excluded: outcome.manifest.excluded,
    conversion: outcome.manifest.conversions['coding'],
    unseen: outcome.manifest.unseen,
    page,
  }).toMatchObject({
    named: { type: 'coding.session', id: page.codingID },
    counts: { 'coding.open': 1, 'coding.over': 0 },
    excluded: [
      { table: 'coding_session_ids', rows: 1 },
      { table: 'coding_start_cursors', rows: 1 },
    ],
    conversion: {
      applied: [],
      pending: [
        {
          what: 'the coding service',
          detail: 'the import brings no key: connect the service by hand on the Coding page',
        },
      ],
      unrepresentable: [],
    },
    unseen: [{ importer: 'coding', what: 'words of coding sessions in old conversations' }],
    page: {
      name: 'Fix the gate',
      brief: 'Make the gate close.',
      how: 'started',
      state: 'waiting',
      question: 'Oak or pine?',
      repo: { url: 'https://code.example/garden/gate.git', ref: 'main' },
      target: 'studio/default',
      isFollowed: true,
      isClosed: false,
      sinceMs: 12_000,
      lastEventAtMs: 14_500,
      history: [
        { what: 'waiting', atMs: 14_500, text: 'Oak or pine?' },
        { what: 'progress', atMs: 13_500, text: 'The hinge is off.' },
      ],
    },
  });
});

test("it reads on from v1's place once you connect the service, and tells only what is new", async () => {
  const ctx = setupTest();

  ctx.outside.addSession({ sessionID: 'gate', state: 'waiting', question: 'Oak or pine?' });
  ctx.outside.say('gate', { kind: 'note', label: 'blocked', text: 'The hinge is off.' });
  ctx.outside.say('gate', { kind: 'note', label: 'blocked', text: 'The post is loose.' });

  const outcome = await ctx.importV1(
    { sessions: [{ taskID: 'tgate00001', sessionID: 'gate', origin: 'joined' }], cursor: '2' },
    [
      {
        sequence: 10,
        kind: 'task.created',
        thread: 'tgate00001',
        payload: { taskID: 'tgate00001' },
        sealed: { name: 'Fix the gate' },
      },
      {
        sequence: 11,
        kind: 'coding.session_bound',
        thread: 'tgate00001',
        payload: { actionID: null, wake: ['waiting', 'blocked'], state: 'running' },
      },
      {
        sequence: 12,
        kind: 'coding.delivered',
        thread: 'tgate00001',
        payload: { messageRef: 'ask-1', from: 'conversation' },
      },
      {
        sequence: 13,
        kind: 'trigger.task_input',
        thread: 'tgate00001',
        payload: {
          source: 'coding:yard',
          dedupeKey: 'old-1',
          occurredAt: '1970-01-01T00:00:12.500Z',
          wake: true,
          facts: { kind: 'state', state: 'waiting' },
        },
        sealed: { event: { kind: 'state', state: 'waiting', question: 'Oak or pine?' } },
      },
    ],
  );

  invariant(outcome.kind === 'imported', () => `no import: ${JSON.stringify(outcome)}`);

  ctx.outside.say('gate', { kind: 'note', label: 'blocked', text: 'The paint is wet.' });
  ctx.outside.say('gate', { kind: 'answered', messageRef: 'ask-1', text: 'Two hinges.' });

  const started = await ctx.startImported();
  const heardBefore = await started.readHeard();

  await started.connect();

  await waitFor(async () => {
    started.advance();

    const heard = await started.readHeard();

    expect(heard).toHaveLength(2);
  });

  const heardAfter = await started.readHeard();
  const page = await started.openOnly(false);

  expect({
    heardBefore,
    heardAfter,
    how: page.how,
    history: page.history.map((event) => event.text),
  }).toStrictEqual({
    heardBefore: [],
    heardAfter: [
      {
        value: {
          codingID: page.codingID,
          name: 'Fix the gate',
          what: 'blocked',
          text: 'The paint is wet.',
        },
        isWaking: true,
      },
      {
        value: {
          codingID: page.codingID,
          name: 'Fix the gate',
          what: 'answered',
          text: 'Two hinges.',
        },
        isWaking: true,
      },
    ],
    how: 'joined',
    history: ['Two hinges.', 'The paint is wet.', 'Oak or pine?'],
  });
});

test('it erases the v1 records with the words of a session once you forget it', async () => {
  const ctx = setupTest();

  const outcome = await ctx.importV1(
    {
      sessions: [{ taskID: 'tgate00001', sessionID: 'gate', taskState: 'done' }],
      shortIDs: { gate: 's2gate' },
    },
    [
      {
        sequence: 10,
        kind: 'task.created',
        thread: 'tgate00001',
        payload: { taskID: 'tgate00001' },
        sealed: { name: 'Fix the gate' },
      },
      {
        sequence: 11,
        kind: 'coding.session_bound',
        thread: 'tgate00001',
        payload: { actionID: null, wake: ['ended'], state: 'running' },
      },
      {
        sequence: 12,
        kind: 'trigger.task_input',
        thread: 'tgate00001',
        payload: {
          source: 'coding:yard',
          dedupeKey: 'old-1',
          occurredAt: '1970-01-01T00:00:12.000Z',
          wake: true,
          facts: { kind: 'state', state: 'ended', wakeOnEnd: true },
        },
        sealed: { event: { kind: 'state', state: 'ended', question: null } },
      },
      {
        sequence: 13,
        kind: 'task_message',
        thread: 'conversation',
        payload: { messageID: 'message-2', from: 'tgate00001' },
        sealed: { body: 'The gate closes now.' },
      },
      {
        sequence: 14,
        kind: 'task_message',
        thread: 'conversation',
        payload: { messageID: 'message-3', from: 'tshed00001' },
        sealed: { body: 'The shed is painted.' },
      },
    ],
  );

  invariant(outcome.kind === 'imported', () => `no import: ${JSON.stringify(outcome)}`);

  const started = await ctx.startImported();
  const forgotten = await started.forgetOnly();
  const history = await started.readHistory([10, 11, 12, 13, 14]);

  expect({ forgotten: forgotten.kind, history }).toStrictEqual({
    forgotten: 'done',
    history: ['erased', 'present', 'erased', 'erased', 'present'],
  });
});

test('it leaves out a session that you forgot in v1, and says why', async () => {
  const ctx = setupTest();

  const outcome = await ctx.importV1(
    {
      sessions: [{ taskID: 'tgate00001', sessionID: 'gate', taskState: 'done' }],
      shortIDs: { gate: 's2gate' },
    },
    [
      {
        sequence: 10,
        kind: 'task.created',
        thread: 'tgate00001',
        payload: { taskID: 'tgate00001' },
      },
      {
        sequence: 11,
        kind: 'coding.session_bound',
        thread: 'tgate00001',
        payload: { actionID: null, wake: [], state: 'running' },
      },
    ],
  );

  invariant(outcome.kind === 'imported', () => `no import: ${JSON.stringify(outcome)}`);

  const started = await ctx.startImported();

  expect({
    excluded: outcome.manifest.excluded,
    pending: outcome.manifest.conversions['coding']?.pending,
    sessions: await started.list(true),
  }).toMatchObject({
    pending: [{ what: 'the coding service' }],
    excluded: [
      { table: 'coding_sessions', rows: 1, reason: expect.stringContaining('you forgot it') },
      { table: 'coding_session_ids', rows: 1, reason: expect.stringContaining('you forgot it') },
    ],
    sessions: [],
  });
});

test.each([
  {
    case: 'no table of short IDs',
    sql: [
      ...buildV1CodingSQL({ sessions: [{ taskID: 'tgate00001', sessionID: 'gate' }] }),
      'DROP TABLE coding_session_ids',
    ],
    says: 'coding_session_ids',
  },
  {
    case: 'an origin that v1 never wrote',
    sql: buildV1CodingSQL({
      sessions: [{ taskID: 'tgate00001', sessionID: 'gate', origin: 'Oak or pine?' }],
    }),
    says: 'origin',
  },
  {
    case: 'a state that v1 never wrote',
    sql: buildV1CodingSQL({ sessions: [{ taskID: 'tgate00001', sessionID: 'gate' }] }),
    records: [
      buildV1Record({
        sequence: 6,
        kind: 'coding.session_bound',
        thread: 'tgate00001',
        payload: '{"actionID":null,"wake":[],"state":"Oak or pine?"}',
      }),
    ],
    says: 'state',
  },
])('it refuses a damaged source with $case', async (entry) => {
  const v1 = createV1TestSource({ records: entry.records ?? [], extraSQL: entry.sql });

  onTestFinished(() => {
    v1.close();
  });

  const refusals = await v1Coding().check(v1.source);

  expect(refusals).toStrictEqual([
    {
      code: 'source-damaged',
      detail: expect.toSatisfy(
        (detail: string) => detail.includes(entry.says) && !detail.includes('Oak or pine?'),
      ),
    },
  ]);
});

test('it asks you to connect nothing when v1 has no trace of a session', async () => {
  const ctx = setupTest();

  const outcome = await ctx.importV1({ sessions: [] }, []);

  invariant(outcome.kind === 'imported', () => `no import: ${JSON.stringify(outcome)}`);

  expect(outcome.manifest.conversions['coding']).toStrictEqual({
    applied: [],
    pending: [],
    unrepresentable: [],
  });
});

test('it finds nothing to import in a v1 from before coding sessions', async () => {
  const v1 = createV1TestSource({ records: [], extraSQL: [] });

  onTestFinished(() => {
    v1.close();
  });

  const refusals = await v1Coding().check(v1.source);

  expect(refusals).toStrictEqual([]);
});
