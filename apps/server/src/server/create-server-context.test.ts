import { expect, onTestFinished, test } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildProposalCoreDeps, readApprovalItems } from '@heynixie/api';
import { seedCodeRunFiles } from '@heynixie/connectors/test-utils';
import { createPathSource, runSeed, writeMandateProposal } from '@heynixie/definitions';
import { buildTestTaskSeed } from '@heynixie/definitions/test-utils';
import {
  readRecords,
  withWriteTransaction,
  writeRecordsInTransaction,
} from '@heynixie/log/records';
import { defaultGateLimits, defaultOwnerPronouns, startMemoryStore } from '@heynixie/memory';
import { buildMockWriteCaller } from '@heynixie/memory/test-utils';
import { writeActionProposal } from '@heynixie/policy/action';
import { promptsOverrideProposedCodec } from '@heynixie/prompts';
import {
  buildProposeDeps,
  proposeInTransaction,
  readOpenProposals,
  readProposalStates,
} from '@heynixie/proposals';
import { isInboxRecord } from '@heynixie/tasks/inbox';
import { writeTaskControl } from '@heynixie/tasks/task';
import {
  buildTestRunSettings,
  buildTestTaskRunners,
  createTestTaskInState,
  readTestTasks,
} from '@heynixie/tasks/test-utils';
import invariant from 'tiny-invariant';
import { startTestLog } from '../test-utils/start-test-log';
import { createServerContext } from './create-server-context';

