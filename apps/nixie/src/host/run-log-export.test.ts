import { expect, onTestFinished, test } from 'bun:test';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openEventLog } from '@heynixie/events';
import { seedHistory } from '@heynixie/events/test-utils';
import { encodeTestPicture } from '@heynixie/files/test-utils';
import { defineFeature } from '@heynixie/kernel';
import type { LogExportPorts } from '@heynixie/log-export';
import { createTestBrowser } from '@heynixie/notifications/test-utils';
import type { RuleInput } from '@heynixie/rules';
import { secrets } from '@heynixie/secrets';
import { openInstalledStore } from '@heynixie/store-sqlite';
import { readTableRows, throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import { systemClock } from '@zgeoff/std';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { buildNixie } from '../start/build-nixie.ts';
import { openPublicNetwork } from '../start/open-nixie-host.ts';
import type { NixieHost, OpenedHost } from '../start/open-nixie-host.ts';
import { startWiredHost } from '../start/start-nixie-host.ts';
import { systemIDs } from '../start/system-ids.ts';
import { signInDevice } from '../start/test-utils/sign-in-device.ts';
import { startTestNixie } from '../start/test-utils/start-test-nixie.ts';
import { writeInstalledStore } from '../test-utils/write-installed-store.ts';
import { runLogExport } from './run-log-export.ts';

async function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-log-export-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const exports = mkdtempSync(join(folder, 'exports-'));

  const installed = await writeInstalledStore(folder);

  const config = { ...installed, homeZone: 'UTC' };
  const path = join(exports, 'log.db');

  const deps = {
    clock: systemClock,
    ids: systemIDs,
    log: throwHookFailure,
  };

  const kit = defineFeature<object>()({
    name: 'shed',
    subjects: {},
    migrations: [],
    uses: {
      tokens: secrets.use({
        type: 'token',
        sites: {
          origins: ['https://shed.test'],
          methods: ['GET'],
          placement: { kind: 'header', header: 'authorization', scheme: 'bearer' },
        },
      }),
    },
  });

  const stack = new AsyncDisposableStack();

  onTestFinished(() => stack.disposeAsync());

  const takeStarted = (started: OpenedHost): NixieHost => {
    invariant(started.kind === 'started', `the host did not start: ${JSON.stringify(started)}`);

    stack.defer(async () => {
      await started.nixie.stop({ graceMs: 0 });
    });

    return started.nixie;
  };

  return {
    exports,
    path,
    start: async () => {
      const started = await startTestNixie({
        config,
        deps,
        add: () => ({ features: [kit.feature({ operations: {} })], rows: {} }),
      });

      return takeStarted(started);
    },

    // The same start, with the export's writer in the hands of the test.
    startWriting: async (
      wrap: (writeFile: LogExportPorts['writeFile']) => LogExportPorts['writeFile'],
    ) => {
      const started = await startWiredHost(config, deps, {
        openNetwork: openPublicNetwork,
        buildNixie: (actors, parts) => {
          const ports = parts.logExport;

          invariant(ports !== undefined, 'a start wires the export');

          return buildNixie(actors, {
            ...parts,
            logExport: { ...ports, writeFile: wrap(ports.writeFile) },
          });
        },
      });

      return takeStarted(started);
    },
    exportLog: (nixie: NixieHost) => runLogExport(nixie.hostCommands, path),
    writeRule: (nixie: NixieHost, body: RuleInput) =>
      nixie.you.act('rules.change', { kind: 'write', body }),
    putSecret: async (nixie: NixieHost, value: string, clientSecret: string) => {
      const added = await nixie.host.writePorts((wired) =>
        kit.uses.tokens.put(
          { wired },
          {
            value,
            label: 'the shed',
            signIn: {
              tokenURL: 'https://shed.test/token',
              origins: ['https://shed.test'],
              clientID: 'nixie-shed',
              clientSecret,
            },
          },
        ),
      );

      return added.ref;
    },
    postPicture: async (nixie: NixieHost, name: string) => {
      const bytes = await encodeTestPicture({ width: 4, height: 3 }, 'png');

      const made = await nixie.you.actByName('files.upload', {
        mediaType: 'image/png',
        bytes: bytes.length,
      });

      invariant(made.kind === 'done', `the upload ended ${made.kind}`);

      const file = z.object({ file: z.string() }).parse(made.value).file;

      await nixie.files.writeUpload(file, { name, bytes });

      const posted = await nixie.you.actByName('conversation.post', {
        text: 'A bed.',
        files: [file],
      });

      invariant(posted.kind === 'done', `the post ended ${posted.kind}`);

      return {
        file,
        messageID: z.object({ messageID: z.string() }).parse(posted.value).messageID,
      };
    },

    // The key of each saved file as a stopped nixie's log holds it.
    readFileKeys: async () => {
      const opened = await openInstalledStore(installed, deps);

      invariant(opened.kind === 'opened', 'the store did not open');

      const log = openEventLog({
        keyRing: opened.keyRing,
        ids: systemIDs,
        projections: [],
        inMemory: [],
      });

      const payloads = await opened.store.withReadTransaction(async (tx) => {
        const events = await log.read(tx, { limit: 1000 });

        const saved = events.filter((event) => event.kind === 'files.saved');

        return log.readPayloads(
          tx,
          saved.map((event) => event.eventID),
        );
      });

      await opened.store.close();

      return [...payloads.values()].map((read) => {
        invariant(read.kind === 'present', 'a saved file kept its payload');

        return z.object({ key: z.string() }).parse(read.payload).key;
      });
    },
    writeRefusedPayment: async () => {
      const opened = await openInstalledStore(installed, deps);

      invariant(opened.kind === 'opened', 'the store did not open');

      const writer = { keyRing: opened.keyRing, ids: systemIDs };
      const action = { type: 'kernel.action', id: systemIDs.uuid() };
      const send = { type: 'kernel.send', id: systemIDs.uuid() };
      const item = { type: 'wallet.item', id: systemIDs.uuid() };
      const page = { type: 'files.file', id: systemIDs.uuid() };
      const atMs = systemClock.now();
      const actorID = systemIDs.uuid();
      const operation = 'wallet.pay';

      try {
        await opened.store.withWriteTransaction(async (tx) => {
          const next = () => ({ atMs, actorID, eventID: systemIDs.uuid() });

          await seedHistory(tx, writer, [
            {
              ...next(),
              kind: 'kernel.action-started',
              subject: action,
              clear: { operation, actorID, cause: [], askedAtMs: atMs, inputDigest: 'older' },
              content: {
                kind: 'present',
                payload: {
                  input: { item: 'seed tray' },
                  actor: { id: actorID, label: 'assistant' },
                },
              },
            },
            {
              ...next(),
              kind: 'wallet.item-kept',
              subject: item,
              references: [{ role: 'copies', target: action }],
              content: { kind: 'present', payload: { item: 'seed tray' } },
            },
            {
              ...next(),
              kind: 'kernel.send-queued',
              subject: send,
              references: [{ role: 'about', target: action }],
              clear: {
                operation,
                actionID: action.id,
                askedAtMs: null,
                approvedAtMs: null,
                retry: { kind: 'never' },
                whenUnknown: 'fail',
              },
              content: {
                kind: 'present',
                payload: {
                  intent: { actionID: action.id, itemID: item.id, purchaseID: systemIDs.uuid() },
                },
              },
            },
            {
              ...next(),
              kind: 'kernel.send-outcome',
              subject: send,
              clear: { kind: 'done', by: null, confirmedBy: null },
              content: { kind: 'present', payload: { sent: { kind: 'unsent' } } },
            },
            {
              ...next(),
              kind: 'files.staged',
              subject: { type: 'files.bytes', id: page.id },
              clear: { atMs },
              content: { kind: 'present', payload: {} },
            },
            {
              ...next(),
              kind: 'files.saved',
              subject: page,
              references: [
                { role: 'copies', target: item },
                { role: 'copies', target: action },
              ],
              clear: {
                feature: 'wallet',
                mediaType: 'text/plain',
                ruleType: 'text/plain',
                bytes: 8,
                threadIDs: [],
                isListed: false,
              },
              content: {
                kind: 'present',
                payload: { name: 'checkout.txt', key: '', durationMs: null },
              },
            },
            {
              ...next(),
              kind: 'kernel.action-settled',
              subject: action,
              clear: { state: 'refused', reads: [] },
              content: {
                kind: 'present',
                payload: { result: { kind: 'refused', actionID: action.id } },
              },
            },
          ]);
        });
      } finally {
        await opened.store.close();
      }

      return { action, item, page };
    },
    readNextExport: async (nixie: NixieHost) => {
      const after = join(exports, 'after.db');

      const report = await runLogExport(nixie.hostCommands, after);

      invariant(report.kind === 'written', report.kind);

      return readTableRows(after, 'events');
    },
    readRows: () => readTableRows(path, 'events'),
    readBytes: () => readFileSync(path),
    readNames: () => readdirSync(exports),
  };
}

