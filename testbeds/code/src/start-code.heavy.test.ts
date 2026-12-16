import { expect, onTestFinished, test } from 'bun:test';
import { TEST_IMAGE } from '@heynixie/sandbox/test-utils';
import { waitFor } from '@zgeoff/testing';
import { startCode } from './start-code.ts';

const hasPythonImage =
  Bun.spawnSync(['docker', 'image', 'inspect', 'nixie-code-v1:local']).exitCode === 0;

async function setupTest(image = TEST_IMAGE) {
  const code = await startCode(image);

  onTestFinished(() => code.stop());

  return code;
}

test('it runs a program, returns what it printed, and stores each file it wrote sealed', async () => {
  const ctx = await setupTest();

  const result = await ctx.assistant().call('code.run', {
    language: 'bash',
    program: 'echo marigold-stdout; printf "parsnip,4" > out/harvest.csv',
  });

  expect(result).toStrictEqual({
    kind: 'done',
    value: {
      kind: 'ran',
      run: expect.any(String),
      exitCode: 0,
      signal: null,
      stdout: 'marigold-stdout\n',
      stderr: '',
      limit: null,
      files: [
        { file: expect.any(String), path: 'out/harvest.csv', bytes: 9, mediaType: 'text/csv' },
      ],
    },
  });

  expect(ctx.readStoreText()).not.toMatch(/marigold-stdout|parsnip,4|harvest\.csv/u);
});

test('it copies a file of an earlier run into a later run of the same caller', async () => {
  const ctx = await setupTest();

  const first = await ctx.assistant().call('code.run', {
    language: 'bash',
    program: 'printf "turnip,7" > out/roots.csv',
  });

  const file =
    first.kind === 'done' && first.value.kind === 'ran' ? first.value.files[0]?.file : '';

  const second = await ctx.assistant().call('code.run', {
    language: 'typescript',
    program: "console.log(await Bun.file('data/roots.csv').text());",
    files: [{ path: 'data/roots.csv', file: file ?? '' }],
  });

  expect(second).toMatchObject({ kind: 'done', value: { kind: 'ran', stdout: 'turnip,7\n' } });
});

test("it refuses a task a file of the conversation's, and of another task's", async () => {
  const ctx = await setupTest();

  const made = await ctx.assistant({ taskID: 'weekly-harvest' }).call('code.run', {
    language: 'bash',
    program: 'printf "leek" > out/a.txt',
  });

  const file = made.kind === 'done' && made.value.kind === 'ran' ? made.value.files[0]?.file : '';

  const input = {
    language: 'bash',
    program: 'cat a.txt',
    files: [{ path: 'a.txt', file: file ?? '' }],
  } as const;

  const fromConversation = await ctx.assistant().call('code.run', input);
  const fromOtherTask = await ctx.assistant({ taskID: 'seed-order' }).call('code.run', input);

  expect([fromConversation, fromOtherTask]).toStrictEqual([
    {
      kind: 'done',
      value: {
        kind: 'refused',
        message: `No file ${file ?? ''} belongs to this conversation or task.`,
      },
    },
    {
      kind: 'done',
      value: {
        kind: 'refused',
        message: `No file ${file ?? ''} belongs to this conversation or task.`,
      },
    },
  ]);
});

test('it keeps nothing from a run whose input file a forget erased between its prepare and commit', async () => {
  const ctx = await setupTest();

  const first = await ctx.assistant().call('code.run', {
    language: 'bash',
    program: 'printf "kale" > out/greens.txt',
  });

  const made = first.kind === 'done' && first.value.kind === 'ran' ? first.value : null;

  ctx.gate.isHeld = true;

  const running = ctx.assistant().call('code.run', {
    language: 'bash',
    program: 'cat greens.txt; printf "copy" > out/copy.txt',
    files: [{ path: 'greens.txt', file: made?.files[0]?.file ?? '' }],
  });

  await waitFor(() => {
    expect(ctx.gate.waiting).toHaveLength(1);
  });

  await ctx.owner().call('code.forget', { run: made?.run ?? '' });

  ctx.gate.waiting[0]?.resolve();

  const result = await running;

  expect({
    result,
    runs: ctx.readHistory().filter((event) => event.kind === 'code.ran').length,
  }).toStrictEqual({
    result: {
      kind: 'done',
      value: {
        kind: 'refused',
        message: `The file ${made?.files[0]?.file ?? ''} was forgotten during the run, so nixie kept nothing from it.`,
      },
    },
    runs: 1,
  });
});

