import { collectFeatures } from './bundle/bundle.ts';
import { createJournal } from './dispatch/create-journal.ts';
import { createOwner } from './dispatch/create-owner.ts';
import { runProgram } from './dispatch/run-program.ts';
import { toMessage } from './dispatch/to-message.ts';
import type { Bridge, CallerOptions, Registered } from './dispatch/types.ts';
import type {
  App,
  Caller,
  Client,
  Clock,
  Evaluate,
  Execute,
  ExecuteRequest,
  Feature,
  IndexEntry,
  LeafOf,
  Life,
  Limits,
  Part,
  Policy,
  Run,
} from './types.ts';

export const defaultLimits: Limits = {
  timeoutMs: 10_000,
  maxSteps: 20,
  maxResultBytes: 16_384,
  maxCodeBytes: 8192,
};

export interface AssembleOptions<Ps extends readonly Part[]> {
  policy: Policy;

  // features and bundles, nested in any way; assembly registers every feature they hold
  features: Ps;
  evaluate?: Evaluate;
  limits?: Partial<Limits>;

  // stamps the activity record; defaults to the system clock
  clock?: Clock;

  // runs each program as the host's admitted work, such as life.run, so a stop refuses new runs,
  // cancels running ones and waits for them before it closes resources
  admit?: Life['run'];
}

const systemClock: Clock = { now: () => new Date() };

// Checks the features fit together and returns the app. Throws before accepting any work when a
// name is reused or malformed, or a required feature is missing.
export function assemble<const Ps extends readonly Part[]>(
  options: AssembleOptions<Ps>,
): App<Client<readonly LeafOf<Ps[number]>[]>> {
  const operations = collectOperations(collectFeatures(options.features));
  const limits = { ...defaultLimits, ...options.limits };
  const journal = createJournal(options.clock ?? systemClock);

  return {
    forActor(actor, only) {
      const visible = pickVisible(operations, only);

      return createCaller<Client<readonly LeafOf<Ps[number]>[]>>({
        actor,
        visible,
        policy: options.policy,
        evaluate: options.evaluate,
        limits,
        journal,
        admit: options.admit,
      });
    },
    owner: createOwner({ policy: options.policy, journal, admit: options.admit }),
    limits,
  };
}

const namePattern = /^[a-z][A-Za-z0-9]*$/u;

// a typed client and a program can't call these names: the client hides then so it never looks
// like a promise, and the evaluator refuses the names every object inherits
const reservedNames = new Set([
  'describe',
  'then',
  'constructor',
  'prototype',
  ...Object.getOwnPropertyNames(Object.prototype),
]);

function collectOperations(features: readonly Feature[]): Map<string, Registered> {
  const operations = new Map<string, Registered>();
  const names = new Set<string>();

  for (const item of features) {
    if (!namePattern.test(item.name) || reservedNames.has(item.name)) {
      throw new Error(`feature name "${item.name}" is not allowed`);
    }

    if (names.has(item.name)) {
      throw new Error(`feature "${item.name}" is assembled twice`);
    }

    names.add(item.name);

    for (const [name, operation] of Object.entries(item.ops)) {
      if (!namePattern.test(name) || reservedNames.has(name)) {
        throw new Error(`operation name "${item.name}.${name}" is not allowed`);
      }

      // a feature's record of operations is any-typed so each keeps its own schemas; dispatch
      // reaches an operation only through those schemas
      // oxlint-disable-next-line typescript/no-unsafe-assignment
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

      // awaiting into a value keeps a throw from the request a rejection and keeps the run's
      // settle timing, without the return-await that the lint refuses outside a try
      const run = await runAdmitted(options, signal, (bridge, runSignal) =>
        evaluate(request.code, bridge, { signal: runSignal, limits: options.limits }),
      );

      return run;
    },
    { index },
  ) satisfies Execute;

  return {
    run(program) {
      return runAdmitted(options, undefined, (bridge) => program(buildClient<C>(bridge)));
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
// states the typed shape the features declare, which only the caller's type parameter names.
// oxlint-disable-next-line typescript/no-unnecessary-type-parameters
function buildClient<C>(bridge: Bridge): C;

function buildClient(bridge: Bridge): object {
  // each client call settles a tick after the bridge's own promise, so a program that returns a
  // call's result gives dispatch's in-flight check the same order it always had
  const describe = async (feature: unknown): Promise<unknown> => {
    const result = await bridge.call('describe', feature);

    return result;
  };

  return new Proxy(
    {},
    {
      get(_target, featureName) {
        if (featureName === 'describe') {
          return describe;
        }

        // a missing then keeps the client from looking like a promise to await
        return typeof featureName === 'string' && featureName !== 'then'
          ? new Proxy(
              {},
              {
                get(_inner, operationName) {
                  return typeof operationName === 'string' && operationName !== 'then'
                    ? async (input: unknown): Promise<unknown> => {
                        const result = await bridge.call(`${featureName}.${operationName}`, input);

                        return result;
                      }
                    : undefined;
                },
              },
            )
          : undefined;
      },
    },
  );
}

// With a host attached, a run is the host's admitted work: refused once the host stops, and
// cancelled by the host's signal as well as the caller's.
async function runAdmitted<T>(
  options: CallerOptions,
  outerSignal: AbortSignal | undefined,
  program: (bridge: Bridge, signal: AbortSignal) => Promise<T>,
): Promise<Run<T>> {
  const admit = options.admit;

  if (admit === undefined) {
    const run = await runProgram(options, outerSignal, program);

    return run;
  }

  let admitted = false;

  try {
    return await admit(async (hostSignal) => {
      admitted = true;

      const signals = outerSignal === undefined ? [hostSignal] : [outerSignal, hostSignal];

      const run = await runProgram(options, AbortSignal.any(signals), program);

      return run;
    });
  } catch (error) {
    if (admitted) {
      throw error;
    }

    return { kind: 'stopped', steps: [], reason: `not admitted: ${toMessage(error)}` };
  }
}
