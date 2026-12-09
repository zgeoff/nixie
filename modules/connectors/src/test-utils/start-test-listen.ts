import type { BudgetsContext } from '@heynixie/budgets';
import { budgetProjections, buildBuiltInBudgets } from '@heynixie/budgets';
import type { GuardedValue } from '@heynixie/egress/credential';
import type { JSONObject, Log } from '@heynixie/log/records';
import type { DecisionPoint } from '@heynixie/policy/rules';
import { buildAllowingDecisionPoint } from '@heynixie/policy/test-utils';
import type { ToolRun } from '@heynixie/tools/definition';
import { buildToolRegistry } from '@heynixie/tools/registry';
import { runToolCall } from '@heynixie/tools/run';
import {
  buildStubActionQueue,
  parseFencedResult,
  testToolTextValues,
} from '@heynixie/tools/test-utils';
import type { FakeClock } from '@zgeoff/testing/clock';
import { createFakeClock } from '@zgeoff/testing/clock';
import { z } from 'zod';
import { buildListenTool } from '../listen/build-listen-tool';
import type { AudioListener } from '../types';
import type { OwnerAudioSeed } from './seed-owner-audio';
import { seedOwnerAudio } from './seed-owner-audio';
import { startTestLog } from './start-test-log';

export interface TestListenOptions {
  readonly listener: AudioListener;
  readonly listenTimeoutMs?: number;
  readonly maxAudioBytes?: number;

  // the charge for each call, in place of the default, for a test of the charge a deployment sets
  readonly priceMicrosPerCall?: number;

  // the values nixie holds as its own, which no result may carry
  readonly readOwnValues?: () => readonly string[];

  // a log that another package's test already started, in place of a new one, and the clock that
  // its writer reads
  readonly log?: Log;
  readonly clock?: FakeClock;
}

const thread = 'conversation';
const resultSchema = z.record(z.string(), z.json());

// Starts the log and the audio.listen tool behind the real tool endpoint, with the budgets that a
// deployment gives it, so a test sends a call and reads what the model, the budgets and the log
// hold after it.
export async function startTestListen(options: TestListenOptions) {
  const clock =
    options.clock ?? createFakeClock({ startMs: Date.parse('2026-12-01T08:00:00.000Z') });

  const started = await (options.log ?? startTestLog(clock));

  const missing = budgetProjections.filter(
    (projection) => !started.projections.includes(projection),
  );

  const log: Log = { ...started, projections: [...started.projections, ...missing] };

  const tool = buildListenTool({
    log,
    listener: options.listener,
    priceMicrosPerSecond: 50,
    priceMicrosPerCall: options.priceMicrosPerCall ?? 7500,
    ...(options.listenTimeoutMs === undefined ? {} : { listenTimeoutMs: options.listenTimeoutMs }),
    ...(options.maxAudioBytes === undefined ? {} : { maxAudioBytes: options.maxAudioBytes }),
  });

  const registry = buildToolRegistry([tool], testToolTextValues);

  const budgets: BudgetsContext = {
    log,
    clock,
    zone: 'UTC',
    definitions: () => ({ snapshotHash: 'sha256:test' }),
    builtIn: () =>
      buildBuiltInBudgets(['audio.listen'], {
        listen: { dayMicros: 1_000_000, monthMicros: 10_000_000 },
      }),
  };

  const decide: DecisionPoint = buildAllowingDecisionPoint();

  const run: ToolRun = {
    runID: 'run-1',
    thread,
    logThread: thread,
    tools: [tool.name],
    model: { model: 'model-a', profile: 'chat-direct' },
    session: { key: 'session-a', invalidatedThrough: 0 },
  };

  const toolOptions = {
    registry,
    decide,
    log,
    definitions: () => ({ snapshotHash: 'sha256:test' }),
    queue: buildStubActionQueue().queue,
    queuedWaitMs: 1000,
    budgets,
    ...(options.readOwnValues === undefined
      ? {}
      : { guarded: buildOwnValueGuard(options.readOwnValues) }),
  };

  return {
    log,
    budgets,
    tool,
    clock,
    thread,
    seedAudio: (audio: Omit<OwnerAudioSeed, 'thread'>) => seedOwnerAudio(log, { ...audio, thread }),
    seedAudioOn: (otherThread: string, audio: Omit<OwnerAudioSeed, 'thread'>) =>
      seedOwnerAudio(log, { ...audio, thread: otherThread }),
    read: async (input: JSONObject) => {
      const reply = await runToolCall(
        { tool: 'audio.listen', input, toolUseID: null },
        run,
        toolOptions,
      );

      return resultSchema.parse(parseFencedResult(reply));
    },
    call: (input: JSONObject) =>
      runToolCall({ tool: 'audio.listen', input, toolUseID: null }, run, toolOptions),
  };
}

function buildOwnValueGuard(readOwnValues: () => readonly string[]) {
  return {
    readValues: () =>
      Promise.resolve(
        readOwnValues().map((value): GuardedValue => ({
          value,
          kind: 'text',
          marker: '[secret removed]',
        })),
      ),
    minChars: 1,
  };
}
