import { expect, test } from 'bun:test';
import type { RuleBody } from '@heynixie/rules';
import invariant from 'tiny-invariant';
import type { HostActionCommand } from '../host/act-through-host.ts';
import { openHostCommands } from '../host/open-host-commands.ts';
import { startAssistantTestHost } from '../loop/test-utils/start-assistant-test-host.ts';
import { parseMemoryArgs } from './parse-memory-args.ts';
import type { MemoryCommandName } from './parse-memory-args.ts';
import { runMemoryCommand } from './run-memory-command.ts';

function setupTest() {
  const socketPath = '/orchard.sock';

  const runLine = async (
    command: MemoryCommandName,
    args: readonly string[],
    requestAction: HostActionCommand['requestAction'],
    stopRequested: Promise<void> = Promise.withResolvers<void>().promise,
  ) => {
    const parsed = parseMemoryArgs(command, args);

    invariant(parsed.kind !== 'usage', 'the command line reads');

    const lines: string[] = [];

    const code = await runMemoryCommand({
      args: parsed,
      socketPath,
      print: (line) => {
        lines.push(line);
      },
      requestAction,
      stopRequested,
    });

    return { code, lines };
  };

  return {
    // Runs a command line against a stand-in for the running nixie.
    runLine,
    startNixie: async () => {
      const testHost = await startAssistantTestHost([], { isStoreInMemory: true });

      const nixie = testHost.nixie;

      const commands = openHostCommands(nixie, () =>
        Promise.reject(new Error('no test here makes a backup')),
      );

      const act = commands.act;

      invariant(act, 'the host takes actions');

      return {
        nixie,
        run: (command: MemoryCommandName, ...args: readonly string[]) =>
          runLine(command, args, async (action) => {
            const answer = await act(action);

            invariant(answer !== null, `a command runs ${action.operation}`);

            return { kind: 'answered', answer };
          }),
        remember: async (text: string) => {
          const written = await nixie.you.act('memory.remember', {
            text,
            gist: 'a taste',
            topic: 'Music',
            subject: 'owner',
            sourceIDs: [{ type: 'threads.thread', id: 'conversation' }],
          });

          invariant(written.kind === 'done', `the remember ended ${written.kind}`);

          return written.value;
        },
        countItems: async () => {
          const listed = await Promise.all(
            (['active', 'retired'] as const).map((state) =>
              nixie.you.act('memory.list', { state }),
            ),
          );

          return listed.reduce((total, list) => {
            invariant(list.kind === 'done', `the list ended ${list.kind}`);

            return total + list.value.total;
          }, 0);
        },
        writeRule: async (body: RuleBody) => {
          const written = await nixie.you.act('rules.change', { kind: 'write', body });

          invariant(written.kind === 'done', `the rule write ended ${written.kind}`);
        },
      };
    },
  };
}

test('it edits, retires, restores and pins a fact, and shows its history as yours', async () => {
  const ctx = await setupTest().startNixie();
  const item = await ctx.remember('Likes jazz');

  const id = item.shortID;

  const runs = [
    await ctx.run('memory-edit', `${id}@1`, '--text', 'Likes jazz and blues'),
    await ctx.run('memory-retire', `${id}@2`),
    await ctx.run('memory-restore', `${id}@2`),
    await ctx.run('memory-pin', id),
    await ctx.run('memory-unpin', id),
    await ctx.run('memory-show', id),
  ];

  expect(runs.filter((ran) => ran.code !== 0)).toStrictEqual([]);

  expect(runs.map((ran): unknown => JSON.parse(ran.lines.join('\n')))).toMatchObject([
    { kind: 'written', shortID: id, version: 2 },
    { kind: 'written', shortID: id, version: 2 },
    { kind: 'written', shortID: id, version: 2 },
    { kind: 'written', shortID: id, version: 2 },
    { kind: 'written', shortID: id, version: 2 },
    {
      shortID: id,
      text: 'Likes jazz and blues',
      state: 'active',
      writtenBy: 'owner',
      provenance: 'owner',
      history: expect.arrayContaining([
        expect.objectContaining({ version: 1, text: 'Likes jazz' }),
      ]),
    },
  ]);
});