test('it exports the exact item ID of an older refused payment after action Forget', async () => {
  const ctx = await setupTest();
  const payment = await ctx.writeRefusedPayment();
  const nixie = await ctx.start();
  const forgot = await nixie.you.actByName('kernel.forget', { subject: payment.action });

  invariant(forgot.kind === 'done', forgot.kind);

  const report = await ctx.exportLog(nixie);

  invariant(report.kind === 'written', report.kind);

  const rows = ctx.readRows();

  const queued = rows
    .filter((row) => row['kind'] === 'kernel.send-queued')
    .find((row) => {
      const clear = z
        .object({ actionID: z.string(), operation: z.string() })
        .parse(JSON.parse(z.string().parse(row['clear'])));

      return clear.operation === 'wallet.pay' && clear.actionID === payment.action.id;
    });

  invariant(queued);

  const intent = z
    .object({ intent: z.object({ actionID: z.literal(payment.action.id), itemID: z.string() }) })
    .parse(JSON.parse(z.string().parse(queued['payload']))).intent;

  const subject = { type: 'wallet.item', id: intent.itemID };

  expect(subject).toStrictEqual(payment.item);

  expect(
    rows.find(
      (row) => row['kind'] === 'kernel.action-settled' && row['subject_id'] === payment.action.id,
    ),
  ).toMatchObject({ payload_status: 'erased', clear: expect.stringContaining('refused') });

  expect(
    rows.find((row) => row['kind'] === 'wallet.item-kept' && row['subject_id'] === subject.id),
  ).toMatchObject({ payload_status: 'present' });

  expect(
    rows.find((row) => row['kind'] === 'files.saved' && row['subject_id'] === payment.page.id),
  ).toMatchObject({ payload_status: 'present' });

  const removed = await nixie.you.actByName('kernel.forget', { subject });

  invariant(removed.kind === 'done', removed.kind);

  const after = await ctx.readNextExport(nixie);

  expect(
    after.find((row) => row['kind'] === 'wallet.item-kept' && row['subject_id'] === subject.id),
  ).toMatchObject({ payload_status: 'erased' });

  expect(
    after.find((row) => row['kind'] === 'files.saved' && row['subject_id'] === payment.page.id),
  ).toMatchObject({ payload_status: 'erased' });
});