test("it shows the conversation a task's file only once the task sends it", async () => {
  const ctx = await setupTest();

  const task = ctx.assistant({ taskID: 'weekly-harvest' });

  const made = await task.call('code.run', {
    language: 'bash',
    program: 'printf "beet" > out/beet.txt',
  });

  const file =
    made.kind === 'done' && made.value.kind === 'ran' ? (made.value.files[0]?.file ?? '') : '';

  const before = await ctx.owner().call('code.read-file', { file });

  await task.call('code.send-file', { file, caption: 'The beet count' });

  const after = await ctx.owner().call('code.read-file', { file });
  const messages = await ctx.owner().call('conversation.read', {});

  expect({ before, after, messages }).toStrictEqual({
    before: { kind: 'done', value: { kind: 'not-found' } },
    after: {
      kind: 'done',
      value: { kind: 'file', name: 'beet.txt', mediaType: 'text/plain', content: btoa('beet') },
    },
    messages: {
      kind: 'done',
      value: [
        {
          messageID: expect.any(String),
          atMs: expect.any(Number),
          author: { kind: 'sender', sender: 'code' },
          state: 'present',
          text: 'The beet count',
          file: { file, name: 'beet.txt', bytes: 4, mediaType: 'text/plain' },
        },
      ],
    },
  });
});

test('it erases a run and its sends when the owner forgets it, and a rebuild brings neither back', async () => {
  const ctx = await setupTest();

  const made = await ctx.assistant().call('code.run', {
    language: 'bash',
    program: 'printf "chard" > out/chard.txt',
  });

  const ran = made.kind === 'done' && made.value.kind === 'ran' ? made.value : null;
  const file = ran?.files[0]?.file ?? '';

  await ctx.assistant().call('code.send-file', { file });
  await ctx.owner().call('code.forget', { run: ran?.run ?? '' });
  await ctx.rebuild();

  const read = await ctx.owner().call('code.read-file', { file });
  const forgetAgain = await ctx.owner().call('code.forget', { run: ran?.run ?? '' });
  const messages = await ctx.owner().call('conversation.read', {});

  expect({
    read,
    forgetAgain,
    messages,
    erased: ctx
      .readHistory()
      .filter((event) => event.kind.startsWith('code.'))
      .map((event) => [event.kind, event.payload.kind]),
  }).toStrictEqual({
    read: { kind: 'done', value: { kind: 'not-found' } },
    forgetAgain: { kind: 'done', value: { kind: 'not-found' } },
    messages: {
      kind: 'done',
      value: [
        {
          messageID: expect.any(String),
          atMs: expect.any(Number),
          author: { kind: 'sender', sender: 'code' },
          state: 'forgotten',
        },
      ],
    },
    erased: [
      ['code.ran', 'erased'],
      ['code.file-sent', 'erased'],
    ],
  });
});

test('it gives each run a sandbox of its own, and destroys it before it answers', async () => {
  const ctx = await setupTest();

  await ctx.assistant().call('code.run', { language: 'bash', program: 'true' });
  await ctx.assistant().call('code.run', { language: 'bash', program: 'true' });

  const left = Bun.spawnSync([
    'docker',
    'ps',
    '-aq',
    '--filter',
    'label=nixie.sandbox.owner=code-run',
  ]);

  expect({
    created: new Set(ctx.created).size,
    left: left.stdout.toString().trim(),
  }).toStrictEqual({ created: 2, left: '' });
});

test('it refuses a third run while two are in progress, and creates no sandbox for it', async () => {
  const ctx = await setupTest();

  ctx.gate.isHeld = true;

  const first = ctx.assistant().call('code.run', { language: 'bash', program: 'true' });
  const second = ctx.assistant().call('code.run', { language: 'bash', program: 'true' });

  await waitFor(() => {
    expect(ctx.gate.waiting).toHaveLength(2);
  });

  const third = await ctx.assistant().call('code.run', { language: 'bash', program: 'true' });

  ctx.gate.isHeld = false;

  for (const waiting of ctx.gate.waiting) {
    waiting.resolve();
  }

  await Promise.all([first, second]);

  expect({ third, created: ctx.created.length }).toStrictEqual({
    third: {
      kind: 'done',
      value: {
        kind: 'refused',
        message:
          '2 code runs are in progress, which is the most at once. Call again when one has returned.',
      },
    },
    created: 2,
  });
});