test('it forgets an active fact and a retired one, and asks you nothing', async () => {
  const ctx = await setupTest().startNixie();
  const active = await ctx.remember('Likes jazz');
  const retired = await ctx.remember('Likes blues');

  await ctx.run('memory-retire', `${retired.shortID}@1`);

  const first = await ctx.run('memory-forget', `${active.shortID}@1`);
  const second = await ctx.run('memory-forget', `${retired.shortID}@1`);
  const shown = await ctx.run('memory-show', active.shortID);

  expect(first.lines).toStrictEqual([
    expect.stringContaining('The model provider keeps anything nixie already sent it.'),
    expect.stringContaining('"itemIDs"'),
  ]);

  expect({ codes: [first.code, second.code], left: await ctx.countItems(), shown }).toStrictEqual({
    codes: [0, 0],
    left: 0,
    shown: { code: 1, lines: [expect.stringMatching(/^refused \S+: /u)] },
  });
});

test('it forgets nothing at a version that the fact is past', async () => {
  const ctx = await setupTest().startNixie();
  const item = await ctx.remember('Likes jazz');

  await ctx.run('memory-edit', `${item.shortID}@1`, '--text', 'Likes blues');

  const refused = await ctx.run('memory-forget', `${item.shortID}@1`);

  expect({ refused, left: await ctx.countItems() }).toStrictEqual({
    refused: {
      code: 1,
      lines: ['refused stale: the fact is at version 2 now, so nothing was forgotten'],
    },
    left: 1,
  });
});

test("it prints memory's own words for a change that it refuses", async () => {
  const ctx = await setupTest().startNixie();
  const item = await ctx.remember('Likes jazz');
  const refused = await ctx.run('memory-restore', `${item.shortID}@1`);

  expect(refused).toStrictEqual({
    code: 1,
    lines: ['refused not-retired: The item is not retired.'],
  });
});

test('it takes a chat message and another forget between the facts of a reset', async () => {
  const ctx = await setupTest().startNixie();

  await ctx.remember('Likes jazz');
  await ctx.remember('Likes blues');

  const first = await ctx.nixie.you.act('memory.forget', { all: true, startedAtMs: null });

  invariant(first.kind === 'done' && first.value.left, 'the first forget counted what remains');

  const posted = await ctx.nixie.you.act('conversation.post', { text: 'Hello' });
  const other = await ctx.run('reset', '--only', 'memories', '--yes');

  const last = await ctx.nixie.you.act('memory.forget', {
    all: true,
    startedAtMs: first.value.left.startedAtMs,
  });

  invariant(last.kind === 'done', 'the first reset finished');

  expect({
    left: first.value.left.items,
    chat: posted.kind,
    other: other.code,
    forgotten: last.value.itemIDs,
    remaining: last.value.left?.items,
  }).toStrictEqual({ left: 1, chat: 'done', other: 0, forgotten: [], remaining: 0 });
});

test('it says what a reset forgets and does nothing without --yes, then forgets every fact', async () => {
  const ctx = await setupTest().startNixie();

  await ctx.remember('Likes jazz');
  await ctx.remember('Likes blues');

  const asked = await ctx.run('reset', '--only', 'memories');
  const kept = await ctx.countItems();
  const forgotten = await ctx.run('reset', '--only', 'memories', '--yes');

  expect({ asked, kept, forgotten, left: await ctx.countItems() }).toStrictEqual({
    asked: {
      code: 2,
      lines: [
        [
          'This forgets every fact in memory, with every version, and keeps the conversation, the notes and all the rest.',
          'Only a restore from a backup undoes it.',
          'The model provider keeps anything nixie already sent it.',
          'Run nixie reset --only memories --yes to forget them.',
        ].join('\n'),
      ],
    },
    kept: 2,
    forgotten: {
      code: 0,
      lines: [
        "nixie forgot 2 facts. Backups you've already made keep them until you delete them. Copies in messages, replies, notes and summaries stay. The model provider keeps anything nixie already sent it.",
      ],
    },
    left: 0,
  });
});

