import { expect, onTestFinished, spyOn, test } from 'bun:test';
import { withWriteTransaction, writeRecords } from '@heynixie/log/records';
import { writeReminderVersion } from '@heynixie/reminders';
import { z } from 'zod';
import { buildMockTaskMessageView } from '../test-utils/build-mock-task-message-view';
import { startTestTasks } from '../test-utils/start-test-tasks';
import { readTurnBatch } from '../turn/read-turn-batch';
import { readInboxMessages } from './read-inbox-messages';

async function setupTest() {
  const tasks = await startTestTasks({ recordsAtMs: Date.parse('2027-03-09T03:00:00Z') });

  return {
    log: tasks.context.log,
    clock: tasks.clock,
    context: tasks.context,
    buildSettled: (shortID: string, outcome: 'approved' | 'declined') => ({
      kind: 'proposals.settled' as const,
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'task-a',
      payload: {
        proposalID: shortID,
        shortID,
        family: 'skill',
        outcome,
        answeredBy: 'owner',
        usedBy: null,
        detail: null,
        task: null,
        replaced: null,
        byProposer: false,
      },
    }),
    writeVersion: (hash: string, version: Parameters<typeof writeReminderVersion>[2]) =>
      withWriteTransaction(tasks.writer, (tx) => writeReminderVersion(tx, hash, version)),
    buildFirePayload: (overrides: Record<string, unknown>) => ({
      definitionID: 'call-the-dentist',
      definitionHash: 'hash-1',
      source: 'at',
      dedupeKey: 'key-1',
      kind: 'at',
      scheduledFor: '2027-03-09T03:00:00.000Z',
      firedAt: '2027-03-09T03:00:00.000Z',
      isCatchUp: false,
      skipped: [],
      skippedCount: 0,
      ...overrides,
    }),
  };
}

test('it reads each record with the images its attachments hold', async () => {
  const ctx = await setupTest();

  const records = await writeRecords(ctx.log, [
    {
      kind: 'owner_message',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: { images: [{ mediaType: 'image/png' }, { mediaType: 'image/jpeg' }] },
      erasable: { text: 'Two shelf layouts.' },
      attachments: [new Uint8Array([0x89, 0x50, 0x4e, 0x47]), new Uint8Array([0xff, 0xd8])],
    },
    {
      kind: 'owner_message',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      erasable: { text: 'No pictures this time.' },
    },
  ]);

  const read = await readInboxMessages(ctx.context, records, {
    times: { defaultZone: 'Australia/Sydney', now: new Date('2026-10-13T05:00:00Z') },
    view: buildMockTaskMessageView(),
    imageBudget: { bytes: 1024, count: 100 },
  });

  const messages = read.messages;

  expect(messages).toStrictEqual([
    {
      uuid: expect.toBeString(),
      text: expect.toInclude('Two shelf layouts.'),
      images: [
        { marker: expect.toInclude('n="1"'), mediaType: 'image/png', data: 'iVBORw==' },
        { marker: expect.toInclude('n="2"'), mediaType: 'image/jpeg', data: '/9g=' },
      ],
    },
    { uuid: expect.toBeString(), text: expect.toInclude('No pictures this time.') },
  ]);
});

test('it stops before the record whose images would pass the budget', async () => {
  const ctx = await setupTest();

  const records = await writeRecords(ctx.log, [
    {
      kind: 'owner_message',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: { images: [{ mediaType: 'image/png' }] },
      erasable: { text: 'The first plan.' },
      attachments: [new Uint8Array(6).fill(1)],
    },
    {
      kind: 'owner_message',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: { images: [{ mediaType: 'image/png' }] },
      erasable: { text: 'The second plan.' },
      attachments: [new Uint8Array(6).fill(2)],
    },
  ]);

  const read = await readInboxMessages(ctx.context, records, {
    times: { defaultZone: 'Australia/Sydney', now: new Date('2026-10-13T05:00:00Z') },
    view: buildMockTaskMessageView(),
    imageBudget: { bytes: 12, count: 100 },
  });

  const messages = read.messages;

  expect(messages.map((message) => message.text)).toStrictEqual([
    expect.toInclude('The first plan.'),
  ]);
});

