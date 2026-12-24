import { expect, test } from 'bun:test';
import { files } from '@heynixie/files';
import { createOutsideStorage } from '@heynixie/files/test-utils';
import { allowAll } from '@heynixie/kernel';
import type { ActionID, Clock, SubjectRef } from '@heynixie/kernel';
import { forgetAndReadTraces, startTestHost } from '@heynixie/kernel/test-utils';
import { sandboxes } from '@heynixie/sandboxes';
import { threads } from '@heynixie/threads';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { code } from '../code.ts';
import { createDesk } from '../test-utils/create-desk.ts';
import { createFakeCodeRuntime } from '../test-utils/create-fake-code-runtime.ts';
import { runFakeLines } from '../test-utils/run-fake-lines.ts';
import type { CodeInputPorts } from '../types.ts';

interface SetupOptions {
  readonly pickPorts?: (ports: Required<CodeInputPorts>) => CodeInputPorts;
  readonly asksBeforeCode?: boolean;
}

async function setupTest(options: SetupOptions = {}) {
  const fake = createFakeCodeRuntime(runFakeLines);
  const desk = createDesk();

  // The kernel opens private words to the user of the test host alone, who has this ID.
  const user = { id: 'owner', label: 'you' };
  const assistant = { id: 'assistant', label: 'the assistant' };

  const clock: Clock = {
    now: () => testHost.clock.now(),
    sleep: (durationMs, signal) => testHost.clock.sleep(durationMs, signal),
  };

  const coding = code({
    image: 'code-test',
    clock,
    threadID: 'conversation',
    onFailure: () => {},
    ...(options.pickPorts?.(desk.ports) ?? desk.ports),
  });

  const filing = files.create({
    storage: createOutsideStorage().storage,
    userID: user.id,
    threadType: 'threads.thread',
    scrubBytes: (bytes) => bytes,
    uploads: [],
  });

  const testHost = await startTestHost({
    features: [coding.feature, desk.feature],
    services: [
      filing,
      sandboxes.create({ runtime: fake.runtime, onFailure: () => {} }),
      threads.create({
        actorID: assistant.id,
        userID: user.id,
        operationsFor: () => ['code.run', 'desk.read'],
        isKindNamed: () => true,
        wakeLimit: { times: 1, tells: 'conversation' },
        giveFiles: filing.give,
      }),
    ],
    actors: [user, assistant],
    policy: (_wired, asked) =>
      options.asksBeforeCode === true && asked.operation === 'code.run'
        ? Promise.resolve({
            kind: 'ask',
            reason: { text: 'ask first', credits: [] },
            expiresAtMs: 9_000_000,
          })
        : allowAll(),
  });

  const inThread = (threadID: string, operations: readonly ('code.run' | 'desk.read')[]) =>
    testHost.host.capability(assistant, [...operations], {
      cause: [{ type: 'threads.thread', id: threadID }],
    });

  const you = testHost.host.capability(user, [
    'kernel.forget',
    'kernel.questions',
    'kernel.result',
    'files.open',
    'code.forget',
  ]);

  return {
    fake,
    skills: desk.skills,
    conversation: inThread('conversation', ['code.run', 'desk.read']),
    task: inThread('tasks/seeds', ['code.run', 'desk.read']),
    taskWithoutNotes: inThread('tasks/seeds', ['code.run']),
    write: (
      ...args: Parameters<typeof desk.write> extends [unknown, ...infer Rest] ? Rest : never
    ) => testHost.host.writePorts((wired) => desk.write(wired, ...args)),
    forget: (subject: SubjectRef) => you.act('kernel.forget', { subject }),
    forgetAndReadTraces: (subject: SubjectRef, words: string) =>
      forgetAndReadTraces(testHost, {
        words,
        forget: () => you.act('kernel.forget', { subject }),
      }),
    readCards: async () => {
      const listed = await you.act('kernel.questions', { state: 'open' });

      invariant(listed.kind === 'done', `the questions read ended ${listed.kind}`);

      return listed.value.map((question) => question.description);
    },
    readActionPayloads: (actionID: ActionID) => testHost.readActionPayloads(actionID),
    readResult: (actionID: ActionID, view: { readonly showPrivate?: true } = {}) =>
      you.act('kernel.result', { actionID, ...view }),
    openFile: (file: string) => you.actByName('files.open', { file }),
    forgetRun: (run: string) => you.actByName('code.forget', { run }),
  };
}

