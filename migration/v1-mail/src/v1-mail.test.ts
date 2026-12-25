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
import { z } from 'zod';
import { buildV1MailSQL } from './test-utils/build-v1-mail-sql.ts';
import type { V1MailSeed } from './test-utils/build-v1-mail-sql.ts';
import { v1Mail } from './v1-mail.ts';

interface V1Contents {
  readonly mails: readonly V1MailSeed[];
  readonly sealed: readonly V1SealedRecord[];
}

function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'v1-mail-import-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const inbox: HostMail[] = [];
  const reachesNothing = () => Promise.reject(new Error(`the test in ${folder} sends nothing`));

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
            readChanges: (_out, cursor) => {
              const mails = inbox.slice(z.int().parse(cursor));

              return Promise.resolve({ cursor: inbox.length, mails, hasMore: false });
            },
            send: reachesNothing,
            readSent: reachesNothing,
          },
          clock,
          userID: actors.owner.id,
          reader: null,
          tagLinks: null,
          isYours: () => Promise.resolve(null),
          pollEveryMs: 20_000,
          replyWindowMs: 60_000,
          replyWakeMs: 60_000,
          sendWithinMs: 60_000,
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

  mkdirSync(join(folder, 'v2'));
  writeFileSync(targetKeyFile, new Uint8Array(32).fill(3), { mode: 0o600 });

  return {
    inbox,
    clock,

    // Record 3 of the source is one that you forgot in v1.
    importV1: async (contents: V1Contents) => {
      const source = await createV1Source(folder, {
        deploymentKeyText: Buffer.from(new Uint8Array(32).fill(7)).toString('base64'),
        withErasure: true,
        extraSealedRecords: contents.sealed,
        extraSQL: buildV1MailSQL(contents.mails),
      });

      return runImport({ ...source, targetPath, targetKeyFile }, [v1Mail()], kernel.target);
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

test('it brings in each mail with its thread, its words and whether it was read, and leaves out what you forgot', async () => {
  const ctx = setupTest();

  const outcome = await ctx.importV1({
    mails: [
      {
        mailID: 'm-gone',
        shortID: 'aa1',
        threadShortID: 'ta1',
        direction: 'in',
        receivedAtMs: 3000,
        isUnread: true,
        sequence: 3,
      },
      {
        mailID: 'm-seeds',
        shortID: 'bb2',
        threadShortID: 'tb2',
        direction: 'in',
        receivedAtMs: 19_000,
        isUnread: false,
        sequence: 20,
      },
      {
        mailID: 'm-answer',
        shortID: 'cc3',
        threadShortID: 'tb2',
        direction: 'out',
        receivedAtMs: 20_500,
        isUnread: false,
        sequence: 21,
      },
      {
        mailID: 'm-swap',
        shortID: 'dd4',
        threadShortID: 'td4',
        direction: 'in',
        receivedAtMs: 21_500,
        isUnread: true,
        sequence: 22,
      },
    ],
    sealed: [
      {
        record: buildV1Record({ sequence: 20, kind: 'mail.received', thread: null }),
        keyID: 'a1a10000-0000-4000-8000-000000000001',
        content: JSON.stringify({
          from: 'sam@example.org',
          to: ['nixie@mail.example'],
          cc: ['robin@example.org'],
          subject: 'Seeds',
          text: 'Which beans do you want?',
          html: '',
          attachments: [],
          messageIDHeader: 'seeds-1@example.org',
          references: [],
        }),
      },
      {
        record: buildV1Record({ sequence: 21, kind: 'mail.sent', thread: null }),
        keyID: 'a1a10000-0000-4000-8000-000000000002',
        content: JSON.stringify({
          from: 'nixie@mail.example',
          to: ['sam@example.org'],
          subject: 'Re: Seeds',
          text: 'The runner beans.',
          attachments: [{ name: 'beds.csv', bytes: 7 }],
          messageIDHeader: 'answer-1@mail.example',
          references: ['seeds-1@example.org'],
        }),
      },
      {
        record: buildV1Record({ sequence: 22, kind: 'mail.received', thread: null }),
        keyID: 'a1a10000-0000-4000-8000-000000000003',
        content: JSON.stringify({
          from: 'club@garden.example',
          to: ['nixie@mail.example'],
          cc: [],
          subject: 'Plant swap',
          text: 'Bring a pot.',
          html: '',
          attachments: [],
          messageIDHeader: '',
          references: [],
        }),
      },
    ],
  });

  invariant(outcome.kind === 'imported', () => `no import: ${JSON.stringify(outcome)}`);

  const started = await ctx.startImported();
  const received = await started.you.actByName('mail.list', {});
  const sent = await started.you.actByName('mail.list', { box: 'sent' });
  const read = await started.you.actByName('mail.read', { mailID: 'm-seeds' });

  expect({ counts: outcome.manifest.counts, received, sent, read }).toMatchObject({
    counts: { 'mail.received': 2, 'mail.sent': 1, 'mail.attachments': 0 },
    received: {
      kind: 'done',
      value: {
        mails: [
          {
            mailID: 'm-swap',
            threadID: 'm-swap',
            from: 'club@garden.example',
            subject: 'Plant swap',
            atMs: 21_500,
            isUnread: true,
            state: 'received',
          },
          {
            mailID: 'm-seeds',
            threadID: 'm-seeds',
            from: 'sam@example.org',
            subject: 'Seeds',
            atMs: 19_000,
            isUnread: false,
            state: 'received',
          },
        ],
        next: null,
      },
    },
    sent: {
      kind: 'done',
      value: {
        mails: [
          {
            mailID: 'm-answer',
            threadID: 'm-seeds',
            to: ['sam@example.org'],
            subject: 'Re: Seeds',
            atMs: 20_500,
            state: 'sent',
          },
        ],
      },
    },
    read: {
      kind: 'done',
      value: { text: 'Which beans do you want?', cc: ['robin@example.org'], threadID: 'm-seeds' },
    },
  });
});

test('it brings in the attachments that v1 kept, which can be saved and go with their mail', async () => {
  const ctx = setupTest();

  await ctx.importV1({
    mails: [
      {
        mailID: 'm-beds',
        shortID: 'bb2',
        threadShortID: 'tb2',
        direction: 'in',
        receivedAtMs: 19_000,
        isUnread: true,
        sequence: 20,
      },
    ],
    sealed: [
      {
        record: buildV1Record({ sequence: 20, kind: 'mail.received', thread: null }),
        keyID: 'a1a10000-0000-4000-8000-000000000001',
        content: JSON.stringify({
          from: 'sam@example.org',
          to: ['nixie@mail.example'],
          cc: [],
          subject: 'The beds',
          text: 'Here they are.',
          html: '',
          attachments: [
            { name: 'beds.csv', bytes: 7, isStored: true },
            { name: 'film.mov', bytes: 90_000_000, isStored: false },
          ],
          messageIDHeader: 'beds-1@example.org',
          references: [],
        }),
        attachments: [new TextEncoder().encode('beans,4')],
      },
    ],
  });

  const started = await ctx.startImported();
  const before = await started.readFiles();

  const saved = await started.you.actByName('mail.save-attachment', {
    mailID: 'm-beds',
    number: 1,
  });

  const notKept = await started.you.actByName('mail.save-attachment', {
    mailID: 'm-beds',
    number: 2,
  });

  await started.you.actByName('mail.forget', { mailID: 'm-beds' });

  const after = await started.readFiles();

  expect({ before, saved, notKept, after }).toMatchObject({
    before: [{ isListed: false, name: 'present' }],
    saved: {
      kind: 'done',
      value: { name: 'beds.csv', bytes: 7, mediaType: 'text/csv' },
    },
    notKept: { kind: 'refused', refusal: { kind: 'not-kept' } },
    after: [
      { isListed: false, name: 'erased' },
      { isListed: true, name: 'erased' },
    ],
  });
});

test('it joins an answer that arrives after the import to the thread of the imported mail', async () => {
  const ctx = setupTest();

  await ctx.importV1({
    mails: [
      {
        mailID: 'm-seeds',
        shortID: 'bb2',
        threadShortID: 'tb2',
        direction: 'out',
        receivedAtMs: 19_000,
        isUnread: false,
        sequence: 20,
      },
    ],
    sealed: [
      {
        record: buildV1Record({ sequence: 20, kind: 'mail.sent', thread: null }),
        keyID: 'a1a10000-0000-4000-8000-000000000001',
        content: JSON.stringify({
          to: ['sam@example.org'],
          subject: 'Seeds',
          text: 'Which beans do you want?',
          attachments: [],
          messageIDHeader: 'Seeds-1@mail.example',
          references: [],
        }),
      },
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

  const listed = await waitFor(async () => {
    ctx.clock.advance(20_000);

    const answer = await started.you.actByName('mail.list', {});

    expect(answer).toMatchObject({ value: { mails: [expect.anything()] } });

    return answer;
  });

  expect(listed).toMatchObject({ kind: 'done', value: { mails: [{ threadID: 'm-seeds' }] } });
});

test("it erases v1's records of a mail, of its arrival and of the wake that showed it, once you forget the mail", async () => {
  const ctx = setupTest();

  await ctx.importV1({
    mails: [
      {
        mailID: 'm-code',
        shortID: 'bb2',
        threadShortID: 'tb2',
        direction: 'in',
        receivedAtMs: 19_000,
        isUnread: true,
        sequence: 20,
      },
    ],
    sealed: [
      {
        record: buildV1Record({ sequence: 20, kind: 'mail.received', thread: null }),
        keyID: 'a1a10000-0000-4000-8000-000000000001',
        content: JSON.stringify({
          from: 'sam@example.org',
          to: ['nixie@mail.example'],
          cc: [],
          subject: 'The gate code is 5521',
          text: 'See you.',
          html: '',
          attachments: [],
          messageIDHeader: 'code-1@example.org',
          references: [],
        }),
      },
      {
        record: buildV1Record({
          sequence: 21,
          kind: 'trigger.mail_arrived',
          thread: null,
          payload: '{"mailbox":"mail","messageID":"bb2"}',
        }),
        keyID: 'a1a10000-0000-4000-8000-000000000002',
        content: '{"subject":"The gate code is 5521"}',
      },
      {
        record: buildV1Record({
          sequence: 22,
          kind: 'trigger.mail_woke',
          payload: '{"mails":[{"mailbox":"mail","messageID":"bb2"}]}',
        }),
        keyID: 'a1a10000-0000-4000-8000-000000000003',
        content: '{"mails":[{"subject":"The gate code is 5521"}]}',
      },
      {
        record: buildV1Record({
          sequence: 23,
          kind: 'trigger.mail_arrived',
          thread: null,
          payload: '{"mailbox":"source:phone","messageID":"bb2"}',
        }),
        keyID: 'a1a10000-0000-4000-8000-000000000004',
        content: '{"body":"Lunch"}',
      },
    ],
  });

  const started = await ctx.startImported();
  const before = await started.readHistory([20, 21, 22, 23]);
  const forgotten = await started.you.actByName('mail.forget', { mailID: 'm-code' });
  const after = await started.readHistory([20, 21, 22, 23]);

  expect({ forgotten: forgotten.kind, before, after }).toStrictEqual({
    forgotten: 'done',
    before: ['present', 'present', 'present', 'present'],
    after: ['erased', 'erased', 'erased', 'present'],
  });
});

test('it refuses a source whose mail has no record, and says none of the words', async () => {
  const v1 = createV1TestSource({
    records: [],
    extraSQL: buildV1MailSQL([
      {
        mailID: 'm-1',
        shortID: 'aa1',
        threadShortID: 'ta1',
        direction: 'in',
        receivedAtMs: 5000,
        isUnread: true,
        sequence: 6,
      },
    ]),
  });

  onTestFinished(() => {
    v1.close();
  });

  const refusals = await v1Mail().check(v1.source);

  expect(refusals).toStrictEqual([
    {
      code: 'source-damaged',
      detail:
        "v1's mail can't be read: a value that v1 never wrote is in recorded_at. Restore the v1 data from a backup taken by v1, and import again.",
    },
  ]);
});

test('it finds nothing to import in a v1 from before the mailbox', async () => {
  const v1 = createV1TestSource({ records: [], extraSQL: [] });

  onTestFinished(() => {
    v1.close();
  });

  const refusals = await v1Mail().check(v1.source);

  expect(refusals).toStrictEqual([]);
});
