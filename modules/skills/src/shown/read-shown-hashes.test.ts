import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { withWriteTransaction, writeRecords } from '@heynixie/log/records';
import { startTestWriter } from '@heynixie/log/test-utils';
import { modelTurnEndedCodec } from '@heynixie/models';
import { taskStepStartedCodec } from '@heynixie/tasks/runner';
import type { StepRunRef } from '@heynixie/tasks/task';
import { taskStepCommittedCodec } from '@heynixie/tasks/task';
import { match } from 'ts-pattern';
import { readShownHashes } from './read-shown-hashes';
import { writeShownMarks } from './write-shown-marks';

type StepEvent =
  | { readonly kind: 'started'; readonly stepKey: string; readonly generation: number }
  | { readonly kind: 'shown'; readonly stepKey: string; readonly generation: number }
  | { readonly kind: 'turn_ended' }
  | { readonly kind: 'committed'; readonly stepKey: string };

async function setupTest() {
  const directory = await mkdtemp(join(tmpdir(), 'nixie-skill-shown-'));

  onTestFinished(() => rm(directory, { recursive: true, force: true }));

  const writer = await startTestWriter({ dataDir: directory });

  onTestFinished(() => writer.stop());

  const deploymentKey = await crypto.subtle.generateKey({ name: 'AES-KW', length: 256 }, false, [
    'wrapKey',
    'unwrapKey',
  ]);

  const log = { writer, deploymentKey, projections: [] };
  const contextKey = crypto.randomUUID();
  const definitions = { snapshotHash: 'sha256:test' };

  const writeStepRecord = (event: Exclude<StepEvent, { kind: 'shown' }>) =>
    writeRecords(log, [
      match(event)
        .with({ kind: 'started' }, (started) => ({
          kind: taskStepStartedCodec.kind,
          definitions,
          thread: 'task-1',
          payload: taskStepStartedCodec.encode({
            taskID: 'task-1',
            stepKey: started.stepKey,
            generation: started.generation,
          }),
        }))
        .with({ kind: 'committed' }, (committed) => ({
          kind: taskStepCommittedCodec.kind,
          definitions,
          thread: 'task-1',
          stepKey: committed.stepKey,
          payload: taskStepCommittedCodec.encode({
            taskID: 'task-1',
            nextState: 'waiting',
            readCursor: 0,
            sessionBoundary: null,
            timers: [],
          }),
        }))
        .with({ kind: 'turn_ended' }, () => ({
          kind: modelTurnEndedCodec.kind,
          definitions,
          thread: 'task-1',
          payload: modelTurnEndedCodec.encode({
            model: 'claude-test',
            profile: 'task-direct',
            stopReason: 'end_turn',
            turns: 1,
            inputTokens: 0,
            outputTokens: 0,
            cacheReadTokens: 0,
            cacheWriteTokens: 0,
            pinnedCore: [],
            retrieved: [],
            invalidatedThrough: 0,
            sessionImageBytes: 0,
            sessionImageCount: 0,
          }),
        }))
        .exhaustive(),
    ]);

  return {
    readShownHashes: (ownStep: StepRunRef) =>
      readShownHashes(writer.db, { contextKey, thread: 'task-1', step: ownStep }),
    seed: {
      // each mark takes the sequence of the record before it as its result's, as a result record
      // written just after that record would
      events: async (events: readonly StepEvent[]) => {
        let sequence = 0;

        for (const event of events) {
          const resultSequence = sequence;

          sequence = await match(event)
            .with({ kind: 'shown' }, async (shown) => {
              await withWriteTransaction(writer, (tx) =>
                writeShownMarks(
                  tx,
                  {
                    contextKey,
                    thread: 'task-1',
                    step: { stepKey: shown.stepKey, generation: shown.generation },
                  },
                  { skillHashes: ['a'.repeat(64)], resultSequence },
                ),
              );

              return resultSequence;
            })
            .otherwise(async (step) => {
              const [written] = await writeStepRecord(step);

              return written?.sequence ?? resultSequence;
            });
        }
      },
    },
  };
}

test.each([
  {
    label: 'a body shown earlier in the running step attempt',
    events: [
      { kind: 'started', stepKey: 'task-1:1', generation: 1 },
      { kind: 'shown', stepKey: 'task-1:1', generation: 1 },
    ],
    ownStep: { stepKey: 'task-1:1', generation: 1 },
    shown: ['a'.repeat(64)],
  },
  {
    label: 'a body shown in a step attempt that failed',
    events: [
      { kind: 'started', stepKey: 'task-1:1', generation: 1 },
      { kind: 'shown', stepKey: 'task-1:1', generation: 1 },
      { kind: 'started', stepKey: 'task-1:1', generation: 2 },
    ],
    ownStep: { stepKey: 'task-1:1', generation: 2 },
    shown: [],
  },
  {
    label: 'a body shown in a late call of an attempt whose lease expired',
    events: [
      { kind: 'started', stepKey: 'task-1:1', generation: 1 },
      { kind: 'started', stepKey: 'task-1:1', generation: 2 },
      { kind: 'shown', stepKey: 'task-1:1', generation: 1 },
      { kind: 'turn_ended' },
      { kind: 'committed', stepKey: 'task-1:1' },
      { kind: 'started', stepKey: 'task-1:2', generation: 3 },
    ],
    ownStep: { stepKey: 'task-1:2', generation: 3 },
    shown: [],
  },
  {
    label: 'a body shown in a step that committed only a limit result',
    events: [
      { kind: 'started', stepKey: 'task-1:1', generation: 1 },
      { kind: 'shown', stepKey: 'task-1:1', generation: 1 },
      { kind: 'committed', stepKey: 'task-1:1' },
      { kind: 'started', stepKey: 'task-1:2', generation: 2 },
    ],
    ownStep: { stepKey: 'task-1:2', generation: 2 },
    shown: [],
  },
  {
    label: 'a body shown in a committed step whose turn was kept',
    events: [
      { kind: 'started', stepKey: 'task-1:1', generation: 1 },
      { kind: 'shown', stepKey: 'task-1:1', generation: 1 },
      { kind: 'turn_ended' },
      { kind: 'committed', stepKey: 'task-1:1' },
      { kind: 'started', stepKey: 'task-1:2', generation: 2 },
    ],
    ownStep: { stepKey: 'task-1:2', generation: 2 },
    shown: ['a'.repeat(64)],
  },
] as const)('it counts $label as shown only when the model kept it', async (row) => {
  const ctx = await setupTest();

  await ctx.seed.events(row.events);

  const shown = await ctx.readShownHashes(row.ownStep);

  expect(shown).toStrictEqual(new Set(row.shown));
});