test('it copies the current body of a note into the work folder as markdown', async () => {
  const ctx = await setupTest();
  const noteID = await ctx.write('desk.note', '# Beds\nfrost on Friday', {});

  const result = await ctx.conversation.act('code.run', {
    language: 'bash',
    program: 'cat plan.md',
    files: [{ path: 'plan.md', noteID }],
  });

  expect(result).toMatchObject({
    kind: 'done',
    value: { stdout: { text: '# Beds\nfrost on Friday' }, isPrivate: false },
    sources: expect.arrayContaining([{ type: 'desk.note', id: noteID }]),
  });
});

test('it keeps the result of a code run that read a private note closed', async () => {
  const ctx = await setupTest();
  const noteID = await ctx.write('desk.note', 'a kite for the fair', { isPrivate: true });
  const openID = await ctx.write('desk.note', 'oats', {});

  const result = await ctx.conversation.act('code.run', {
    language: 'bash',
    program: 'cat gift.md',
    files: [
      { path: 'shopping.md', noteID: openID },
      { path: 'gift.md', noteID },
    ],
  });

  expect(result).toMatchObject({
    kind: 'done',
    value: { stdout: { text: 'a kite for the fair' }, isPrivate: true },
    isPrivate: true,
  });
});

test('it refuses a note file for a caller that does not hold the read of notes, before it creates a sandbox', async () => {
  const ctx = await setupTest();
  const noteID = await ctx.write('desk.note', 'frost', {});

  const result = await ctx.taskWithoutNotes.act('code.run', {
    language: 'bash',
    program: 'cat plan.md',
    files: [{ path: 'plan.md', noteID }],
  });

  expect({ result, made: ctx.fake.made }).toMatchObject({
    result: {
      kind: 'refused',
      refusal: { message: "You may not read notes, so plan.md can't be one. Leave it out." },
    },
    made: [],
  });
});

test('it refuses an unknown or forgotten note, before it creates a sandbox', async () => {
  const ctx = await setupTest();
  const noteID = await ctx.write('desk.note', 'frost', {});

  await ctx.forget({ type: 'desk.note', id: noteID });

  const run = (id: string) =>
    ctx.conversation.act('code.run', {
      language: 'bash',
      program: 'cat plan.md',
      files: [{ path: 'plan.md', noteID: id }],
    });

  const refused = {
    kind: 'refused',
    refusal: {
      message: 'No note you can read has the ID given for plan.md. It may have been forgotten.',
    },
  };

  expect({
    forgotten: await run(noteID),
    unknown: await run('no-such-note'),
    made: ctx.fake.made,
  }).toMatchObject({ forgotten: refused, unknown: refused, made: [] });
});

test('it copies the stored text of a page of the session into the work folder', async () => {
  const ctx = await setupTest();
  const pageID = await ctx.write('desk.page', 'first frost: 9 May', { threadID: 'conversation' });

  const result = await ctx.conversation.act('code.run', {
    language: 'bash',
    program: 'cat frost.txt',
    files: [{ path: 'frost.txt', pageID }],
  });

  expect(result).toMatchObject({
    kind: 'done',
    value: { stdout: { text: 'first frost: 9 May' } },
  });
});

test('it refuses a page that the session does not hold, before it creates a sandbox', async () => {
  const ctx = await setupTest();
  const pageID = await ctx.write('desk.page', 'first frost: 9 May', { threadID: 'conversation' });

  const result = await ctx.task.act('code.run', {
    language: 'bash',
    program: 'cat frost.txt',
    files: [{ path: 'frost.txt', pageID }],
  });

  expect({ result, made: ctx.fake.made }).toMatchObject({
    result: {
      kind: 'refused',
      refusal: {
        message: 'No page stored for you has the ID given for frost.txt. Fetch the page again.',
      },
    },
    made: [],
  });
});