test("it leaves a stored secret, a sign-in's client secret and a file's key out of every byte of the file", async () => {
  const ctx = await setupTest();
  const nixie = await ctx.start();

  // nixie makes a key of its own, for notifications, as it starts
  await waitFor(async () => {
    const read = await nixie.you.act('notifications.read', {});

    expect(read).toMatchObject({ kind: 'done', value: { publicKey: expect.any(String) } });
  });

  // Before nixie knows the value, so the message keeps it.
  await nixie.you.act('conversation.post', { text: 'The gate token is gate-token-5512-abcdef.' });
  await ctx.putSecret(nixie, 'gate-token-5512-abcdef', 'client-secret-quince');
  await ctx.postPicture(nixie, 'north-bed.png');

  const result = await ctx.exportLog(nixie);

  await nixie.stop({ graceMs: 0 });

  const bytes = ctx.readBytes();

  const [key, ...otherKeys] = await ctx.readFileKeys();

  invariant(key !== undefined, 'nixie saved no file');

  expect({
    result,
    otherKeys,
    hasToken: bytes.includes('gate-token-5512-abcdef'),
    hasClientSecret: bytes.includes('client-secret-quince'),
    hasKey: bytes.includes(key),
    hasRawKey: bytes.includes(Buffer.from(key, 'base64')),
    hasMessage: bytes.includes('The gate token is [secret removed].'),
    hasFileName: bytes.includes('north-bed.png'),
  }).toStrictEqual({
    result: { kind: 'written', events: ctx.readRows().length, gaps: 0, withheld: 3 },
    otherKeys: [],
    hasToken: false,
    hasClientSecret: false,
    hasKey: false,
    hasRawKey: false,
    hasMessage: true,
    hasFileName: true,
  });

  expect(
    ctx
      .readRows()
      .filter((row) => row['payload_status'] === 'withheld')
      .map((row) => ({ kind: row['kind'], payload: row['payload'] })),
  ).toIncludeSameMembers([
    { kind: 'secrets.secret-stored', payload: null },
    { kind: 'secrets.secret-stored', payload: null },
    { kind: 'secrets.sites-changed', payload: null },
  ]);
});

