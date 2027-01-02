import { expect, mock, test } from 'bun:test';
import type { OutputOf } from '@heynixie/contract';
import type { HostActionAnswer } from '@heynixie/contract/host';
import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import type { ActionID } from '@heynixie/kernel';
import type { LongHostAnswer } from '@heynixie/local-server';
import type { RuleInput } from '@heynixie/rules';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { runHostAction } from '../host/run-host-action.ts';
import { startAssistantTestHost } from '../loop/test-utils/start-assistant-test-host.ts';
import { getTestAgent } from '../test-utils/get-test-agent.ts';
import { parseRulesArgs } from './parse-rules-args.ts';
import type { RulesCommandName } from './parse-rules-args.ts';
import { runRulesCommand } from './run-rules-command.ts';
import type { RulesCommand } from './run-rules-command.ts';

function setupTest() {
  const socketPath = '/orchard.sock';

  const runLine = async (
    command: RulesCommandName,
    args: readonly string[],
    requestAction: RulesCommand['requestAction'],
  ) => {
    const parsed = parseRulesArgs(command, args);

    invariant(parsed.kind !== 'usage', 'the command line reads');

    const lines: string[] = [];

    const code = await runRulesCommand({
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

      const conversation = nixie.host.capability(
        getTestAgent(nixie),
        ['rules.change', 'rules.propose-mandate', 'kernel.result'],
        { cause: [{ type: 'threads.thread', id: CONVERSATION_THREAD_ID }] },
      );

      const requestAction: RulesCommand['requestAction'] = async (action) => {
        const answer = await runHostAction(nixie.hostCommands, action);

        invariant(answer !== null, `the host lends ${action.operation} to its commands`);

        return { kind: 'answered', answer };
      };

      const run = (command: RulesCommandName, args: readonly string[]) =>
        runLine(command, args, requestAction);

      return {
        requestAction,
        run,

        // Runs a listing, and gives what its one line holds.
        list: async (command: RulesCommandName): Promise<unknown> => {
          const ran = await run(command, ['list']);

          const printed = ran.lines.join('\n');

          invariant(ran.code === 0, `the listing exited ${ran.code}: ${printed}`);

          return JSON.parse(printed);
        },
        runHostAction: (operation: string) =>
          runHostAction(nixie.hostCommands, { operation, input: {} }),
        writeRule: async (body: RuleInput) => {
          const written = await nixie.you.act('rules.change', { kind: 'write', body });

          invariant(written.kind === 'done', `the rule write ended ${written.kind}`);
        },
        proposeRule: async (body: RuleInput) => {
          const asked = await conversation.act('rules.change', { kind: 'write', body });

          invariant(asked.kind === 'asked', `the proposal ended ${asked.kind}`);

          return asked;
        },
        proposeMandate: async () => {
          const asked = await conversation.act('rules.propose-mandate', {
            title: 'Beds today',
            rules: [{ ruling: 'allow', effects: ['notebook.write'] }],
          });

          invariant(asked.kind === 'asked', `the proposal ended ${asked.kind}`);

          return asked;
        },

        // What the assistant reads about an action it asked for.
        readResult: (actionID: ActionID) => conversation.act('kernel.result', { actionID }),
      };
    },
  };
}

test('it lists the rules, with what a condition means and without its expression', async () => {
  const ctx = await setupTest().startNixie();

  await ctx.writeRule({
    name: 'short notes',
    ruling: 'allow',
    effects: ['notebook.write'],
    condition: 'size(args.title) < 40',
    note: 'only a short title',
  });

  const listed = await ctx.list('rules');

  expect(listed).toIncludeAllPartialMembers([
    {
      body: {
        name: 'short notes',
        ruling: 'allow',
        effects: ['notebook.write'],
        note: 'only a short title',
      },
    },
  ]);

  expect(JSON.stringify(listed)).not.toContain('size(args.title)');
});

test('it lists the cards that wait, and approves one by its short ID', async () => {
  const ctx = await setupTest().startNixie();

  const asked = await ctx.proposeRule({
    name: 'bed notes',
    ruling: 'allow',
    effects: ['notebook.write'],
  });

  const waiting = await ctx.list('proposals');
  const approved = await ctx.run('proposals', ['approve', asked.shortID]);
  const rules = await ctx.list('rules');
  const left = await ctx.list('proposals');

  expect({ waiting, approved, left }).toStrictEqual({
    waiting: [expect.objectContaining({ shortID: asked.shortID, operation: 'rules.change' })],
    approved: { code: 0, lines: [expect.stringMatching(/^\{"kind":"answered",/u)] },
    left: [],
  });

  expect(rules).toIncludeAllPartialMembers([
    { body: { name: 'bed notes', ruling: 'allow', effects: ['notebook.write'] } },
  ]);
});

test('it rejects a card by its ID, with your reason on it', async () => {
  const ctx = await setupTest().startNixie();

  const asked = await ctx.proposeRule({
    name: 'bed notes',
    ruling: 'allow',
    effects: ['notebook.write'],
  });

  const rejected = await ctx.run('proposals', [
    'reject',
    asked.questionID,
    '--reason',
    'Ask me each time.',
  ]);

  const result = await ctx.readResult(asked.actionID);

  expect({ code: rejected.code, result }).toMatchObject({
    code: 0,
    result: {
      kind: 'done',
      value: { result: { kind: 'rejected', note: 'Ask me each time.' } },
    },
  });
});

test('it refuses a card that you answered in the browser after the command read it', async () => {
  const testHost = setupTest();

  const ctx = await testHost.startNixie();

  const asked = await ctx.proposeRule({
    name: 'bed notes',
    ruling: 'allow',
    effects: ['notebook.write'],
  });

  const readBefore = await ctx.requestAction({
    operation: 'kernel.questions',
    input: { state: 'open' },
  });

  await ctx.run('proposals', ['reject', asked.shortID]);

  const refused = await testHost.runLine(
    'proposals',
    ['approve', asked.shortID],
    mock(ctx.requestAction).mockResolvedValueOnce(readBefore),
  );

  expect(refused).toStrictEqual({
    code: 1,
    lines: ['refused closed: the card is answered already'],
  });
});

test('it escapes the control characters in a list', async () => {
  const testHost = setupTest();

  const ctx = await testHost.startNixie();

  await ctx.writeRule({
    name: 'shed\u009B2J\u202Egone',
    ruling: 'allow',
    effects: ['notebook.write'],
  });

  const listed = await ctx.run('rules', ['list']);

  expect(listed).toStrictEqual({
    code: 0,
    lines: [expect.stringContaining(String.raw`"shed\u009b2J\u202egone"`)],
  });
});

test('it escapes the control characters in a refusal', async () => {
  const ctx = await setupTest().startNixie();
  const refused = await ctx.run('proposals', ['approve', 'shed\u001B[2J\ngone']);

  expect(refused).toStrictEqual({
    code: 1,
    lines: [
      String.raw`refused unknown: no card that waits has the ID shed\u001b[2J\u000agone; list them with nixie proposals list`,
    ],
  });
});

test('it refuses an ID that no waiting card has', async () => {
  const ctx = await setupTest().startNixie();
  const refused = await ctx.run('proposals', ['approve', 'qst_none']);

  expect(refused).toStrictEqual({
    code: 1,
    lines: [
      'refused unknown: no card that waits has the ID qst_none; list them with nixie proposals list',
    ],
  });
});

test('it lists a mandate you approved, ends it, and refuses to end it again', async () => {
  const ctx = await setupTest().startNixie();
  const asked = await ctx.proposeMandate();
  const approved = await ctx.run('proposals', ['approve', asked.shortID]);
  const listed = await ctx.list('mandates');

  const mandate = /"(?<id>man_\w+)"/u.exec(JSON.stringify(listed))?.groups?.['id'];

  invariant(mandate !== undefined, 'the mandate is listed with its short ID');

  const ended = await ctx.run('mandates', ['end', mandate]);
  const again = await ctx.run('mandates', ['end', mandate]);
  const missing = await ctx.run('mandates', ['end', 'man_none']);

  expect({ approved: approved.code, ended, again, missing }).toStrictEqual({
    approved: 0,
    ended: { code: 0, lines: [expect.stringMatching(/^\{"retired":\["[^"]+"\],"kept":\[\]\}$/u)] },
    again: { code: 1, lines: ['refused ended: it has already ended'] },
    missing: { code: 1, lines: ['refused missing: nothing has that ID'] },
  });
});

test('it runs no action that is not among the few a command may name', async () => {
  const ctx = await setupTest().startNixie();
  const refused = await ctx.runHostAction('conversation.create-thread');

  expect(refused).toBeNull();
});

test.each<[string, OutputOf<'kernel.answer'>, string]>([
  [
    'takes a tap of its own',
    {
      kind: 'not-run',
      result: {
        kind: 'denied',
        actionID: 'action-1',
        reason: {
          text: 'it needs a fresh passkey tap',
          credits: [],
          detail: { level: 'every-time' },
        },
      },
    },
    'refused not-run: this card takes a passkey tap of its own, so answer it in the browser',
  ],
  [
    'asks for what a rule now denies',
    {
      kind: 'not-run',
      result: {
        kind: 'denied',
        actionID: 'action-1',
        reason: { text: 'the rule no notes refuses it', credits: [] },
      },
    },
    'refused not-run: the rule no notes refuses it',
  ],
  [
    'asks for an action that failed',
    {
      kind: 'not-run',
      result: { kind: 'failed', actionID: 'action-1', reason: 'the gate is shut' },
    },
    'refused not-run: the gate is shut',
  ],
  [
    'changed since it was read',
    { kind: 'stale', current: { sentence: 'Water the beans', fields: [] } },
    'refused stale: the card changed as you answered it; list the cards and answer it again',
  ],
  [
    'was withdrawn since it was read',
    {
      kind: 'closed',
      state: { kind: 'withdrawn', by: { kind: 'asker' }, atMs: 1_800_000_000_000 },
      result: null,
    },
    'refused closed: the card is withdrawn already',
  ],
  [
    'expired since it was read',
    {
      kind: 'closed',
      state: { kind: 'expired', source: 'policy', atMs: 1_800_000_000_000 },
      result: null,
    },
    'refused closed: the card is expired already',
  ],
  [
    'asks for an action that nixie stopped partway',
    { kind: 'not-run', result: { kind: 'stopped', hasBegun: true } },
    'refused unfinished: nixie stopped partway through the action, so part of it may have run. Check what it did; nixie will not run it again on its own.',
  ],
  [
    'asks for an action that nixie stopped before it began',
    { kind: 'not-run', result: { kind: 'stopped', hasBegun: false } },
    'refused not-run: the action ended stopped',
  ],
])('it says in words why it could not approve a card that %s', async (_name, answer, line) => {
  const card = {
    id: 'question-1',
    shortID: 'qst_beans',
    description: { kind: 'drawn', version: 'v1' },
  };

  const ctx = setupTest();

  const values = new Map([
    ['kernel.questions', [card]],
    ['kernel.answer', z.json().parse(answer)],
  ]);

  const ran = await ctx.runLine('proposals', ['approve', 'qst_beans'], (action) => {
    const value = values.get(action.operation);

    invariant(value !== undefined, `the command asks for ${action.operation}`);

    return Promise.resolve({ kind: 'answered', answer: { kind: 'done', value } });
  });

  expect(ran).toStrictEqual({ code: 1, lines: [line] });
});

test.each<[string, LongHostAnswer<HostActionAnswer>, string]>([
  [
    'no nixie runs',
    { kind: 'not-running', detail: 'no socket' },
    'refused not-running: no nixie answers at /orchard.sock; run nixie start first',
  ],
  [
    'nixie fails',
    { kind: 'failed', detail: 'Internal server error' },
    'refused failed: nixie answered Internal server error',
  ],
  [
    'nixie stops answering',
    { kind: 'cut-off', detail: 'the socket closed' },
    'refused cut-off: nixie stopped answering, and may have acted already: the socket closed',
  ],
  [
    'nixie takes too long',
    { kind: 'unfinished' },
    'refused unfinished: nixie took this on, and still works on it',
  ],
  [
    'your rules ask first',
    { kind: 'answered', answer: { kind: 'asked' } },
    'refused asked: your rules ask before this, so answer the card in the browser',
  ],
  [
    'your rules refuse it',
    {
      kind: 'answered',
      answer: { kind: 'refused', reason: 'denied', detail: 'the rule no lists refuses rules.list' },
    },
    'refused denied: the rule no lists refuses rules.list',
  ],
  [
    'nixie stops once it has begun',
    {
      kind: 'answered',
      answer: { kind: 'unfinished', detail: 'nixie stopped partway. Check the mandate first.' },
    },
    'refused unfinished: nixie stopped partway. Check the mandate first.',
  ],
])('it exits 1 and says so when %s', async (_name, requested, line) => {
  const ctx = setupTest();

  const ran = await ctx.runLine('rules', ['list'], () => Promise.resolve(requested));

  expect(ran).toStrictEqual({ code: 1, lines: [line] });
});
