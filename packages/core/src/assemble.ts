import { formatSignature } from './format-signature.ts';
import { RunHaltedError } from './run-halted-error.ts';
import type {
  ActivityEntry,
  Actor,
  Answer,
  App,
  Caller,
  Client,
  Clock,
  Decision,
  Description,
  Evaluate,
  Execute,
  ExecuteRequest,
  Feature,
  IndexEntry,
  Limits,
  Operation,
  Owner,
  Policy,
  Receipt,
  Run,
  Step,
} from './types.ts';

export const defaultLimits: Limits = {
  timeoutMs: 10_000,
  maxSteps: 20,
  maxResultBytes: 16_384,
  maxCodeBytes: 8192,
};

interface AssembleOptions<Fs extends readonly Feature[]> {
  policy: Policy;
  features: Fs;
  evaluate?: Evaluate;
  limits?: Partial<Limits>;

  // stamps the activity record; defaults to the system clock
  clock?: Clock;
}

const systemClock: Clock = { now: () => new Date() };

// Checks the features fit together and returns the app. Throws before accepting any work when a
// name is reused or malformed, or a required feature is missing.
export function assemble<const Fs extends readonly Feature[]>(
  options: AssembleOptions<Fs>,
): App<Client<Fs>> {
  const operations = collectOperations(options.features);
  const limits = { ...defaultLimits, ...options.limits };
  const ledger = createLedger(options.clock ?? systemClock);

  return {
    forActor(actor, only) {
      const visible = pickVisible(operations, only);

      return createCaller<Client<Fs>>({
        actor,
        visible,
        features: options.features,
        policy: options.policy,
        evaluate: options.evaluate,
        limits,
        ledger,
      });
    },
    owner: createOwner({ operations, policy: options.policy, ledger }),
    limits,
  };
}

interface Registered {
  feature: Feature;
  name: string;
  operation: Operation;
}

const namePattern = /^[a-z][A-Za-z0-9]*$/u;

function collectOperations(features: readonly Feature[]): Map<string, Registered> {
  const operations = new Map<string, Registered>();
  const names = new Set<string>();

  for (const item of features) {
    if (!namePattern.test(item.name) || item.name === 'describe') {
      throw new Error(`feature name "${item.name}" is not allowed`);
    }

    if (names.has(item.name)) {
      throw new Error(`feature "${item.name}" is assembled twice`);
    }

    names.add(item.name);

    for (const [name, operation] of Object.entries(item.ops)) {
      if (!namePattern.test(name)) {
        throw new Error(`operation name "${item.name}.${name}" is not allowed`);
      }

      operations.set(`${item.name}.${name}`, { feature: item, name, operation });
    }
  }

  for (const item of features) {
    const missing = item.requires.filter((name) => !names.has(name));

    if (missing.length > 0) {
      throw new Error(
        `feature "${item.name}" requires ${missing.join(', ')}, which is not assembled`,
      );
    }
  }

  return operations;
}

interface Pending {
  step: Step;
  actor: Actor;
  registered: Registered;
}

interface Ledger {
  entries: ActivityEntry[];
  pending: Map<string, Pending>;
  settling: Map<string, Promise<Receipt>>;
  settled: Map<string, Receipt>;
  record: (entry: Omit<ActivityEntry, 'at'>) => void;
}

function createLedger(clock: Clock): Ledger {
  const entries: ActivityEntry[] = [];

  return {
    entries,
    pending: new Map(),
    settling: new Map(),
    settled: new Map(),
    record(entry) {
      entries.push({ ...entry, at: clock.now().toISOString() });
    },
  };
}

function pickVisible(
  operations: Map<string, Registered>,
  only: readonly string[] | undefined,
): Map<string, Registered> {
  if (only === undefined) {
    return operations;
  }

  const unknown = only.filter((path) => !operations.has(path));

  if (unknown.length > 0) {
    throw new Error(`cannot expose ${unknown.join(', ')}: not assembled`);
  }

  return new Map([...operations].filter(([path]) => only.includes(path)));
}

