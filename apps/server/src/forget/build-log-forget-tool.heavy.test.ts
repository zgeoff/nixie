import { expect, test } from 'bun:test';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { buildSeeder, startTestAPI } from '@heynixie/api/test-utils';
import { readRecords, writeRecords } from '@heynixie/log/records';
import type { RuleEntry } from '@heynixie/policy/rules';
import { makeDecisionPoint } from '@heynixie/policy/rules';
import {
  buildPolicyCall,
  readStarterDecisionPoint,
  readStarterRules,
} from '@heynixie/policy/test-utils';
import { waitForCondition } from '@heynixie/testing';
import { buildToolRegistry } from '@heynixie/tools/registry';
import { runToolCall } from '@heynixie/tools/run';
import { testToolTextValues } from '@heynixie/tools/test-utils';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { createTestClient, sendClientMessage, startInProcessNixie } from '../test-utils';
import { buildLogForgetTool } from './build-log-forget-tool';

function setupTest() {
  return {
    startForgetTool: async () => {
      const api = await startTestAPI();

      const forget = buildLogForgetTool(api.context);
      const registry = buildToolRegistry([forget.tool], testToolTextValues);
      const definitions = { snapshotHash: 'sha256:test' };

      const writeRecord = async (kind: 'owner_message' | 'memory.image_offered') => {
        const [record] = await writeRecords(api.context.log, [
          kind === 'owner_message'
            ? {
                kind,
                definitions,
                thread: 'conversation',
                erasable: { text: 'The shed key sits under the blue pot.', spans: [] },
              }
            : {
                kind,
                definitions,
                thread: 'conversation',
                payload: { messageSequence: 1, image: 1, runID: 'run-offer' },
                erasable: { text: 'A photo of the spare key.' },
              },
        ]);

        invariant(record);

        return record.sequence;
      };

      const decideWith = (rules: readonly RuleEntry[]) =>
        makeDecisionPoint({
          findDeclaration: () => forget.tool.declaration,
          readInputs: () => Promise.resolve({ rules, places: [], tools: new Map() }),
          readTaskDestinations: () => Promise.resolve([]),
          readConsent: () => Promise.resolve(null),
        });

      const callTool = (record: string) =>
        runToolCall(
          { tool: 'forget.message', input: { record }, toolUseID: null },
          {
            runID: 'run-1',
            thread: 'conversation',
            logThread: 'conversation',
            tools: ['forget.message'],
            model: { model: 'claude-test-1', profile: 'chat-direct' },
          },
          {
            registry,
            decide: readStarterDecisionPoint(() => forget.tool.declaration),
            log: api.context.log,
            definitions: api.context.definitions,
            queue: {
              enqueue: () => Promise.reject(new Error('a refused call queues nothing')),
              readRepeat: () => Promise.resolve(null),
              readOpenRepeat: () => Promise.resolve(null),
              readOpenAsk: () => Promise.resolve(null),
              waitForOutcome: () => Promise.resolve(null),
            },
            queuedWaitMs: 1000,
          },
        );

      const allowEntry: RuleEntry = {
        id: 'allow-log-forget',
        revision: 2,
        rule: { id: 'allow-log-forget', outcome: 'allow', tools: ['forget.message'] },
      };

      const call = buildPolicyCall({
        tool: 'forget.message',
        toolList: ['forget.message'],
        args: { record: '4' },
      });

      return {
        ...api,
        allowEntry,
        call,
        forget,
        seed: buildSeeder(api),
        writeRecord,
        callTool,
        decideWith,
        readKinds: async () => {
          const entries = await readRecords(api.context.log, { afterSequence: 0 });

          return entries.map((entry) => entry.record.kind);
        },
      };
    },

    startForgetNixie: async () => {
      const nixie = await startInProcessNixie({
        hasStarterRules: false,
        beforeStart: async (files) => {
          const definitions = join(dirname(files.configPath), 'definitions');

          await writeFile(join(definitions, 'nixie.yaml'), 'format: 3\n');
          await mkdir(join(definitions, 'rules'));

          await writeFile(
            join(definitions, 'rules', 'start.yaml'),
            'allow-reads:\n  outcome: allow\n  tools: [time.now, log.read]\n' +
              'ask-log-forget:\n  outcome: ask\n  tools: [forget.message]\n',
          );
        },
      });

      await nixie.waitForLogEvent('ready');

      const api = await createTestClient(nixie);

      nixie.guest.addReplies({ toolUse: { name: 'time.now', input: {} } }, { text: 'Hi there.' });

      const sent = await sendClientMessage(api.client, { text: 'Hello there' }, 'Hi there.');

      const first = sent.find((record) => record.kind === 'owner_message');

      invariant(first, 'the message is in the thread');

      return { nixie, api, first: first.sequence };
    },
  };
}

