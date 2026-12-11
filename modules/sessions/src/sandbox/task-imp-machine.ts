import type { Sandbox } from '@heynixie/sandbox';
import type { RunEndpoint } from '@heynixie/tools/definition';
import { machineTypes } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import { assign, fromPromise, setup } from 'xstate';
import type { SandboxPlan } from './pick-sandbox-plan';
import { pickSandboxPlan } from './pick-sandbox-plan';

export interface TaskImpParts {
  readonly startEndpoint: () => Promise<RunEndpoint>;

  // The adapter answers null for a sandbox whose imp is gone.
  readonly readSandbox: (id: string) => Promise<Sandbox | null>;

  // A kept sandbox may sleep from an earlier process.
  readonly createSandbox: () => Promise<{ readonly sandbox: Sandbox; readonly isKept: boolean }>;

  readonly removeSandboxes: () => Promise<number>;

  // true for a sandbox whose guest's stop a step abandoned, which is being removed: the imp never
  // sleeps or uses it again
  readonly isAbandoned: (sandboxID: string) => boolean;

  readonly onSleepFailed: (error: unknown) => void;
}

export interface TaskImp {
  readonly endpoint: RunEndpoint;
  readonly sandbox: Sandbox;
}

interface Reply<T> {
  readonly resolve: (value: T) => void;
  readonly reject: (error: unknown) => void;
}

type TaskImpEvent =
  | { readonly type: 'acquire'; readonly reply: Reply<TaskImp> }
  | { readonly type: 'release'; readonly reply: Reply<void> }
  | { readonly type: 'remove'; readonly reply: Reply<number> };

interface TaskImpContext {
  readonly parts: TaskImpParts;
  readonly endpoint: RunEndpoint | null;
  readonly sandbox: Sandbox | null;
  readonly isAsleep: boolean;

  readonly acquired: Reply<TaskImp> | null;
  readonly released: Reply<void> | null;
  readonly removed: Reply<number> | null;
}

interface PrepareInput {
  readonly parts: TaskImpParts;
  readonly sandbox: Sandbox | null;
  readonly isAsleep: boolean;
}

interface SleepInput {
  readonly parts: TaskImpParts;
  readonly sandbox: Sandbox | null;
}

