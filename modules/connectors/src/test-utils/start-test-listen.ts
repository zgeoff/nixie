import type { BudgetsContext } from '@heynixie/budgets';
import { budgetProjections, buildBuiltInBudgets } from '@heynixie/budgets';
import type { JSONObject, Log } from '@heynixie/log/records';
import type { DecisionPoint } from '@heynixie/policy/rules';
import { buildAllowingDecisionPoint } from '@heynixie/policy/test-utils';
import type { ToolRun } from '@heynixie/tools/definition';
import { buildToolRegistry } from '@heynixie/tools/registry';
import { runToolCall } from '@heynixie/tools/run';
import { buildStubActionQueue } from '@heynixie/tools/test-utils';
import { createFakeClock } from '@zgeoff/testing/clock';
import { buildListenTool } from '../listen/build-listen-tool';
import type { AudioListener } from '../types';
import { readToolResult } from './read-tool-result';
import type { OwnerAudioSeed } from './seed-owner-audio';
import { seedOwnerAudio } from './seed-owner-audio';
import { startTestLog } from './start-test-log';

export interface TestListenOptions {
  readonly listener: AudioListener;
  readonly listenTimeoutMs?: number;

  // a log that another package's test already started, in place of a new one
  readonly log?: Log;
}

const thread = 'conversation';

// Starts the log and the listen tool behind the real tool endpoint, with the budgets that a
// deployment gives it, so a test sends a call and reads what the model, the budgets and the log
// hold after it.
export async function startTestListen(options: TestListenOptions) {
  const clock = createFakeClock({ startMs: Date.parse('2026-12-01T08:00:00.000Z') });

  const started = await (options.log ?? startTestLog(clock));

  const missing = budgetProjections.filter(
    (projection) => !started.projections.includes(projection),
  );

  const log: Log = { ...started, projections: [...started.projections, ...missing] };

  const tool = buildListenTool({
    log,
    listener: options.listener,
    ownerName: 'Robin',
    priceMicrosPerSecond: 50,
    priceMicrosPerCall: 4000,
    ...(options.listenTimeoutMs === undefined ? {} : { listenTimeoutMs: options.listenTimeoutMs }),
  });

  const registry = buildToolRegistry([tool]);

  const budgets: BudgetsContext = {
    log,
    clock,
    zone: 'UTC',
    definitions: () => ({ snapshotHash: 'sha256:test' }),
    builtIn: () =>
      buildBuiltInBudgets(['listen'], {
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
      const reply = await runToolCall({ tool: 'listen', input, toolUseID: null }, run, toolOptions);

      return readToolResult(reply);
    },
    call: (input: JSONObject) =>
      runToolCall({ tool: 'listen', input, toolUseID: null }, run, toolOptions),
  };
}
