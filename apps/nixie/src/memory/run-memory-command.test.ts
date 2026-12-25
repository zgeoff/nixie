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
          'Run nixie reset --only memories --yes to forget them.',
        ].join('\n'),
      ],
    },
    kept: 2,
    forgotten: {
      code: 0,
      lines: ["nixie forgot 2 facts. Backups you've already made keep them until you delete them."],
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
