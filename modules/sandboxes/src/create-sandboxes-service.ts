import { defineFeature } from '@heynixie/kernel';
import type { HealthCheck, InstalledUse, Service } from '@heynixie/kernel';
import type { SandboxRuntime } from '@heynixie/sandbox';
import { attachKey, readAttachable } from './attach-key.ts';
import type { Attachable } from './attach-key.ts';
import {
  HOST_FIRST_WAIT_MS,
  HOST_LONGEST_WAIT_MS,
  HOST_WORKER_NAME,
  PING_EVERY_MS,
  SANDBOXES_SERVICE,
  SANDBOX_KINDS,
  SANDBOX_SUBJECT_TYPE,
  UNUSED_MS,
} from './constants.ts';
import { findKindIssue } from './find-kind-issue.ts';
import { createHostState } from './life/create-host-state.ts';
import { createImageTakes } from './life/create-image-takes.ts';
import type { ImageTakes } from './life/create-image-takes.ts';
import { createKillWatch } from './life/create-kill-watch.ts';
import { createOpenHealth } from './life/create-open-health.ts';
import { makeHostWork } from './life/make-host-work.ts';
import type { PersistentLife } from './life/make-persistent-sandboxes.ts';
import { makeProxiedRuntime } from './life/make-proxied-runtime.ts';
import type { GuestExit } from './life/make-proxied-runtime.ts';
import { makeWatchedRuntime } from './life/make-watched-runtime.ts';
import { pickHostReport } from './life/pick-host-report.ts';
import { runCleanUp } from './life/run-clean-up.ts';
import { runKindCarryOvers } from './life/run-kind-carry-overs.ts';
import type { SandboxLife } from './life/types.ts';
import { resolveOpening } from './opening/resolve-opening.ts';
import { SANDBOXES_MIGRATIONS } from './schema/sandboxes-migrations.ts';
import { readKeyRows, readSandboxRows } from './state/read-sandbox-rows.ts';
import { SANDBOXES_PROJECTION } from './state/sandboxes-projection.ts';
import { writeNotes } from './state/write-notes.ts';
import type {
  GuestProxies,
  GuestScan,
  LateRuntime,
  SandboxFailure,
  SandboxHost,
  SandboxRow,
  SandboxesTables,
} from './types.ts';

export interface SandboxesOptions {
  // A late one lets nixie start while the sandbox host is down. The service asks it again until it
  // answers, and makes no sandbox before then.
  readonly runtime: SandboxRuntime | LateRuntime;

  // What sandboxes with public network leave through, and what scans each request there. Left out,
  // the service refuses a kind with public network.
  readonly guestProxies?: GuestProxies;
  readonly scan?: GuestScan;
  readonly onFailure: (failure: SandboxFailure) => void;
}

export interface SandboxesService extends Service<typeof SANDBOXES_SERVICE> {
  // How the sandbox host is, from memory. An open is still tried while it is silent, and fails at once
  // only before the host has ever answered.
  readonly readHost: () => SandboxHost;

  // Whether nixie can use its sandboxes, for the health of the whole. It answers from memory.
  readonly healthCheck: HealthCheck;
}

const CLEAN_UP_EVERY_MS = 60 * 60 * 1000;
const CLEAN_UP_BACK_OFF_MS = 10_000;

// The longest that a sandbox which could move waits for another whose image the host doesn't hold.
const IMAGE_LOOK_MS = 5000;
const IMAGE_BACK_OFF_MS = 1000;

