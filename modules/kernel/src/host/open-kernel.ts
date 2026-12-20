import invariant from 'tiny-invariant';
import { createActions } from '../act/create-actions.ts';
import type { KernelActions } from '../act/create-actions.ts';
import { createCauseGrants } from '../act/create-cause-grants.ts';
import { createPreparesInFlight } from '../act/create-prepares-in-flight.ts';
import type { ActionsEnv } from '../act/types.ts';
import { writeStopCause } from '../act/write-stop-cause.ts';
import type { EventLog, KeyRing, Store } from '../core-tier/types.ts';
import { writeHold } from '../holds/write-hold.ts';
import { buildKernelOperations } from '../kernel-ops/build-kernel-operations.ts';
import type {
  InstalledOperation,
  KernelContext,
  KernelOpsKit,
  KernelParts,
} from '../kernel-parts.ts';
import { createNotices } from '../notices/create-notices.ts';
import { createQuestions } from '../questions/create-questions.ts';
import { KERNEL_OWNER } from '../schema/kernel-owner.ts';
import { createSends } from '../sends/create-sends.ts';
import type {
  AnyFeature,
  Clock,
  Deferred,
  IDSource,
  Outbox,
  Policy,
  ReadFileFacts,
} from '../types.ts';
import { createCommitWakes } from '../wake/create-commit-wakes.ts';
import type { CommitWakes } from '../wake/types.ts';
import { buildFeatureReadTx } from './build-feature-read-tx.ts';
import { buildKernelReadTx, buildKernelWriteTx } from './build-kernel-write-tx.ts';
import { buildTxScope } from './build-tx-scope.ts';
import { createInstalledOperations } from './create-installed-operations.ts';
import type { WiredRegistry } from './create-wired-registry.ts';

export interface KernelOpening {
  readonly store: Store;
  readonly log: EventLog;
  readonly keyRing: KeyRing;
  readonly clock: Clock;
  readonly ids: IDSource;
  readonly policy: Policy;
  readonly policyTimeoutMs: number;
  readonly outbox: Deferred<Outbox>;
  readonly readFileFacts: ReadFileFacts | null;
  readonly operations: ReadonlyMap<string, InstalledOperation>;

  // The features that bring others, and the names none of those may take.
  readonly bringers: readonly AnyFeature[];
  readonly taken: ReadonlySet<string>;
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

  // One map for the transaction scopes and the brought features, so a brought operation has a scope
  // from the commit that brings it.
  const owners = new Map([...opening.owners, ['kernel', KERNEL_OWNER]]);

  const operations = createInstalledOperations({
    fixed,
    bringers: opening.bringers,
    taken: new Set([...opening.taken, 'kernel']),
    owners,
  });

  const wakes = createCommitWakes();

  // Features, the kernel and ports all append through this one log, so each of their commits wakes
  // the workers that opted in.
  const log = wakes.watchLog(opening.log);

  const context: KernelContext = {
    store: opening.store,
    log,
    clock: opening.clock,
    ids: opening.ids,
    policy: opening.policy,
    policyTimeoutMs: opening.policyTimeoutMs,
    operations,
    outbox: opening.outbox,
    readFileFacts: (ktx, file) => {
      const read = opening.readFileFacts;

      return read === null ? Promise.resolve(null) : read(opening.wired.wireRead(ktx.tx), file);
    },
    signal: opening.signal,
    grants: createCauseGrants(),
    allHeld: { isHeld: false },
    prepares: createPreparesInFlight(),
    write: (work) =>
      opening.store.withWriteTransaction((tx) =>
        work(
          buildKernelWriteTx(tx, {
            owner: KERNEL_OWNER,
            log,
            ids: opening.ids,
            actorID: 'kernel',
            nowMs: opening.clock.now(),
            shortIDPrefixes: opening.shortIDPrefixes,
            wire: opening.wired.wireWrite,
          }),
        ),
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
    owners,
    shortIDPrefixes: opening.shortIDPrefixes,
    wired: opening.wired,
    fingerprint: (purpose, bytes) => opening.keyRing.fingerprint(purpose, bytes),
    forget: (tx, request) =>
      parts().actions.forget(
        buildKernelWriteTx(tx, {
          owner: KERNEL_OWNER,
          log,
          ids: opening.ids,
          actorID: request.actorID,
          nowMs: request.atMs,
          shortIDPrefixes: opening.shortIDPrefixes,
          wire: opening.wired.wireWrite,
        }),
        request,
      ),
    stopCause: (tx, request) =>
      writeStopCause(
        { context, parts, env },
        buildKernelWriteTx(tx, {
          owner: KERNEL_OWNER,
          log,
          ids: opening.ids,
          actorID: request.actorID,
          nowMs: request.atMs,
          shortIDPrefixes: opening.shortIDPrefixes,
          wire: opening.wired.wireWrite,
        }),
        request.cause,
      ),
    withdrawQuestions: (tx, request) =>
      parts().questions.withdrawUsing(
        buildKernelWriteTx(tx, {
          owner: KERNEL_OWNER,
          log,
          ids: opening.ids,
          actorID: request.actorID,
          nowMs: request.atMs,
          shortIDPrefixes: opening.shortIDPrefixes,
          wire: opening.wired.wireWrite,
        }),
        request.subject,
        null,
      ),
    writeHold: async (tx, request) => {
      tx.queueCommitHook(parts().sends.wake);

      await writeHold(
        context,
        buildKernelWriteTx(tx, {
          owner: KERNEL_OWNER,
          log,
          ids: opening.ids,
          actorID: request.actorID,
          nowMs: request.atMs,
          shortIDPrefixes: opening.shortIDPrefixes,
          wire: opening.wired.wireWrite,
        }),
        request.change,
      );
    },
    readOpenQuestions: (tx, cause) =>
      parts().questions.readOpen(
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
    enter: (tx) =>
      buildKernelWriteTx(opening.wired.readWrite(tx.wired), {
        owner: KERNEL_OWNER,
        log,
        ids: opening.ids,
        actorID: 'kernel',
        nowMs: tx.nowMs,
        shortIDPrefixes: opening.shortIDPrefixes,
        wire: opening.wired.wireWrite,
      }),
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
      operation: entry.operation,
      effects: entry.operation.effects ?? [name],
      outside: entry.outside,
      kernelImpact: entry.impact,
      storesResult: entry.storesResult !== false,
      ...(entry.isLook === true ? { isLook: true } : {}),
      broughtBy: null,
    });
  }

  return { context, actions, parts, env, kit, wakes };
}
