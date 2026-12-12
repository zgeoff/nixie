import { budgetProjections, buildBuiltInBudgets } from '@heynixie/budgets';
import type { Clock } from '@heynixie/clock';
import type { Log } from '@heynixie/log/records';
import { logProjections } from '@heynixie/log/records';
import type { Writer } from '@heynixie/log/storage';
import { startTestLog } from '@heynixie/log/test-utils';
import type { FakeClock } from '@zgeoff/testing/clock';
import { doNotDisturbProjection } from '../do-not-disturb/do-not-disturb-projection';
import { callsProjection } from '../projection/calls-projection';
import type { CallsContext, CreateCallTask, VoiceDefinitions } from '../types';
import { buildCallRuntime } from '../utils/build-call-runtime';
import { callBudgetName } from '../utils/call-budget-ids';
import { defaultVoiceDefinitions } from '../voice/voice-definitions-schema';
import type { FakeSpeechLayer } from './build-fake-speech-layer';
import { buildFakeSpeechLayer } from './build-fake-speech-layer';

export interface TestCallsOptions {
  // 'off' leaves the voice config out, which turns calls off
  readonly voice?: 'on' | 'off';

  // 'absent' wires no speech layer, as a server with no adapter does
  readonly speech?: 'wired' | 'absent';

  // the price per minute in micros that the voice definitions hold; null leaves it unset
  readonly pricePerMinuteMicros?: number | null;

  // how many devices hold a push subscription; 'off' sends no web push, as a server with no
  // `channels.push` section does
  readonly pushDevices?: number | 'off';

  // whether every time falls in the quiet hours
  readonly isQuietHours?: boolean;

  // the voice config's `ring_in_quiet_hours`
  readonly ringInQuietHours?: boolean;

  // the voice config's `rings_per_hour`
  readonly ringsPerHour?: number;
}

interface SentRing {
  readonly callID: string;
  readonly timeToLiveSeconds: number;
}

export interface TestCallsContext {
  readonly context: CallsContext;
  readonly speech: FakeSpeechLayer;

  // each task that the seam created, in order
  readonly createdTasks: readonly (CreateCallTask & { readonly taskID: string })[];

  // each task whose turn the module interrupted
  readonly interrupted: readonly string[];

  // each event that the calls module logged
  readonly logged: readonly { readonly event: string; readonly fields: unknown }[];

  // each call that the module reported in the transaction that ended it
  readonly strandedReports: readonly string[];

  // each task that the module closed in the transaction that ended its call
  readonly closedTasks: readonly string[];

  // Makes the call task the seam created run no more turns, as a failed or closed task does.
  readonly endTask: (taskID: string) => void;

  // each ring that the module sent as a push, with its call ID and the push's lifetime; a ring
  // whose lifetime read null sends nothing and reaches no device
  readonly ringsSent: readonly SentRing[];

  // Sets how many push services take the next rings, as when every device's subscription is gone.
  readonly setRingReach: (count: number) => void;
}

export interface TestCalls extends TestCallsContext {
  readonly writer: Writer;
  readonly log: Log;
  readonly clock: FakeClock;
}

export interface TestCallsParts {
  readonly log: Log;
  readonly clock: Clock;
}

// The calls context on a log that folds the budget and call records, with the fake speech layer
// and a call budget zone of UTC.
export function buildTestCallsContext(
  parts: TestCallsParts,
  options: TestCallsOptions = {},
): TestCallsContext {
  const definitions = { snapshotHash: 'sha256:aa11' };
  const speech = buildFakeSpeechLayer();
  const createdTasks: (CreateCallTask & { readonly taskID: string })[] = [];
  const logged: { event: string; fields: unknown }[] = [];
  const interrupted: string[] = [];
  const strandedReports: string[] = [];
  const closedTasks: string[] = [];

  const endedTasks = new Set<string>();

  const ringsSent: SentRing[] = [];
  const pushDevices = options.pushDevices ?? 1;
  const reach = { count: pushDevices === 'off' ? 0 : pushDevices };

  const voice: VoiceDefinitions = {
    ...defaultVoiceDefinitions,
    pricePerMinuteMicros:
      options.pricePerMinuteMicros === undefined ? 50_000 : options.pricePerMinuteMicros,
  };

  const context: CallsContext = {
    log: parts.log,
    clock: parts.clock,
    definitions: () => definitions,
    logEvent: (event, fields) => {
      logged.push({ event, fields });
    },
    budgets: {
      log: parts.log,
      clock: parts.clock,
      zone: 'UTC',
      definitions: () => definitions,
      builtIn: () => buildBuiltInBudgets([callBudgetName]),
    },
    voice:
      options.voice === 'off'
        ? null
        : {
            provider: 'gpt-live',
            credential: 'deployment:speech_key',
            ring_in_quiet_hours: options.ringInQuietHours ?? false,
            ring_seconds: 45,
            rings_per_hour: options.ringsPerHour ?? 3,
          },
    speech: options.speech === 'absent' ? null : speech,
    readVoiceDefinitions: () => voice,
    createTask: (_tx, input) => {
      const taskID = crypto.randomUUID();

      createdTasks.push({ ...input, taskID });

      return Promise.resolve(taskID);
    },
    readInstructions: () => Promise.resolve('the voice-call prompt'),
    interruptTurn: (taskID) => {
      interrupted.push(taskID);

      return Promise.resolve();
    },
    writeStrandedReport: (_tx, call) => {
      if (!endedTasks.has(call.taskID) || strandedReports.includes(call.callID)) {
        return Promise.resolve(false);
      }

      strandedReports.push(call.callID);

      return Promise.resolve(true);
    },
    closeTask: (_tx, taskID) => {
      closedTasks.push(taskID);

      return Promise.resolve();
    },
    ringPush:
      pushDevices === 'off'
        ? null
        : {
            countDevices: () => Promise.resolve(pushDevices),
            send: async (ring) => {
              const check = await ring.readSendCheck();

              if (check.kind === 'hold') {
                return { kind: 'held', reason: check.reason };
              }

              ringsSent.push({ callID: ring.callID, timeToLiveSeconds: check.timeToLiveSeconds });

              return { kind: 'sent', reached: reach.count };
            },
          },
    probeQuietHours: () => Promise.resolve(options.isQuietHours ?? false),
    runtime: buildCallRuntime(),
    sessions: new Map(),
    openings: new Set(),
  };

  return {
    context,
    speech,
    createdTasks,
    logged,
    interrupted,
    strandedReports,
    closedTasks,
    endTask: (taskID) => {
      endedTasks.add(taskID);
    },
    ringsSent,
    setRingReach: (count) => {
      reach.count = count;
    },
  };
}

// A log that folds the budget and call records, and the calls context on top. The clock starts at
// 09:00 UTC on 2026-10-16.
export async function startTestCalls(options: TestCallsOptions = {}): Promise<TestCalls> {
  const started = await startTestLog();

  const log: Log = {
    ...started.log,
    projections: [...logProjections, ...budgetProjections, callsProjection, doNotDisturbProjection],
  };

  return {
    writer: started.writer,
    log,
    clock: started.clock,
    ...buildTestCallsContext({ log, clock: started.clock }, options),
  };
}
