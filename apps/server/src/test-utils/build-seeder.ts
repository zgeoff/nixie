import { buildIdentitySeeder } from '@heynixie/api/test-utils';
import type { IdentitySeederDeps } from '@heynixie/api/test-utils';
import type { Clock } from '@heynixie/clock';
import { systemClock } from '@heynixie/clock';
import { buildConnectorSeeder } from '@heynixie/connectors/test-utils';
import type { RecordInput } from '@heynixie/log/records';
import { withWriteTransaction, writeRecords } from '@heynixie/log/records';
import { readTestRecordRows } from '@heynixie/log/test-utils';
import {
  messageFieldsSchema,
  modelMessageCodec,
  modelReplyCodec,
  modelRequestStartedCodec,
} from '@heynixie/models';
import { seedTranscriptRecords } from '@heynixie/models/test-utils';
import { writeActionProposal } from '@heynixie/policy/action';
import { seedKeptReply } from '@heynixie/sessions/test-utils';
import { buildStepRunID, writeCallTask } from '@heynixie/tasks/runner';
import type { TasksContext } from '@heynixie/tasks/task';
import { conversationTaskID, writeTaskControl } from '@heynixie/tasks/task';
import { buildTaskSeeder } from '@heynixie/tasks/test-utils';
import { seedPurchase } from '@heynixie/wallet/test-utils';
import invariant from 'tiny-invariant';
import type { BegunPurgeOptions } from './seed-begun-purge';
import { seedBegunPurge } from './seed-begun-purge';
import { seedDefinitionConflict } from './seed-definition-conflict';
import { seedHeldTasks } from './seed-held-tasks';
import { seedOpenHandover } from './seed-open-handover';
import { seedOpenTakeover } from './seed-open-takeover';
import { seedRuleConflict } from './seed-rule-conflict';
import { seedUncheckedRuleApprovals } from './seed-unchecked-rule-approvals';
import { startDataLog } from './start-data-log';
import type { BootFiles } from './write-boot-files';

export type TestDeps = IdentitySeederDeps;

export function buildSeeder(deps: TestDeps) {
  return {
    ...buildTaskSeeder(deps),
    ...buildConnectorSeeder({ log: deps.context.log }),
    ...buildIdentitySeeder(deps),
  };
}

type DataFiles = Pick<BootFiles, 'dataDir' | 'deploymentKey'>;

export type BootSeederFiles = DataFiles & Pick<BootFiles, 'configPath'>;