test('it stops before the record whose images would pass the count, however few their bytes', async () => {
  const ctx = await setupTest();

  const records = await writeRecords(ctx.log, [
    {
      kind: 'owner_message',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: { images: [{ mediaType: 'image/png' }, { mediaType: 'image/png' }] },
      erasable: { text: 'The first two plans.' },
      attachments: [new Uint8Array(6).fill(1), new Uint8Array(6).fill(2)],
    },
    {
      kind: 'owner_message',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: { images: [{ mediaType: 'image/png' }] },
      erasable: { text: 'The third plan.' },
      attachments: [new Uint8Array(6).fill(3)],
    },
  ]);

  const read = await readInboxMessages(ctx.context, records, {
    times: { defaultZone: 'Australia/Sydney', now: new Date('2026-10-13T05:00:00Z') },
    view: buildMockTaskMessageView(),
    imageBudget: { bytes: 1024, count: 2 },
  });

  const messages = read.messages;

  expect(messages.map((message) => message.text)).toStrictEqual([
    expect.toInclude('The first two plans.'),
  ]);
});

test('it reads a record with no images past a budget the images before it spent', async () => {
  const ctx = await setupTest();

  const records = await writeRecords(ctx.log, [
    {
      kind: 'owner_message',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: { images: [{ mediaType: 'image/png' }] },
      erasable: { text: 'The first plan.' },
      attachments: [new Uint8Array(6).fill(1)],
    },
    {
      kind: 'owner_message',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      erasable: { text: 'What do you think?' },
    },
  ]);

  const read = await readInboxMessages(ctx.context, records, {
    times: { defaultZone: 'Australia/Sydney', now: new Date('2026-10-13T05:00:00Z') },
    view: buildMockTaskMessageView(),
    imageBudget: { bytes: 4, count: 100 },
  });

  const messages = read.messages;

  expect(messages.map((message) => message.text)).toStrictEqual([
    expect.toInclude('The first plan.'),
    expect.toInclude('What do you think?'),
  ]);
});

test('it reads the first record whatever its images, so a large message still reaches the model', async () => {
  const ctx = await setupTest();

  const records = await writeRecords(ctx.log, [
    {
      kind: 'owner_message',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: { images: [{ mediaType: 'image/png' }] },
      erasable: { text: 'A large plan.' },
      attachments: [new Uint8Array(30).fill(1)],
    },
  ]);

  const read = await readInboxMessages(ctx.context, records, {
    times: { defaultZone: 'Australia/Sydney', now: new Date('2026-10-13T05:00:00Z') },
    view: buildMockTaskMessageView(),
    imageBudget: { bytes: 0, count: 0 },
  });

  const messages = read.messages;

  expect(messages).toHaveLength(1);
});

test('it passes over a record of a kind no module registers and keeps the records around it', async () => {
  const ctx = await setupTest();

  const records = await writeRecords(ctx.log, [
    {
      kind: 'owner_message',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      erasable: { text: 'Before.' },
    },
    {
      kind: 'harbour.unknown_kind',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: { tide: 'high' },
    },
    {
      kind: 'owner_message',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      erasable: { text: 'After.' },
    },
  ]);

  const read = await readInboxMessages(ctx.context, records, {
    times: { defaultZone: 'Australia/Sydney', now: new Date('2026-10-13T05:00:00Z') },
    view: buildMockTaskMessageView(),
    imageBudget: { bytes: 1024, count: 100 },
  });

  const messages = read.messages;

  expect(messages.map((message) => message.text)).toStrictEqual([
    expect.stringContaining('Before.'),
    expect.stringContaining('After.'),
  ]);
});

