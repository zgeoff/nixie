import invariant from 'tiny-invariant';
import { createActions } from '../act/create-actions.ts';
import type { KernelActions } from '../act/create-actions.ts';
import { createCauseGrants } from '../act/create-cause-grants.ts';
import { createPreparesInFlight } from '../act/create-prepares-in-flight.ts';
import type { ActionsEnv } from '../act/types.ts';
import { writeStopCause } from '../act/write-stop-cause.ts';
import type { EventLog, KeyRing, Store, WriteTransaction } from '../core-tier/types.ts';
import { readHolds } from '../holds/read-holds.ts';
import { writeHold } from '../holds/write-hold.ts';
import { buildKernelOperations } from '../kernel-ops/build-kernel-operations.ts';
import type {
  InstalledOperation,
  KernelContext,
  KernelOpsKit,
  KernelParts,
  KernelWriteTx,
} from '../kernel-parts.ts';
import { createNotices } from '../notices/create-notices.ts';
import { createQuestions } from '../questions/create-questions.ts';
import { KERNEL_OWNER } from '../schema/kernel-owner.ts';
import { createSends } from '../sends/create-sends.ts';
import type { Clock, Deferred, IDSource, Outbox, Policy } from '../types.ts';
import { createCommitWakes } from '../wake/create-commit-wakes.ts';
import type { CommitWakes } from '../wake/types.ts';
import { buildFeatureReadTx } from './build-feature-read-tx.ts';
import { buildKernelReadTx, buildKernelWriteTx } from './build-kernel-write-tx.ts';
import { buildTxScope } from './build-tx-scope.ts';
import { createInstalledOperations } from './create-installed-operations.ts';
import type { InstalledSource } from './create-installed-operations.ts';
import type { WiredRegistry } from './create-wired-registry.ts';

export interface KernelOpening {
  readonly store: Store;
  readonly log: EventLog;
  readonly keyRing: KeyRing;
  readonly clock: Clock;
  readonly ids: IDSource;
  readonly policy: Policy;
  readonly policyTimeoutMs: number;
  readonly scrubText: (text: string) => string;
  readonly outbox: Deferred<Outbox>;
  readonly operations: ReadonlyMap<string, InstalledOperation>;
  readonly sources: readonly InstalledSource[];
  readonly inputChecks: KernelContext['inputChecks'];
  readonly owners: ActionsEnv['owners'];
  readonly shortIDPrefixes: ReadonlyMap<string, string>;
  readonly wired: WiredRegistry;
  readonly signal: AbortSignal;
}

export interface OpenedKernel {
  readonly context: KernelContext;
  readonly actions: KernelActions;
  readonly parts: KernelParts;
  readonly env: ActionsEnv;
  readonly kit: KernelOpsKit;
  readonly wakes: CommitWakes;
}

// Wires the kernel's areas to one another through a late-bound parts table, so each area takes the
// others without an import cycle.
export function openKernel(opening: KernelOpening): OpenedKernel {
  const fixed = new Map(opening.operations);

  const operations = createInstalledOperations({
    fixed,
    sources: opening.sources,
    namespaces: new Set(['kernel', ...opening.owners.keys()]),
  });

  const wakes = createCommitWakes();

  // Features, the kernel and ports all append through this one log, so each of their commits wakes
  // the workers that opted in.
  const log = wakes.watchLog(opening.log);

  const enterWrite = (tx: WriteTransaction, actorID: string, nowMs: number): KernelWriteTx =>
    buildKernelWriteTx(tx, {
      owner: KERNEL_OWNER,
      log,
      ids: opening.ids,
      actorID,
      nowMs,
      shortIDPrefixes: opening.shortIDPrefixes,
      wire: opening.wired.wireWrite,
      scrubText: opening.scrubText,
    });

  const context: KernelContext = {
    store: opening.store,
    log,
    clock: opening.clock,
    ids: opening.ids,
    policy: opening.policy,
    policyTimeoutMs: opening.policyTimeoutMs,
    operations,
    inputChecks: opening.inputChecks,
    outbox: opening.outbox,
    signal: opening.signal,
    grants: createCauseGrants(),
    allHeld: { isHeld: false },
    prepares: createPreparesInFlight(),
    failing: new Map(),
    write: (work) =>
      opening.store.withWriteTransaction((tx) =>
        work(enterWrite(tx, 'kernel', opening.clock.now())),
      ),
    read: (work) =>
      opening.store.withReadTransaction((tx) =>
        work(buildKernelReadTx(tx, { owner: KERNEL_OWNER, nowMs: opening.clock.now() })),
      ),
  };

  let areas: ReturnType<KernelParts> | null = null;

  const parts: KernelParts = () => {
    invariant(areas !== null, 'a kernel area ran before the kernel finished opening');

    return areas;
  };

  const env: ActionsEnv = {
    owners: new Map([...opening.owners, ['kernel', KERNEL_OWNER]]),
    shortIDPrefixes: opening.shortIDPrefixes,
    wired: opening.wired,
    fingerprint: (purpose, bytes) => opening.keyRing.fingerprint(purpose, bytes),
    forget: (tx, request) =>
      parts().actions.forget(enterWrite(tx, request.actorID, request.atMs), request),
    stopCause: (tx, request) =>
      writeStopCause(
        { context, parts, env },
        enterWrite(tx, request.actorID, request.atMs),
        request.cause,
      ),
    withdrawQuestions: (tx, request) =>
      parts().questions.withdrawUsing(
        enterWrite(tx, request.actorID, request.atMs),
        request.subject,
      ),
    writeHold: async (tx, request) => {
      tx.queueCommitHook(parts().sends.wake);

      await writeHold(context, enterWrite(tx, request.actorID, request.atMs), request.change);
    },
    readHolds: (tx, subjects) =>
      readHolds(
        buildKernelReadTx(tx, { owner: KERNEL_OWNER, nowMs: opening.clock.now() }),
        subjects,
      ),
    readOpenQuestionCount: (tx, cause) =>
      parts().questions.readOpenCount(
        buildKernelReadTx(tx, { owner: KERNEL_OWNER, nowMs: opening.clock.now() }),
        cause,
      ),
  };

  const actions = createActions({ context, parts, env });

  areas = {
    actions,
    questions: createQuestions(context, parts),
    sends: createSends(context, parts),
    notices: createNotices(context, parts),
  };

  const kit: KernelOpsKit = {
    context,
    parts,
    enter: (tx) => enterWrite(opening.wired.readWrite(tx.wired), 'kernel', tx.nowMs),
    featureRead: (ktx, feature) =>
      buildFeatureReadTx(
        ktx.tx,
        buildTxScope(
          { env, log, ids: opening.ids },
          { feature, actorID: 'kernel', nowMs: ktx.nowMs, reads: null, writes: null },
        ),
      ),
  };

  for (const [name, entry] of buildKernelOperations(kit)) {
    fixed.set(name, {
      name,
      feature: 'kernel',
      row: null,
      operation: entry.operation,
      effects: entry.operation.effects ?? [name],
      outside: entry.outside,
      kernelImpact: entry.impact,
      storesResult: entry.storesResult !== false,
    });
  }

  return { context, actions, parts, env, kit, wakes };
}