// Binds the seeds of a stopped nixie to its boot files: each one opens the data directory, so no
// nixie may hold the data's writer lock.
export function buildBootSeeder(files: BootSeederFiles) {
  return {
    begunPurge: (options?: BegunPurgeOptions) => seedBegunPurge(files, options),
    heldTasks: () => seedHeldTasks(files),
    purchase: (fingerprint: string, clock: Clock) =>
      runInDataLog(files, (context) => seedPurchase(context, { card: fingerprint }), clock),
    paymentProposal: (account: string) =>
      runInDataLog(files, (context) =>
        withWriteTransaction(context.log.writer, (tx) =>
          writeActionProposal(tx, context, {
            definitions: context.definitions(),
            thread: 'conversation',
            callSequence: 1,
            tool: 'wallet.pay',
            effects: ['spend'],
            cause: 'always_ask',
            input: {
              tab: 'page',
              submit: 'buy',
              item: 'glaze',
              amount: { value: '3.00', currency: 'USD' },
            },
            expectWindow: {
              account,
              entryVersion: 1,
              origin: 'https://market.example.test',
              total: '3.00 USD',
            },
            destinations: [],
          }),
        ),
      ),

    // the task of a call that a nixie with voice left ready, as a restart finds it
    callTask: () =>
      runInDataLog(files, (context) =>
        withWriteTransaction(context.log.writer, (tx) =>
          writeCallTask(tx, context, { callID: 'plum-call-2' }),
        ),
      ),
    openHandover: () => seedOpenHandover(files),
    openTakeover: () => seedOpenTakeover(files),
    ruleConflict: () => seedRuleConflict(files),
    uncheckedRuleApprovals: () => seedUncheckedRuleApprovals(files),
    definitionConflict: () => seedDefinitionConflict(files),
    driftedTask: (taskID: string) =>
      runInDataLog(files, (context) => buildTaskSeeder({ context }).driftedTask(taskID)),
    strayReply: (taskID: string, runID = `${taskID}:9@1`) =>
      runInDataLog(files, async (context) => {
        await writeRecords(context.log, [
          {
            kind: 'model.reply',
            definitions: { snapshotHash: 'sha256:test' },
            thread: taskID,
            payload: { messageID: 'msg-stray', runID },
            erasable: { text: 'A reply no step kept.' },
          },
        ]);
      }),

    // a conversation step's kept reply, stored with its message, whose step never commits
    keptReply: () =>
      runInDataLog(files, async (context) => {
        const step = await buildTaskSeeder({ context }).conversationStep();

        await seedKeptReply(context, {
          claim: step.claim,
          thread: conversationTaskID,
          text: 'The morning tide is at 06:42.',
        });
      }),

    // a second kept reply for one request, which no code writes: the loop harness stores a reply
    // only while no message names its request; returns both replies' sequences
    repeatedKeptReply: () =>
      runInDataLog(files, async (context) => {
        const step = await buildTaskSeeder({ context }).conversationStep();

        const reply = await seedKeptReply(context, {
          claim: step.claim,
          thread: conversationTaskID,
          text: 'The morning tide is at 06:42.',
        });

        const [repeated] = await writeRecords(context.log, [
          {
            kind: modelReplyCodec.kind,
            definitions: context.definitions(),
            thread: conversationTaskID,
            payload: reply.payload,
            erasable: { text: 'The morning tide is at 06:42.' },
          },
        ]);

        invariant(repeated, 'the repeated reply was written');

        return [reply.sequence, repeated.sequence];
      }),

    // a kept reply, with its request and message, written after a stop of its run, which no code
    // writes: a stop frees the lease that each write of the step checks; returns the reply's
    // sequence in a list
    keptReplyAfterStop: () =>
      runInDataLog(files, async (context) => {
        const step = await buildTaskSeeder({ context }).conversationStep();

        await writeTaskControl(context, { taskID: conversationTaskID, control: 'stop' });

        const [request] = await writeRecords(context.log, [
          buildRawRequestStart(context, step.claim.stepKey),
        ]);

        invariant(request, 'the request was written');

        const [, reply] = await writeRecords(context.log, [
          buildRawMessage(context, request.sequence),
          buildRawKeptReply(context, request.sequence, buildStepRunID(step.claim)),
        ]);

        invariant(reply, 'the reply was written');

        return [reply.sequence];
      }),

    // a kept reply whose request has no message, which no code writes: the loop harness stores
    // both in one transaction; returns the reply's sequence in a list
    keptReplyWithoutMessage: () =>
      runInDataLog(files, async (context) => {
        const step = await buildTaskSeeder({ context }).conversationStep();

        const [request] = await writeRecords(context.log, [
          buildRawRequestStart(context, step.claim.stepKey),
        ]);

        invariant(request, 'the request was written');

        const [reply] = await writeRecords(context.log, [
          buildRawKeptReply(context, request.sequence, buildStepRunID(step.claim)),
        ]);

        invariant(reply, 'the reply was written');

        return [reply.sequence];
      }),

    // a call of the code tool, whose forget destroys the sandbox that the call's ID owns, then
    // erases the record key that seals the call's input; returns the call record's sequence and
    // that key's ID
    codeCall: (thread: string, callID: string) =>
      runInDataLog(files, async (context) => {
        const [call] = await writeRecords(context.log, [
          {
            kind: 'tool_called',
            definitions: { snapshotHash: 'sha256:test' },
            thread,
            payload: { callID, runID: `${thread}:1@1`, toolUseID: null, tool: 'code.run' },
            erasable: { input: { code: "print('plum')" } },
          },
        ]);

        invariant(call !== undefined, 'the call record was written');

        const rows = await readTestRecordRows(context.log.writer);

        const keyID = rows.find((row) => row.sequence === call.sequence)?.key_id;

        invariant(typeof keyID === 'string', 'the call record is sealed under a record key');

        return { sequence: call.sequence, keyID };
      }),
    goneHolderLease: (taskID: string) =>
      runInDataLog(files, (context) => buildTaskSeeder({ context }).goneHolderLease(taskID)),

    // a closed task whose thread holds a transcript and no sandbox; returns the task's ID
    endedTaskTranscript: () =>
      runInDataLog(files, async (context) => {
        const seed = buildTaskSeeder({ context });

        const starter = await seed.conversationStep();

        const taskID = await seed.closedTask({
          starter: starter.claim,
          name: 'Tide tables',
          brief: 'Find the high tides for Saturday.',
        });

        await seedTranscriptRecords(context, taskID);

        return taskID;
      }),
  };
}

export type BootSeeder = ReturnType<typeof buildBootSeeder>;

async function runInDataLog<Result>(
  files: DataFiles,
  run: (context: TasksContext) => Promise<Result>,
  clock: Clock = systemClock,
): Promise<Result> {
  const testLog = await startDataLog({ ...files, clock });

  try {
    return await run(testLog.context);
  } finally {
    await testLog.writer.stop();
  }
}

const rawModel = { model: 'claude-test-1', profile: 'loop-test' };

function buildRawRequestStart(context: TasksContext, stepKey: string): RecordInput {
  return {
    kind: modelRequestStartedCodec.kind,
    definitions: context.definitions(),
    thread: conversationTaskID,
    payload: modelRequestStartedCodec.encode({
      ...rawModel,
      purpose: 'turn',
      stepKey,
      inputHash: 'a1'.repeat(32),
    }),
  };
}

function buildRawMessage(context: TasksContext, request: number): RecordInput {
  return {
    kind: modelMessageCodec.kind,
    definitions: context.definitions(),
    thread: conversationTaskID,
    payload: modelMessageCodec.encode({ ...rawModel, request, stop: 'end', calls: 0 }),
    erasable: messageFieldsSchema.parse({
      message: {
        role: 'assistant',
        content: [{ type: 'text', text: 'The morning tide is at 06:42.' }],
        source: { provider: 'anthropic', api: 'anthropic-messages', model: 'claude-test-1' },
      },
    }),
  };
}

function buildRawKeptReply(context: TasksContext, request: number, runID: string): RecordInput {
  return {
    kind: modelReplyCodec.kind,
    definitions: context.definitions(),
    thread: conversationTaskID,
    payload: modelReplyCodec.encode({
      ...rawModel,
      messageID: `loop-request-${request}`,
      runID,
    }),
    erasable: { text: 'The morning tide is at 06:42.' },
  };
}