test('it withholds the key of a waiting connection from export and erases it on rejection', async () => {
  const ctx = await setupTest();
  const nixie = await ctx.start();

  const assistant = nixie.host.capability(nixie.actors.assistant, ['web.connect', 'kernel.result']);
  const key = 'hazel-pollen-web-key-83017';

  const asked = await assistant.act('web.connect', { key });

  invariant(asked.kind === 'asked', `the connection ended ${asked.kind}`);

  const waiting = await nixie.you.act('kernel.questions', { state: 'open' });

  invariant(waiting.kind === 'done', 'the owner read the card');

  const question = waiting.value.find((card) => card.actionID === asked.actionID);

  invariant(question?.description.kind === 'drawn', 'the connection card has a description');

  const record = await assistant.act('kernel.result', { actionID: asked.actionID });
  const exported = await ctx.exportLog(nixie);

  expect(JSON.stringify([waiting, record])).not.toContain(key);
  expect(exported).toMatchObject({ kind: 'written' });
  expect(ctx.readBytes().includes(key)).toBe(false);

  expect(ctx.readRows()).toContainEqual(
    expect.objectContaining({
      kind: 'kernel.action-secret-held',
      subject_id: asked.actionID,
      payload_status: 'withheld',
      payload: null,
    }),
  );

  const answer = await nixie.you.act('kernel.answer', {
    questionID: question.id,
    choice: 'reject',
    seenDescriptionVersion: question.description.version,
  });

  const after = await ctx.readNextExport(nixie);

  expect(answer).toMatchObject({
    kind: 'done',
    value: { kind: 'answered', result: { kind: 'rejected' } },
  });

  expect(after).toContainEqual(
    expect.objectContaining({
      kind: 'kernel.action-secret-held',
      subject_id: asked.actionID,
      payload_status: 'erased',
      payload: null,
    }),
  );
});

test("it leaves the address and the keys of a browser's registration out of every byte of the file", async () => {
  const ctx = await setupTest();
  const nixie = await ctx.start();

  const phone = createTestBrowser('https://push.example.test');

  const session = await signInDevice(nixie, 'Potting shed phone');

  const turnedOn = await nixie
    .openCapability({ kind: 'session', sessionKind: 'app', sessionID: session.sessionID })
    .actByName('notifications.turn-on', phone.registration);

  await ctx.exportLog(nixie);

  const bytes = ctx.readBytes();

  expect([
    turnedOn.kind,
    bytes.includes(phone.registration.endpoint),
    bytes.includes(phone.registration.keys.p256dh),
    bytes.includes(phone.registration.keys.auth),
  ]).toStrictEqual(['done', false, false, false]);
});