test('it copies each input to the work folder and each skill to /skills', async () => {
  const ctx = await setupTest();
  const skillID = await ctx.write('desk.skill', 'charts', {});
  const noteID = await ctx.write('desk.note', 'beds', {});

  ctx.skills.set('garden-charts', {
    threadID: 'conversation',
    skill: {
      subject: { type: 'desk.skill', id: skillID },
      files: new Map([
        ['SKILL.md', 'Draw beds.'],
        ['colours/green.txt', 'moss'],
      ]),
    },
  });

  ctx.skills.set('screens:widgets', {
    threadID: 'conversation',
    skill: { subject: null, files: new Map([['SKILL.md', 'Small screens.']]) },
  });

  const result = await ctx.conversation.act('code.run', {
    language: 'bash',
    program: [
      'cat plan.md',
      'cat /skills/garden-charts/SKILL.md',
      'cat /skills/garden-charts/colours/green.txt',
      'cat /skills/screens:widgets/SKILL.md',
    ].join('\n'),
    files: [{ path: 'plan.md', noteID }],
    skills: ['garden-charts', 'screens:widgets'],
  });

  expect(result).toMatchObject({
    kind: 'done',
    value: { stdout: { text: 'bedsDraw beds.mossSmall screens.' } },
  });
});

test('it refuses a skill that the calling task has not pinned, before it creates a sandbox', async () => {
  const ctx = await setupTest();

  ctx.skills.set('garden-charts', {
    threadID: 'conversation',
    skill: { subject: null, files: new Map([['SKILL.md', 'Draw beds.']]) },
  });

  const result = await ctx.task.act('code.run', {
    language: 'bash',
    program: 'echo 1',
    skills: ['garden-charts'],
  });

  expect({ result, made: ctx.fake.made }).toMatchObject({
    result: {
      kind: 'refused',
      refusal: { message: 'No skill garden-charts is on your skill list.' },
    },
    made: [],
  });
});

test.each([['../../etc/passwd'], ['/etc/passwd'], ['colours//green.txt'], ['./SKILL.md']])(
  'it copies nothing in for a skill with a file at %s',
  async (path) => {
    const ctx = await setupTest();

    ctx.skills.set('garden-charts', {
      threadID: 'conversation',
      skill: { subject: null, files: new Map([[path, 'x']]) },
    });

    const result = await ctx.conversation.act('code.run', {
      language: 'bash',
      program: 'echo 1',
      skills: ['garden-charts'],
    });

    expect({ kind: result.kind, made: ctx.fake.made }).toStrictEqual({ kind: 'failed', made: [] });
  },
);

test('it keeps nothing from a code run whose note the user forgot while the program ran', async () => {
  const ctx = await setupTest();
  const noteID = await ctx.write('desk.note', 'frost-marker-7712', {});

  ctx.fake.gate.isHeld = true;

  const running = ctx.conversation.act('code.run', {
    language: 'bash',
    program: 'cat plan.md',
    files: [{ path: 'plan.md', noteID }],
  });

  await waitFor(() => {
    expect(ctx.fake.gate.waiting).toHaveLength(1);
  });

  await ctx.forget({ type: 'desk.note', id: noteID });

  ctx.fake.gate.waiting[0]?.resolve();

  const result = await running;

  expect(result).toStrictEqual({
    kind: 'failed',
    actionID: expect.any(String),
    reason: 'A forget came during this action, so nixie kept nothing from it.',
    isPrivate: true,
  });
});

test('it loses what a program printed of a note once the user forgets the note, and keeps the files it wrote', async () => {
  const ctx = await setupTest();
  const noteID = await ctx.write('desk.note', 'frost-marker-7712', {});

  const ran = await ctx.conversation.act('code.run', {
    language: 'bash',
    program: 'cat plan.md\nwrite out/chart.csv bars',
    files: [{ path: 'plan.md', noteID }],
  });

  invariant(ran.kind === 'done', `the run ended ${ran.kind}`);

  const [chart] = ran.value.files;

  invariant(chart !== undefined, 'the program wrote a file');

  const traces = await ctx.forgetAndReadTraces(
    { type: 'desk.note', id: noteID },
    'frost-marker-7712',
  );

  const opened = await ctx.openFile(chart.fileID);

  expect({ after: traces.after, opened: opened.kind }).toStrictEqual({ after: [], opened: 'done' });
});