interface CallerOptions {
  actor: Actor;
  visible: Map<string, Registered>;
  features: readonly Feature[];
  policy: Policy;
  evaluate: Evaluate | undefined;
  limits: Limits;
  ledger: Ledger;
}

function createCaller<C>(options: CallerOptions): Caller<C> {
  const index = buildIndex(options.visible);

  const execute = Object.assign(
    async (request: ExecuteRequest, signal?: AbortSignal): Promise<Run> => {
      const evaluate = options.evaluate;

      if (evaluate === undefined) {
        return { kind: 'stopped', steps: [], reason: 'no evaluator' };
      }

      if (new TextEncoder().encode(request.code).length > options.limits.maxCodeBytes) {
        return { kind: 'stopped', steps: [], reason: 'code limit' };
      }

      return await runProgram(options, signal, (bridge, runSignal) =>
        evaluate(request.code, bridge, { signal: runSignal, limits: options.limits }),
      );
    },
    { index },
  ) satisfies Execute;

  return {
    run(program) {
      return runProgram(options, undefined, (bridge) => program(buildClient<C>(bridge)));
    },
    execute,
  };
}

function buildIndex(visible: Map<string, Registered>): IndexEntry[] {
  const entries = new Map<string, IndexEntry>();

  for (const registered of visible.values()) {
    const entry = entries.get(registered.feature.name) ?? {
      feature: registered.feature.name,
      summary: registered.feature.summary,
      operations: [],
    };

    entry.operations.push(registered.name);
    entries.set(registered.feature.name, entry);
  }

  return [...entries.values()];
}

// The client's shape comes from the features' schemas. Every name, a guessed one included, goes
// through the bridge, so dispatch applies the same checks a model's program meets; the overload
// states the typed shape the features declare.
function buildClient<C>(bridge: Bridge): C;

function buildClient(bridge: Bridge): object {
  const describe = async (feature: unknown): Promise<unknown> =>
    await bridge.call('describe', feature);

  return new Proxy(
    {},
    {
      get(_target, featureName) {
        if (featureName === 'describe') {
          return describe;
        }

        // a missing then keeps the client from looking like a promise to await
        if (typeof featureName !== 'string' || featureName === 'then') {
          return;
        }

        return new Proxy(
          {},
          {
            get(_inner, operationName) {
              if (typeof operationName !== 'string' || operationName === 'then') {
                return;
              }

              return async (input: unknown): Promise<unknown> =>
                await bridge.call(`${featureName}.${operationName}`, input);
            },
          },
        );
      },
    },
  );
}

interface Bridge {
  call: (path: string, input: unknown) => Promise<unknown>;
}

type Halt = { kind: 'held'; pending: Step } | { kind: 'stopped'; reason: string };