test.each([
  ['the note of the pinned version', 'hash-1', 'Call the dentist about the crown.'],
  ['a note for a version that is no longer stored', 'hash-gone', 'no longer stored'],
])(
  'it reads a fire on the conversation thread as a reminder with %s',
  async (_name, hash, text) => {
    const ctx = await setupTest();

    await ctx.writeVersion('hash-1', {
      name: 'Dentist',
      note: 'Call the dentist about the crown.',
      trigger: { at: '2027-03-09T14:00:00+11:00' },
    });

    const records = await writeRecords(ctx.log, [
      {
        kind: 'trigger.fired',
        definitions: { snapshotHash: 'sha256:test' },
        thread: 'conversation',
        payload: ctx.buildFirePayload({ definitionHash: hash }),
      },
    ]);

    const read = await readInboxMessages(ctx.context, records, {
      times: { defaultZone: 'Australia/Sydney', now: new Date('2027-03-09T03:00:30Z') },
      view: buildMockTaskMessageView(),
      imageBudget: { bytes: 1024, count: 100 },
    });

    const messages = read.messages;

    expect(messages).toStrictEqual([
      {
        uuid: expect.toBeString(),
        text: expect.stringContaining(`type="reminder"`),
      },
    ]);

    expect(messages[0]?.text).toInclude(text);
    expect(messages[0]?.text).toInclude('It was set for Tue 9 Mar, 14:00, Sydney.');
  },
);

test.each([
  ['a poll fire on the conversation thread', 'conversation', { kind: 'poll', polled: [1] }],
  ['a fire of an unknown kind', 'conversation', { kind: 'webhook' }],
])('it keeps the fallback line for %s', async (_name, thread, overrides) => {
  const ctx = await setupTest();

  const records = await writeRecords(ctx.log, [
    {
      kind: 'trigger.fired',
      definitions: { snapshotHash: 'sha256:test' },
      thread,
      payload: ctx.buildFirePayload(overrides),
    },
  ]);

  const read = await readInboxMessages(ctx.context, records, {
    times: { defaultZone: 'Australia/Sydney', now: new Date('2027-03-09T03:00:30Z') },
    view: buildMockTaskMessageView(),
    imageBudget: { bytes: 1024, count: 100 },
  });

  const messages = read.messages;

  expect(messages[0]?.text).toStartWith('A trigger.fired record arrived:');
});

test('it renders no message for a fire on the thread of a task, and takes its record as silent', async () => {
  const ctx = await setupTest();

  const records = await writeRecords(ctx.log, [
    {
      kind: 'trigger.fired',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'water-the-tomatoes',
      payload: ctx.buildFirePayload({}),
    },
    {
      kind: 'owner_message',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'water-the-tomatoes',
      erasable: { text: 'Start with the greenhouse.' },
    },
  ]);

  const read = await readInboxMessages(ctx.context, records, {
    times: { defaultZone: 'Australia/Sydney', now: new Date('2027-03-09T03:00:30Z') },
    view: buildMockTaskMessageView(),
    imageBudget: { bytes: 1024, count: 100 },
  });

  expect(read.records).toStrictEqual(records);
  expect(read.silent).toStrictEqual(records.slice(0, 1));

  expect(read.messages).toStrictEqual([
    { uuid: expect.toBeString(), text: expect.toInclude('Start with the greenhouse.') },
  ]);
});

test('it renders no message for an approval that queued an action, and takes its record as silent', async () => {
  const ctx = await setupTest();

  const records = await writeRecords(ctx.log, [
    {
      kind: 'policy.action_answered',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: {
        proposalID: 'b-uuid',
        shortID: 'k3vq8m2xpa',
        answer: 'approved',
        actionID: 'b-uuid',
      },
    },
    {
      kind: 'task.wake',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: { at: 1, actionID: 'b-uuid' },
    },
  ]);

  const read = await readInboxMessages(ctx.context, records, {
    times: { defaultZone: 'Australia/Sydney', now: new Date('2027-03-09T03:30:00Z') },
    view: buildMockTaskMessageView(),
    imageBudget: { bytes: 1024, count: 100 },
  });

  expect(read).toStrictEqual({ records, messages: [], silent: records, leftOut: [] });
});

