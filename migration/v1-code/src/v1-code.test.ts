import { expect, onTestFinished, spyOn, test } from 'bun:test';
import { code } from '@heynixie/code';
import { buildCodeImportEvents } from '@heynixie/code/import';
import type { CodeImportPlan } from '@heynixie/code/import';
import { createFakeCodeRuntime, runFakeLines } from '@heynixie/code/test-utils';
import { createTestConversation } from '@heynixie/conversation/test-utils';
import { openEventLog, openLocalKeyRing } from '@heynixie/events';
import { importEvents } from '@heynixie/events/import';
import type { ImportRecord } from '@heynixie/events/import';
import { createStoreStorage, files } from '@heynixie/files';
import { writeImportedBytes } from '@heynixie/files/import';
import { allowAll, field, listOwnerSchemas, openInstallation, startHost } from '@heynixie/kernel';
import type { ScrubPayload, SubjectRef } from '@heynixie/kernel';
import {
  activateImport,
  buildTestCapabilities,
  createTestIDs,
  manualClock,
  stageImport,
} from '@heynixie/kernel/test-utils';
import { sandboxes } from '@heynixie/sandboxes';
import { createTestStore } from '@heynixie/storage/test-utils';
import type { StagedStore } from '@heynixie/v1-import/extension';
import { buildV1Record, createV1TestSource } from '@heynixie/v1-import/test-utils';
import invariant from 'tiny-invariant';
import { v1Code } from './v1-code.ts';

interface V1File {
  readonly fileID: string;
  readonly path: string;
  readonly text: string;
  readonly mediaType: string;

  // the stream of the program that the file keeps whole, which v1 left out of the result's files
  readonly stream?: 'stdout';
}

interface V1Result {
  readonly sequence: number;
  readonly thread: string;
  readonly files: readonly V1File[];
  readonly call?: V1Call;

  // what became of the result's content in v1: forgotten by the owner, or lost with its key
  readonly fate?: 'forgotten' | 'discarded' | 'lost';
}

// The record of a call of v1's code.run, which its tool result names as its parent.
interface V1Call {
  readonly sequence: number;
  readonly files: readonly ({ readonly path: string } & Readonly<Record<string, string>>)[];

  // the tool that wrote the file, code.run when left out
  readonly tool?: string;

  // what the history holds in place of the call's own content
  readonly content?: ImportRecord['content'];
}

interface V1Send {
  readonly sequence: number;
  readonly fileID: string;
  readonly thread: string;

  // what became of the send's own record in v1
  readonly fate?: 'forgotten' | 'discarded' | 'lost';
}

interface V1Contents {
  readonly tasks: readonly string[];
  readonly results: readonly V1Result[];
  readonly sends: readonly V1Send[];

  // the v1 ID of each note that an earlier part of the import brought
  readonly notes?: readonly string[];

  // rows the code tables hold beyond the files above, such as a damaged one
  readonly extraSQL?: readonly string[];
}