test('it makes a file only its owner reads, with nothing beside it', async () => {
  const ctx = await setupTest();
  const nixie = await ctx.start();

  await ctx.exportLog(nixie);

  expect({ mode: statSync(ctx.path).mode & 0o777, names: ctx.readNames() }).toStrictEqual({
    mode: 0o600,
    names: ['log.db'],
  });
});

test('it exports a forgotten message as a gap and keeps the separate transcript', async () => {
  const ctx = await setupTest();
  const nixie = await ctx.start();

  const posted = await nixie.you.act('conversation.post', {
    text: 'The key is under the blue pot.',
  });

  invariant(posted.kind === 'done', `the post ended ${posted.kind}`);

  // The turn has looked up what it remembers about the message.
  await waitFor(async () => {
    const activity = await nixie.you.act('kernel.activity', { newestFirst: true });

    invariant(activity.kind === 'done', () => `the activity read ended ${activity.kind}`);

    expect(activity.value.records).toContainEqual(
      expect.objectContaining({ operation: 'memory.context' }),
    );
  });

  await nixie.you.act('conversation.forget', { messageID: posted.value.messageID });
  await ctx.exportLog(nixie);

  expect(ctx.readBytes().includes('under the blue pot')).toBe(true);

  const delivered = ctx.readRows().filter((row) => row['kind'] === 'threads.delivered');

  // The message, then the line that tells the model you forgot it.
  expect(delivered.map((row) => row['payload_status'])).toStrictEqual(['erased', 'present']);

  expect(delivered.slice(0, 1)).toMatchObject([
    {
      payload: null,
      payload_status: 'erased',
      erased_at: expect.any(String),
      erased_by: 'forget',
    },
  ]);
});

test('it writes no file when you deny the export', async () => {
  const ctx = await setupTest();
  const nixie = await ctx.start();

  await ctx.writeRule(nixie, { name: 'no exports', ruling: 'deny', effects: ['log.export'] });

  const result = await ctx.exportLog(nixie);

  expect({ result, names: ctx.readNames() }).toStrictEqual({
    result: {
      kind: 'refused',
      reason: 'denied',
      detail: 'the rule no exports refuses log.export',
    },
    names: [],
  });
});

test('it writes the file only once you approve an export that you ask about', async () => {
  const ctx = await setupTest();
  const nixie = await ctx.start();

  await ctx.writeRule(nixie, { name: 'ask me', ruling: 'ask', effects: ['log.export'] });

  const result = await ctx.exportLog(nixie);

  const namesBefore = ctx.readNames();

  const open = await nixie.you.act('kernel.questions', { state: 'open' });

  invariant(open.kind === 'done', `the questions read ended ${open.kind}`);

  const [question] = open.value;

  invariant(question?.description.kind === 'drawn', 'the export raised no question');

  await nixie.you.act('kernel.answer', {
    questionID: question.id,
    choice: 'approve',
    seenDescriptionVersion: question.description.version,
  });

  expect({ result, namesBefore, names: ctx.readNames() }).toStrictEqual({
    result: { kind: 'asked' },
    namesBefore: [],
    names: ['log.db'],
  });
});

test('it shows you the rule that lets the export run', async () => {
  const ctx = await setupTest();
  const nixie = await ctx.start();
  const listed = await nixie.you.act('rules.list', {});

  invariant(listed.kind === 'done', `the rules read ended ${listed.kind}`);

  expect(JSON.stringify(listed.value)).toContain('allow-log-export');
});

test('it is out of reach of a signed-in browser', async () => {
  const ctx = await setupTest();
  const nixie = await ctx.start();
  const result = await nixie.you.actByName('log.export', { path: ctx.path });

  expect({ result, names: ctx.readNames() }).toStrictEqual({
    result: { kind: 'unreachable', operation: 'log.export' },
    names: [],
  });
});