async function setupTest() {
  const stack = new AsyncDisposableStack();

  onTestFinished(() => stack.disposeAsync());

  const dataDir = await mkdtemp(join(tmpdir(), 'nixie-server-context-'));

  stack.defer(() => rm(dataDir, { recursive: true, force: true }));

  const started = await startTestLog(dataDir);

  stack.defer(() => started.writer.stop());

  const server = await createServerContext(started.writer, started.deploymentKey, {
    runSettings: buildTestRunSettings(),
    taskRunLimits: { turns: 25, dollars: 2 },
    defaultZone: 'UTC',
    features: [],
    runners: buildTestTaskRunners(),
  });

  const context = server.apiContext;
  const root = join(dataDir, 'definitions');

  await mkdir(root);
  await writeFile(join(root, 'nixie.yaml'), 'format: 2\n');
  await writeFile(join(root, 'persona.md'), '# Persona\n');

  const seeded = await runSeed({
    tasks: buildTestTaskSeed(),
    log: context.log,
    source: createPathSource({ directory: root }),
    buildPolicy: () => ({ rules: [], tools: [] }),
  });

  invariant(seeded.status === 'seeded', 'the definitions seed');

  server.inForce.set(seeded.inForce);

  const store = await startMemoryStore({
    log: context.log,
    definitions: context.definitions,
    gate: {
      check: () =>
        Promise.resolve({
          verdict: 'unsure',
          reason: 'no checker is wired',
          model: 'no-checker',
          failure: 'error',
        }),
      clock: context.clock,
      defaultZone: 'UTC',
      limits: defaultGateLimits,
      ownerName: 'the owner',
      ownerPronouns: defaultOwnerPronouns,
      getPromptsInForce: () => ({ snapshotHash: 'sha256:test', prompts: {} }),
    },
  });

  stack.defer(() => store.stop());

  const readMemory = () => store;

  return {
    context,
    seed: {
      actionProposal: async (taskID: string) => {
        await withWriteTransaction(context.log.writer, (tx) =>
          writeActionProposal(
            tx,
            { log: context.log, clock: context.clock, definitions: context.definitions },
            {
              definitions: context.definitions(),
              thread: taskID,
              callSequence: 1,
              tool: 'mail.send',
              effects: ['send'],
              cause: 'no_rule',
              input: { to: 'harbour@example.org' },
              destinations: [{ value: 'harbour@example.org', replyTarget: false }],
            },
          ),
        );
      },
      promptProposal: (taskID: string) =>
        withWriteTransaction(context.log.writer, async (tx) => {
          const created = await proposeInTransaction(buildProposeDeps(context), tx, {
            family: 'prompt',
            kind: 'internal_change',
            cause: 'prompt_override',
            riskClass: 'always_ask',
            actionHash: 'sha256:prompt',
            ruleHash: null,
            thread: taskID,
            taskID: null,
            deadlineAt: null,
            sameThing: 'compaction',
          });

          await writeRecordsInTransaction(tx, context.log, [
            {
              kind: 'prompts.override_proposed',
              thread: taskID,
              definitions: context.definitions(),
              payload: promptsOverrideProposedCodec.encode({
                proposalID: created.proposalID,
                promptID: 'compaction',
                proposalHash: 'sha256:prompt',
                baseHash: null,
                entry: { _template: '{{ parts.safety }}' },
                files: [],
                reason: 'Keep the safety part.',
                provenance: { runID: 'run-1', callID: 'call-1', profile: 'standard' },
              }),
            },
          ]);
        }),
      mandateProposal: async (taskID: string) => {
        await withWriteTransaction(context.log.writer, (tx) =>
          writeMandateProposal(
            tx,
            context,
            {
              maxHours: 24,
              readZone: () => Promise.resolve('UTC'),
              readVaultGroupShortIDs: () => Promise.resolve(new Map()),
            },
            {
              input: {
                title: 'Reply to invites',
                rules: [{ outcome: 'allow', tools: ['calendar.respond'] }],
              },
              proposedBy: 'nixie',
              thread: taskID,
            },
          ),
        );
      },
      taskWithProposal: async () => {
        const task = await createTestTaskInState(context, 'running');

        await store.writes.remember({
          text: 'Keeps a rowing boat at the lake',
          caller: buildMockWriteCaller({
            origin: 'task',
            thread: task.taskID,
            taskID: task.taskID,
          }),
        });

        return task.taskID;
      },
    },
    stopTask: (taskID: string) => writeTaskControl(context, { taskID, control: 'stop' }),
    stopTaskAndRollBack: (taskID: string) => {
      const withdraw = context.withdrawTaskProposals;

      invariant(
        withdraw !== undefined,
        'the server context wires the withdrawal of a stopped task',
      );

      return writeTaskControl(
        {
          ...context,
          withdrawTaskProposals: async (tx, id) => {
            await withdraw(tx, id);

            throw new Error('the stop fails after its withdrawal');
          },
        },
        { taskID, control: 'stop' },
      );
    },
    readOpenProposalIDs: async () => {
      const open = await readOpenProposals(context.log.writer.db, context.clock.now());

      return open.map((proposal) => proposal.id);
    },
    readProposalState: async (proposalID: string) => {
      const states = await readProposalStates(context.log.writer.db, [proposalID]);

      return states.get(proposalID);
    },
    listApprovalProposalIDs: async () => {
      const deps = buildProposalCoreDeps(context, {
        readMemory,
        runInForceSeed: () => Promise.resolve(),
      });

      const listed = await readApprovalItems(context, deps, readMemory);

      return listed.items.map((item) => item.proposal.proposalID);
    },
    listPending: () => store.proposals.listPending(),
    readTaskStates: async () => {
      const tasks = await readTestTasks(context.log.writer);

      return tasks.map((task) => task.state);
    },
    readInboxSettlements: async () => {
      const settled = await readRecords(context.log, {
        afterSequence: 0,
        kinds: ['proposals.settled'],
      });

      return settled.map((entry) => ({
        thread: entry.record.thread,
        outcome: entry.record.payload['outcome'],
        isInbox: isInboxRecord(entry.record),
      }));
    },
  };
}

test('it gives the API the stored files of the log, with the bytes of each', async () => {
  const ctx = await setupTest();

  const seeded = await seedCodeRunFiles(ctx.context.log, {
    thread: 'conversation',
    writes: { 'out/orders.csv': 'a,b\n' },
  });

  const fileID = seeded.files[0]?.file ?? '';

  const listed = await ctx.context.files?.list({ limit: 10 });
  const entry = await ctx.context.files?.readEntry(fileID);

  invariant(entry?.kind === 'ok', 'the file is stored');

  const bytes = await ctx.context.files?.readBytes(entry.row);

  expect({
    listed: listed?.files.map((file) => [file.file, file.name]),
    name: entry.name,
    text: new TextDecoder().decode(bytes),
  }).toStrictEqual({ listed: [[fileID, 'orders.csv']], name: 'orders.csv', text: 'a,b\n' });
});

