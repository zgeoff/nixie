import type { Clock } from '@heynixie/clock';
import { startSweep } from '@heynixie/clock';
import type { Operation } from '@heynixie/handoff/runtime';
import type { Logger } from '@heynixie/logger';
import { isRecord } from '@zgeoff/std';
import type {
  Actor,
  CallResult,
  Client,
  Decision,
  OperationName,
  OperationShapes,
  OperationTable,
  Policy,
  PolicyCallOf,
  ShapeMap,
} from './types';

export interface HostOptions {
  readonly operations: OperationTable;
  readonly policy: Policy;

  // background work on a timer, which gets the stop signal
  readonly pass: {
    readonly everyMs: number;
    readonly run: (signal: AbortSignal) => Promise<unknown>;
  };
  readonly clock: Clock;
  readonly logger: Logger;
}

export interface Host {
  // calls for one actor, limited to grant; the actor and the grant are copied when the client is made
  readonly client: <const Grant extends OperationName>(
    actor: Actor,
    grant: readonly Grant[],
  ) => Client<Grant>;

  // one run of the pass now, after any run already in flight
  readonly tick: () => Promise<void>;

  // refuses new calls, answers stopped to calls the policy has not yet allowed, then waits for
  // running operations and the pass in flight, but not for a policy that has yet to answer
  readonly stop: () => Promise<void>;
}

// Admits each call through the grant, the input's parse and the policy, in that order. Only an
// explicit allow runs an operation, and an operation that has started runs to its end. The host
// owns no storage: its caller opens what the operations read and closes it after stop.
export function startHost(options: HostOptions): Host {
  const stopping = new AbortController();
  const admitted = new Set<Promise<unknown>>();

  const admit = <T>(work: () => Promise<T>): Promise<T> => {
    const running = work();

    admitted.add(running);

    return withRemoval(running, () => {
      admitted.delete(running);
    });
  };

  const sweep = startSweep({
    clock: options.clock,
    intervalMs: options.pass.everyMs,
    runOnStart: true,
    run: () => options.pass.run(stopping.signal),
    onError: (error) => {
      options.logger('headless.pass_failed', { error: nameError(error) }, 'error');
    },
  });

  return {
    client: (actor, grant) => {
      const caller: Actor = Object.freeze({ id: actor.id, role: actor.role });

      const granted: ReadonlySet<string> = new Set(grant);

      return {
        call: (operation, input) =>
          stopping.signal.aborted
            ? Promise.resolve({ kind: 'stopped' })
            : runCall<OperationShapes, typeof operation>({
                actor: caller,
                operation,
                input,
                isGranted: granted.has(operation),
                operations: options.operations,
                policy: options.policy,
                logger: options.logger,
                signal: stopping.signal,
                admit,
              }),
      };
    },
    tick: async () => {
      if (!stopping.signal.aborted) {
        await admit(() => options.pass.run(stopping.signal));
      }
    },
    stop: async () => {
      stopping.abort();

      while (admitted.size > 0) {
        await Promise.allSettled(admitted);
      }

      await sweep.stop();
    },
  };
}

async function withRemoval<T>(running: Promise<T>, remove: () => void): Promise<T> {
  try {
    return await running;
  } finally {
    remove();
  }
}

// The class of an error, never its message, which can hold private text.
function nameError(error: unknown): string {
  return error instanceof Error ? error.name : typeof error;
}

// Generic over the shapes, so that a call whose name is still generic fits the policy's call.
interface Attempt<Shapes extends ShapeMap<Shapes>, Name extends keyof Shapes & string> {
  readonly actor: Actor;
  readonly operation: Name;
  readonly input: unknown;
  readonly isGranted: boolean;
  readonly operations: {
    readonly [Key in keyof Shapes]: Operation<Shapes[Key]['input'], Shapes[Key]['output']>;
  };
  readonly policy: (call: PolicyCallOf<Shapes>) => Promise<Decision>;
  readonly logger: Logger;
  readonly signal: AbortSignal;

  // registers the operation's run, which stop waits for; a call still waiting on the policy is not
  // registered, so a policy that never answers cannot hold stop open
  readonly admit: <T>(work: () => Promise<T>) => Promise<T>;
}

async function runCall<Shapes extends ShapeMap<Shapes>, Name extends keyof Shapes & string>(
  attempt: Attempt<Shapes, Name>,
): Promise<CallResult<Shapes[Name]['output']>> {
  if (!attempt.isGranted || !Object.hasOwn(attempt.operations, attempt.operation)) {
    return { kind: 'out-of-scope', operation: attempt.operation };
  }

  // The key is a generic operation name, which the rule reads as an enum it cannot match; no enum
  // is involved.
  // oxlint-disable-next-line typescript/no-unsafe-enum-assignment
  const operation = attempt.operations[attempt.operation];
  const parsed = operation.parse(attempt.input);

  if (parsed.kind === 'invalid') {
    return { kind: 'invalid', issue: parsed.issue };
  }

  const call: PolicyCallOf<Shapes> = {
    actor: attempt.actor,
    operation: attempt.operation,
    input: parsed.input,
  };

  const answered = new AbortController();

  const decision = await Promise.race([
    askPolicy(() => attempt.policy(call)),
    readStopped(attempt.signal, answered.signal),
  ]).finally(() => {
    answered.abort();
  });

  if (decision.kind === 'stopped' || attempt.signal.aborted) {
    return { kind: 'stopped' };
  }

  if (decision.kind === 'deny') {
    return { kind: 'denied', reason: decision.reason };
  }

  try {
    const value = await attempt.admit(() => operation.run(parsed.input));

    return { kind: 'done', value };
  } catch (error) {
    // the error can carry what a destination echoed, such as a reminder's note
    attempt.logger(
      'headless.call_failed',
      { operation: attempt.operation, error: nameError(error) },
      'error',
    );

    return { kind: 'failed', reason: `${attempt.operation} failed` };
  }
}

// Only an explicit allow admits a call: a throw, a rejection or any other answer denies it.
async function askPolicy(decide: () => Promise<Decision>): Promise<Decision> {
  try {
    const answer: unknown = await decide();

    return pickDecision(answer);
  } catch (error) {
    return { kind: 'deny', reason: `the policy failed with ${nameError(error)}` };
  }
}

function pickDecision(answer: unknown): Decision {
  if (isRecord(answer) && answer['kind'] === 'allow') {
    return { kind: 'allow' };
  }

  const reason = isRecord(answer) && answer['kind'] === 'deny' ? answer['reason'] : undefined;

  return {
    kind: 'deny',
    reason: typeof reason === 'string' ? reason : 'the policy gave no decision',
  };
}

// Resolves once stop begins, so a caller still waiting on its policy answers stopped. The listener
// goes once the call is answered, so finished calls leave none behind.
function readStopped(
  signal: AbortSignal,
  answered: AbortSignal,
): Promise<{ readonly kind: 'stopped' }> {
  const stopped = Promise.withResolvers<{ readonly kind: 'stopped' }>();

  if (signal.aborted) {
    stopped.resolve({ kind: 'stopped' });
  }

  signal.addEventListener(
    'abort',
    () => {
      stopped.resolve({ kind: 'stopped' });
    },
    { once: true, signal: answered },
  );

  return stopped.promise;
}