// A v1 source holding the code tables, a staged store whose history holds each tool result the way
// the general import writes it, then the code importer, then a kernel host with the code feature
// on the same store, as nixie starts once the import activates.
async function setupTest(contents: V1Contents) {
  const calls = contents.results.flatMap((result) => result.call ?? []);

  const sql = [
    'create table tasks (task_id text primary key)',
    ...contents.tasks.map((taskID) => `insert into tasks values ('${taskID}')`),
    'create table code_files (file_id text primary key, thread text not null, sequence integer not null, position integer not null, bytes integer not null, media_type text not null)',
    'create table code_file_sends (sequence integer primary key, file_id text not null, thread text not null)',
    ...contents.results.flatMap((result) =>
      result.files.map(
        (file, position) =>
          `insert into code_files values ('${file.fileID}', '${result.thread}', ${String(result.sequence)}, ${String(position)}, ${String(file.text.length)}, '${file.mediaType}')`,
      ),
    ),
    ...contents.sends.map(
      (send) =>
        `insert into code_file_sends values (${String(send.sequence)}, '${send.fileID}', '${send.thread}')`,
    ),
    ...(contents.extraSQL ?? []),
  ];

  const v1 = createV1TestSource({
    records: [
      ...contents.results.map((result) =>
        buildV1Record({
          sequence: result.sequence,
          kind: 'tool_result',
          thread: result.thread,
          parent: result.call?.sequence ?? null,
        }),
      ),
      ...calls.map((call) =>
        buildV1Record({ sequence: call.sequence, kind: 'tool_called', thread: 'conversation' }),
      ),
      ...contents.sends.map((send) =>
        buildV1Record({ sequence: send.sequence, kind: 'model.reply', thread: send.thread }),
      ),
    ].toSorted((left, right) => left.sequence - right.sequence),
    extraSQL: sql,
  });

  onTestFinished(() => {
    v1.close();
  });

  const runtime = createFakeCodeRuntime(runFakeLines);

  const coding = code({
    image: 'code-test',
    clock: manualClock(0),
    threadID: 'conversation',
    onFailure: () => {},
  });

  const keyRing = openLocalKeyRing(Uint8Array.from({ length: 32 }, (_, index) => index + 7));
  const ids = createTestIDs();
  const log = openEventLog({ keyRing, ids, projections: [], inMemory: [] });
  const owner = { role: 'owner', id: crypto.randomUUID(), label: 'Owner' };
  const assistant = { role: 'assistant', id: crypto.randomUUID(), label: 'Assistant' };
  const clock = manualClock(1_000_000);
  const opening = { keyRing, clock, ids, roles: { owner: 'Owner', assistant: 'Assistant' } };
  const conversing = createTestConversation({ ownerID: owner.id, assistantID: assistant.id });
  const features = [coding.feature, ...conversing.features] as const;

  const store = await createTestStore(
    listOwnerSchemas([
      ...features,
      ...conversing.services.flatMap((service) => service.owner ?? []),
    ]),
  );

  const services = [
    ...conversing.services,
    files.create({
      storage: createStoreStorage(store),
      userID: owner.id,
      threadType: 'threads.thread',
      scrubBytes: (bytes) => bytes,
      uploads: [],
    }),
    sandboxes.create({ runtime: runtime.runtime, onFailure: () => {} }),
  ];

  const hostPlan = {
    features,
    services,
    capabilities: buildTestCapabilities(features, services),
    policy: allowAll,
    policyTimeoutMs: 5000,
    you: owner.id,
    whenUnknown: { read: 'fail' as const, change: 'ask' as const },
    scrubText: (text: string) => text,
    scrubPayload: (event: Parameters<ScrubPayload>[0]) => event.payload,
    outbox: () => Promise.resolve({ kind: 'delivered' as const }),
    log: () => {},
  };

  const kept = { ...store, close: () => Promise.resolve() };

  // Stages the store as the import does, so the first start finds an imported installation.
  const staged = await stageImport(kept, {
    ...opening,
    features: hostPlan.features,
    services: hostPlan.services,
    importedActors: [owner, assistant],
  });

  invariant(staged.kind === 'staged', () => `the store stages: ${JSON.stringify(staged)}`);

  await store.withWriteTransaction((tx) => log.bindKeyRing(tx));

  const actors = { ownerID: owner.id, assistantID: assistant.id, systemID: 'system/history' };

  const eventIDs = new Map(
    [...calls, ...contents.results, ...contents.sends].map((record) => [
      record.sequence,
      crypto.randomUUID(),
    ]),
  );

  const eventIDOf = (sequence: number) => {
    const eventID = eventIDs.get(sequence);

    invariant(eventID !== undefined, `the test staged no record ${String(sequence)}`);

    return eventID;
  };

  const history = [
    ...calls.map((call): ImportRecord => ({
      eventID: eventIDOf(call.sequence),
      seq: call.sequence,
      atMs: call.sequence * 1000,
      actorID: actors.assistantID,
      kind: 'history.tool_called',
      subject: { type: 'history.thread', id: 'conversation' },
      content: call.content ?? {
        kind: 'present',
        payload: {
          fields: { input: { language: 'bash', program: 'cat *', files: [...call.files] } },
          payload: { tool: call.tool ?? 'code.run' },
        },
      },
    })),
    ...contents.results.map((result): ImportRecord => ({
      eventID: eventIDOf(result.sequence),
      seq: result.sequence,
      atMs: result.sequence * 1000,
      actorID: actors.assistantID,
      kind: 'history.tool_result',
      subject: { type: 'history.thread', id: result.thread },
      content:
        result.fate === undefined
          ? {
              kind: 'present',
              payload: {
                fields: {
                  result: {
                    files: result.files
                      .filter((file) => file.stream === undefined)
                      .map((file) => ({ file: file.fileID, path: file.path })),
                    ...Object.fromEntries(
                      result.files.flatMap((file) =>
                        file.stream === undefined ? [] : [[file.stream, { file: file.fileID }]],
                      ),
                    ),
                  },
                },
                payload: {},
              },
              attachments: result.files.map((file, position) => ({
                attachmentID: `${eventIDOf(result.sequence)}:${String(position)}`,
                bytes: new TextEncoder().encode(file.text),
              })),
            }
          : { kind: 'erased', erasedAtMs: result.fate === 'forgotten' ? 1 : null },
      ...(result.fate === 'lost' || result.fate === 'discarded'
        ? { clear: { v1: { keyGone: result.fate } } }
        : {}),
    })),
    ...contents.sends.map((send): ImportRecord => ({
      eventID: eventIDOf(send.sequence),
      seq: send.sequence,
      atMs: send.sequence * 1000,
      actorID: actors.assistantID,
      kind: 'history.tool_result',
      subject: { type: 'history.thread', id: send.thread },
      content:
        send.fate === undefined
          ? { kind: 'present', payload: { payload: {} } }
          : { kind: 'erased', erasedAtMs: send.fate === 'forgotten' ? 1 : null },
      ...(send.fate === 'lost' || send.fate === 'discarded'
        ? { clear: { v1: { keyGone: send.fate } } }
        : {}),
    })),
  ].toSorted((left, right) => (left.seq ?? 0) - (right.seq ?? 0));

  await store.withWriteTransaction((tx) => importEvents(tx, log, history));

  const notes = (contents.notes ?? []).map((shortID) => ({ shortID, id: crypto.randomUUID() }));

  await store.withWriteTransaction((tx) =>
    importEvents(
      tx,
      log,
      notes.map((note): ImportRecord => ({
        eventID: crypto.randomUUID(),
        atMs: 1000,
        actorID: owner.id,
        kind: 'garden.note-imported',
        subject: { type: 'garden.note', id: note.id },
        shortID: note.shortID,
        content: { kind: 'present', payload: { text: 'peas' } },
      })),
    ),
  );

  // The import probes the log once for each short ID it draws, so the probes count the draws. The
  // spy keeps the log itself, because the event import finds its internals by that object.
  const probes = spyOn(log, 'probeShortIDTaken');

  onTestFinished(() => {
    probes.mockRestore();
  });

  const target: StagedStore = {
    write: (work) => store.withWriteTransaction((tx) => work(tx, log)),
    read: (work) => store.withReadTransaction((tx) => work(tx, log)),
    eventIDOf,
    fingerprint: () => '',
    actors,
  };

  const importer = v1Code();

  const startNixie = async () => {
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

    const started = await startHost(installation, hostPlan);

    invariant(started.kind === 'started', `nixie did not start: ${JSON.stringify(started)}`);
    onTestFinished(() => started.host.stop({ graceMs: 0 }));

    const host = started.host;

    const inThread = (actorID: string, threadID: string) =>
      host.capability(
        { id: actorID, label: actorID },
        ['code.run', 'code.send-file', 'code.read-sent', 'code.forget', 'files.open', 'files.list'],
        { cause: [{ type: 'threads.thread', id: threadID }] },
      );

    return {
      host,
      resolveFile: async (shortID: string) => {
        const subject = await host.shortIDs.resolve(shortID);

        return subject === null ? null : field.id('files.file').parse(subject.id);
      },
      forget: (subject: SubjectRef) =>
        host.capability(owner, ['kernel.forget']).act('kernel.forget', { subject }),
      resolveSubject: async (shortID: string) => {
        const subject = await host.shortIDs.resolve(shortID);

        invariant(subject !== null, `the store holds ${shortID}`);

        return subject;
      },
      owner: inThread(actors.ownerID, 'conversation'),
      readIsDrawnByCode: (fileID: string) =>
        host.readPorts((wired) => coding.isDrawnByCode(wired, fileID)),
      assistant: (threadID: string) => inThread(actors.assistantID, threadID),

      // As code in the thread prints the file.
      catFile: (threadID: string, fileID: string) =>
        inThread(actors.assistantID, threadID).actByName('code.run', {
          language: 'bash',
          program: 'cat input.txt',
          files: [{ path: 'input.txt', fileID }],
        }),
      readConversation: () =>
        host.capability(owner, ['conversation.read']).act('conversation.read', {}),
      stop: () => host.stop({ graceMs: 0 }),
    };
  };

  return {
    check: () => importer.check(v1.source),
    runImport: () => importer.run(v1.source, target),
    verify: () => importer.verify(v1.source, target),
    eventIDOf,
    readProbedShortIDs: () => probes.mock.calls.map(([, shortID]) => shortID),
    writeCodeImport: (plan: CodeImportPlan) =>
      store.withWriteTransaction(async (tx) => {
        const events = buildCodeImportEvents(plan, () => crypto.randomUUID());

        await importEvents(tx, log, events.records);

        for (const content of events.contents) {
          await writeImportedBytes(tx, content.fileID, content.sealed);
        }
      }),
    startNixie,

    // The run a file copies, which wrote it.
    readRunID: (fileSubjectID: string) =>
      store.withReadTransaction(async (tx) => {
        const events = await log.read(tx, { subject: { type: 'files.file', id: fileSubjectID } });

        const runID = events
          .flatMap((event) => event.references)
          .find((reference) => reference.target.type === 'code.run')?.target.id;

        return field.id('code.run').parse(runID);
      }),
    readHistoryPayload: (sequence: number) =>
      store.withReadTransaction((tx) => log.readPayload(tx, eventIDOf(sequence))),
    readHistoryAttachment: (sequence: number, position: number) =>
      store.withReadTransaction((tx) =>
        log.readAttachment(tx, `${eventIDOf(sequence)}:${String(position)}`),
      ),
  };
}