test('it withdraws the open memory proposals of a task that the owner stops', async () => {
  const ctx = await setupTest();
  const taskID = await ctx.seed.taskWithProposal();

  await ctx.stopTask(taskID);

  const pending = await ctx.listPending();

  expect(pending).toStrictEqual([]);
});

test('it settles the withdrawn proposal in the inbox of the stopped task', async () => {
  const ctx = await setupTest();
  const taskID = await ctx.seed.taskWithProposal();

  await ctx.stopTask(taskID);

  const settlements = await ctx.readInboxSettlements();

  expect(settlements).toStrictEqual([{ thread: taskID, outcome: 'withdrawn', isInbox: true }]);
});

test('it leaves the task running and its proposal open when the stop fails after the withdrawal', async () => {
  const ctx = await setupTest();
  const taskID = await ctx.seed.taskWithProposal();

  await Promise.allSettled([ctx.stopTaskAndRollBack(taskID)]);

  const pending = await ctx.listPending();
  const states = await ctx.readTaskStates();

  expect([pending.length, states]).toStrictEqual([1, ['running']]);
});

test('it settles the open action proposal of a task that the owner stops as withdrawn', async () => {
  const ctx = await setupTest();
  const task = await createTestTaskInState(ctx.context, 'running');

  await ctx.seed.actionProposal(task.taskID);

  const [proposalID] = await ctx.readOpenProposalIDs();

  invariant(proposalID !== undefined, 'the action proposal is open');

  await ctx.stopTask(task.taskID);

  const state = await ctx.readProposalState(proposalID);

  expect(state).toBe('withdrawn');
});

test('it takes the card of a stopped task off the open list', async () => {
  const ctx = await setupTest();
  const task = await createTestTaskInState(ctx.context, 'running');

  await ctx.seed.actionProposal(task.taskID);

  const [proposalID] = await ctx.readOpenProposalIDs();

  invariant(proposalID !== undefined, 'the action proposal is open');

  const listedBefore = await ctx.listApprovalProposalIDs();

  expect(listedBefore).toContain(proposalID);

  await ctx.stopTask(task.taskID);

  const open = await ctx.readOpenProposalIDs();
  const listed = await ctx.listApprovalProposalIDs();

  expect([open, listed]).toStrictEqual([[], []]);
});

test('it settles the open prompt override of a task that the owner stops as withdrawn', async () => {
  const ctx = await setupTest();
  const task = await createTestTaskInState(ctx.context, 'running');

  await ctx.seed.promptProposal(task.taskID);

  const [proposalID] = await ctx.readOpenProposalIDs();

  invariant(proposalID !== undefined, 'the prompt override is open');

  await ctx.stopTask(task.taskID);

  const state = await ctx.readProposalState(proposalID);

  expect(state).toBe('withdrawn');
});

test('it settles the open mandate of a task that the owner stops as withdrawn', async () => {
  const ctx = await setupTest();
  const task = await createTestTaskInState(ctx.context, 'running');

  await ctx.seed.mandateProposal(task.taskID);

  const [proposalID] = await ctx.readOpenProposalIDs();

  invariant(proposalID !== undefined, 'the mandate is open');

  await ctx.stopTask(task.taskID);

  const state = await ctx.readProposalState(proposalID);

  expect(state).toBe('withdrawn');
});

test('it leaves the open proposal of another task open when the owner stops a task', async () => {
  const ctx = await setupTest();
  const stopped = await createTestTaskInState(ctx.context, 'running');

  await ctx.seed.actionProposal('another-task');
  await ctx.stopTask(stopped.taskID);

  const open = await ctx.readOpenProposalIDs();

  expect(open).toHaveLength(1);
});