test('it loses a stream kept whole once the user forgets the note it repeats, and keeps the program and its files', async () => {
  const ctx = await setupTest();
  const noteID = await ctx.write('desk.note', 'frost-marker-7712', {});

  const ran = await ctx.conversation.act('code.run', {
    language: 'bash',
    program: 'cat plan.md\nfill 40000\nwrite out/chart.csv bars',
    files: [{ path: 'plan.md', noteID }],
  });

  invariant(ran.kind === 'done', `the run ended ${ran.kind}`);

  const [chart] = ran.value.files;

  await ctx.forget({ type: 'desk.note', id: noteID });

  const stream = await ctx.openFile(ran.value.stdout.fileID ?? '');
  const file = await ctx.openFile(chart?.fileID ?? '');
  const payloads = await ctx.readActionPayloads(ran.actionID);

  expect({
    stream: stream.kind,
    file: file.kind,
    program: payloads.started?.kind,
    result: payloads.settled?.kind,
  }).toStrictEqual({ stream: 'refused', file: 'done', program: 'present', result: 'erased' });
});

test('it shows you what a code run printed before it exited with 1, when it read no note', async () => {
  const ctx = await setupTest();

  const ran = await ctx.conversation.act('code.run', {
    language: 'bash',
    program: 'echo no rain gauge\nexit 1',
  });

  invariant(ran.kind === 'done', `the run ended ${ran.kind}`);

  const read = await ctx.readResult(ran.actionID);

  expect(read).toMatchObject({
    kind: 'done',
    value: {
      input: { kind: 'present' },
      result: {
        kind: 'done',
        value: { exitCode: 1, stdout: { text: 'no rain gauge\n' }, isPrivate: false },
      },
    },
  });

  expect(read).not.toHaveProperty('value.result.isPrivate');
});

test('it opens to you, when you ask, what it closes of a refused code run', async () => {
  const ctx = await setupTest();

  const refused = await ctx.conversation.act('code.run', {
    language: 'bash',
    program: 'echo 1',
    skills: ['pruning'],
  });

  invariant('actionID' in refused, 'the refusal is recorded');

  const closed = await ctx.readResult(refused.actionID);
  const opened = await ctx.readResult(refused.actionID, { showPrivate: true });

  expect({ closed, opened }).toMatchObject({
    closed: { value: { input: { kind: 'private' } } },
    opened: {
      value: {
        input: { kind: 'present', value: { program: 'echo 1' } },
        result: {
          kind: 'refused',
          refusal: { message: 'No skill pruning is on your skill list.' },
        },
      },
    },
  });
});

test('it opens to you, when you ask, what a code run printed of a private note', async () => {
  const ctx = await setupTest();
  const noteID = await ctx.write('desk.note', 'a kite for the fair', { isPrivate: true });

  const ran = await ctx.conversation.act('code.run', {
    language: 'bash',
    program: 'cat gift.md',
    files: [{ path: 'gift.md', noteID }],
  });

  invariant(ran.kind === 'done', `the run ended ${ran.kind}`);

  const closed = await ctx.readResult(ran.actionID);
  const opened = await ctx.readResult(ran.actionID, { showPrivate: true });

  expect(JSON.stringify(closed)).not.toInclude('a kite for the fair');

  expect(opened).toMatchObject({
    value: { result: { kind: 'done', value: { stdout: { text: 'a kite for the fair' } } } },
  });
});

test('it keeps the full copy of what a private code run printed once you forget its action alone, and names no code run until you open the result', async () => {
  const ctx = await setupTest();
  const noteID = await ctx.write('desk.note', 'a kite for the fair', { isPrivate: true });

  const ran = await ctx.conversation.act('code.run', {
    language: 'bash',
    program: 'cat gift.md\nfill 40000',
    files: [{ path: 'gift.md', noteID }],
  });

  invariant(ran.kind === 'done', `the run ended ${ran.kind}`);

  const closed = await ctx.readResult(ran.actionID);

  await ctx.forget({ type: 'kernel.action', id: ran.actionID });

  const copy = await ctx.openFile(ran.value.stdout.fileID ?? '');

  expect({
    closed,
    namesRun: JSON.stringify(closed).includes(ran.value.run),
    copy: copy.kind,
  }).toMatchObject({
    closed: { value: { result: { isPrivate: true } } },
    namesRun: false,
    copy: 'done',
  });
});

