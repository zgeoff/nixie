import { expect, onTestFinished, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openEventLog, openLocalKeyRing } from '@heynixie/events';
import { createStoreStorage, files } from '@heynixie/files';
import { createOutsideStorage } from '@heynixie/files/test-utils';
import { manualClock } from '@heynixie/kernel/test-utils';
import { createMail } from '@heynixie/mail';
import type { HostMail } from '@heynixie/mail';
import { buildRawMail } from '@heynixie/mail-text/test-utils';
import { sandboxes } from '@heynixie/sandboxes';
import { createFakeRuntime } from '@heynixie/sandboxes/test-utils';
import { secrets } from '@heynixie/secrets';
import { threads } from '@heynixie/threads';
import { runImport } from '@heynixie/v1-import';
import type { FeatureImporter } from '@heynixie/v1-import/extension';
import {
  buildV1Record,
  createKernelTestTarget,
  createV1Source,
  createV1TestSource,
  openTargetStore,
} from '@heynixie/v1-import/test-utils';
import type { V1SealedRecord } from '@heynixie/v1-import/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { buildV1MailSQL } from './test-utils/build-v1-mail-sql.ts';
import { buildV1Mail } from './test-utils/build-v1-mail.ts';
import type { V1MailSeed } from './test-utils/build-v1-mail.ts';
import { buildV1WaitsSQL } from './test-utils/build-v1-waits-sql.ts';
import type { V1WaitSeed } from './test-utils/build-v1-waits-sql.ts';
import { v1Mail } from './v1-mail.ts';

interface V1Contents {
  readonly mails?: readonly V1MailSeed[];

  // the rows of mails whose record is one of the source's own
  readonly rows?: readonly V1MailSeed['row'][];
  readonly waits?: readonly V1WaitSeed[];

  // records beside those of the mails
  readonly records?: readonly V1SealedRecord[];
}