test("it reports the runs, files, sends and bytes it copied, with each v1 task's file count, and verify finds nothing amiss", async () => {
  const ctx = await setupTest({
    tasks: ['gardenrun1'],
    results: [
      {
        sequence: 10,
        thread: 'conversation',
        files: [
          { fileID: 'k3x9m2p7qa', path: 'out/beds.csv', text: 'pea,3', mediaType: 'text/csv' },
          {
            fileID: 'm8q2w4z1xb',
            path: 'out/notes/rows.txt',
            text: 'bean',
            mediaType: 'text/plain',
          },
        ],
      },
      {
        sequence: 12,
        thread: 'gardenrun1',
        files: [
          { fileID: 'r5t7y9u1io', path: 'out/kale.txt', text: 'kale', mediaType: 'text/plain' },
        ],
      },
    ],
    sends: [{ sequence: 13, fileID: 'r5t7y9u1io', thread: 'conversation' }],
  });

  const report = await ctx.runImport();
  const mismatches = await ctx.verify();

  expect({ report, mismatches }).toStrictEqual({
    report: {
      counts: {
        runs: 2,
        files: 3,
        sends: 1,
        bytesCopied: 13,
        filesWithoutPath: 0,
        streamsWithoutInputs: 0,
        runsWithoutInputs: 2,
        filesForgotten: 0,
        filesDiscarded: 0,
        filesLost: 0,
        filesOffThread: 0,
        sendsLeftOut: 0,
        alreadyImported: 0,
        'filesInTask:gardenrun1': 1,
      },
      accounted: {
        code_files: { kind: 'rows', imported: 3, skipped: 0, pending: 0, unrepresentable: 0 },
        code_file_sends: { kind: 'rows', imported: 1, skipped: 0, pending: 0, unrepresentable: 0 },
      },
      excluded: [],
    },
    mismatches: [],
  });
});

test("it reads back an imported file's bytes under the ID v1 gave it, in the conversation", async () => {
  const ctx = await setupTest({
    tasks: ['gardenrun1'],
    results: [
      {
        sequence: 10,
        thread: 'conversation',
        files: [
          { fileID: 'k3x9m2p7qa', path: 'out/beds.csv', text: 'pea,3', mediaType: 'text/csv' },
        ],
      },
    ],
    sends: [],
  });

  await ctx.runImport();

  const nixie = await ctx.startNixie();
  const fileID = await nixie.resolveFile('k3x9m2p7qa');

  invariant(fileID !== null, 'the v1 file ID names the imported file');

  const opened = await nixie.owner.act('files.open', { file: fileID });
  const read = await nixie.catFile('conversation', fileID);

  expect({ opened, read }).toMatchObject({
    opened: { kind: 'done', value: { name: 'beds.csv', mediaType: 'text/csv', bytes: 5 } },
    read: { kind: 'done', value: { kind: 'ran', stdout: { text: 'pea,3' } } },
  });
});

test('it lists the files v1 listed in the order of the result, marks the sent one, and refuses to send a kept stream', async () => {
  const ctx = await setupTest({
    tasks: [],
    results: [
      {
        sequence: 10,
        thread: 'conversation',
        files: [
          { fileID: 'k3x9m2p7qa', path: 'out/beds.csv', text: 'pea,3', mediaType: 'text/csv' },
          { fileID: 'm8q2w4z1xb', path: 'out/rows.csv', text: 'bean', mediaType: 'text/csv' },
          {
            fileID: 'p4r6t8w2ya',
            path: '',
            text: 'peas',
            mediaType: 'text/plain',
            stream: 'stdout',
          },
        ],
      },
    ],
    sends: [{ sequence: 13, fileID: 'm8q2w4z1xb', thread: 'conversation' }],
  });

  await ctx.runImport();

  const nixie = await ctx.startNixie();
  const beds = await nixie.resolveFile('k3x9m2p7qa');
  const rows = await nixie.resolveFile('m8q2w4z1xb');
  const stream = await nixie.resolveFile('p4r6t8w2ya');

  invariant(beds !== null && rows !== null && stream !== null, 'the import kept each v1 ID');

  const read = {
    listed: await nixie.owner.actByName('files.list', { limit: 10 }),
    sent: await nixie.owner.actByName('code.read-sent', { fileIDs: [beds, rows, stream] }),
    refused: await nixie.owner.actByName('code.send-file', { fileID: stream }),
  };

  expect(read).toMatchObject({
    listed: { value: { files: [{ file: beds }, { file: rows }] } },
    sent: { value: { sent: [rows] } },
    refused: { kind: 'refused' },
  });
});

test.each([
  { name: 'note', input: { path: 'plan.md', note: 'n3k8p2m6qa' } },
  { name: 'file', input: { path: 'beds.csv', file: 'k3x9m2p7qa' } },
])(
  'it loses an imported stream once the user forgets the $name that the v1 program read',
  async (row) => {
    const ctx = await setupTest({
      tasks: [],
      notes: ['n3k8p2m6qa'],
      results: [
        {
          sequence: 10,
          thread: 'conversation',
          files: [
            { fileID: 'k3x9m2p7qa', path: 'out/beds.csv', text: 'pea,3', mediaType: 'text/csv' },
          ],
        },
        {
          sequence: 12,
          thread: 'conversation',
          call: { sequence: 11, files: [row.input] },
          files: [
            { fileID: 'm8q2w4z1xb', path: 'out/rows.csv', text: 'bean', mediaType: 'text/csv' },
            {
              fileID: 'p4r6t8w2ya',
              path: '',
              text: 'peas',
              mediaType: 'text/plain',
              stream: 'stdout',
            },
          ],
        },
      ],
      sends: [],
    });

    await ctx.runImport();

    const nixie = await ctx.startNixie();
    const before = await nixie.resolveFile('p4r6t8w2ya');
    const read = await nixie.resolveSubject(Object.values(row.input)[1] ?? '');

    await nixie.forget(read);

    const stream = await nixie.resolveFile('p4r6t8w2ya');
    const written = await nixie.resolveFile('m8q2w4z1xb');

    expect({ before, stream, written }).toStrictEqual({
      before: expect.any(String),
      stream: null,
      written: expect.any(String),
    });
  },
);

test.each([
  { name: 'nothing', given: [], isDrawnByCode: true },
  { name: 'a mail', given: [], tool: 'mail.save_attachment', isDrawnByCode: false },
  { name: 'a file', given: [{ path: 'in.png', file: 'k3x9m2p7qa' }], isDrawnByCode: false },
  { name: 'a kept image', given: [{ path: 'in.png', image: 'h4k7m2q9wa' }], isDrawnByCode: false },
])('it knows whether v1 gave the program that wrote a file $name', async (row) => {
  const ctx = await setupTest({
    tasks: [],
    results: [
      {
        sequence: 12,
        thread: 'conversation',
        call: { sequence: 11, files: row.given, tool: row.tool ?? 'code.run' },
        files: [
          { fileID: 'm8q2w4z1xb', path: 'out/rows.csv', text: 'bean', mediaType: 'text/csv' },
        ],
      },
    ],
    sends: [],
  });

  await ctx.runImport();

  const nixie = await ctx.startNixie();
  const written = await nixie.resolveFile('m8q2w4z1xb');

  await expect(nixie.readIsDrawnByCode(written ?? '')).resolves.toBe(row.isDrawnByCode);
});

test('it counts a file of a v1 code run as made from another when the call says nothing', async () => {
  const ctx = await setupTest({
    tasks: [],
    results: [
      {
        sequence: 12,
        thread: 'conversation',
        files: [
          { fileID: 'm8q2w4z1xb', path: 'out/rows.csv', text: 'bean', mediaType: 'text/csv' },
        ],
      },
    ],
    sends: [],
  });

  await ctx.runImport();

  const nixie = await ctx.startNixie();
  const written = await nixie.resolveFile('m8q2w4z1xb');

  await expect(nixie.readIsDrawnByCode(written ?? '')).resolves.toBe(false);
});