test('it takes the full copy of what a private code run printed once you open the result and forget the code run it names', async () => {
  const ctx = await setupTest();
  const noteID = await ctx.write('desk.note', 'a kite for the fair', { isPrivate: true });

  const ran = await ctx.conversation.act('code.run', {
    language: 'bash',
    program: 'cat gift.md\nfill 40000',
    files: [{ path: 'gift.md', noteID }],
  });

  invariant(ran.kind === 'done', `the run ended ${ran.kind}`);

  const opened = await ctx.readResult(ran.actionID, { showPrivate: true });
  const forgotten = await ctx.forgetRun(ran.value.run);
  const copy = await ctx.openFile(ran.value.stdout.fileID ?? '');
  const payloads = await ctx.readActionPayloads(ran.actionID);

  expect({
    opened,
    forgotten: forgotten.kind,
    copy: copy.kind,
    program: payloads.started?.kind,
    result: payloads.settled?.kind,
  }).toMatchObject({
    opened: { value: { result: { kind: 'done', value: { kind: 'ran', run: ran.value.run } } } },
    forgotten: 'done',
    copy: 'refused',
    program: 'erased',
    result: 'erased',
  });
});

test('it leaves a refused code run open to you where nothing lends notes', async () => {
  const ctx = await setupTest({ pickPorts: (ports) => ({ readSkill: ports.readSkill }) });

  const result = await ctx.conversation.act('code.run', {
    language: 'bash',
    program: 'echo 1',
    skills: ['pruning'],
  });

  expect(result).toStrictEqual({
    kind: 'refused',
    actionID: expect.any(String),
    refusal: { kind: 'refused', message: 'No skill pruning is on your skill list.' },
  });
});

test('it names a note, a page and each skill on the card, by kind and never by title', async () => {
  const ctx = await setupTest({ asksBeforeCode: true });
  const noteID = await ctx.write('desk.note', 'Gift ideas', {});
  const pageID = await ctx.write('desk.page', 'first frost: 9 May', { threadID: 'conversation' });

  for (const name of ['garden-charts', 'pruning']) {
    ctx.skills.set(name, {
      threadID: 'conversation',
      skill: { subject: null, files: new Map([['SKILL.md', 'Draw beds.']]) },
    });
  }

  await ctx.conversation.act('code.run', {
    language: 'bash',
    program: 'echo 1',
    files: [
      { path: 'plan.md', noteID },
      { path: 'frost.txt', pageID },
    ],
    skills: ['garden-charts', 'pruning'],
  });

  await ctx.conversation.act('code.run', { language: 'bash', program: 'echo 2' });

  const cards = await ctx.readCards();

  expect({ cards, words: JSON.stringify(cards).includes('Gift ideas') }).toMatchObject({
    cards: [
      {
        value: {
          fields: expect.arrayContaining([
            { label: 'Input file plan.md', value: 'a note' },
            { label: 'Input file frost.txt', value: 'a page it fetched' },
            { label: 'Skills', value: 'garden-charts, pruning, read-only' },
          ]),
        },
      },
      {
        value: {
          fields: expect.arrayContaining([
            { label: 'Input files', value: 'none' },
            { label: 'Skills', value: 'none' },
          ]),
        },
      },
    ],
    words: false,
  });
});

test('it asks nobody about a code run that names a note it cannot read', async () => {
  const ctx = await setupTest({ asksBeforeCode: true });

  const result = await ctx.conversation.act('code.run', {
    language: 'bash',
    program: 'echo 1',
    files: [{ path: 'plan.md', noteID: 'no-such-note' }],
  });

  expect({ kind: result.kind, cards: await ctx.readCards() }).toStrictEqual({
    kind: 'refused',
    cards: [],
  });
});
