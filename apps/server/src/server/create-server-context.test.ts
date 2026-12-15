import { expect, onTestFinished, test } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildProposalCoreDeps, readApprovalItems } from '@heynixie/api';
import { seedCodeRunFiles } from '@heynixie/connectors/test-utils';
import { createPathSource, runSeed, writeMandateProposal } from '@heynixie/definitions';
import { buildTestTaskSeed } from '@heynixie/definitions/test-utils';
import { withWriteTransaction, writeRecordsInTransaction } from '@heynixie/log/records';
import { writeActionProposal } from '@heynixie/policy/action';
import { promptsOverrideProposedCodec } from '@heynixie/prompts';
import {
  buildProposeDeps,
  proposeInTransaction,
  readOpenProposals,
  readProposalStates,
} from '@heynixie/proposals';
import { writeTaskControl } from '@heynixie/tasks/task';
import {
  buildTestRunSettings,
  buildTestTaskRunners,
  createTestTaskInState,
} from '@heynixie/tasks/test-utils';
import invariant from 'tiny-invariant';
import { buildBodyFieldReaders } from '../feature/build-body-field-readers';
import { collectProviders } from '../feature/collect-providers';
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
    bodyFieldReaders: buildBodyFieldReaders(collectProviders(['mail']), 604_800_000),
    runSettings: buildTestRunSettings(),
    taskRunLimits: { turns: 25, dollars: 2 },
    defaultZone: 'UTC',
    features: ['mail'],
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
              destinations: [{ value: 'harbour@example.org' }],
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
    },
    stopTask: (taskID: string) => writeTaskControl(context, { taskID, control: 'stop' }),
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
        readMemory: () => null,
        runInForceSeed: () => Promise.resolve(),
      });

      const listed = await readApprovalItems(context, deps);

      return listed.items.map((item) => item.proposal.proposalID);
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

test('it uses the configured mail fields when listing approvals outside HTTP', async () => {
  const ctx = await setupTest();
  const task = await createTestTaskInState(ctx.context, 'running');

  await ctx.seed.actionProposal(task.taskID);

  const deps = buildProposalCoreDeps(ctx.context, {
    readMemory: () => null,
    runInForceSeed: () => Promise.resolve(),
  });

  const listed = await readApprovalItems(ctx.context, deps);

  expect(listed.items.map((item) => item.body.fields?.['replyWake'])).toStrictEqual([
    '7d, the default',
  ]);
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