test('it asks under the starter rules, by the rule that asks before a permanent delete', async () => {
  const base = setupTest();

  const ctx = await base.startForgetTool();
  const verdict = await readStarterDecisionPoint(() => ctx.forget.tool.declaration)(ctx.call);

  expect(verdict.decision).toMatchObject({
    outcome: 'ask',
    rule: { id: 'ask-permanent-deletes' },
  });
});

test('it still asks when an allow rule for the tool stands beside the starter rule that asks', async () => {
  const base = setupTest();

  const ctx = await base.startForgetTool();
  const verdict = await ctx.decideWith([...readStarterRules(), ctx.allowEntry])(ctx.call);

  expect(verdict.decision).toMatchObject({
    outcome: 'ask',
    rule: { id: 'ask-permanent-deletes' },
  });
});

test('it allows when an allow rule for the tool stands and the starter rule that asks is gone', async () => {
  const base = setupTest();

  const ctx = await base.startForgetTool();

  const verdict = await ctx.decideWith([
    ...readStarterRules().filter((entry) => entry.id !== 'ask-permanent-deletes'),
    ctx.allowEntry,
  ])(ctx.call);

  expect(verdict.decision).toMatchObject({ outcome: 'allow' });
});

test('it refuses a record of a kind it cannot remove, and writes no proposal', async () => {
  const base = setupTest();

  const ctx = await base.startForgetTool();
  const sequence = await ctx.writeRecord('memory.image_offered');
  const result = await ctx.callTool(String(sequence));

  expect(result).toStrictEqual({
    content: [
      {
        type: 'text',
        text: expect.stringContaining('nixie cannot remove a memory.image_offered record'),
      },
    ],
    isError: true,
  });

  const kinds = await ctx.readKinds();

  expect(kinds).not.toContain('policy.action_proposed');
});

test('it refuses an event ID that names no record of the thread, and writes no proposal', async () => {
  const base = setupTest();

  const ctx = await base.startForgetTool();
  const result = await ctx.callTool('#99999');

  expect(result).toStrictEqual({
    content: [
      {
        type: 'text',
        text: expect.stringContaining('no record with eventID 99999 on this thread'),
      },
    ],
    isError: true,
  });

  const kinds = await ctx.readKinds();

  expect(kinds).not.toContain('policy.action_proposed');
});

test('it refuses a queued action that has not run, and writes no proposal', async () => {
  const base = setupTest();

  const ctx = await base.startForgetTool();
  const step = await ctx.seed.conversationStep();
  const action = await ctx.seed.action({ step: step.claim });
  const result = await ctx.callTool(String(action.queued_sequence));

  expect(result).toStrictEqual({
    content: [
      {
        type: 'text',
        text: expect.stringContaining(
          'that record is a queued action that has not run: cancel it or wait for it to run',
        ),
      },
    ],
    isError: true,
  });

  const kinds = await ctx.readKinds();

  expect(kinds).not.toContain('policy.action_proposed');
});

test('it writes a proposal for a record it can remove, under the starter rules', async () => {
  const base = setupTest();

  const ctx = await base.startForgetTool();
  const sequence = await ctx.writeRecord('owner_message');
  const result = await ctx.callTool(`#${String(sequence)}`);

  expect(result).toMatchObject({ isError: false });

  const kinds = await ctx.readKinds();

  expect(kinds).toContain('policy.action_proposed');
});

test('it refuses at run time what became unremovable after the ask, with the same sentence', async () => {
  const base = setupTest();

  const ctx = await base.startForgetTool();
  const sequence = await ctx.writeRecord('memory.image_offered');
  const step = await ctx.seed.conversationStep();
  const action = await ctx.seed.action({ step: step.claim });

  const response = await ctx.forget.connector.run({
    actionID: action.action_id,
    tool: 'forget.message',
    arguments: { record: String(sequence) },
    attempt: 1,
    snapshotHash: 'sha256:test',
    idempotencyKey: action.action_id,
    destinations: [],
    actionHash: 'hash-1',
    deadlineAt: null,
  });

  expect(response).toStrictEqual({
    kind: 'refused',
    reason: 'nixie cannot remove a memory.image_offered record',
  });
});

test('it removes the record and answers with its eventID and kind, never its text', async () => {
  const base = setupTest();

  const ctx = await base.startForgetTool();
  const sequence = await ctx.writeRecord('owner_message');
  const step = await ctx.seed.conversationStep();
  const action = await ctx.seed.action({ step: step.claim });

  const response = await ctx.forget.connector.run({
    actionID: action.action_id,
    tool: 'forget.message',
    arguments: { record: String(sequence) },
    attempt: 1,
    snapshotHash: 'sha256:test',
    idempotencyKey: action.action_id,
    destinations: [],
    actionHash: 'hash-1',
    deadlineAt: null,
  });

  expect(response).toStrictEqual({
    kind: 'success',
    result: { removed: String(sequence), kind: 'owner_message', backup: 'pending' },
  });
});