async function runProgram<T>(
  options: CallerOptions,
  outerSignal: AbortSignal | undefined,
  program: (bridge: Bridge, signal: AbortSignal) => Promise<T>,
): Promise<Run<T>> {
  const runId = crypto.randomUUID();
  const steps: Receipt[] = [];

  const controller = new AbortController();

  let halt: Halt | undefined;
  let closed = false;

  const stop = (next: Halt): RunHaltedError => {
    halt ??= next;

    controller.abort();

    const reason = halt.kind === 'held' ? 'held for the owner' : halt.reason;

    return new RunHaltedError(reason);
  };

  const finish = (step: Step, outcome: Receipt['outcome'], reason: string, extra = {}): Receipt => {
    const receipt: Receipt = { ...step, outcome, reason };

    steps.push(receipt);

    options.ledger.record({
      ...receipt,
      actor: options.actor.id,
      ...extra,
    });

    return receipt;
  };

  const bridge: Bridge = {
    async call(path, input) {
      if (closed || halt !== undefined) {
        const reason = closed ? 'run is over' : 'run already halted';

        throw new RunHaltedError(reason);
      }

      if (steps.length >= options.limits.maxSteps) {
        throw stop({ kind: 'stopped', reason: 'step limit' });
      }

      const step: Step = { runId, id: crypto.randomUUID(), operation: path, input };

      if (path === 'describe') {
        return describeFeature(options, step, finish, stop);
      }

      const registered = options.visible.get(path);

      if (registered === undefined) {
        finish(step, 'failed', 'unavailable operation');
        throw stop({ kind: 'stopped', reason: `unavailable operation ${path}` });
      }

      const parsed = registered.operation.input.safeParse(input);

      if (!parsed.success) {
        const reason = `invalid input: ${parsed.error.issues.map((issue) => issue.message).join('; ')}`;

        finish(step, 'failed', reason);
        throw stop({ kind: 'stopped', reason });
      }

      const resolved: Step = { ...step, input: parsed.data };

      const verdict = runPolicy(options.policy, {
        actor: options.actor,
        operation: path,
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
        finish(resolved, 'held', verdict.reason);

        options.ledger.pending.set(resolved.id, {
          step: resolved,
          actor: options.actor,
          registered,
        });

        throw stop({ kind: 'held', pending: resolved });
      }

      const outcome = await invokeOperation(registered.operation, resolved, {
        attempt: resolved.id,
        runId,
        actor: options.actor,
        signal: controller.signal,
      });

      if (!outcome.ok) {
        finish(resolved, 'failed', outcome.reason, { error: outcome.reason });
        throw stop({ kind: 'stopped', reason: outcome.reason });
      }

      finish(resolved, 'done', verdict.reason, { result: outcome.value });

      return outcome.value;
    },
  };

  const forward = (): void => {
    stop({ kind: 'stopped', reason: 'cancelled' });
  };

  outerSignal?.addEventListener('abort', forward, { once: true });
  let timer: ReturnType<typeof setTimeout> | undefined;

  const timeout = new Promise<'timeout'>((resolve) => {
    timer = setTimeout(() => resolve('timeout'), options.limits.timeoutMs);
  });

  try {
    const settled = await Promise.race([
      settleProgram(program(bridge, controller.signal)),
      timeout,
    ]);

    if (settled === 'timeout') {
      stop({ kind: 'stopped', reason: 'time limit' });
    } else if (!settled.ok && halt === undefined) {
      stop({ kind: 'stopped', reason: `program error: ${toMessage(settled.error)}` });
    } else if (settled.ok && halt === undefined) {
      const size = new TextEncoder().encode(JSON.stringify(settled.value) ?? '').length;

      if (size > options.limits.maxResultBytes) {
        stop({ kind: 'stopped', reason: 'result limit' });
      } else {
        return { kind: 'done', steps, result: settled.value };
      }
    }
  } finally {
    closed = true;

    clearTimeout(timer);
    outerSignal?.removeEventListener('abort', forward);
  }

  return halt?.kind === 'held'
    ? { kind: 'held', steps, pending: halt.pending }
    : { kind: 'stopped', steps, reason: halt?.reason ?? 'stopped' };
}

function describeFeature(
  options: CallerOptions,
  step: Step,
  finish: (step: Step, outcome: Receipt['outcome'], reason: string, extra?: object) => Receipt,
  stop: (halt: Halt) => RunHaltedError,
): Description {
  const name = step.input;
  const visible = [...options.visible.values()].filter((item) => item.feature.name === name);
  const [first] = visible;

  if (first === undefined) {
    finish(step, 'failed', 'unknown feature');
    throw stop({ kind: 'stopped', reason: `unknown feature ${String(name)}` });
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

type PolicyResult =
  | { ok: true; decision: Decision; reason: string }
  | { ok: false; reason: string };

// A policy that throws fails the step like a handler error, so the run halts with a receipt.
function runPolicy(policy: Policy, attempt: Parameters<Policy>[0]): PolicyResult {
  try {
    return { ok: true, ...readDecision(policy, attempt) };
  } catch (error) {
    return { ok: false, reason: `policy failed: ${toMessage(error)}` };
  }
}

function readDecision(
  policy: Policy,
  attempt: Parameters<Policy>[0],
): { decision: Decision; reason: string } {
  const verdict = policy(attempt);

  return typeof verdict === 'string'
    ? { decision: verdict, reason: `policy: ${verdict}` }
    : verdict;
}

function toMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

type Invoked = { ok: true; value: unknown } | { ok: false; reason: string };

async function invokeOperation(
  operation: Operation,
  step: Step,
  ctx: Parameters<Operation['run']>[1],
): Promise<Invoked> {
  try {
    const value = await operation.run(step.input, ctx);

    const parsed = operation.output.safeParse(value);

    return parsed.success
      ? { ok: true, value: parsed.data }
      : { ok: false, reason: 'handler returned an invalid result' };
  } catch (error) {
    return { ok: false, reason: `handler failed: ${toMessage(error)}` };
  }
}

type Settled<T> = { ok: true; value: T } | { ok: false; error: unknown };

async function settleProgram<T>(running: Promise<T>): Promise<Settled<T>> {
  try {
    return { ok: true, value: await running };
  } catch (error) {
    return { ok: false, error };
  }
}

interface OwnerOptions {
  operations: Map<string, Registered>;
  policy: Policy;
  ledger: Ledger;
}

function createOwner(options: OwnerOptions): Owner {
  const ledger = options.ledger;

  const settle = (pending: Pending, outcome: Receipt['outcome'], reason: string, extra = {}) => {
    const receipt: Receipt = { ...pending.step, outcome, reason };

    ledger.settled.set(pending.step.id, receipt);
    ledger.record({ ...receipt, actor: pending.actor.id, ...extra });

    return { kind: 'settled' as const, receipt };
  };

  const decide = async (pending: Pending, answer: 'approve' | 'deny'): Promise<Receipt> => {
    if (answer === 'deny') {
      return settle(pending, 'denied', 'owner denied').receipt;
    }

    try {
      const verdict = readDecision(options.policy, {
        actor: pending.actor,
        operation: pending.step.operation,
        input: pending.step.input,
      });

      if (verdict.decision === 'deny') {
        return settle(pending, 'denied', `policy now denies: ${verdict.reason}`).receipt;
      }

      const ctx = {
        attempt: pending.step.id,
        runId: pending.step.runId,
        actor: pending.actor,
        signal: new AbortController().signal,
      };

      const stale = pending.registered.operation.stale?.(pending.step.input, ctx);

      if (stale !== undefined) {
        return settle(pending, 'failed', `stale: ${stale}`).receipt;
      }

      const outcome = await invokeOperation(pending.registered.operation, pending.step, ctx);

      const settled = outcome.ok
        ? settle(pending, 'done', 'owner approved', { result: outcome.value })
        : settle(pending, 'failed', outcome.reason, { error: outcome.reason });

      return settled.receipt;
    } catch (error) {
      const reason = `approval check failed: ${toMessage(error)}`;

      return settle(pending, 'failed', reason, { error: reason }).receipt;
    }
  };

  return {
    async answer(stepID, answer): Promise<Answer> {
      const settling = ledger.settling.get(stepID);

      if (settling !== undefined) {
        return { kind: 'already-settled', receipt: await settling };
      }

      const pending = ledger.pending.get(stepID);

      if (pending === undefined) {
        const receipt = ledger.settled.get(stepID);

        return receipt === undefined ? { kind: 'unknown' } : { kind: 'already-settled', receipt };
      }

      // a second answer that arrives while this one runs waits for the same receipt
      const decision = decide(pending, answer);

      ledger.settling.set(stepID, decision);

      try {
        return { kind: 'settled', receipt: await decision };
      } finally {
        ledger.pending.delete(stepID);
        ledger.settling.delete(stepID);
      }
    },
    pending() {
      return [...ledger.pending.values()].map((item) => item.step);
    },
    activity(filter = {}) {
      return ledger.entries.filter(
        (entry) =>
          (filter.runId === undefined || entry.runId === filter.runId) &&
          (filter.actor === undefined || entry.actor === filter.actor),
      );
    },
  };
}