test('it loses an imported stream, and no file of its code run, once the user forgets the imported run whose file it read', async () => {
  const ctx = await setupTest({
    tasks: [],
    results: [
      {
        sequence: 10,
        thread: 'conversation',
        files: [
          { fileID: 'k3x9m2p7qa', path: 'out/beds.csv', text: 'pea,3', mediaType: 'text/csv' },
        ],
      },
      {
        sequence: 12,
        thread: 'conversation',
        call: { sequence: 11, files: [{ path: 'beds.csv', file: 'k3x9m2p7qa' }] },
        files: [
          { fileID: 'm8q2w4z1xb', path: 'out/rows.csv', text: 'bean', mediaType: 'text/csv' },
          {
            fileID: 'p4r6t8w2ya',
            path: '',
            text: 'peas',
            mediaType: 'text/plain',
            stream: 'stdout',
          },
        ],
      },
    ],
    sends: [],
  });

  await ctx.runImport();

  const nixie = await ctx.startNixie();
  const beds = await nixie.resolveFile('k3x9m2p7qa');

  invariant(beds !== null, 'the v1 file ID names the imported file');

  await nixie.owner.act('code.forget', { run: await ctx.readRunID(beds) });

  const stream = await nixie.resolveFile('p4r6t8w2ya');
  const written = await nixie.resolveFile('m8q2w4z1xb');

  expect({ stream, written }).toStrictEqual({ stream: null, written: expect.any(String) });
});

test.each([
  { name: 'forgotten', content: { kind: 'erased', erasedAtMs: 1 } },
  {
    name: 'of another shape',
    content: { kind: 'present', payload: { fields: { input: 'peas' } } },
  },
] as const)('it imports a kept stream whose call record is $name', async (row) => {
  const ctx = await setupTest({
    tasks: [],
    results: [
      {
        sequence: 12,
        thread: 'conversation',
        call: { sequence: 11, files: [], content: row.content },
        files: [
          {
            fileID: 'p4r6t8w2ya',
            path: '',
            text: 'peas',
            mediaType: 'text/plain',
            stream: 'stdout',
          },
        ],
      },
    ],
    sends: [],
  });

  const report = await ctx.runImport();
  const mismatches = await ctx.verify();

  expect({
    files: report.counts['files'],
    streamsWithoutInputs: report.counts['streamsWithoutInputs'],
    runsWithoutInputs: report.counts['runsWithoutInputs'],
    mismatches,
  }).toStrictEqual({ files: 1, streamsWithoutInputs: 1, runsWithoutInputs: 1, mismatches: [] });
});

test('it counts each code run that read a file and kept no stream, and none that read nothing', async () => {
  const ctx = await setupTest({
    tasks: [],
    results: [
      {
        sequence: 12,
        thread: 'conversation',
        call: { sequence: 11, files: [] },
        files: [{ fileID: 'k3x9m2p7qa', path: 'out/beds.csv', text: 'bed', mediaType: 'text/csv' }],
      },
      {
        sequence: 14,
        thread: 'conversation',
        call: { sequence: 13, files: [{ path: 'beds.csv', file: 'k3x9m2p7qa' }] },
        files: [
          { fileID: 'm8q2w4z1xb', path: 'out/rows.csv', text: 'bean', mediaType: 'text/csv' },
        ],
      },
    ],
    sends: [],
  });

  const report = await ctx.runImport();

  expect(report.counts['runsWithoutInputs']).toBe(1);
});

test("it keeps a task's imported file to that task's thread", async () => {
  const ctx = await setupTest({
    tasks: ['gardenrun1'],
    results: [
      {
        sequence: 12,
        thread: 'gardenrun1',
        files: [
          { fileID: 'r5t7y9u1io', path: 'out/kale.txt', text: 'kale', mediaType: 'text/plain' },
        ],
      },
    ],
    sends: [],
  });

  await ctx.runImport();

  const nixie = await ctx.startNixie();
  const fileID = await nixie.resolveFile('r5t7y9u1io');

  invariant(fileID !== null, 'the v1 file ID names the imported file');

  const input = {
    language: 'bash' as const,
    program: 'cat kale.txt',
    files: [{ path: 'kale.txt', fileID }],
  };

  const inTask = await nixie.assistant('tasks/gardenrun1').act('code.run', input);
  const inConversation = await nixie.assistant('conversation').act('code.run', input);

  expect({ inTask, inConversation }).toMatchObject({
    inTask: { kind: 'done', value: { kind: 'ran', stdout: { text: 'kale' } } },
    inConversation: { kind: 'invalid', issues: [{ path: ['files', 0, 'fileID'] }] },
  });
});

test("it opens a task's file v1 sent to the conversation, and delivers nothing again", async () => {
  const ctx = await setupTest({
    tasks: ['gardenrun1'],
    results: [
      {
        sequence: 12,
        thread: 'gardenrun1',
        files: [
          { fileID: 'r5t7y9u1io', path: 'out/kale.txt', text: 'kale', mediaType: 'text/plain' },
        ],
      },
    ],
    sends: [{ sequence: 13, fileID: 'r5t7y9u1io', thread: 'conversation' }],
  });

  await ctx.runImport();

  const nixie = await ctx.startNixie();
  const fileID = await nixie.resolveFile('r5t7y9u1io');

  invariant(fileID !== null, 'the v1 file ID names the imported file');

  const read = await nixie.catFile('conversation', fileID);
  const messages = await nixie.readConversation();

  expect({ read, messages }).toMatchObject({
    read: { kind: 'done', value: { kind: 'ran', stdout: { text: 'kale' } } },
    messages: { kind: 'done', value: [] },
  });
});

test('it lists the newest code run first with its files in the order of their paths, and marks each file v1 sent', async () => {
  const ctx = await setupTest({
    tasks: [],
    results: [
      {
        sequence: 10,
        thread: 'conversation',
        files: [
          { fileID: 'k3x9m2p7qa', path: 'out/beds.csv', text: 'pea,3', mediaType: 'text/csv' },
          { fileID: 'm8q2w4z1xb', path: 'out/kale.csv', text: 'kale,1', mediaType: 'text/csv' },
        ],
      },
      {
        sequence: 11,
        thread: 'conversation',
        files: [
          { fileID: 'r5t7y9u1io', path: 'out/chard.csv', text: 'chard,2', mediaType: 'text/csv' },
        ],
      },
    ],
    sends: [{ sequence: 12, fileID: 'm8q2w4z1xb', thread: 'conversation' }],
  });

  await ctx.runImport();

  const nixie = await ctx.startNixie();
  const newest = await nixie.resolveFile('r5t7y9u1io');
  const first = await nixie.resolveFile('k3x9m2p7qa');
  const second = await nixie.resolveFile('m8q2w4z1xb');

  invariant(
    newest !== null && first !== null && second !== null,
    'the v1 file IDs name the imported files',
  );

  const listed = await nixie.owner.act('files.list', { limit: 30 });
  const read = await nixie.owner.act('code.read-sent', { fileIDs: [newest, first, second] });

  const facts = {
    mediaType: 'text/csv',
    durationMs: null,
    feature: 'code',
    threadID: 'conversation',
  };

  const firstRun = { type: 'code.run', id: await ctx.readRunID(first) };
  const newestRun = { type: 'code.run', id: await ctx.readRunID(newest) };

  expect({ listed, read }).toStrictEqual({
    listed: {
      kind: 'done',
      actionID: expect.any(String),
      value: {
        files: [
          {
            ...facts,
            file: newest,
            name: 'chard.csv',
            bytes: 7,
            savedAtMs: 11_000,
            madeWith: newestRun,
          },
          {
            ...facts,
            file: first,
            name: 'beds.csv',
            bytes: 5,
            savedAtMs: 10_000,
            madeWith: firstRun,
          },
          {
            ...facts,
            file: second,
            name: 'kale.csv',
            bytes: 6,
            savedAtMs: 10_000,
            madeWith: firstRun,
          },
        ],
        next: null,
      },
      sources: [
        { type: 'files.file', id: newest },
        newestRun,
        { type: 'files.file', id: first },
        firstRun,
        { type: 'files.file', id: second },
      ],
    },
    read: {
      kind: 'done',
      actionID: expect.any(String),
      value: { sent: [second] },
      sources: [],
    },
  });
});