test('it names the approval time and the command output in the message of an approved action that settled done', async () => {
  const ctx = await setupTest();

  await writeRecords(ctx.log, [
    {
      kind: 'policy.action_answered',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: {
        proposalID: 'b-uuid',
        shortID: 'k3vq8m2xpa',
        answer: 'approved',
        actionID: 'b-uuid',
      },
    },
  ]);

  ctx.clock.advance(5 * 60_000);

  const records = await writeRecords(ctx.log, [
    {
      kind: 'action.outcome',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: {
        actionID: 'b-uuid',
        tool: 'computer.run',
        status: 'done',
        attempt: 1,
        reason: null,
      },
      erasable: {
        result: {
          exitCode: 2,
          stdout: 'tide-table.csv\n',
          stderr: 'ls: cannot access harbour: No such file\n',
          isStdoutCut: false,
          isStderrCut: false,
          seconds: 0.4,
          isDiskNew: false,
        },
      },
    },
  ]);

  const read = await readInboxMessages(ctx.context, records, {
    times: { defaultZone: 'Australia/Sydney', now: new Date('2027-03-09T03:30:00Z') },
    view: buildMockTaskMessageView(),
    imageBudget: { bytes: 1024, count: 100 },
  });

  expect(read.messages).toStrictEqual([
    {
      uuid: expect.toBeString(),
      text: expect.toSatisfy(
        (text: string) =>
          text.includes('Approved Tue 9 Mar, 14:00, Sydney.') &&
          text.includes('<tool-result source="untrusted"') &&
          text.includes(
            String.raw`{"exitCode":2,"stdout":"tide-table.csv\n","stderr":"ls: cannot access harbour: No such file\n","isStdoutCut":false,"isStderrCut":false,"seconds":0.4,"isDiskNew":false}`,
          ),
      ),
    },
  ]);
});

test('it sends the picture an approved action settled done with beside its result', async () => {
  const ctx = await setupTest();

  const picture = new Uint8Array([137, 80, 78, 71]);

  const records = await writeRecords(ctx.log, [
    {
      kind: 'action.outcome',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: {
        actionID: 'b-uuid',
        tool: 'computer.screen_click',
        status: 'done',
        attempt: 1,
        reason: null,
      },
      erasable: {
        result: { focus: { kind: 'terminal' }, isWatched: false },
        imageTypes: ['image/png'],
      },
      attachments: [picture],
    },
  ]);

  const read = await readInboxMessages(ctx.context, records, {
    times: { defaultZone: 'Australia/Sydney', now: new Date('2027-03-09T03:30:00Z') },
    view: buildMockTaskMessageView(),
    imageBudget: { bytes: 1024, count: 100 },
  });

  expect(read.messages).toStrictEqual([
    {
      uuid: expect.toBeString(),
      text: expect.toSatisfy(
        (text: string) =>
          text.includes('{"focus":{"kind":"terminal"},"isWatched":false}') &&
          text.includes('<tool-image id='),
      ),
      images: [
        {
          marker: expect.toStartWith('<tool-image id='),
          mediaType: 'image/png',
          data: picture.toBase64(),
        },
      ],
    },
  ]);
});

