import type { Clock } from '@heynixie/clock';
import { systemClock } from '@heynixie/clock';
import type { Destination, Refused, StartRefusalCode } from '@heynixie/handoff/runtime';
import {
  buildReminderOperations,
  runDeliveryPass,
  startWorkingCopy,
} from '@heynixie/handoff/runtime';
import type { Log } from '@heynixie/log/records';
import type { Logger } from '@heynixie/logger';
import { makeLogger, toErrorFields } from '@heynixie/logger';
import { decideHeadlessCall } from './decide-headless-call';
import type {
  Actor,
  CallResult,
  Client,
  OperationName,
  OperationShapes,
  OperationTable,
} from './types';

export interface HeadlessConfig {
  // the working copy that a committed takeover made
  readonly dataDir: string;

  // base64 of the 32-byte deployment key
  readonly keyFile: string;

  // the time between delivery passes, 20 seconds by default
  readonly everyMs?: number;
}

export interface HeadlessDeps {
  readonly destination: Destination;
  readonly clock?: Clock;
  readonly logger?: Logger;
}

export interface Headless {
  // calls on behalf of one actor; the policy decides each call before anything runs
  readonly client: (actor: Actor) => Client;

  // one delivery pass now, after any pass already running
  readonly tick: () => Promise<void>;

  // refuses new calls, waits for the admitted calls and any pass in flight, then stops the writer
  readonly stop: () => Promise<void>;
}

export type Started =
  | { readonly kind: 'running'; readonly host: Headless }
  | Refused<StartRefusalCode>;

const defaultEveryMs = 20_000;

// The standard headless distribution: v1's writer on the working copy, the reminder operations,
// and a delivery pass that hands each due reminder to the destination. The caller starts it;
// nothing in nixie starts it on its own.
export async function startHeadless(config: HeadlessConfig, deps: HeadlessDeps): Promise<Started> {
  const clock = deps.clock ?? systemClock;
  const logger = deps.logger ?? makeLogger();

  const opened = await startWorkingCopy({
    dataDir: config.dataDir,
    keyFile: config.keyFile,
    clock,
  });

  if (opened.kind === 'refused') {
    return opened;
  }

  const stopping = new AbortController();
  const admitted = new Set<Promise<unknown>>();

  const passes = { last: Promise.resolve<readonly string[]>([]) };

  const runPass = (): Promise<readonly string[]> => {
    passes.last = runAfter(passes.last, () =>
      runStoppablePass(opened.log, deps.destination, stopping.signal),
    );

    return passes.last;
  };

  const operations: OperationTable = buildReminderOperations({ log: opened.log, runPass });

  const loop = runPassLoop({
    runPass,
    clock,
    everyMs: config.everyMs ?? defaultEveryMs,
    signal: stopping.signal,
    logger,
  });

  const admit = <T>(work: () => Promise<T>): Promise<T> => {
    const running = work();

    admitted.add(running);

    return withRemoval(running, () => admitted.delete(running));
  };

  return {
    kind: 'running',
    host: {
      client: (actor) => ({
        call: (operation, input) =>
          stopping.signal.aborted
            ? Promise.resolve({ kind: 'stopped' })
            : admit(() => runCall({ actor, operation, input, operations })),
      }),
      tick: async () => {
        await runPass();
      },
      stop: async () => {
        stopping.abort();

        await Promise.allSettled(admitted);

        await loop;

        await Promise.allSettled([passes.last]);
        await opened.writer.stop();
      },
    },
  };
}

// Waits for the earlier pass, whatever its outcome, so that passes never overlap. The earlier pass
// reported its own failure to its own caller.
async function runAfter<T>(earlier: Promise<unknown>, work: () => Promise<T>): Promise<T> {
  await Promise.allSettled([earlier]);

  return work();
}

function runStoppablePass(
  log: Log,
  destination: Destination,
  signal: AbortSignal,
): Promise<readonly string[]> {
  return signal.aborted ? Promise.resolve([]) : runDeliveryPass(log, destination, signal);
}

interface PassLoop {
  readonly runPass: () => Promise<readonly string[]>;
  readonly clock: Clock;
  readonly everyMs: number;
  readonly signal: AbortSignal;
  readonly logger: Logger;
}

async function runPassLoop(loop: PassLoop): Promise<void> {
  while (!loop.signal.aborted) {
    try {
      await loop.runPass();
    } catch (error) {
      loop.logger('headless.delivery_failed', toErrorFields(error), 'error');
    }

    await loop.clock.sleep(loop.everyMs, loop.signal);
  }
}

async function withRemoval<T>(running: Promise<T>, remove: () => void): Promise<T> {
  try {
    return await running;
  } finally {
    remove();
  }
}

interface Call<Name extends OperationName> {
  readonly actor: Actor;
  readonly operation: Name;
  readonly input: unknown;
  readonly operations: OperationTable;
}

async function runCall<Name extends OperationName>(
  call: Call<Name>,
): Promise<CallResult<OperationShapes[Name]['output']>> {
  const decision = await decideHeadlessCall(call.actor, call.operation);

  if (decision.kind !== 'allow') {
    return { kind: 'denied', reason: decision.reason };
  }

  const operation = call.operations[call.operation];
  const parsed = operation.parse(call.input);

  if (parsed.kind === 'invalid') {
    return { kind: 'invalid', issue: parsed.issue };
  }

  try {
    const value = await operation.run(parsed.input);

    return { kind: 'done', value };
  } catch (error) {
    return { kind: 'failed', reason: error instanceof Error ? error.message : String(error) };
  }
}
