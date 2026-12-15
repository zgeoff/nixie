import { formatSignature } from '../format-signature.ts';
import { RunHaltedError } from '../run-halted-error.ts';
import type { Description, Receipt, Run, Step } from '../types.ts';
import { invokeOperation } from './invoke-operation.ts';
import { runPolicy } from './run-policy.ts';
import { toFrozenCopy } from './to-frozen-copy.ts';
import { toMessage } from './to-message.ts';
import type { Bridge, CallerOptions } from './types.ts';

type Halt = { kind: 'held'; pending: Step } | { kind: 'stopped'; reason: string };

type Finish = (step: Step, outcome: Receipt['outcome'], reason: string, extra?: object) => void;

// Runs one program against the bridge. Calls run one at a time, so the step limit counts each
// call before it starts and a halt refuses every call still queued. The run returns only after
// the call in flight settles, so its receipts never change after the caller reads them.
export async function runProgram<T>(
  options: CallerOptions,
  outerSignal: AbortSignal | undefined,
  program: (bridge: Bridge, signal: AbortSignal) => Promise<T>,
): Promise<Run<T>> {
  const runId = crypto.randomUUID();
  const steps: Receipt[] = [];

  const controller = new AbortController();

  let halt: Halt | undefined;
  let closed = false;
  let queue: Promise<void> = Promise.resolve();
  let inFlight = 0;

  const stop = (next: Halt): RunHaltedError => {
    halt ??= next;

    controller.abort();

    const reason = halt.kind === 'held' ? 'held for the owner' : halt.reason;

    return new RunHaltedError(reason);
  };

  const finish: Finish = (step, outcome, reason, extra = {}) => {
    const receipt: Receipt = { ...step, outcome, reason };

    steps.push(receipt);
    options.journal.record({ ...receipt, actor: options.actor.id, ...extra });
  };

  const dispatch = async (path: string, input: unknown): Promise<unknown> => {
    if (closed || halt !== undefined) {
      const reason = closed ? 'run is over' : 'run already halted';

      throw new RunHaltedError(reason);
    }

    if (steps.length >= options.limits.maxSteps) {
      throw stop({ kind: 'stopped', reason: 'step limit' });
    }

    const step: Step = { runId, id: crypto.randomUUID(), operation: path, input };

    try {
      return await dispatchStep({ options, step, finish, stop, signal: controller.signal });
    } catch (error) {
      if (error instanceof RunHaltedError) {
        throw error;
      }

      // a step that fails in an unplanned way, such as an async schema check or an input that
      // cannot be copied, still gets its receipt and halts the run
      const reason = `dispatch failed: ${toMessage(error)}`;

      finish(step, 'failed', reason, { error: reason });
      throw stop({ kind: 'stopped', reason });
    }
  };

  const bridge: Bridge = {
    async call(path, input) {
      const previous = queue;
      const turn = Promise.withResolvers<void>();

      queue = turn.promise;
      inFlight += 1;

      try {
        await previous;

        return await dispatch(path, input);
      } finally {
        inFlight -= 1;

        turn.resolve();
      }
    },
  };

  const forward = (): void => {
    stop({ kind: 'stopped', reason: 'cancelled' });
  };

  outerSignal?.addEventListener('abort', forward, { once: true });

  // a signal that aborted before the run began fires no event
  if (outerSignal?.aborted === true) {
    forward();
  }

  let timer: ReturnType<typeof setTimeout> | undefined;
  const startedMs = performance.now();

  const timeout = new Promise<'timeout'>((resolve) => {
    timer = setTimeout(() => {
      resolve('timeout');
    }, options.limits.timeoutMs);
  });

  try {
    const settled = await Promise.race([
      settleProgram(program(bridge, controller.signal)),
      timeout,
    ]);

    // a handler that blocks the event loop keeps the timer from firing, so the clock decides too
    const late = performance.now() - startedMs >= options.limits.timeoutMs;

    if (settled === 'timeout' || (halt === undefined && late)) {
      stop({ kind: 'stopped', reason: 'time limit' });
    } else if (!settled.ok && halt === undefined) {
      stop({ kind: 'stopped', reason: `program error: ${toMessage(settled.error)}` });
    } else if (settled.ok && halt === undefined && inFlight > 0) {
      // a call the program never awaited could still fail; the run can't claim it is done
      stop({ kind: 'stopped', reason: 'program returned before its calls finished' });
    } else if (settled.ok && halt === undefined) {
      const limitReason = checkResult(settled.value, options.limits.maxResultBytes);

      if (limitReason === undefined) {
        return { kind: 'done', steps: [...steps], result: settled.value };
      }

      stop({ kind: 'stopped', reason: limitReason });
    }
  } finally {
    closed = true;

    clearTimeout(timer);
    outerSignal?.removeEventListener('abort', forward);
  }

  // the handler in flight has the aborted signal; wait for it so its receipt lands first
  await queue;

  return halt?.kind === 'held'
    ? { kind: 'held', steps: [...steps], pending: halt.pending }
    : { kind: 'stopped', steps: [...steps], reason: halt?.reason ?? 'stopped' };
}