test('it drops the mark of an imported file with its code run', async () => {
  const ctx = await setupTest({
    tasks: [],
    results: [
      {
        sequence: 10,
        thread: 'conversation',
        files: [
          { fileID: 'k3x9m2p7qa', path: 'out/beds.csv', text: 'pea,3', mediaType: 'text/csv' },
        ],
      },
    ],
    sends: [{ sequence: 11, fileID: 'k3x9m2p7qa', thread: 'conversation' }],
  });

  await ctx.runImport();

  const nixie = await ctx.startNixie();
  const fileID = await nixie.resolveFile('k3x9m2p7qa');

  invariant(fileID !== null, 'the v1 file ID names the imported file');

  await nixie.owner.act('code.forget', { run: await ctx.readRunID(fileID) });

  const read = await nixie.owner.act('code.read-sent', { fileIDs: [fileID] });

  expect(read).toMatchObject({ kind: 'done', value: { sent: [] } });
});

test('it leaves out a file and its sends when v1 had forgotten the tool result', async () => {
  const ctx = await setupTest({
    tasks: ['gardenrun1'],
    results: [
      {
        sequence: 10,
        thread: 'conversation',
        files: [
          { fileID: 'k3x9m2p7qa', path: 'out/beds.csv', text: 'pea,3', mediaType: 'text/csv' },
        ],
        fate: 'forgotten',
      },
    ],
    sends: [{ sequence: 11, fileID: 'k3x9m2p7qa', thread: 'conversation' }],
  });

  const report = await ctx.runImport();
  const nixie = await ctx.startNixie();
  const subject = await nixie.host.shortIDs.resolve('k3x9m2p7qa');

  expect({ report, subject }).toStrictEqual({
    report: {
      counts: {
        runs: 0,
        files: 0,
        sends: 0,
        bytesCopied: 0,
        filesWithoutPath: 0,
        streamsWithoutInputs: 0,
        runsWithoutInputs: 0,
        filesForgotten: 1,
        filesDiscarded: 0,
        filesLost: 0,
        filesOffThread: 0,
        sendsLeftOut: 1,
        alreadyImported: 0,
      },
      accounted: {
        code_files: { kind: 'rows', imported: 0, skipped: 1, pending: 0, unrepresentable: 0 },
        code_file_sends: { kind: 'rows', imported: 0, skipped: 1, pending: 0, unrepresentable: 0 },
      },
      excluded: [
        {
          table: 'code_files',
          rows: 1,
          reason: 'v1 had forgotten the tool result that held the file',
        },
        { table: 'code_file_sends', rows: 1, reason: 'the send showed a file that was left out' },
      ],
    },
    subject: null,
  });
});

test('it refuses a v1 send of a file the code tables do not hold', async () => {
  const ctx = await setupTest({
    tasks: ['gardenrun1'],
    results: [],
    sends: [{ sequence: 11, fileID: 'z0z0z0z0z0', thread: 'conversation' }],
  });

  const refusals = await ctx.check();

  expect(refusals).toMatchObject([{ code: 'code-send-unknown' }]);
});

test('it imports nothing more when the import runs again, and the copy still verifies', async () => {
  const ctx = await setupTest({
    tasks: ['gardenrun1'],
    results: [
      {
        sequence: 10,
        thread: 'conversation',
        files: [
          { fileID: 'k3x9m2p7qa', path: 'out/beds.csv', text: 'pea,3', mediaType: 'text/csv' },
        ],
      },
    ],
    sends: [{ sequence: 11, fileID: 'k3x9m2p7qa', thread: 'conversation' }],
  });

  await ctx.runImport();

  const again = await ctx.runImport();
  const mismatches = await ctx.verify();

  expect({ alreadyImported: again.counts['alreadyImported'], mismatches }).toStrictEqual({
    alreadyImported: 1,
    mismatches: [],
  });
});

test('it erases the v1 record a forgotten run came from, and keeps its send and another run of the same thread', async () => {
  const ctx = await setupTest({
    tasks: [],
    results: [
      {
        sequence: 10,
        thread: 'conversation',
        files: [
          { fileID: 'k3x9m2p7qa', path: 'out/beds.csv', text: 'pea,3', mediaType: 'text/csv' },
        ],
      },
      {
        sequence: 12,
        thread: 'conversation',
        files: [
          { fileID: 'r5t7y9u1io', path: 'out/kale.txt', text: 'kale', mediaType: 'text/plain' },
        ],
      },
    ],
    sends: [
      { sequence: 13, fileID: 'k3x9m2p7qa', thread: 'conversation' },
      { sequence: 14, fileID: 'r5t7y9u1io', thread: 'conversation' },
    ],
  });

  await ctx.runImport();

  const nixie = await ctx.startNixie();
  const forgottenFile = await nixie.resolveFile('k3x9m2p7qa');
  const keptFile = await nixie.resolveFile('r5t7y9u1io');

  invariant(forgottenFile !== null && keptFile !== null, 'the v1 file IDs name the imported files');

  const run = await ctx.readRunID(forgottenFile);

  await nixie.owner.act('code.forget', { run });

  const after = {
    forgottenRun: await ctx.readHistoryPayload(10),
    forgottenSend: await ctx.readHistoryPayload(13),
    keptRun: await ctx.readHistoryPayload(12),
    keptAttachment: await ctx.readHistoryAttachment(12, 0),
    keptSend: await ctx.readHistoryPayload(14),
    forgottenFile: await nixie.resolveFile('k3x9m2p7qa'),
    keptRead: await nixie.catFile('conversation', keptFile),
  };

  expect(after).toMatchObject({
    forgottenRun: { kind: 'erased', erasedAtMs: expect.any(Number) },
    forgottenSend: { kind: 'present', payload: { payload: {} } },
    keptRun: { kind: 'present', payload: expect.any(Object) },
    keptAttachment: { kind: 'present', bytes: new TextEncoder().encode('kale') },
    keptSend: { kind: 'present', payload: expect.any(Object) },
    forgottenFile: null,
    keptRead: { kind: 'done', value: { kind: 'ran', stdout: { text: 'kale' } } },
  });
});

test('it refuses a v1 record behind both a run and a send', async () => {
  const ctx = await setupTest({
    tasks: [],
    results: [
      {
        sequence: 10,
        thread: 'conversation',
        files: [
          { fileID: 'k3x9m2p7qa', path: 'out/beds.csv', text: 'pea,3', mediaType: 'text/csv' },
        ],
      },
    ],
    sends: [],
    extraSQL: ["insert into code_file_sends values (10, 'k3x9m2p7qa', 'conversation')"],
  });

  const refusals = await ctx.check();

  expect(refusals).toMatchObject([{ code: 'code-record-shared' }]);
});