test('it opens only the pictures of a type a model input carries in the result of an action settled done', async () => {
  const ctx = await setupTest();

  const picture = new Uint8Array([137, 80, 78, 71]);

  const records = await writeRecords(ctx.log, [
    {
      kind: 'action.outcome',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: {
        actionID: 'b-uuid',
        tool: 'computer.screen_click',
        status: 'done',
        attempt: 1,
        reason: null,
      },
      erasable: {
        result: { focus: { kind: 'terminal' }, isWatched: false },
        imageTypes: ['image/png', 'image/tiff'],
      },
      attachments: [picture, new Uint8Array(200_000).fill(9)],
    },
  ]);

  const decrypt = spyOn(crypto.subtle, 'decrypt');

  onTestFinished(() => {
    decrypt.mockRestore();
  });

  const read = await readInboxMessages(ctx.context, records, {
    times: { defaultZone: 'Australia/Sydney', now: new Date('2027-03-09T03:30:00Z') },
    view: buildMockTaskMessageView(),
    imageBudget: { bytes: 1024, count: 100 },
  });

  // an attachment's sealed bytes name its position after the key's ID, and an erasable's do not
  const opened = decrypt.mock.calls.filter(([algorithm]) => {
    const parsed = z.object({ additionalData: z.instanceof(Uint8Array) }).safeParse(algorithm);

    return parsed.success && /#\d+$/u.test(new TextDecoder().decode(parsed.data.additionalData));
  });

  expect({
    opened: opened.length,
    images: read.messages.flatMap((message) => message.images ?? []),
  }).toStrictEqual({
    opened: 1,
    images: [
      {
        marker: expect.toStartWith('<tool-image id='),
        mediaType: 'image/png',
        data: picture.toBase64(),
      },
    ],
  });
});

test('it leaves out the pictures of an action settled done whose pictures alone pass the budget, keeping a marker for each', async () => {
  const ctx = await setupTest();

  const records = await writeRecords(ctx.log, [
    {
      kind: 'action.outcome',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: {
        actionID: 'b-uuid',
        tool: 'computer.screen_click',
        status: 'done',
        attempt: 1,
        reason: null,
      },
      erasable: {
        result: { focus: { kind: 'terminal' }, isWatched: false },
        imageTypes: ['image/png', 'image/png'],
      },
      attachments: [new Uint8Array([137, 80, 78, 71]), new Uint8Array([137, 80, 78, 72])],
    },
  ]);

  const read = await readInboxMessages(ctx.context, records, {
    times: { defaultZone: 'Australia/Sydney', now: new Date('2027-03-09T03:30:00Z') },
    view: buildMockTaskMessageView(),
    imageBudget: { bytes: 1024, count: 1 },
    isOversizedLeftOut: true,
  });

  expect({
    leftOut: read.leftOut,
    images: read.messages.flatMap((message) => message.images ?? []),
  }).toStrictEqual({
    leftOut: [0],
    images: [
      { marker: expect.toStartWith('<tool-image id='), mediaType: 'image/png', data: '' },
      { marker: expect.toStartWith('<tool-image id='), mediaType: 'image/png', data: '' },
    ],
  });
});

test('it names the approval time and the reason in the message of an approved action that failed', async () => {
  const ctx = await setupTest();

  await writeRecords(ctx.log, [
    {
      kind: 'policy.action_answered',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: {
        proposalID: 'b-uuid',
        shortID: 'k3vq8m2xpa',
        answer: 'approved',
        actionID: 'b-uuid',
      },
    },
  ]);

  ctx.clock.advance(60_000);

  const records = await writeRecords(ctx.log, [
    {
      kind: 'action.outcome',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: {
        actionID: 'b-uuid',
        tool: 'computer.click',
        status: 'failed',
        attempt: 1,
        reason: 'refused',
      },
      erasable: { message: 'there is no tab t2; open the page again' },
    },
  ]);

  const read = await readInboxMessages(ctx.context, records, {
    times: { defaultZone: 'Australia/Sydney', now: new Date('2027-03-09T03:30:00Z') },
    view: buildMockTaskMessageView(),
    imageBudget: { bytes: 1024, count: 100 },
  });

  expect(read.messages).toStrictEqual([
    {
      uuid: expect.toBeString(),
      text: expect.toSatisfy(
        (text: string) =>
          text.includes('Approved Tue 9 Mar, 14:00, Sydney.') &&
          text.includes('The call `computer.click` (`b-uuid`) failed') &&
          text.includes('there is no tab t2; open the page again'),
      ),
    },
  ]);
});