test('it answers not found to a check before the forget started, and found with the same result after it', async () => {
  const base = setupTest();

  const ctx = await base.startForgetTool();
  const sequence = await ctx.writeRecord('owner_message');
  const step = await ctx.seed.conversationStep();
  const action = await ctx.seed.action({ step: step.claim });

  const attempt = {
    actionID: action.action_id,
    tool: 'forget.message',
    arguments: { record: String(sequence) },
    attempt: 1,
    snapshotHash: 'sha256:test',
    idempotencyKey: action.action_id,
    destinations: [],
    actionHash: 'hash-1',
    deadlineAt: null,
  };

  const before = await ctx.forget.connector.check?.(attempt);

  await ctx.forget.connector.run(attempt);

  const after = await ctx.forget.connector.check?.(attempt);

  expect(before).toStrictEqual({ kind: 'not_found' });

  expect(after).toStrictEqual({
    kind: 'found',
    result: { removed: String(sequence), kind: 'owner_message', backup: 'pending' },
  });
});

test('it answers not found to a check after a forget that started and failed in its cleanup, and found once a retry finishes it', async () => {
  const base = setupTest();

  const ctx = await base.startForgetTool();
  const sequence = await ctx.writeRecord('owner_message');
  const step = await ctx.seed.conversationStep();
  const action = await ctx.seed.action({ step: step.claim });

  ctx.setSessionCleanup(() => Promise.reject(new Error('cleanup failed')));

  const attempt = {
    actionID: action.action_id,
    tool: 'forget.message',
    arguments: { record: String(sequence) },
    attempt: 1,
    snapshotHash: 'sha256:test',
    idempotencyKey: action.action_id,
    destinations: [],
    actionHash: 'hash-1',
    deadlineAt: null,
  };

  const failed = await ctx.forget.connector.run(attempt).catch((error: unknown) => error);
  const afterFailure = await ctx.forget.connector.check?.(attempt);

  ctx.setSessionCleanup(() => Promise.resolve());

  await ctx.forget.connector.run(attempt);

  const afterRetry = await ctx.forget.connector.check?.(attempt);

  expect(failed).toHaveProperty('message', 'cleanup failed');
  expect(afterFailure).toStrictEqual({ kind: 'not_found' });

  expect(afterRetry).toStrictEqual({
    kind: 'found',
    result: { removed: String(sequence), kind: 'owner_message', backup: 'pending' },
  });
});

test('it takes the ID that an owner message, a reply and a log.read entry show as a record to remove', async () => {
  const base = setupTest();

  const ctx = await base.startForgetNixie();

  const gate = Promise.withResolvers<void>();

  // The removal of an earlier record rebuilds the session, which opens with the earlier replies as
  // history lines.
  await ctx.api.client.conversation.forget({
    clientActionID: crypto.randomUUID(),
    thread: 'conversation',
    sequence: ctx.first,
  });

  ctx.nixie.guest.addReplies({ text: 'Back again.', gate: () => gate.promise });

  await ctx.api.client.conversation.send({
    clientMessageId: crypto.randomUUID(),
    spans: [],
    text: 'And again',
    thread: 'conversation',
  });

  await waitForCondition(() => ctx.nixie.guest.turns.length >= 2);

  const received = ctx.nixie.guest.received.at(-1);
  const turn = ctx.nixie.guest.turns.at(-1);

  invariant(received && turn, 'the turn started on a rebuilt session');

  const texts = turn.input.map((message) => message.text).join('\n');

  const read = await ctx.nixie.callTool(received, 'log.read', {
    include: ['owner', 'assistant', 'tools'],
  });

  const entrySchema = z.object({ eventID: z.string(), callEventID: z.string().optional() });
  const readSchema = z.object({ structuredContent: z.object({ entries: z.array(entrySchema) }) });
  const parsed: unknown = JSON.parse(read);
  const entries = readSchema.parse(parsed).structuredContent.entries;
  const stamps = texts.matchAll(/<owner-message id="(?<id>\d+)"/gu);
  const lines = texts.matchAll(/\[#(?<id>\d+) · [^\]]*\] nixie:/gu);

  const ids = {
    stamp: Array.from(stamps, (match) => match.groups?.['id'] ?? ''),
    history: Array.from(lines, (match) => match.groups?.['id'] ?? ''),
    eventID: entries.map((entry) => entry.eventID),
    callEventID: entries.flatMap((entry) =>
      entry.callEventID === undefined ? [] : [entry.callEventID],
    ),
  };

  const answers = await Promise.all(
    Object.values(ids)
      .flat()
      .map((record) => ctx.nixie.callTool(received, 'forget.message', { record })),
  );

  gate.resolve();

  expect(answers.filter((answer) => !answer.includes('Waiting for approval'))).toStrictEqual([]);

  expect(Object.entries(ids).map(([name, found]) => [name, found.length > 0])).toStrictEqual([
    ['stamp', true],
    ['history', true],
    ['eventID', true],
    ['callEventID', true],
  ]);
});