interface StepContext {
  options: CallerOptions;
  step: Step;
  finish: Finish;
  stop: (halt: Halt) => RunHaltedError;
  signal: AbortSignal;
}

async function dispatchStep(context: StepContext): Promise<unknown> {
  const options = context.options;
  const step = context.step;
  const finish = context.finish;
  const stop = context.stop;

  if (step.operation === 'describe') {
    return describeFeature(context);
  }

  const registered = options.visible.get(step.operation);

  if (registered === undefined) {
    finish(step, 'failed', 'unavailable operation');
    throw stop({ kind: 'stopped', reason: `unavailable operation ${step.operation}` });
  }

  const parsed = registered.operation.input.safeParse(step.input);

  if (!parsed.success) {
    const reason = `invalid input: ${parsed.error.issues.map((issue) => issue.message).join('; ')}`;

    finish(step, 'failed', reason);
    throw stop({ kind: 'stopped', reason });
  }

  const resolved: Step = { ...step, input: parsed.data };

  const verdict = runPolicy(options.policy, {
    actor: options.actor,
    operation: step.operation,
    input: parsed.data,
  });

  if (!verdict.ok) {
    finish(resolved, 'failed', verdict.reason, { error: verdict.reason });
    throw stop({ kind: 'stopped', reason: verdict.reason });
  }

  if (verdict.decision === 'deny') {
    finish(resolved, 'denied', verdict.reason);
    throw stop({ kind: 'stopped', reason: `denied: ${verdict.reason}` });
  }

  if (verdict.decision === 'ask') {
    // the journal keeps its own copy of the input, so nothing a caller does to the step it
    // receives can change what the owner approves
    const kept: Step = { ...resolved, input: toFrozenCopy(parsed.data) };
    const shown: Step = Object.freeze({ ...resolved, input: toFrozenCopy(parsed.data) });

    options.journal.pending.set(kept.id, {
      step: kept,
      actor: options.actor,
      registered,
      reason: verdict.reason,
    });

    finish(shown, 'held', verdict.reason);
    throw stop({ kind: 'held', pending: shown });
  }

  const outcome = await invokeOperation(registered.operation, resolved.input, {
    attempt: resolved.id,
    runId: resolved.runId,
    actor: options.actor,
    signal: context.signal,
  });

  if (!outcome.ok) {
    finish(resolved, 'failed', outcome.reason, { error: outcome.reason });
    throw stop({ kind: 'stopped', reason: outcome.reason });
  }

  finish(resolved, 'done', verdict.reason, { result: outcome.value });

  return outcome.value;
}

function describeFeature(context: StepContext): Description {
  const options = context.options;
  const step = context.step;
  const finish = context.finish;
  const stop = context.stop;
  const name = step.input;
  const visible = [...options.visible.values()].filter((item) => item.feature.name === name);
  const [first] = visible;

  if (first === undefined) {
    finish(step, 'failed', 'unknown feature');
    throw stop({ kind: 'stopped', reason: `unknown feature ${toMessage(name)}` });
  }

  const description: Description = {
    feature: first.feature.name,
    summary: first.feature.summary,
    operations: visible.map((item) => ({
      name: item.name,
      signature: formatSignature(item.name, item.operation),
      help: item.operation.help,
      example: item.operation.example,
    })),
  };

  finish(step, 'done', 'described', { result: description });

  return description;
}

type Settled<T> = { ok: true; value: T } | { ok: false; error: unknown };

async function settleProgram<T>(running: Promise<T>): Promise<Settled<T>> {
  try {
    return { ok: true, value: await running };
  } catch (error) {
    return { ok: false, error };
  }
}

function checkResult(value: unknown, maxResultBytes: number): string | undefined {
  try {
    const size = new TextEncoder().encode(JSON.stringify(value) ?? '').length;

    return size > maxResultBytes ? 'result limit' : undefined;
  } catch (error) {
    return `result is not plain data: ${toMessage(error)}`;
  }
}
