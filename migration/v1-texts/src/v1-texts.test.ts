import { expect, onTestFinished, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openEventLog, openLocalKeyRing } from '@heynixie/events';
import { secrets } from '@heynixie/secrets';
import { createTexts } from '@heynixie/texts';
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
import invariant from 'tiny-invariant';
import { buildV1TextSQL } from './test-utils/build-v1-text-sql.ts';
import type { V1TextSeed } from './test-utils/build-v1-text-sql.ts';
import { v1Texts } from './v1-texts.ts';

interface V1Contents {
  readonly texts: readonly V1TextSeed[];
  readonly sealed: readonly V1SealedRecord[];
  readonly claims?: readonly string[];
}

function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'v1-texts-import-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const reachesNothing = () =>
    Promise.reject(new Error(`the import in ${folder} asks no provider`));

  const form = { pattern: /^/u, hint: 'any' };

  const kernel = createKernelTestTarget({
    build: (actors) => ({
      features: [
        createTexts({
          provider: {
            origin: 'https://texts.test',
            forms: { accountID: form, keyID: form },
            placeKey: () => ({
              origins: ['https://texts.test'],
              methods: ['GET'],
              placement: { kind: 'query', name: 'key' },
            }),
            sendText: reachesNothing,
            readSentTexts: reachesNothing,
            listArrived: reachesNothing,
          },
          pollIntervalMs: 20_000,
        }).feature,
      ],
      services: [
        secrets.create({ alsoKnown: new Set() }),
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
    // Record 3 of the source is one that you forgot in v1.
    importV1: async (contents: V1Contents) => {
      const files = await createV1Source(folder, {
        deploymentKeyText: Buffer.from(new Uint8Array(32).fill(7)).toString('base64'),
        withErasure: true,
        extraSealedRecords: contents.sealed,
        extraSQL: buildV1TextSQL(contents.texts, contents.claims),
      });

      return runImport({ ...files, targetPath, targetKeyFile }, [v1Texts()], kernel.target);
    },

    // Starts the imported store as nixie start does, and acts as you.
    startImported: async () => {
      const opened = await openTargetStore(targetPath);

      invariant(opened.kind === 'opened', 'the imported store opens');

      const store = opened.store;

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
        you: host.capability(owner, ['texts.connect', 'texts.list', 'kernel.forget']),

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

test('it brings in each text with its IDs, its words and the time it came, and leaves out what you forgot', async () => {
  const ctx = setupTest();

  const outcome = await ctx.importV1({
    texts: [
      { textID: 't-gone', shortID: 'aa1', providerID: 'SM1', receivedAtMs: 3000, sequence: 3 },
      { textID: 't-code', shortID: 'bb2', providerID: 'SM2', receivedAtMs: 19_000, sequence: 20 },
      { textID: 't-club', shortID: 'cc3', providerID: 'SM3', receivedAtMs: 20_500, sequence: 21 },
    ],
    claims: ['act-1'],
    sealed: [
      {
        record: buildV1Record({ sequence: 20, kind: 'phone.text_received', thread: null }),
        keyID: 'a1a10000-0000-4000-8000-000000000001',
        content: '{"from":"+15550100001","body":"The gate code is 5521"}',
      },
      {
        record: buildV1Record({ sequence: 21, kind: 'phone.text_received', thread: null }),
        keyID: 'a1a10000-0000-4000-8000-000000000002',
        content: '{"from":"Garden Club","body":"The seeds came"}',
      },
    ],
  });

  invariant(outcome.kind === 'imported', () => `no import: ${JSON.stringify(outcome)}`);

  const started = await ctx.startImported();

  await started.you.act('texts.connect', {
    number: '+15550100002',
    accountID: 'account-1',
    keyID: 'key-1',
    keySecret: 'pear-pear-pear',
  });

  const listed = await started.you.act('texts.list', {});

  expect({
    counts: outcome.manifest.counts,
    byHand: outcome.manifest.followUps.filter((step) => step.kind === 'by-hand'),
    listed,
  }).toMatchObject({
    counts: { 'texts.arrived': 2 },
    byHand: [{ importer: 'texts', detail: expect.stringContaining('Connect your number') }],
    listed: {
      kind: 'done',
      value: {
        number: '+15550100002',
        texts: [
          { textID: 't-club', from: 'Garden Club', body: 'The seeds came', atMs: 20_500 },
          {
            textID: 't-code',
            from: '+15550100001',
            body: 'The gate code is 5521',
            atMs: 19_000,
          },
        ],
        next: null,
      },
    },
  });
});

test.each([
  [
    'you forgot every text it got',
    {
      texts: [
        { textID: 't-gone', shortID: 'aa1', providerID: 'SM1', receivedAtMs: 3000, sequence: 3 },
      ],
      sealed: [],
    },
  ],
  ['it only sent texts', { texts: [], claims: ['act-1'], sealed: [] }],
])('it says to connect your number when %s', async (_case, contents) => {
  const ctx = setupTest();

  const outcome = await ctx.importV1(contents);

  invariant(outcome.kind === 'imported', () => `no import: ${JSON.stringify(outcome)}`);

  expect(outcome.manifest.followUps.filter((step) => step.kind === 'by-hand')).toStrictEqual([
    {
      kind: 'by-hand',
      importer: 'texts',
      detail: expect.stringContaining('Connect your number'),
    },
  ]);
});

test("it erases v1's records of a text, of its arrival and of the wake that showed it, once you forget the text", async () => {
  const ctx = setupTest();

  await ctx.importV1({
    texts: [
      { textID: 't-code', shortID: 'bb2', providerID: 'SM2', receivedAtMs: 19_000, sequence: 20 },
    ],
    sealed: [
      {
        record: buildV1Record({ sequence: 20, kind: 'phone.text_received', thread: null }),
        keyID: 'a1a10000-0000-4000-8000-000000000001',
        content: '{"from":"+15550100001","body":"The gate code is 5521"}',
      },
      {
        record: buildV1Record({
          sequence: 21,
          kind: 'trigger.mail_arrived',
          thread: null,
          payload: '{"mailbox":"source:phone","messageID":"bb2"}',
        }),
        keyID: 'a1a10000-0000-4000-8000-000000000002',
        content: '{"subject":"The gate code is 5521"}',
      },
      {
        record: buildV1Record({
          sequence: 22,
          kind: 'trigger.mail_woke',
          payload: '{"mails":[{"mailbox":"source:phone","messageID":"bb2"}]}',
        }),
        keyID: 'a1a10000-0000-4000-8000-000000000003',
        content: '{"text":"The gate code is 5521"}',
      },
      {
        record: buildV1Record({
          sequence: 23,
          kind: 'trigger.mail_arrived',
          thread: null,
          payload: '{"mailbox":"own:mail","messageID":"bb2"}',
        }),
        keyID: 'a1a10000-0000-4000-8000-000000000004',
        content: '{"subject":"Lunch"}',
      },
    ],
  });

  const started = await ctx.startImported();
  const before = await started.readHistory([20, 21, 22, 23]);

  const forgotten = await started.you.actByName('kernel.forget', {
    subject: { type: 'texts.text', id: 't-code' },
  });

  const after = await started.readHistory([20, 21, 22, 23]);

  expect({ forgotten: forgotten.kind, before, after }).toStrictEqual({
    forgotten: 'done',
    before: ['present', 'present', 'present', 'present'],
    after: ['erased', 'erased', 'erased', 'present'],
  });
});

test('it refuses a source whose text has no record, and says none of the words', async () => {
  const v1 = createV1TestSource({
    records: [],
    extraSQL: buildV1TextSQL([
      { textID: 't-1', shortID: 'aa1', providerID: 'SM1', receivedAtMs: 5000, sequence: 6 },
    ]),
  });

  onTestFinished(() => {
    v1.close();
  });

  const refusals = await v1Texts().check(v1.source);

  expect(refusals).toStrictEqual([
    {
      code: 'source-damaged',
      detail:
        "v1's texts can't be read: a value that v1 never wrote is in recorded_at. Restore the v1 data from a backup taken by v1, and import again.",
    },
  ]);
});

test('it finds nothing to import in a v1 from before the phone', async () => {
  const v1 = createV1TestSource({ records: [], extraSQL: [] });

  onTestFinished(() => {
    v1.close();
  });

  const refusals = await v1Texts().check(v1.source);

  expect(refusals).toStrictEqual([]);
});