test('it leaves out a file whose key v1 lost, and lists it apart from a forgotten one', async () => {
  const ctx = await setupTest({
    tasks: [],
    results: [
      {
        sequence: 10,
        thread: 'conversation',
        files: [
          { fileID: 'k3x9m2p7qa', path: 'out/beds.csv', text: 'pea,3', mediaType: 'text/csv' },
        ],
        fate: 'lost',
      },
    ],
    sends: [],
  });

  const report = await ctx.runImport();

  expect(report).toStrictEqual({
    counts: {
      runs: 0,
      files: 0,
      sends: 0,
      bytesCopied: 0,
      filesWithoutPath: 0,
      streamsWithoutInputs: 0,
      runsWithoutInputs: 0,
      filesForgotten: 0,
      filesDiscarded: 0,
      filesLost: 1,
      filesOffThread: 0,
      sendsLeftOut: 0,
      alreadyImported: 0,
    },
    accounted: {
      code_files: { kind: 'rows', imported: 0, skipped: 0, pending: 0, unrepresentable: 1 },
      code_file_sends: { kind: 'rows', imported: 0, skipped: 0, pending: 0, unrepresentable: 0 },
    },
    excluded: [
      {
        table: 'code_files',
        rows: 1,
        reason:
          "the key of the tool result that held the file is gone, with no forget behind it, so the file can't be read",
      },
    ],
  });
});

test('it leaves out a file on a thread that is neither the conversation nor a v1 task', async () => {
  const ctx = await setupTest({
    tasks: [],
    results: [
      {
        sequence: 10,
        thread: 'strayrun01',
        files: [
          { fileID: 'k3x9m2p7qa', path: 'out/beds.csv', text: 'pea,3', mediaType: 'text/csv' },
        ],
      },
    ],
    sends: [],
  });

  const report = await ctx.runImport();

  expect(report).toMatchObject({
    counts: { files: 0, filesOffThread: 1 },
    excluded: [
      {
        table: 'code_files',
        rows: 1,
        reason: 'the file sat on a v1 thread that is neither the conversation nor a task',
      },
    ],
  });
});

test('it draws a run short ID only for a run whose files it keeps', async () => {
  const ctx = await setupTest({
    tasks: [],
    results: [
      {
        sequence: 10,
        thread: 'conversation',
        files: [
          { fileID: 'k3x9m2p7qa', path: 'out/beds.csv', text: 'pea,3', mediaType: 'text/csv' },
        ],
      },
      {
        sequence: 12,
        thread: 'conversation',
        files: [
          { fileID: 'r5t7y9u1io', path: 'out/kale.txt', text: 'kale', mediaType: 'text/plain' },
        ],
        fate: 'forgotten',
      },
    ],
    sends: [],
  });

  await ctx.runImport();

  expect(ctx.readProbedShortIDs()).toStrictEqual([expect.any(String)]);
});

test('it names a file by its v1 ID, and counts it, when the tool result named no path', async () => {
  const ctx = await setupTest({
    tasks: [],
    results: [
      {
        sequence: 10,
        thread: 'conversation',
        files: [{ fileID: 'k3x9m2p7qa', path: '', text: 'pea,3', mediaType: 'text/csv' }],
      },
    ],
    sends: [],
  });

  const report = await ctx.runImport();

  expect(report.counts['filesWithoutPath']).toBe(1);
});

test("it refuses a code file whose record v1's data doesn't hold", async () => {
  const ctx = await setupTest({
    tasks: [],
    results: [],
    sends: [],
    extraSQL: [
      "insert into code_files values ('k3x9m2p7qa', 'conversation', 99, 0, 5, 'text/csv')",
    ],
  });

  const refusals = await ctx.check();

  expect(refusals).toMatchObject([{ code: 'code-file-record-missing' }]);
});

test('it refuses a code table it cannot read as damage', async () => {
  const ctx = await setupTest({
    tasks: [],
    results: [],
    sends: [],
    extraSQL: [
      "insert into code_files values ('k3x9m2p7qa', 'conversation', 10, 0, 'five', 'text/csv')",
    ],
  });

  const refusals = await ctx.check();

  expect(refusals).toMatchObject([{ code: 'source-damaged' }]);
});

test('it stops the import when history holds a tool result without the file its row names', async () => {
  const ctx = await setupTest({
    tasks: [],
    results: [{ sequence: 10, thread: 'conversation', files: [] }],
    sends: [],
    extraSQL: [
      "insert into code_files values ('k3x9m2p7qa', 'conversation', 10, 0, 5, 'text/csv')",
    ],
  });

  await expect(ctx.runImport()).rejects.toThrow(
    'the attachment 0 of v1 record 10 reads as missing',
  );
});

test('it leaves out a file whose key v1 discarded as routine cleanup, and counts it apart from a lost one', async () => {
  const ctx = await setupTest({
    tasks: [],
    results: [
      {
        sequence: 10,
        thread: 'conversation',
        files: [
          { fileID: 'k3x9m2p7qa', path: 'out/beds.csv', text: 'pea,3', mediaType: 'text/csv' },
        ],
        fate: 'discarded',
      },
    ],
    sends: [],
  });

  const report = await ctx.runImport();

  expect(report).toMatchObject({
    counts: { files: 0, filesDiscarded: 1, filesLost: 0, filesForgotten: 0 },
    accounted: {
      code_files: { kind: 'rows', imported: 0, skipped: 1, pending: 0, unrepresentable: 0 },
    },
    excluded: [
      {
        table: 'code_files',
        rows: 1,
        reason: 'v1 discarded the key of the tool result that held the file as routine cleanup',
      },
    ],
  });
});

test('it lists a v1 file the store does not hold when it verifies', async () => {
  const ctx = await setupTest({
    tasks: [],
    results: [
      {
        sequence: 10,
        thread: 'conversation',
        files: [
          { fileID: 'k3x9m2p7qa', path: 'out/beds.csv', text: 'pea,3', mediaType: 'text/csv' },
        ],
      },
    ],
    sends: [],
  });

  const mismatches = await ctx.verify();

  expect(mismatches).toStrictEqual([
    { what: 'code file k3x9m2p7qa', detail: 'it was not imported' },
  ]);
});

test('#verify lists a copy with one byte that differs from the history attachment', async () => {
  const ctx = await setupTest({
    tasks: [],
    results: [
      {
        sequence: 10,
        thread: 'conversation',
        files: [
          { fileID: 'k3x9m2p7qa', path: 'out/beds.csv', text: 'pea,3', mediaType: 'text/csv' },
        ],
      },
    ],
    sends: [],
  });

  await ctx.writeCodeImport({
    runs: [
      {
        runID: '6f1d2c84-8a7e-4f0b-9d35-0c2b7e91a4d6',
        shortID: 'exe_c7q2',
        scope: 'conversation',
        atMs: 10_000,
        actorID: 'assistant-1',
        sourceEventID: ctx.eventIDOf(10),
        inputs: [],
        hadFiles: false,
        files: [
          {
            fileID: '0b9e3f51-2d47-4c86-a1f0-5e7d8c3b6a29',
            shortID: 'k3x9m2p7qa',
            path: 'out/beds.csv',
            isStream: false,
            mediaType: 'text/csv',
            content: new TextEncoder().encode('pea,4'),
          },
        ],
      },
    ],
    sends: [],
  });

  const mismatches = await ctx.verify();

  expect(mismatches).toStrictEqual([
    { what: 'code file k3x9m2p7qa', detail: 'its copy differs from the history attachment' },
  ]);
});