test.skipIf(!hasPythonImage)(
  'it runs a python program with pandas in the v1 code image, with no network',
  async () => {
    const ctx = await setupTest('nixie-code-v1:local');

    const result = await ctx.assistant().call('code.run', {
      language: 'python',
      program: [
        'import os, pandas',
        "frame = pandas.DataFrame({'crop': ['pea', 'bean'], 'rows': [3, 5]})",
        "frame.to_csv('out/rows.csv', index=False)",
        "print(int(frame['rows'].sum()), os.getuid(), sorted(os.listdir('/sys/class/net')))",
      ].join('\n'),
    });

    expect(result).toMatchObject({
      kind: 'done',
      value: {
        kind: 'ran',
        exitCode: 0,
        stdout: "8 1000 ['lo']\n",
        files: [{ path: 'out/rows.csv', mediaType: 'text/csv' }],
      },
    });
  },
);

test('it tells the model a damaged input file is damaged, not forgotten, and runs nothing', async () => {
  const ctx = await setupTest();

  const made = await ctx.assistant().call('code.run', {
    language: 'bash',
    program: 'printf "radish" > out/radish.txt',
  });

  const file =
    made.kind === 'done' && made.value.kind === 'ran' ? (made.value.files[0]?.file ?? '') : '';

  await ctx.damageStoredFile(file);

  const result = await ctx.assistant().call('code.run', {
    language: 'bash',
    program: 'cat radish.txt',
    files: [{ path: 'radish.txt', file }],
  });

  expect({ result, created: ctx.created.length }).toStrictEqual({
    result: {
      kind: 'done',
      value: {
        kind: 'refused',
        message: `The stored copy of the file ${file} is damaged, so nixie cannot read it.`,
      },
    },
    created: 1,
  });
});

test('it answers a read of a damaged file as damaged, not as missing', async () => {
  const ctx = await setupTest();

  const made = await ctx.assistant().call('code.run', {
    language: 'bash',
    program: 'printf "radish" > out/radish.txt',
  });

  const file =
    made.kind === 'done' && made.value.kind === 'ran' ? (made.value.files[0]?.file ?? '') : '';

  await ctx.damageStoredFile(file);

  const read = await ctx.owner().call('code.read-file', { file });

  expect(read).toStrictEqual({
    kind: 'done',
    value: {
      kind: 'damaged',
      message: `The stored copy of the file ${file} is damaged, so nixie cannot read it.`,
    },
  });
});

test('it keeps a stream past 32 KiB whole as a file, and says where in the shown text', async () => {
  const ctx = await setupTest();

  const result = await ctx.assistant().call('code.run', {
    language: 'bash',
    program: String.raw`head -c 40000 /dev/zero | tr "\0" "a"`,
  });

  expect(result).toMatchObject({
    kind: 'done',
    value: {
      kind: 'ran',
      stdout: expect.stringMatching(
        /^a{32768}\n\[cut at 32 KiB: the file \.stdout holds the whole stream\]$/u,
      ),
      limit: null,
      files: [
        { file: expect.any(String), path: '.stdout', bytes: 40_000, mediaType: 'text/plain' },
      ],
    },
  });
});

test('it forgets only the conversation copy when the owner forgets the message, and names the run', async () => {
  const ctx = await setupTest();

  const made = await ctx.assistant().call('code.run', {
    language: 'bash',
    program: 'printf "leek" > out/leek.txt',
  });

  const ran = made.kind === 'done' && made.value.kind === 'ran' ? made.value : null;
  const file = ran?.files[0]?.file ?? '';

  const sent = await ctx.assistant().call('code.send-file', { file });
  const page = await ctx.owner().call('conversation.read', {});

  const messageID = page.kind === 'done' ? (page.value[0]?.messageID ?? '') : '';

  const forgotten = await ctx.owner().call('conversation.forget', { messageID });
  const read = await ctx.owner().call('code.read-file', { file });

  expect({
    sent: sent.kind,
    forgotten,
    read,
  }).toStrictEqual({
    sent: 'done',
    forgotten: {
      kind: 'done',
      value: {
        kind: 'forgotten',
        sources: [{ sender: 'code', type: 'code-run', id: ran?.run ?? '' }],
      },
    },
    read: {
      kind: 'done',
      value: { kind: 'file', name: 'leek.txt', mediaType: 'text/plain', content: btoa('leek') },
    },
  });
});