test('it holds a command to your own rule', async () => {
  const ctx = await setupTest().startNixie();
  const item = await ctx.remember('Likes jazz');

  await ctx.writeRule({ name: 'keep facts', ruling: 'deny', effects: ['memory.forget'] });

  const refused = await ctx.run('memory-forget', `${item.shortID}@1`);

  expect({ refused, left: await ctx.countItems() }).toStrictEqual({
    refused: { code: 1, lines: [expect.stringMatching(/^refused denied: .*keep facts/u)] },
    left: 1,
  });
});

test('it prints a control character in a fact escaped, so the terminal never acts on it', async () => {
  const ctx = await setupTest().startNixie();
  const item = await ctx.remember('Likes \u009B31mjazz');
  const shown = await ctx.run('memory-show', item.shortID);

  const line = shown.lines.join('\n');

  expect(line).not.toContain('\u009B');
  expect(JSON.parse(line)).toMatchObject({ text: 'Likes \u009B31mjazz' });
});

test('it prints a control character in a refusal escaped', async () => {
  const ctx = setupTest();

  const ran = await ctx.runLine('memory-show', ['mem_beans'], () =>
    Promise.resolve({
      kind: 'answered',
      answer: { kind: 'refused', reason: 'denied', detail: 'rule "\u009B2J" denies this' },
    }),
  );

  expect(ran).toStrictEqual({
    code: 1,
    lines: [String.raw`refused denied: rule "\u009b2J" denies this`],
  });
});

test.each([
  ['memory-forget', '@1'],
  ['memory-pin', ''],
  ['memory-unpin', ''],
] as const)(
  'it says that %s changed nothing when a rule asks before the read it starts with',
  async (command, version) => {
    const ctx = await setupTest().startNixie();
    const item = await ctx.remember('Likes jazz');

    await ctx.writeRule({ name: 'ask to read', ruling: 'ask', effects: ['memory.recall'] });

    const refused = await ctx.run(command, `${item.shortID}${version}`);

    expect(refused).toStrictEqual({
      code: 1,
      lines: [
        'refused asked: nothing changed, because your rules ask before nixie reads the fact, which this command does first. The card in the browser allows that read alone, so make the change on the memory page',
      ],
    });
  },
);

test.each([
  [{ kind: 'cut-off', detail: 'no answer in 30 s' }, 'cut-off'],
  [{ kind: 'unfinished' }, 'unfinished'],
  [{ kind: 'answered', answer: { kind: 'unfinished', detail: 'nixie stops' } }, 'unfinished'],
] as const)(
  'it says that nothing changed when the read a change starts with ends as %p',
  async (answer, reason) => {
    const ctx = setupTest();

    const ran = await ctx.runLine('memory-forget', ['mem_beans@1'], () => Promise.resolve(answer));

    expect(ran).toStrictEqual({
      code: 1,
      lines: [
        `refused ${reason}: nothing changed, because nixie gave no answer when this command read the fact first; run it again`,
      ],
    });
  },
);

test.each([
  ['memory-forget', '@1'],
  ['memory-pin', ''],
  ['memory-unpin', ''],
] as const)(
  'it says that %s changed nothing when a rule denies the read it starts with',
  async (command, version) => {
    const ctx = setupTest();

    const ran = await ctx.runLine(command, [`mem_beans${version}`], () =>
      Promise.resolve({
        kind: 'answered',
        answer: { kind: 'refused', reason: 'denied', detail: 'The rule "no reads" denies this.' },
      }),
    );

    expect(ran).toStrictEqual({
      code: 1,
      lines: [
        'refused denied: The rule "no reads" denies this. Nothing changed, because this command reads the fact first.',
      ],
    });
  },
);

test('it says after a reset that a damaged record may have left a quote', async () => {
  const ctx = setupTest();

  const ran = await ctx.runLine('reset', ['--only', 'memories', '--yes'], () =>
    Promise.resolve({
      kind: 'answered',
      answer: {
        kind: 'done',
        value: {
          kind: 'forgotten',
          itemIDs: ['item-1'],
          left: { items: 0, startedAtMs: 5 },
          mayLeaveQuotes: true,
        },
      },
    }),
  );

  expect(ran).toStrictEqual({
    code: 0,
    lines: [
      "nixie forgot 1 fact. Backups you've already made keep them until you delete them. Copies in messages, replies, notes and summaries stay. The model provider keeps anything nixie already sent it. One of its records was damaged, so a message that quotes it may stay.",
    ],
  });
});