test('#verify lists a copy open to another thread than the one v1 kept it in', async () => {
  const ctx = await setupTest({
    tasks: ['gardenrun1'],
    results: [
      {
        sequence: 10,
        thread: 'conversation',
        files: [
          { fileID: 'k3x9m2p7qa', path: 'out/beds.csv', text: 'pea,3', mediaType: 'text/csv' },
        ],
      },
    ],
    sends: [],
  });

  await ctx.writeCodeImport({
    runs: [
      {
        runID: '6f1d2c84-8a7e-4f0b-9d35-0c2b7e91a4d6',
        shortID: 'exe_c7q2',
        scope: 'tasks/gardenrun1',
        atMs: 10_000,
        actorID: 'assistant-1',
        sourceEventID: ctx.eventIDOf(10),
        inputs: [],
        hadFiles: false,
        files: [
          {
            fileID: '0b9e3f51-2d47-4c86-a1f0-5e7d8c3b6a29',
            shortID: 'k3x9m2p7qa',
            path: 'out/beds.csv',
            isStream: false,
            mediaType: 'text/csv',
            content: new TextEncoder().encode('pea,3'),
          },
        ],
      },
    ],
    sends: [],
  });

  const mismatches = await ctx.verify();

  expect(mismatches).toStrictEqual([
    {
      what: 'code file k3x9m2p7qa',
      detail: 'v1 kept or sent it in conversation, and the copy opens to tasks/gardenrun1',
    },
  ]);
});

test('#verify lists a send mark that no v1 send made', async () => {
  const ctx = await setupTest({
    tasks: [],
    results: [
      {
        sequence: 10,
        thread: 'conversation',
        files: [
          { fileID: 'k3x9m2p7qa', path: 'out/beds.csv', text: 'pea,3', mediaType: 'text/csv' },
        ],
      },
    ],
    sends: [],
  });

  await ctx.writeCodeImport({
    runs: [
      {
        runID: '6f1d2c84-8a7e-4f0b-9d35-0c2b7e91a4d6',
        shortID: 'exe_c7q2',
        scope: 'conversation',
        atMs: 10_000,
        actorID: 'assistant-1',
        sourceEventID: ctx.eventIDOf(10),
        inputs: [],
        hadFiles: false,
        files: [
          {
            fileID: '0b9e3f51-2d47-4c86-a1f0-5e7d8c3b6a29',
            shortID: 'k3x9m2p7qa',
            path: 'out/beds.csv',
            isStream: false,
            mediaType: 'text/csv',
            content: new TextEncoder().encode('pea,3'),
          },
        ],
      },
    ],
    sends: [
      {
        fileID: '0b9e3f51-2d47-4c86-a1f0-5e7d8c3b6a29',
        scope: 'tasks/gardenrun1',
        atMs: 11_000,
        actorID: 'assistant-1',
        sourceEventID: ctx.eventIDOf(10),
      },
    ],
  });

  const mismatches = await ctx.verify();

  expect(mismatches).toStrictEqual([
    {
      what: 'code file k3x9m2p7qa',
      detail:
        'v1 kept or sent it in conversation, and the copy opens to conversation, tasks/gardenrun1',
    },
  ]);
});

test('#verify lists a v1 send that has no send mark', async () => {
  const ctx = await setupTest({
    tasks: ['gardenrun1'],
    results: [
      {
        sequence: 10,
        thread: 'gardenrun1',
        files: [
          { fileID: 'k3x9m2p7qa', path: 'out/beds.csv', text: 'pea,3', mediaType: 'text/csv' },
        ],
      },
    ],
    sends: [{ sequence: 11, fileID: 'k3x9m2p7qa', thread: 'conversation' }],
  });

  await ctx.writeCodeImport({
    runs: [
      {
        runID: '6f1d2c84-8a7e-4f0b-9d35-0c2b7e91a4d6',
        shortID: 'exe_c7q2',
        scope: 'tasks/gardenrun1',
        atMs: 10_000,
        actorID: 'assistant-1',
        sourceEventID: ctx.eventIDOf(10),
        inputs: [],
        hadFiles: false,
        files: [
          {
            fileID: '0b9e3f51-2d47-4c86-a1f0-5e7d8c3b6a29',
            shortID: 'k3x9m2p7qa',
            path: 'out/beds.csv',
            isStream: false,
            mediaType: 'text/csv',
            content: new TextEncoder().encode('pea,3'),
          },
        ],
      },
    ],
    sends: [],
  });

  const mismatches = await ctx.verify();

  expect(mismatches).toStrictEqual([
    {
      what: 'code file k3x9m2p7qa',
      detail:
        'v1 kept or sent it in conversation, tasks/gardenrun1, and the copy opens to tasks/gardenrun1',
    },
  ]);
});

test.each([
  {
    thread: 'conversation',
    fate: 'forgotten',
    reason: 'v1 had forgotten the tool result that held the file',
  },
  {
    thread: 'conversation',
    fate: 'discarded',
    reason: 'v1 discarded the key of the tool result that held the file as routine cleanup',
  },
  {
    thread: 'conversation',
    fate: 'lost',
    reason:
      "the key of the tool result that held the file is gone, with no forget behind it, so the file can't be read",
  },
  {
    thread: 'strayrun01',
    fate: undefined,
    reason: 'the file sat on a v1 thread that is neither the conversation nor a task',
  },
] as const)(
  '#verify lists a file left out because $reason when the store holds it',
  async (row) => {
    const ctx = await setupTest({
      tasks: [],
      results: [
        {
          sequence: 10,
          thread: row.thread,
          files: [
            { fileID: 'k3x9m2p7qa', path: 'out/beds.csv', text: 'pea,3', mediaType: 'text/csv' },
          ],
          ...(row.fate === undefined ? {} : { fate: row.fate }),
        },
      ],
      sends: [],
    });

    await ctx.writeCodeImport({
      runs: [
        {
          runID: '6f1d2c84-8a7e-4f0b-9d35-0c2b7e91a4d6',
          shortID: 'exe_c7q2',
          scope: 'conversation',
          atMs: 10_000,
          actorID: 'assistant-1',
          sourceEventID: ctx.eventIDOf(10),
          inputs: [],
          hadFiles: false,
          files: [
            {
              fileID: '0b9e3f51-2d47-4c86-a1f0-5e7d8c3b6a29',
              shortID: 'k3x9m2p7qa',
              path: 'out/beds.csv',
              isStream: false,
              mediaType: 'text/csv',
              content: new TextEncoder().encode('pea,3'),
            },
          ],
        },
      ],
      sends: [],
    });

    const mismatches = await ctx.verify();

    expect(mismatches).toStrictEqual([
      {
        what: 'code file k3x9m2p7qa',
        detail: `it was imported, though the import leaves it out: ${row.reason}`,
      },
    ]);
  },
);

test('it imports no mark for a send whose own record v1 had forgotten, and keeps the file', async () => {
  const ctx = await setupTest({
    tasks: [],
    results: [
      {
        sequence: 10,
        thread: 'conversation',
        files: [
          { fileID: 'k3x9m2p7qa', path: 'out/beds.csv', text: 'pea,3', mediaType: 'text/csv' },
        ],
      },
    ],
    sends: [{ sequence: 11, fileID: 'k3x9m2p7qa', thread: 'conversation', fate: 'forgotten' }],
  });

  const report = await ctx.runImport();

  expect(report).toStrictEqual({
    counts: {
      runs: 1,
      files: 1,
      sends: 0,
      bytesCopied: 5,
      filesWithoutPath: 0,
      streamsWithoutInputs: 0,
      runsWithoutInputs: 1,
      filesForgotten: 0,
      filesDiscarded: 0,
      filesLost: 0,
      filesOffThread: 0,
      sendsLeftOut: 1,
      alreadyImported: 0,
    },
    accounted: {
      code_files: { kind: 'rows', imported: 1, skipped: 0, pending: 0, unrepresentable: 0 },
      code_file_sends: { kind: 'rows', imported: 0, skipped: 1, pending: 0, unrepresentable: 0 },
    },
    excluded: [
      { table: 'code_file_sends', rows: 1, reason: 'v1 had forgotten the record of the send' },
    ],
  });
});

