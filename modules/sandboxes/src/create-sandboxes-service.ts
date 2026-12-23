import { defineFeature } from '@heynixie/kernel';
import type { InstalledUse, Service } from '@heynixie/kernel';
import type { SandboxRuntime } from '@heynixie/sandbox';
import { attachKey, readAttachable } from './attach-key.ts';
import type { Attachable } from './attach-key.ts';
import {
  HOST_FIRST_WAIT_MS,
  HOST_LONGEST_WAIT_MS,
  HOST_WORKER_NAME,
  SANDBOXES_SERVICE,
  SANDBOX_SUBJECT_TYPE,
  UNUSED_MS,
} from './constants.ts';
import { findKindIssue } from './find-kind-issue.ts';
import { createRuntimeGate } from './life/create-runtime-gate.ts';
import type { RuntimeGate } from './life/create-runtime-gate.ts';
import { makeHostWork } from './life/make-host-work.ts';
import type { PersistentLife } from './life/make-persistent-sandboxes.ts';
import { runCleanUp } from './life/run-clean-up.ts';
import type { LifeRuntime, SandboxLife } from './life/types.ts';
import { SANDBOXES_MIGRATIONS } from './schema/sandboxes-migrations.ts';
import { readKeyRows, readSandboxRows } from './state/read-sandbox-rows.ts';
import { SANDBOXES_PROJECTION } from './state/sandboxes-projection.ts';
import { writeNotes } from './state/write-notes.ts';
import type { LateRuntime, SandboxFailure, SandboxRow, SandboxesTables } from './types.ts';

export interface SandboxesOptions {
  // A late one lets nixie start while the sandbox host is down. The service asks it again until it
  // answers, and makes no sandbox before then.
  readonly runtime: SandboxRuntime | LateRuntime;
  readonly onFailure: (failure: SandboxFailure) => void;
}

export interface SandboxesService extends Service<typeof SANDBOXES_SERVICE> {
  // Whether the sandbox host can hold nixie's sandboxes. While it can't, each open fails at once.
  readonly readIsHostReady: () => boolean;
}

const CLEAN_UP_EVERY_MS = 60 * 60 * 1000;
const CLEAN_UP_BACK_OFF_MS = 10_000;