function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'v1-mail-import-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  // The mails that reach the mailbox, each read by the first poll after it came.
  const inbox: HostMail[] = [];
  const sendNothing = () => Promise.reject(new Error(`the test in ${folder} sends nothing`));

  // The import opens no file, and the started nixie reads each from its own store.
  const held = { storage: createOutsideStorage().storage };
  const clock = manualClock(Date.parse('2026-12-20T09:00:00Z'));

  const kernel = createKernelTestTarget({
    clock,
    build: (actors) => ({
      features: [
        createMail({
          host: {
            origins: ['https://api.mail.example'],
            hostSuffixes: [],
            begin: () => Promise.resolve(0),
            readChanges: () =>
              Promise.resolve({ cursor: 0, mails: inbox.splice(0), hasMore: false }),
            send: sendNothing,
            readSent: sendNothing,
          },
          scrubText: (text) => text,
          clock,
          isOwner: (actor) => actor.id === actors.owner.id,
          reader: null,
          tagLinks: null,
          isYours: () => Promise.resolve(null),
          settings: { hostPollIntervalMs: 20_000, wakeWindowMs: 60_000, replyExpiryMs: 60_000 },
        }).feature,
      ],
      services: [
        secrets.create({ alsoKnown: new Set() }),
        files.create({
          storage: held.storage,
          userID: actors.owner.id,
          threadType: 'threads.thread',
          opensUploads: () => true,
          scrubBytes: (bytes) => bytes,
          uploads: [],
        }),
        sandboxes.create({ runtime: createFakeRuntime().runtime, onFailure: () => {} }),
        threads.create({
          actorID: actors.assistant.id,
          userID: actors.owner.id,
          operationsFor: () => [],
          isKindNamed: () => true,
          wakeLimit: { times: 9, tells: 'home' },
        }),
      ],
    }),
  });

  const targetPath = join(folder, 'v2', 'nixie.db');
  const targetKeyFile = join(folder, 'root.key');
  const keyRing = openLocalKeyRing(new Uint8Array(32).fill(3));

  // Stands in for the importer of tasks, which leaves each one behind.
  const tasksImporter: FeatureImporter = {
    name: 'tasks',
    tables: ['tasks'],
    check: () => Promise.resolve([]),
    historyReferences: () => Promise.resolve(new Map()),
    run: (source) => {
      const skipped = source.all('SELECT task_id FROM tasks').length;

      return Promise.resolve({
        counts: {},
        accounted: {
          tasks: { kind: 'rows', imported: 0, skipped, pending: 0, unrepresentable: 0 },
        },
        excluded: [],
      });
    },
    verify: () => Promise.resolve([]),
  };

  mkdirSync(join(folder, 'v2'));
  writeFileSync(targetKeyFile, new Uint8Array(32).fill(3), { mode: 0o600 });

  return {
    inbox,
    clock,

    // Imports a v1 with these contents. Record 3 of the source is one that you forgot in v1.
    importV1: async (contents: V1Contents) => {
      const mails = contents.mails ?? [];

      const source = await createV1Source(folder, {
        deploymentKeyText: Buffer.from(new Uint8Array(32).fill(7)).toString('base64'),
        withErasure: true,
        extraSealedRecords: [...mails.map((mail) => mail.record), ...(contents.records ?? [])],
        extraSQL: [
          ...buildV1MailSQL([...(contents.rows ?? []), ...mails.map((mail) => mail.row)]),
          ...buildV1WaitsSQL(contents.waits ?? []),
        ],
      });

      const outcome = await runImport(
        { ...source, targetPath, targetKeyFile },
        [v1Mail(), tasksImporter],
        kernel.target,
      );

      invariant(outcome.kind === 'imported', () => `no import: ${JSON.stringify(outcome)}`);

      return outcome.manifest;
    },

    // Starts the imported store as nixie start does, and acts as you.
    startImported: async () => {
      const opened = await openTargetStore(targetPath);

      invariant(opened.kind === 'opened', 'the imported store opens');

      const store = opened.store;

      held.storage = createStoreStorage(store);

      const started = await kernel.startImported(store, keyRing);

      invariant(started.kind === 'started', () => `no start: ${JSON.stringify(started)}`);

      const host = started.host;

      onTestFinished(async () => {
        await host.stop({ graceMs: 0 });
      });

      const owner = host.actors.get('owner');

      invariant(owner !== undefined, 'the import kept an owner');

      const log = openEventLog({
        keyRing,
        ids: { uuid: () => crypto.randomUUID() },
        projections: [],
        inMemory: [],
      });

      return {
        you: host.capability(owner, [
          'mail.list',
          'mail.read',
          'mail.save-attachment',
          'mail.forget',
          'mail.connect',
        ]),

        // Each file that was saved: whether your list of files shows it, and whether its name still opens.
        readFiles: () =>
          store.withReadTransaction(async (tx) => {
            const events = await log.read(tx, { limit: 100 });

            const found: object[] = [];

            for (const event of events.filter((one) => one.kind === 'files.saved')) {
              const payload = await log.readPayload(tx, event.eventID);

              found.push({ isListed: event.clear['isListed'] ?? true, name: payload.kind });
            }

            return found;
          }),

        // Whether each v1 record still opens in the imported history, by its sequence.
        readHistory: (sequences: readonly number[]) =>
          store.withReadTransaction(async (tx) => {
            const events = await log.read(tx, { limit: 100 });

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

test('it lists each mail that v1 received with its thread, its time and whether it was read', async () => {
  const ctx = setupTest();

  await ctx.importV1({
    mails: [
      buildV1Mail({
        sequence: 20,
        mailID: 'm-seeds',
        receivedAtMs: 19_000,
        isUnread: false,
      }),
      buildV1Mail({
        sequence: 21,
        mailID: 'm-swap',
        receivedAtMs: 20_500,
        words: { from: 'club@garden.example', subject: 'Plant swap' },
      }),
    ],
  });

  const started = await ctx.startImported();
  const listed = await started.you.actByName('mail.list', {});

  expect(listed).toMatchObject({
    kind: 'done',
    value: {
      mails: [
        {
          mailID: 'm-swap',
          threadID: 'm-swap',
          from: 'club@garden.example',
          subject: 'Plant swap',
          atMs: 20_500,
          isUnread: true,
        },
        {
          mailID: 'm-seeds',
          threadID: 'm-seeds',
          from: 'sam@example.org',
          subject: 'Seeds',
          atMs: 19_000,
          isUnread: false,
        },
      ],
      next: null,
    },
  });
});

test('it lists a mail that v1 sent in the thread of the one it answered', async () => {
  const ctx = setupTest();

  await ctx.importV1({
    mails: [
      buildV1Mail({ sequence: 20, mailID: 'm-seeds', threadShortID: 'tb2' }),
      buildV1Mail({
        sequence: 21,
        mailID: 'm-answer',
        threadShortID: 'tb2',
        direction: 'out',
        receivedAtMs: 20_500,
        words: { subject: 'Re: Seeds', attachments: [{ name: 'beds.csv', bytes: 7 }] },
      }),
    ],
  });

  const started = await ctx.startImported();
  const listed = await started.you.actByName('mail.list', { box: 'sent' });

  expect(listed).toMatchObject({
    kind: 'done',
    value: {
      mails: [
        {
          mailID: 'm-answer',
          threadID: 'm-seeds',
          from: 'nixie@mail.example',
          to: ['sam@example.org'],
          subject: 'Re: Seeds',
          atMs: 20_500,
          isUnread: false,
          state: 'sent',
        },
      ],
      next: null,
    },
  });
});

test('it opens a mail that v1 received with every word that v1 kept', async () => {
  const ctx = setupTest();

  await ctx.importV1({
    mails: [
      buildV1Mail({
        sequence: 20,
        mailID: 'm-seeds',
        words: { cc: ['robin@example.org'], text: 'Runner or broad?' },
      }),
    ],
  });

  const started = await ctx.startImported();
  const read = await started.you.actByName('mail.read', { mailID: 'm-seeds' });

  expect(read).toMatchObject({
    kind: 'done',
    value: {
      from: 'sam@example.org',
      to: ['nixie@mail.example'],
      toTotal: 1,
      cc: ['robin@example.org'],
      ccTotal: 1,
      subject: 'Seeds',
      threadID: 'm-seeds',
      text: 'Runner or broad?',
      part: 1,
      parts: 1,
      attachments: [],
      attachmentsTotal: 0,
    },
  });
});

test('it counts what came in, what you forgot and the waits that stay behind', async () => {
  const ctx = setupTest();

  const manifest = await ctx.importV1({
    rows: [buildV1Mail({ sequence: 3 }).row],
    mails: [buildV1Mail({ sequence: 20 }), buildV1Mail({ sequence: 21, direction: 'out' })],
    waits: [
      { ruleID: 'r-1', mailbox: 'mail', endedAtMs: null },
      { ruleID: 'r-2', mailbox: 'source:phone', endedAtMs: null },
      { ruleID: 'r-3', mailbox: 'mail', endedAtMs: 3000 },

      // The last record of this v1 is 21 seconds in.
      { ruleID: 'r-4', mailbox: 'mail', endedAtMs: null, expiresAtMs: 20_000 },
      { ruleID: 'r-5', mailbox: 'mail', endedAtMs: null, taskState: 'done' },
      { ruleID: 'r-6', mailbox: 'mail', endedAtMs: null, taskState: 'ready' },
    ],
  });

  expect({
    counts: manifest.counts,
    byHand: manifest.followUps.filter((step) => step.kind === 'by-hand'),
    excluded: manifest.excluded,
  }).toStrictEqual({
    byHand: [
      {
        kind: 'by-hand',
        importer: 'mail',
        detail: expect.stringContaining('Connect your mailbox'),
      },
    ],
    counts: {
      'history.events': 7,
      'history.erased': 1,
      'history.key-missing': 0,
      'history.unrecognised': 0,
      'mail.received': 1,
      'mail.sent': 1,
      'mail.attachments': 0,
      'mail.waitsLeftBehind': 3,
    },
    excluded: [
      { table: 'mail_messages', rows: 1, reason: 'a mail you forgot' },
      {
        table: 'wake_rules',
        rows: 3,
        reason:
          'a wait for a mail or a text that was still open. Ask for it again once its mailbox or number is connected',
      },
      { table: 'wake_rules', rows: 3, reason: 'a wait for a mail or a text that had ended' },
      {
        table: 'wake_rule_windows',
        rows: 6,
        reason: "a note that v1 kept about its waits, which don't come over",
      },
      {
        table: 'wake_held',
        rows: 6,
        reason: "a note that v1 kept about its waits, which don't come over",
      },
    ],
  });
});

test('it says to connect your mailbox when you forgot every mail it held', async () => {
  const ctx = setupTest();

  const manifest = await ctx.importV1({ rows: [buildV1Mail({ sequence: 3 }).row], mails: [] });

  expect(manifest.followUps.filter((step) => step.kind === 'by-hand')).toStrictEqual([
    {
      kind: 'by-hand',
      importer: 'mail',
      detail: expect.stringContaining('Connect your mailbox'),
    },
  ]);
});

test('it saves the 51st attachment of a mail', async () => {
  const ctx = setupTest();

  const content = new TextEncoder().encode('beans,4');

  await ctx.importV1({
    mails: [
      buildV1Mail({
        sequence: 20,
        mailID: 'm-beds',
        words: {
          attachments: Array.from({ length: 51 }, (_, index) => ({
            name: `${String(index + 1)}.csv`,
            bytes: 7,
            isStored: true,
          })),
        },
        attachments: Array.from({ length: 51 }, () => content),
      }),
    ],
  });

  const started = await ctx.startImported();

  const saved = await started.you.actByName('mail.save-attachment', {
    mailID: 'm-beds',
    number: 51,
  });

  expect(saved).toMatchObject({ kind: 'done', value: { name: '51.csv', bytes: 7 } });
});

test('it saves an attachment that v1 kept', async () => {
  const ctx = setupTest();

  await ctx.importV1({
    mails: [
      buildV1Mail({
        sequence: 20,
        mailID: 'm-beds',
        words: { attachments: [{ name: 'beds.csv', bytes: 7, isStored: true }] },
        attachments: [new TextEncoder().encode('beans,4')],
      }),
    ],
  });

  const started = await ctx.startImported();

  const saved = await started.you.actByName('mail.save-attachment', {
    mailID: 'm-beds',
    number: 1,
  });

  expect(saved).toMatchObject({
    kind: 'done',
    value: { fileID: expect.any(String), name: 'beds.csv', bytes: 7, mediaType: 'text/csv' },
  });
});

test('it refuses to save an attachment that v1 only named', async () => {
  const ctx = setupTest();

  await ctx.importV1({
    mails: [
      buildV1Mail({
        sequence: 20,
        mailID: 'm-film',
        words: { attachments: [{ name: 'film.mov', bytes: 90_000_000, isStored: false }] },
      }),
    ],
  });

  const started = await ctx.startImported();

  const saved = await started.you.actByName('mail.save-attachment', {
    mailID: 'm-film',
    number: 1,
  });

  expect(saved).toMatchObject({ kind: 'refused', refusal: { kind: 'not-kept' } });
});

test('it keeps an attachment out of your list of files, and erases it once you forget its mail', async () => {
  const ctx = setupTest();

  await ctx.importV1({
    mails: [
      buildV1Mail({
        sequence: 20,
        mailID: 'm-beds',
        words: { attachments: [{ name: 'beds.csv', bytes: 7, isStored: true }] },
        attachments: [new TextEncoder().encode('beans,4')],
      }),
    ],
  });

  const started = await ctx.startImported();

  await started.you.actByName('mail.forget', { mailID: 'm-beds' });

  const saved = await started.readFiles();

  expect(saved).toStrictEqual([{ isListed: false, name: 'erased' }]);
});

test('it joins an answer that arrives after the import to the thread of the imported mail', async () => {
  const ctx = setupTest();

  await ctx.importV1({
    mails: [
      buildV1Mail({
        sequence: 20,
        mailID: 'm-seeds',
        direction: 'out',
        words: { messageIDHeader: 'Seeds-1@mail.example' },
      }),
    ],
  });

  const started = await ctx.startImported();

  const connected = await started.you.actByName('mail.connect', {
    address: 'nixie@mail.example',
    token: 'pear-pear-pear',
  });

  invariant(connected.kind === 'done', () => `no mailbox: ${JSON.stringify(connected)}`);

  ctx.inbox.push({
    hostID: 'host-9',
    receivedAtMs: ctx.clock.now(),
    raw: buildRawMail({ inReplyTo: 'seeds-1@mail.example' }),
  });

  await waitFor(async () => {
    ctx.clock.advance(20_000);

    const listed = await started.you.actByName('mail.list', {});

    expect(listed).toMatchObject({
      kind: 'done',
      value: { mails: [{ threadID: 'm-seeds', subject: 'Saturday at 10' }] },
    });
  });
});

test("it erases v1's records of a mail, of its arrival and of the wake that showed it, once you forget the mail", async () => {
  const ctx = setupTest();

  await ctx.importV1({
    mails: [buildV1Mail({ sequence: 20, mailID: 'm-code', shortID: 'bb2' })],
    records: [
      {
        record: buildV1Record({
          sequence: 21,
          kind: 'trigger.mail_arrived',
          thread: null,
          payload: '{"mailbox":"mail","messageID":"bb2"}',
        }),
        keyID: 'b2b20000-0000-4000-8000-000000000021',
        content: '{"subject":"The gate code is 5521"}',
      },
      {
        record: buildV1Record({
          sequence: 22,
          kind: 'trigger.mail_woke',
          payload:
            '{"mails":[{"mailbox":"mail","messageID":"other"},{"mailbox":"mail","messageID":"bb2"}]}',
        }),
        keyID: 'b2b20000-0000-4000-8000-000000000022',
        content: '{"mails":[{"subject":"The gate code is 5521"}]}',
      },
      {
        record: buildV1Record({
          sequence: 23,
          kind: 'trigger.mail_arrived',
          thread: null,
          payload: '{"mailbox":"source:phone","messageID":"bb2"}',
        }),
        keyID: 'b2b20000-0000-4000-8000-000000000023',
        content: '{"body":"Lunch"}',
      },
    ],
  });

  const started = await ctx.startImported();

  await started.you.actByName('mail.forget', { mailID: 'm-code' });

  const history = await started.readHistory([20, 21, 22, 23]);

  expect(history).toStrictEqual(['erased', 'erased', 'erased', 'present']);
});

test.each([
  ['whose record is gone', [], 'recorded_at, key_id, sealed'],
  ['whose record names no key', [buildV1Record({ sequence: 6 })], 'key_id, sealed'],
])(
  'it refuses a source with a mail %s, and calls it damaged, never forgotten',
  async (_case, records, columns) => {
    const v1 = createV1TestSource({
      records,
      extraSQL: buildV1MailSQL([buildV1Mail({ sequence: 6 }).row]),
    });

    onTestFinished(() => {
      v1.close();
    });

    const refusals = await v1Mail().check(v1.source);

    expect(refusals).toStrictEqual([
      {
        code: 'source-damaged',
        detail: `v1's mail can't be read: a value that v1 never wrote is in ${columns}. Restore the v1 data from a backup taken by v1, and import again.`,
      },
    ]);
  },
);

test('it finds nothing to import in a v1 from before the mailbox', async () => {
  const v1 = createV1TestSource({ records: [], extraSQL: [] });

  onTestFinished(() => {
    v1.close();
  });

  const refusals = await v1Mail().check(v1.source);

  expect(refusals).toStrictEqual([]);
});