test.each(['discarded', 'lost'] as const)(
  'it opens a file to the thread of a send whose own record v1 %s the key of, since v1 showed the file from the send alone',
  async (fate) => {
    const ctx = await setupTest({
      tasks: ['gardenrun1'],
      results: [
        {
          sequence: 10,
          thread: 'gardenrun1',
          files: [
            { fileID: 'k3x9m2p7qa', path: 'out/beds.csv', text: 'pea,3', mediaType: 'text/csv' },
          ],
        },
      ],
      sends: [{ sequence: 11, fileID: 'k3x9m2p7qa', thread: 'conversation', fate }],
    });

    await ctx.runImport();

    const nixie = await ctx.startNixie();
    const fileID = await nixie.resolveFile('k3x9m2p7qa');

    invariant(fileID !== null, 'the v1 file ID names the imported file');

    const read = await nixie.catFile('conversation', fileID);

    expect(read).toMatchObject({ kind: 'done', value: { kind: 'ran', stdout: { text: 'pea,3' } } });
  },
);

test('it verifies an import that left out a send whose own record v1 had forgotten', async () => {
  const ctx = await setupTest({
    tasks: [],
    results: [
      {
        sequence: 10,
        thread: 'conversation',
        files: [
          { fileID: 'k3x9m2p7qa', path: 'out/beds.csv', text: 'pea,3', mediaType: 'text/csv' },
        ],
      },
    ],
    sends: [{ sequence: 11, fileID: 'k3x9m2p7qa', thread: 'conversation', fate: 'forgotten' }],
  });

  await ctx.runImport();

  const mismatches = await ctx.verify();

  expect(mismatches).toStrictEqual([]);
});

test('it leaves out a send that showed a copied file on a thread that is neither the conversation nor a task', async () => {
  const ctx = await setupTest({
    tasks: [],
    results: [
      {
        sequence: 10,
        thread: 'conversation',
        files: [
          { fileID: 'k3x9m2p7qa', path: 'out/beds.csv', text: 'pea,3', mediaType: 'text/csv' },
        ],
      },
    ],
    sends: [{ sequence: 11, fileID: 'k3x9m2p7qa', thread: 'strayrun01' }],
  });

  const report = await ctx.runImport();

  expect(report).toMatchObject({
    counts: { files: 1, sends: 0, sendsLeftOut: 1 },
    accounted: {
      code_file_sends: { kind: 'rows', imported: 0, skipped: 1, pending: 0, unrepresentable: 0 },
    },
    excluded: [
      {
        table: 'code_file_sends',
        rows: 1,
        reason:
          'the send showed the file on a v1 thread that is neither the conversation nor a task',
      },
    ],
  });
});

test('it verifies an import that left out a send on a thread that is neither the conversation nor a task', async () => {
  const ctx = await setupTest({
    tasks: [],
    results: [
      {
        sequence: 10,
        thread: 'conversation',
        files: [
          { fileID: 'k3x9m2p7qa', path: 'out/beds.csv', text: 'pea,3', mediaType: 'text/csv' },
        ],
      },
    ],
    sends: [{ sequence: 11, fileID: 'k3x9m2p7qa', thread: 'strayrun01' }],
  });

  await ctx.runImport();

  const mismatches = await ctx.verify();

  expect(mismatches).toStrictEqual([]);
});

test('#verify lists a send mark in another thread than the one v1 sent the file to', async () => {
  const ctx = await setupTest({
    tasks: ['gardenrun1'],
    results: [
      {
        sequence: 10,
        thread: 'gardenrun1',
        files: [
          { fileID: 'k3x9m2p7qa', path: 'out/beds.csv', text: 'pea,3', mediaType: 'text/csv' },
        ],
      },
    ],
    sends: [{ sequence: 11, fileID: 'k3x9m2p7qa', thread: 'conversation' }],
  });

  await ctx.writeCodeImport({
    runs: [
      {
        runID: '6f1d2c84-8a7e-4f0b-9d35-0c2b7e91a4d6',
        shortID: 'exe_c7q2',
        scope: 'tasks/gardenrun1',
        atMs: 10_000,
        actorID: 'assistant-1',
        sourceEventID: ctx.eventIDOf(10),
        inputs: [],
        hadFiles: false,
        files: [
          {
            fileID: '0b9e3f51-2d47-4c86-a1f0-5e7d8c3b6a29',
            shortID: 'k3x9m2p7qa',
            path: 'out/beds.csv',
            isStream: false,
            mediaType: 'text/csv',
            content: new TextEncoder().encode('pea,3'),
          },
        ],
      },
    ],
    sends: [
      {
        fileID: '0b9e3f51-2d47-4c86-a1f0-5e7d8c3b6a29',
        scope: 'tasks/seedorder2',
        atMs: 11_000,
        actorID: 'assistant-1',
        sourceEventID: ctx.eventIDOf(11),
      },
    ],
  });

  const mismatches = await ctx.verify();

  expect(mismatches).toStrictEqual([
    {
      what: 'code file k3x9m2p7qa',
      detail:
        'v1 kept or sent it in conversation, tasks/gardenrun1, and the copy opens to tasks/gardenrun1, tasks/seedorder2',
    },
  ]);
});

test('it verifies an import that left out a file on a thread that is neither the conversation nor a v1 task', async () => {
  const ctx = await setupTest({
    tasks: [],
    results: [
      {
        sequence: 10,
        thread: 'strayrun01',
        files: [
          { fileID: 'k3x9m2p7qa', path: 'out/beds.csv', text: 'pea,3', mediaType: 'text/csv' },
        ],
      },
    ],
    sends: [{ sequence: 11, fileID: 'k3x9m2p7qa', thread: 'strayrun01' }],
  });

  await ctx.runImport();

  const mismatches = await ctx.verify();

  expect(mismatches).toStrictEqual([]);
});

test('it forgets an imported run whose send mark came from a v1 record whose key v1 discarded', async () => {
  const ctx = await setupTest({
    tasks: [],
    results: [
      {
        sequence: 10,
        thread: 'conversation',
        files: [
          { fileID: 'k3x9m2p7qa', path: 'out/beds.csv', text: 'pea,3', mediaType: 'text/csv' },
        ],
      },
    ],
    sends: [{ sequence: 11, fileID: 'k3x9m2p7qa', thread: 'conversation', fate: 'discarded' }],
  });

  await ctx.runImport();

  const nixie = await ctx.startNixie();
  const fileID = await nixie.resolveFile('k3x9m2p7qa');

  invariant(fileID !== null, 'the v1 file ID names the imported file');

  const run = await ctx.readRunID(fileID);
  const forgot = await nixie.owner.act('code.forget', { run });
  const after = await nixie.resolveFile('k3x9m2p7qa');

  expect(forgot).toMatchObject({ kind: 'done' });
  expect(after).toBeNull();
});