test('it leaves no file when nixie stops once the file is in place and before the export commits', async () => {
  const ctx = await setupTest();

  const isWritten = Promise.withResolvers<readonly string[]>();
  const isStopped = Promise.withResolvers<void>();

  const nixie = await ctx.startWriting((writeFile) => async (file) => {
    const answer = await writeFile(file);

    file.signal.addEventListener('abort', () => {
      isStopped.resolve();
    });

    isWritten.resolve(ctx.readNames());

    await isStopped.promise;

    return answer;
  });

  const exporting = ctx.exportLog(nixie);

  const namesBefore = await isWritten.promise;
  const report = await nixie.stop({ graceMs: 0 });
  const answer = await exporting;

  expect({ namesBefore, report, answer, names: ctx.readNames() }).toStrictEqual({
    namesBefore: ['log.db'],
    report: { errors: [], abandoned: [] },
    answer: {
      kind: 'refused',
      reason: 'failed',
      detail: `nixie stopped before the export ended. Check ${ctx.path} before you retry`,
    },
    names: [],
  });
});

test('it leaves no file and no partial file when nixie stops during the export', async () => {
  const ctx = await setupTest();

  const isStopped = Promise.withResolvers<void>();

  // Holds the export after its first row, until nixie stops.
  const nixie = await ctx.startWriting((writeFile) => (file) => {
    const rows = file.rows[Symbol.asyncIterator]();
    let taken = 0;

    const takeRow = async () => {
      taken += 1;

      if (taken > 1) {
        await isStopped.promise;
      }

      return rows.next();
    };

    file.signal.addEventListener('abort', () => {
      isStopped.resolve();
    });

    return writeFile({ ...file, rows: { [Symbol.asyncIterator]: () => ({ next: takeRow }) } });
  });

  const exporting = ctx.exportLog(nixie);

  await waitFor(() => {
    expect(existsSync(`${ctx.path}.partial`)).toBe(true);
  });

  const report = await nixie.stop({ graceMs: 0 });
  const answer = await exporting;

  expect({ report, answer, names: ctx.readNames() }).toStrictEqual({
    report: { errors: [], abandoned: [] },
    answer: {
      kind: 'refused',
      reason: 'failed',
      detail: `nixie stopped before the export ended. Check ${ctx.path} before you retry`,
    },
    names: [],
  });
});

test('it holds the name of an upload in no action or activity row, after you listed and opened it on a device', async () => {
  const ctx = await setupTest();
  const nixie = await ctx.start();
  const posted = await ctx.postPicture(nixie, 'north-bed.png');
  const phone = await signInDevice(nixie, 'phone');

  const device = nixie.youOn(phone.sessionID);

  const opened = await device.actByName('files.open', { file: posted.file });
  const listed = await device.actByName('files.list', { file: posted.file, limit: 30 });

  await ctx.exportLog(nixie);

  const naming = ctx.readRows().filter((row) => JSON.stringify(row).includes('north-bed'));
  const kinds = naming.map((row) => String(row['kind']));

  expect({
    opened,
    listed,
    isInRecord: kinds.includes('files.saved'),
    kernelKinds: kinds.filter((kind) => kind.startsWith('kernel.')),
  }).toMatchObject({
    opened: { kind: 'done', value: { name: 'north-bed.png' } },
    listed: { kind: 'done', value: { files: [{ name: 'north-bed.png' }] } },
    isInRecord: true,
    kernelKinds: [],
  });
});

test('it keeps the upload name once you forget the message that brought it', async () => {
  const ctx = await setupTest();
  const nixie = await ctx.start();
  const posted = await ctx.postPicture(nixie, 'north-bed.png');

  await nixie.you.act('conversation.forget', { messageID: posted.messageID });
  await ctx.exportLog(nixie);

  const naming = ctx.readRows().filter((row) => JSON.stringify(row).includes('north-bed'));

  expect(naming.map((row) => row['kind'])).toContain('files.saved');
});
