import { defineFeature } from '@heynixie/kernel';
import type { InstalledUse, Service } from '@heynixie/kernel';
import type { SandboxRuntime } from '@heynixie/sandbox';
import { attachKey, readAttachable } from './attach-key.ts';
import type { Attachable, SandboxUse } from './attach-key.ts';
import { SANDBOXES_SERVICE, UNUSED_MS } from './constants.ts';
import { findKindIssue } from './find-kind-issue.ts';
import type { PersistentLife } from './life/make-persistent-sandboxes.ts';
import { runCleanUp } from './life/run-clean-up.ts';
import type { SandboxLife } from './life/types.ts';
import { SANDBOXES_MIGRATIONS } from './schema/sandboxes-migrations.ts';
import { readKeyRows, readSandboxRows } from './state/read-sandbox-rows.ts';
import { SANDBOXES_PROJECTION } from './state/sandboxes-projection.ts';
import { writeNotes } from './state/write-notes.ts';
import type { SandboxFailure, SandboxRow, SandboxesTables } from './types.ts';

export interface SandboxesOptions {
  readonly runtime: SandboxRuntime;

  // Kinds that something other than a feature opens, such as a model harness, each under a name of
  // its own.
  readonly lent?: Readonly<Record<string, SandboxUse>>;
  readonly onFailure: (failure: SandboxFailure) => void;
}

const CLEAN_UP_EVERY_MS = 60 * 60 * 1000;
const CLEAN_UP_BACK_OFF_MS = 10_000;

// The sandboxes service: it notes each sandbox before the runtime makes it, finds persistent ones
// again, and cleans up what nobody holds.
export function createSandboxesService(
  options: SandboxesOptions,
): Service<typeof SANDBOXES_SERVICE> {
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
  const lent = Object.entries(options.lent ?? {});

  return {
    key: SANDBOXES_SERVICE,
    owner: kit.feature({ operations: {}, projections: [kit.projection(SANDBOXES_PROJECTION)] }),
    check: (uses) => {
      const named = readNamed(uses, lent);

      for (const [name, use] of named) {
        if (named.filter(([other]) => other === name).length > 1) {
          return `two kinds of sandbox have the name ${name}`;
        }

        const issue = findKindIssue(name, use[attachKey].kind, options.runtime.networks);

        if (issue !== null) {
          return issue;
        }
      }

      return null;
    },
    start: (uses, context) => {
      const live = new Set<string>();

      const life: SandboxLife = {
        runtime: options.runtime,
        clock: context.clock,
        onFailure: options.onFailure,
        live,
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

      const named = readNamed(uses, lent);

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
        wakesOnCommit: true,
        work: async () => {
          await runCleanUp(life, {
            isUnused: readIsUnused,
            putsToSleep: round.isFirst,
            whileClosed: (row, work) =>
              persistent.get(row.kind)?.whileClosed(row.key ?? '', work) ?? work(),
          });

          round.isFirst = false;

          return { nextAtMs: null };
        },
      });

      return {
        workers: [cleanUp],
        stop: () => {
          for (const [, use] of named) {
            use[attachKey].release();
          }

          return Promise.resolve([]);
        },
      };
    },
  };
}

function readNamed(
  uses: readonly InstalledUse[],
  lent: readonly (readonly [string, SandboxUse])[],
): readonly (readonly [string, Attachable])[] {
  const ofFeatures = uses.map((installed) => {
    const use = readAttachable(installed, installed.feature);

    return [`${installed.feature}.${use[attachKey].kind.name}`, use] as const;
  });

  const ofOthers = lent.map(([owner, use]) => {
    const attachable = readAttachable({ use }, owner);

    return [`${owner}.${attachable[attachKey].kind.name}`, attachable] as const;
  });

  return [...ofFeatures, ...ofOthers];
}