test('it renders a decline as a message with its reason', async () => {
  const ctx = await setupTest();

  const records = await writeRecords(ctx.log, [
    {
      kind: 'policy.action_answered',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: { proposalID: 'b-uuid', shortID: 'k3vq8m2xpa', answer: 'declined' },
      erasable: { reason: 'Not the harbour page.' },
    },
  ]);

  const read = await readInboxMessages(ctx.context, records, {
    times: { defaultZone: 'Australia/Sydney', now: new Date('2027-03-09T03:30:00Z') },
    view: buildMockTaskMessageView(),
    imageBudget: { bytes: 1024, count: 100 },
  });

  expect(read.messages).toStrictEqual([
    {
      uuid: expect.toBeString(),
      text: expect.toInclude('Declined `k3vq8m2xpa`. Not the harbour page.'),
    },
  ]);
});

test('it reads 2 settlements that land before a task wake as one message with a line each', async () => {
  const ctx = await setupTest();

  const records = await writeRecords(ctx.log, [
    ctx.buildSettled('k3x9m2p7qa', 'approved'),
    ctx.buildSettled('w7tn4c9rhz', 'declined'),
  ]);

  const turn = await readTurnBatch(ctx.context, records, {
    times: { defaultZone: 'Australia/Sydney', now: new Date('2026-10-13T05:00:00Z') },
    view: buildMockTaskMessageView(),
    imageBudget: { bytes: 1024, count: 100 },
  });

  expect([turn.records.length, turn.messages.length]).toStrictEqual([2, 1]);
  expect(turn.messages[0]?.text).toInclude('k3x9m2p7qa');
  expect(turn.messages[0]?.text).toInclude('w7tn4c9rhz');
});

test('it reads settlements around an owner message as one note and leaves the later ones to the host to acknowledge', async () => {
  const ctx = await setupTest();

  const records = await writeRecords(ctx.log, [
    ctx.buildSettled('k3x9m2p7qa', 'approved'),
    {
      kind: 'owner_message',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'task-a',
      erasable: { text: 'Carry on with the shelf.' },
    },
    ctx.buildSettled('w7tn4c9rhz', 'declined'),
  ]);

  const turn = await readTurnBatch(ctx.context, records, {
    times: { defaultZone: 'Australia/Sydney', now: new Date('2026-10-13T05:00:00Z') },
    view: buildMockTaskMessageView(),
    imageBudget: { bytes: 1024, count: 100 },
  });

  expect(turn.records.map((record) => record.sequence)).toStrictEqual(
    records.map((record) => record.sequence),
  );

  expect(turn.messages).toHaveLength(2);
  expect(turn.messages[0]?.text).toInclude('k3x9m2p7qa');
  expect(turn.messages[0]?.text).toInclude('w7tn4c9rhz');
  expect(turn.messages[1]?.text).toInclude('Carry on with the shelf.');

  expect(turn.silent.map((record) => record.sequence)).toStrictEqual(
    records.slice(-1).map((record) => record.sequence),
  );
});

test('it takes the approval that queued a coding spawn without showing an intermediate result', async () => {
  const ctx = await setupTest();

  const records = await writeRecords(ctx.log, [
    {
      kind: 'action.outcome',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: {
        actionID: 'a1',
        tool: 'coding.start',
        status: 'done',
        attempt: 1,
        reason: null,
        resultSequence: 7,
        isIntermediate: true,
      },
      erasable: {},
    },
  ]);

  const read = await readInboxMessages(ctx.context, records, {
    times: { defaultZone: 'Australia/Sydney', now: new Date('2026-10-13T05:00:00Z') },
    view: buildMockTaskMessageView(),
    imageBudget: { bytes: 1024, count: 100 },
  });

  expect(read.messages).toStrictEqual([]);
  expect(read.silent).toStrictEqual(records);
});