// The sandboxes service: it notes each sandbox before the runtime makes it, finds persistent ones
// again, and cleans up what nobody holds.
export function createSandboxesService(options: SandboxesOptions): SandboxesService {
  const kit = defineFeature<SandboxesTables>()({
    name: SANDBOXES_SERVICE,
    subjects: { sandbox: { shortIDPrefix: 'sbx', forget: 'plain' } },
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
  const late = isLate(options.runtime) ? options.runtime : null;
  const host = createHostState(options.runtime);
  const health = createOpenHealth();
  const exit = pickGuestExit(options);

  // Why each kind that a late host turned out unable to hold stays closed.
  const kindIssues = new Map<string, string>();

  // Null until the service starts.
  const running: { images: ImageTakes | null } = { images: null };

  return {
    key: SANDBOXES_SERVICE,
    readHost: host.readHost,
    healthCheck: {
      part: SANDBOXES_SERVICE,
      weight: 'dependency',
      check: () =>
        Promise.resolve(
          pickHostReport({
            isReady: host.readHost().isReady,
            kindIssues: [...kindIssues.values()],
            refusedImages: running.images?.listRefused() ?? [],
            failedKinds: health.listFailed(),
          }),
        ),
    },
    owner: kit.feature({ operations: {}, projections: [kit.projection(SANDBOXES_PROJECTION)] }),
    check: (uses) => {
      const named = readNamed(uses);
      const names = named.map(([name]) => name);
      const repeated = names.find((name, index) => names.indexOf(name) !== index);

      if (repeated !== undefined) {
        return `two kinds of sandbox have the name ${repeated}`;
      }

      const networks = isLate(options.runtime) ? null : options.runtime.networks;
      const [noExit] = exit === null ? named.filter(([, use]) => isPublic(use)) : [];

      const noExitIssue =
        noExit === undefined
          ? null
          : `${noExit[0]} has public network, and sandboxes.create() got no guestProxies and scan for it to leave through`;

      return findNamedIssue(named, networks) ?? noExitIssue;
    },
    start: (uses, context) => {
      const live = new Set<string>();
      const stopping = new AbortController();

      const clock = context.clock;
      const named = readNamed(uses);

      const kindsWithPageAccounts = new Set(
        named.flatMap(([name, use]) =>
          use[attachKey].kind.pageAccount === undefined ? [] : [name],
        ),
      );

      const runtime = makeProxiedRuntime(makeWatchedRuntime(host, clock), {
        exit,
        carriesPages: (kind) => kindsWithPageAccounts.has(kind),
        log: context.log,
        stopping: stopping.signal,
      });

      const images = createImageTakes({
        images: named.map(([, use]) => use[attachKey].kind.image),
        runtime,
        state: host,
        clock,
        onFailure: options.onFailure,
        stopping: stopping.signal,
      });

      running.images = images;

      if (late === null) {
        host.recordAnswer();
      }

      const life: SandboxLife = {
        runtime,
        memory: createKillWatch(clock, (kills) => {
          context.log('sandboxes.memory_kill', { ...kills }, 'warn');
        }),
        images,
        health,
        findKindIssue: (name) => kindIssues.get(name) ?? null,
        clock,
        log: context.log,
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

      const persistent = new Map<string, PersistentLife>();

      for (const [name, use] of named) {
        const network = use[attachKey].kind.network ?? 'none';
        const opened = { name, feature: getFeature(name), network };

        const made = use[attachKey].attach({
          life,
          name,
          removeKey,
          resolveOpening: (asked) => {
            const issue = life.findKindIssue(name);

            return issue === null
              ? resolveOpening(opened, asked, context.readDoneContacts)
              : Promise.reject(new Error(issue));
          },
        });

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
          // Nothing can be destroyed or put to sleep before the host first answers, and its own
          // worker shows that it is down.
          if (host.getRuntime() === null) {
            return { nextAtMs: context.clock.now() + HOST_LONGEST_WAIT_MS };
          }

          await runCleanUp(life, {
            isUnused: readIsUnused,
            isFirst: round.isFirst,
            closing: ctx.closing,
            whileClosed: (row, work) =>
              persistent.get(row.kind)?.whileClosed(row.key ?? '', work) ?? work(),
            endCarryOver: (row) =>
              persistent.get(row.kind)?.endCarryOver(row.key ?? '', row.id) ?? Promise.resolve(),
          });

          round.isFirst = false;

          return { nextAtMs: null };
        },
      });

      const asking = kit.worker({
        name: HOST_WORKER_NAME,
        everyMs: PING_EVERY_MS,
        backOffMs: HOST_FIRST_WAIT_MS,
        runsWhileHeld: true,
        work: makeHostWork({
          state: host,
          late,
          clock,
          onConnected: (connected) => {
            for (const [name, use] of named) {
              const issue = findKindIssue(name, use[attachKey].kind, connected.networks);

              if (issue !== null) {
                kindIssues.set(name, issue);
              }
            }
          },
        }),
      });

      // Each kind has a worker of its own, so one feature's copy that never ends holds up no other.
      const carrying = [...persistent].map(([name, kindLife]) =>
        kit.worker({
          name: `carry-over.${name}`,
          everyMs: CLEAN_UP_EVERY_MS,
          backOffMs: IMAGE_BACK_OFF_MS,

          // A sandbox on an older image can move once it sleeps.
          wakesOn: { kinds: [SANDBOX_KINDS.slept] },
          work: async (ctx) => {
            const ended = await runKindCarryOvers(life, name, kindLife, ctx.closing);

            if (ended === 'settled') {
              return { nextAtMs: null };
            }

            await images.waitForNext(IMAGE_LOOK_MS, ctx.closing);

            return { nextAtMs: clock.now() };
          },
        }),
      );

      images.start();

      return {
        workers: [cleanUp, asking, ...carrying],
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

function isLate(runtime: SandboxesOptions['runtime']): runtime is LateRuntime {
  return 'connect' in runtime;
}

function pickGuestExit(options: SandboxesOptions): GuestExit | null {
  return options.guestProxies === undefined || options.scan === undefined
    ? null
    : { guestProxies: options.guestProxies, scan: options.scan };
}

function readNamed(uses: readonly InstalledUse[]): readonly (readonly [string, Attachable])[] {
  return uses.map((installed) => {
    const use = readAttachable(installed, installed.feature);

    return [`${installed.feature}.${use[attachKey].kind.name}`, use] as const;
  });
}

function isPublic(use: Attachable): boolean {
  return use[attachKey].kind.network === 'public';
}

function findNamedIssue(
  named: ReturnType<typeof readNamed>,
  networks: SandboxRuntime['networks'] | null,
): string | null {
  const issues = named.map(([name, use]) => findKindIssue(name, use[attachKey].kind, networks));

  return issues.find((issue) => issue !== null) ?? null;
}

function getFeature(name: string): string {
  return name.slice(0, name.indexOf('.'));
}