test('it says how many facts went and how many are left when a reset stops halfway', async () => {
  const ctx = setupTest();
  const inputs: unknown[] = [];

  const answers: Awaited<ReturnType<HostActionCommand['requestAction']>>[] = [
    {
      kind: 'answered',
      answer: {
        kind: 'done',
        value: { kind: 'forgotten', itemIDs: ['item-1'], left: { items: 4, startedAtMs: 5 } },
      },
    },
    { kind: 'cut-off', detail: 'no answer in 30 s' },
  ];

  const ran = await ctx.runLine('reset', ['--only', 'memories', '--yes'], (action) => {
    const answer = answers[inputs.length];

    invariant(answer, 'the reset stops at the second answer');

    inputs.push(action.input);

    return Promise.resolve(answer);
  });

  expect({ ran, inputs }).toStrictEqual({
    ran: {
      code: 1,
      lines: [
        'refused cut-off: nixie stopped answering, and may have acted already: no answer in 30 s. nixie forgot 1 fact before this, and at most 4 are left. Run nixie reset --only memories --yes again to forget the rest.',
      ],
    },
    inputs: [
      { all: true, startedAtMs: null },
      { all: true, startedAtMs: 5 },
    ],
  });
});

test('it stops a reset after the fact it is on when you ask it to stop, and keeps the warning of a damaged one', async () => {
  const ctx = setupTest();
  const inputs: unknown[] = [];
  const stop = Promise.withResolvers<void>();

  const ran = await ctx.runLine(
    'reset',
    ['--only', 'memories', '--yes'],
    (action) => {
      inputs.push(action.input);
      stop.resolve();

      return Promise.resolve({
        kind: 'answered',
        answer: {
          kind: 'done',
          value: {
            kind: 'forgotten',
            itemIDs: [`item-${inputs.length}`],
            left: { items: 2 - inputs.length, startedAtMs: 5 },
            mayLeaveQuotes: true,
          },
        },
      });
    },
    stop.promise,
  );

  expect({ ran, inputs }).toStrictEqual({
    ran: {
      code: 1,
      lines: [
        'refused stopped: you stopped it. nixie forgot 1 fact before this, and at most 1 are left. Run nixie reset --only memories --yes again to forget the rest. One of its records was damaged, so a message that quotes it may stay.',
      ],
    },
    inputs: [{ all: true, startedAtMs: null }],
  });
});

test('it forgets nothing when you stopped the reset before its first fact', async () => {
  const ctx = setupTest();
  const inputs: unknown[] = [];

  const ran = await ctx.runLine(
    'reset',
    ['--only', 'memories', '--yes'],
    (action) => {
      inputs.push(action.input);

      return Promise.resolve({ kind: 'cut-off', detail: 'no answer in 30 s' });
    },
    Promise.resolve(),
  );

  expect({ ran, inputs }).toStrictEqual({
    ran: { code: 1, lines: ['refused stopped: you stopped it'] },
    inputs: [],
  });
});

test('it says that one card covers one fact when a rule asks before a reset', async () => {
  const ctx = await setupTest().startNixie();

  await ctx.remember('Likes jazz');
  await ctx.writeRule({ name: 'ask to forget', ruling: 'ask', effects: ['memory.forget'] });

  const refused = await ctx.run('reset', '--only', 'memories', '--yes');

  expect(refused).toStrictEqual({
    code: 1,
    lines: [
      'refused asked: your rules ask before nixie forgets a fact, and a reset forgets them one at a time. The card in the browser covers one fact. To forget them all, change that rule first',
    ],
  });
});

test('it says that no nixie answers', async () => {
  const ctx = setupTest();

  const ran = await ctx.runLine('memory-show', ['mem_beans'], () =>
    Promise.resolve({ kind: 'not-running', detail: 'no socket' }),
  );

  expect(ran).toStrictEqual({
    code: 1,
    lines: ['refused not-running: no nixie answers at /orchard.sock; run nixie start first'],
  });
});