export const taskImpMachine = setup({
  types: machineTypes<{ input: TaskImpParts; context: TaskImpContext; events: TaskImpEvent }>(),
  actors: {
    startEndpoint: fromPromise<RunEndpoint, TaskImpParts>((started) =>
      started.input.startEndpoint(),
    ),
    prepare: fromPromise<Sandbox, PrepareInput>((prepared) => prepareSandbox(prepared.input)),
    sleep: fromPromise<void, SleepInput>(async (slept) => {
      const sandbox = slept.input.sandbox;

      if (sandbox === null || slept.input.parts.isAbandoned(sandbox.id)) {
        return;
      }

      if (sandbox.suspension.kind === 'memory') {
        await sandbox.suspension.sleep();
      }
    }),
    remove: fromPromise<number, TaskImpContext>(async (removed) => {
      const count = await removed.input.parts.removeSandboxes();

      await removed.input.endpoint?.stop();

      return count;
    }),
  },
}).createMachine({
  id: 'taskImp',
  context: (start) => ({
    parts: start.input,
    endpoint: null,
    sandbox: null,
    isAsleep: false,
    acquired: null,
    released: null,
    removed: null,
  }),
  initial: 'idle',

  // A task runs one step at a time, so only the sweep can meet a change in flight, and it retries.
  on: {
    acquire: {
      actions: (busy) => {
        busy.event.reply.reject(buildBusyError());
      },
    },
    release: {
      actions: (busy) => {
        busy.event.reply.reject(buildBusyError());
      },
    },
    remove: {
      actions: (busy) => {
        busy.event.reply.reject(buildBusyError());
      },
    },
  },
  states: {
    idle: {
      on: {
        acquire: [
          {
            guard: (asked) => asked.context.endpoint !== null,
            target: 'preparing',
            actions: assign((asked) => ({ acquired: asked.event.reply })),
          },
          {
            target: 'startingEndpoint',
            actions: assign((asked) => ({ acquired: asked.event.reply })),
          },
        ],
        remove: {
          target: 'removing',
          actions: assign((asked) => ({ removed: asked.event.reply })),
        },
      },
    },
    startingEndpoint: {
      invoke: {
        src: 'startEndpoint',
        input: (entered) => entered.context.parts,
        onDone: {
          target: 'preparing',
          actions: assign((done) => ({ endpoint: done.event.output })),
        },
        onError: {
          target: 'idle',
          actions: [
            (failed) => {
              failed.context.acquired?.reject(failed.event.error);
            },
            assign({ acquired: null }),
          ],
        },
      },
    },
    preparing: {
      invoke: {
        src: 'prepare',
        input: (entered) => ({
          parts: entered.context.parts,
          sandbox: entered.context.sandbox,
          isAsleep: entered.context.isAsleep,
        }),
        onDone: {
          target: 'awake',
          actions: [
            assign((done) => ({ sandbox: done.event.output, isAsleep: false })),
            (done) => {
              resolveAcquired(done.context);
            },
            assign({ acquired: null }),
          ],
        },
        onError: {
          target: 'idle',
          actions: [
            (failed) => {
              failed.context.acquired?.reject(failed.event.error);
            },
            assign({ sandbox: null, isAsleep: false, acquired: null }),
          ],
        },
      },
    },
    awake: {
      on: {
        acquire: {
          target: 'preparing',
          actions: assign((asked) => ({ acquired: asked.event.reply })),
        },
        release: {
          target: 'sleeping',
          actions: assign((asked) => ({ released: asked.event.reply })),
        },
        remove: {
          target: 'removing',
          actions: assign((asked) => ({ removed: asked.event.reply })),
        },
      },
    },

    // A failed sleep leaves the imp awake and the step's work standing: it costs only host memory.
    sleeping: {
      invoke: {
        src: 'sleep',
        input: (entered) => ({ parts: entered.context.parts, sandbox: entered.context.sandbox }),
        onDone: {
          target: 'asleep',
          actions: [
            assign((done) => ({ isAsleep: done.context.sandbox?.suspension.kind === 'memory' })),
            (done) => {
              done.context.released?.resolve();
            },
            assign({ released: null }),
          ],
        },
        onError: {
          target: 'awake',
          actions: [
            (failed) => {
              failed.context.parts.onSleepFailed(failed.event.error);
            },
            (failed) => {
              failed.context.released?.resolve();
            },
            assign({ released: null }),
          ],
        },
      },
    },
    asleep: {
      on: {
        acquire: {
          target: 'preparing',
          actions: assign((asked) => ({ acquired: asked.event.reply })),
        },
        remove: {
          target: 'removing',
          actions: assign((asked) => ({ removed: asked.event.reply })),
        },
      },
    },
    removing: {
      invoke: {
        src: 'remove',
        input: (entered) => entered.context,
        onDone: {
          target: 'gone',
          actions: (done) => {
            done.context.removed?.resolve(done.event.output);
          },
        },
        onError: {
          target: 'idle',
          actions: [
            (failed) => {
              failed.context.removed?.reject(failed.event.error);
            },
            assign({ sandbox: null, isAsleep: false, removed: null }),
          ],
        },
      },
    },
    gone: { type: 'final' },
  },
});

// An abandoned sandbox can still read until its removal ends, so the imp makes a new one in its
// place without reading it.
async function prepareSandbox(input: PrepareInput): Promise<Sandbox> {
  const held = input.sandbox;

  const current =
    held === null || input.parts.isAbandoned(held.id)
      ? null
      : await input.parts.readSandbox(held.id);

  const plan = pickSandboxPlan({ current, mayBeAsleep: input.isAsleep });

  const ready = await match(plan)
    .with({ kind: 'create' }, () => createReadySandbox(input.parts))
    .with({ kind: 'use' }, (used) => used)
    .exhaustive();

  if (ready.toWake !== null) {
    await ready.toWake.wake();
  }

  return ready.sandbox;
}

type ReadySandbox = Extract<SandboxPlan, { readonly kind: 'use' }>;

async function createReadySandbox(parts: TaskImpParts): Promise<ReadySandbox> {
  const created = await parts.createSandbox();

  const plan = pickSandboxPlan({ current: created.sandbox, mayBeAsleep: created.isKept });

  invariant(plan.kind === 'use', 'a created sandbox is ready to use');

  return plan;
}

function buildBusyError(): Error {
  return new Error("the task's imp is busy with another change");
}

function resolveAcquired(context: TaskImpContext): void {
  if (context.endpoint !== null && context.sandbox !== null) {
    context.acquired?.resolve({ endpoint: context.endpoint, sandbox: context.sandbox });
  }
}