// The sandboxes service: it notes each sandbox before the runtime makes it, finds persistent ones
// again, and cleans up what nobody holds.
export function createSandboxesService(options: SandboxesOptions): SandboxesService {
  const kit = defineFeature<SandboxesTables>()({
    name: SANDBOXES_SERVICE,
    subjects: { sandbox: { shortIDPrefix: 'sbx' } },
    migrations: SANDBOXES_MIGRATIONS,
  });

  const notes = {
    began: kit.port(writeNotes.began),
    ready: kit.port(writeNotes.ready),
    slept: kit.port(writeNotes.slept),
    woken: kit.port(writeNotes.woken),
    leaving: kit.port((tx, id: string) => writeNotes.leaving(tx, [id])),
    gone: kit.port(writeNotes.gone),
    readRows: kit.readPort(readSandboxRows),
    readKeyRows: kit.readPort(readKeyRows),
  };

  const removeKey = kit.port(writeNotes.keyRemoved);
  const held = createHeldRuntime(options.runtime);
  const waiting = held.waiting;

  return {
    key: SANDBOXES_SERVICE,
    readIsHostReady: () => waiting?.gate.readIsOpen() ?? true,
    owner: kit.feature({ operations: {}, projections: [kit.projection(SANDBOXES_PROJECTION)] }),
    check: (uses) => {
      const named = readNamed(uses);
      const names = named.map(([name]) => name);
      const repeated = names.find((name, index) => names.indexOf(name) !== index);

      if (repeated !== undefined) {
        return `two kinds of sandbox have the name ${repeated}`;
      }

      const networks = isLate(options.runtime) ? null : options.runtime.networks;

      return findNamedIssue(named, networks);
    },
    start: (uses, context) => {
      const live = new Set<string>();
      const stopping = new AbortController();

      const life: SandboxLife = {
        runtime: held.runtime,
        clock: context.clock,
        onFailure: options.onFailure,
        stopping: stopping.signal,
        live,
        lateSleeps: new Map(),
        notes: {
          began: (sandbox) =>
            context.write(async (tx) => {
              const id = await notes.began(tx.wired, sandbox);

              live.add(id);

              return id;
            }),
          ready: (id, replaces) => context.write((tx) => notes.ready(tx.wired, id, replaces)),
          slept: (id) => context.write((tx) => notes.slept(tx.wired, id)),
          woken: (id) => context.write((tx) => notes.woken(tx.wired, id)),
          leaving: (id) => context.write((tx) => notes.leaving(tx.wired, id)),
          gone: (id) => context.write((tx) => notes.gone(tx.wired, id)),
          readRows: () => context.read((tx) => notes.readRows(tx.wired)),
          readKeyRows: (kind, key) => context.read((tx) => notes.readKeyRows(tx.wired, kind, key)),
        },
      };

      const named = readNamed(uses);

      const persistent = new Map<string, PersistentLife>();

      for (const [name, use] of named) {
        const made = use[attachKey].attach({ life, name, removeKey });

        if (made !== null) {
          persistent.set(name, made);
        }
      }

      const startedAtMs = context.clock.now();
      const round = { isFirst: true };

      const readIsUnused = (row: SandboxRow): boolean => {
        const closedAtMs =
          persistent.get(row.kind)?.readClosedAtMs(row.key ?? '') ?? row.sleptAtMs ?? startedAtMs;

        return context.clock.now() - closedAtMs >= UNUSED_MS;
      };

      const cleanUp = kit.worker({
        name: 'clean-up',
        everyMs: CLEAN_UP_EVERY_MS,
        backOffMs: CLEAN_UP_BACK_OFF_MS,

        // A remove commits its note, and the sandbox goes soon after.
        wakesOn: { subjectTypes: [SANDBOX_SUBJECT_TYPE] },
        work: async (ctx) => {
          // Nothing can be destroyed or put to sleep before the host answers, and its own worker
          // shows that it is down.
          if (waiting?.gate.readIsOpen() === false) {
            return { nextAtMs: context.clock.now() + HOST_LONGEST_WAIT_MS };
          }

          await runCleanUp(life, {
            isUnused: readIsUnused,
            putsToSleep: round.isFirst,
            closing: ctx.closing,
            whileClosed: (row, work) =>
              persistent.get(row.kind)?.whileClosed(row.key ?? '', work) ?? work(),
          });

          round.isFirst = false;

          return { nextAtMs: null };
        },
      });

      const asking =
        waiting === null
          ? []
          : [
              kit.worker({
                name: HOST_WORKER_NAME,
                everyMs: CLEAN_UP_EVERY_MS,
                backOffMs: HOST_FIRST_WAIT_MS,
                runsWhileHeld: true,
                work: makeHostWork({
                  ...waiting,
                  clock: context.clock,
                  findIssue: (networks) => findNamedIssue(named, networks),
                }),
              }),
            ];

      return {
        workers: [cleanUp, ...asking],
        stop: () => {
          stopping.abort();

          for (const [, use] of named) {
            use[attachKey].release();
          }

          return Promise.resolve([]);
        },
      };
    },
  };
}

interface HeldRuntime {
  readonly runtime: LifeRuntime;

  // null for a runtime whose host answered before nixie started
  readonly waiting: { readonly late: LateRuntime; readonly gate: RuntimeGate } | null;
}

function createHeldRuntime(runtime: SandboxesOptions['runtime']): HeldRuntime {
  if (!isLate(runtime)) {
    return { runtime, waiting: null };
  }

  const gate = createRuntimeGate(runtime.reason);

  return { runtime: gate.runtime, waiting: { late: runtime, gate } };
}

function isLate(runtime: SandboxesOptions['runtime']): runtime is LateRuntime {
  return 'connect' in runtime;
}

function readNamed(uses: readonly InstalledUse[]): readonly (readonly [string, Attachable])[] {
  return uses.map((installed) => {
    const use = readAttachable(installed, installed.feature);

    return [`${installed.feature}.${use[attachKey].kind.name}`, use] as const;
  });
}

// Why the service refuses one of the kinds, or null.
function findNamedIssue(
  named: ReturnType<typeof readNamed>,
  networks: SandboxRuntime['networks'] | null,
): string | null {
  const issues = named.map(([name, use]) => findKindIssue(name, use[attachKey].kind, networks));

  return issues.find((issue) => issue !== null) ?? null;
}
