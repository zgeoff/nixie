import invariant from 'tiny-invariant';
import { createActions } from '../act/create-actions.ts';
import type { KernelActions } from '../act/create-actions.ts';
import { createActsInFlight } from '../act/create-acts-in-flight.ts';
import { createCauseGrants } from '../act/create-cause-grants.ts';
import { createPreparesInFlight } from '../act/create-prepares-in-flight.ts';
import { readActions } from '../act/read-actions.ts';
import type { ActionsEnv } from '../act/types.ts';
import { writeStopCause } from '../act/write-stop-cause.ts';
import type { EventLog, KeyRing, Store, WriteTransaction } from '../core-tier/types.ts';
import type { FailureRecorder } from '../failures/create-failure-recorder.ts';
import { readStoreHolds } from '../holds/read-store-holds.ts';
import { writeHold } from '../holds/write-hold.ts';
import { buildKernelOperations } from '../kernel-ops/build-kernel-operations.ts';
import { describeForgetRefusal } from '../kernel-ops/forget/describe-forget-refusal.ts';
import { readForgetRefusal } from '../kernel-ops/forget/read-forget-refusal.ts';
import type {
  InstalledOperation,
  KernelContext,
  KernelOpsKit,
  KernelParts,
  KernelWriteTx,
} from '../kernel-parts.ts';
import type { PassNetwork } from '../network/types.ts';
import { createNotices } from '../notices/create-notices.ts';
import { createQuestions } from '../questions/create-questions.ts';
import { rejectHeldApprovals } from '../questions/reject-held-approvals.ts';
import { createRefusedPlaces } from '../reach/create-refused-places.ts';
import { KERNEL_OWNER } from '../schema/kernel-owner.ts';
import { createSends } from '../sends/create-sends.ts';
import { buildFeatureReadTx } from '../transactions/build-feature-read-tx.ts';
import { buildKernelReadTx, buildKernelWriteTx } from '../transactions/build-kernel-write-tx.ts';
import { buildTxScope } from '../transactions/build-tx-scope.ts';
import type { WiredRegistry } from '../transactions/create-wired-registry.ts';
import { makeScrubbedLog } from '../transactions/make-scrubbed-log.ts';
import type {
  Clock,
  Feature,
  IDSource,
  Log,
  Outbox,
  Policy,
  ReadFileFacts,
  ScrubPayload,
  Service,
} from '../types.ts';
import { createCommitWakes } from '../wake/create-commit-wakes.ts';
import type { CommitWakes } from '../wake/types.ts';
import { createInstalledOperations } from './create-installed-operations.ts';

export interface KernelOpening {
  readonly store: Store;
  readonly log: EventLog;
  readonly writeLine: Log;
  readonly keyRing: KeyRing;
  readonly clock: Clock;
  readonly ids: IDSource;
  readonly policy: Policy;
  readonly policyTimeoutMs: number;
  readonly network: PassNetwork | null;
  readonly operationsFor: KernelContext['operationsFor'];
  readonly authority: KernelContext['authority'];
  readonly actors: KernelContext['actors'];
  readonly whenUnknown: KernelContext['whenUnknown'];
  readonly resultsKeptMs: number | null;
  readonly scrubText: (text: string) => string;
  readonly scrubPayload: ScrubPayload;
  readonly failures: FailureRecorder;
  readonly outbox: Outbox;
  readonly onAnswered: KernelContext['onAnswered'];
  readonly readPrivateFiles: Service['readPrivateFiles'];
  readonly readFileFacts: ReadFileFacts | null;
  readonly formerOperations: ReadonlyMap<string, string>;
  readonly operations: ReadonlyMap<string, InstalledOperation>;
  readonly inputChecks: KernelContext['inputChecks'];

  // The features that bring others, and the names none of those may take.
  readonly bringers: readonly Feature[];
  readonly taken: ReadonlySet<string>;

  // The features and services this start has.
  readonly installed: ReadonlySet<string>;
  readonly owners: ActionsEnv['owners'];
  readonly shortIDPrefixes: ReadonlyMap<string, string>;
  readonly forgetKinds: KernelContext['forgetKinds'];
  readonly wired: WiredRegistry;
  readonly signal: AbortSignal;
}

export interface OpenedKernel {
  readonly enterWrite: (tx: WriteTransaction, actorID: string, nowMs: number) => KernelWriteTx;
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
    installed: new Set([...opening.installed, 'kernel']),
    owners,
  });

  const wakes = createCommitWakes();

  // Features, the kernel and ports all append through this one log, so each of their commits wakes
  // the workers that opted in, and each payload is scrubbed.
  const log = wakes.watchLog(makeScrubbedLog(opening.log, opening.scrubPayload));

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
    writeLine: opening.writeLine,
    clock: opening.clock,
    ids: opening.ids,
    policy: opening.policy,
    policyTimeoutMs: opening.policyTimeoutMs,
    network: opening.network,
    operationsFor: opening.operationsFor,
    authority: opening.authority,
    actors: opening.actors,
    refusedPlaces: createRefusedPlaces({
      now: opening.clock.now,
      scrubText: opening.scrubText,
    }),
    whenUnknown: opening.whenUnknown,
    fingerprint: (purpose, bytes) => opening.keyRing.fingerprint(purpose, bytes),
    resultsKeptMs: opening.resultsKeptMs,
    scrubText: opening.scrubText,
    operations,
    formerOperations: opening.formerOperations,
    forgetKinds: opening.forgetKinds,
    inputChecks: opening.inputChecks,
    outbox: opening.outbox,
    onAnswered: opening.onAnswered,
    readPrivateFiles: (ktx, item) =>
      opening.readPrivateFiles?.(opening.wired.wireRead(ktx.tx), item) ?? Promise.resolve([]),
    readFileFacts: (ktx, file) => {
      const read = opening.readFileFacts;

      return read === null ? Promise.resolve(null) : read(opening.wired.wireRead(ktx.tx), file);
    },
    signal: opening.signal,
    grants: createCauseGrants(),
    startedAt: { seq: 0 },
    allHeld: { isHeld: false },
    restored: { copyID: null },
    prepares: createPreparesInFlight(),
    acts: createActsInFlight(),
    failures: opening.failures,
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
    owners,
    shortIDPrefixes: opening.shortIDPrefixes,
    wired: opening.wired,
    fingerprint: (purpose, bytes) => opening.keyRing.fingerprint(purpose, bytes),
    forget: async (tx, request) => {
      const ktx = enterWrite(tx, request.actorID, request.atMs);

      if (request.subject.type === 'kernel.action') {
        const refused = await readForgetRefusal(ktx, context, request.subject);

        // Roll back the caller's savepoint. Its failure carries only the kernel's guidance.
        if (refused !== null) {
          throw new Error(describeForgetRefusal(refused.refusal));
        }
      }

      return parts().actions.forget(ktx, request);
    },
    dropWords: async (tx, request) => {
      const dropped = await log.dropWords(tx, request.subject, {
        actorID: request.actorID,
        atMs: request.atMs,
      });

      if (dropped.erasedEventIDs.length > 0) {
        // The store's scrub never throws: one a reader blocks stays pending and is retried.
        tx.queueCommitHook(() => {
          void opening.store.scrub();
        });
      }

      return dropped.erasedEventIDs.length;
    },
    rejectHeldApprovals: (tx, request) =>
      rejectHeldApprovals(enterWrite(tx, request.actorID, request.atMs), parts, request),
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
        null,
        request.selection,
      ),
    writeHold: async (tx, request) => {
      tx.queueCommitHook(parts().sends.wake);

      await writeHold(context, enterWrite(tx, request.actorID, request.atMs), request.change);
    },
    readHolds: (tx) =>
      readStoreHolds(buildKernelReadTx(tx, { owner: KERNEL_OWNER, nowMs: opening.clock.now() })),
    readOpenQuestions: (tx, about) =>
      parts().questions.read(
        buildKernelReadTx(tx, { owner: KERNEL_OWNER, nowMs: opening.clock.now() }),
        { state: 'open', uses: about.uses },
      ),
    readActions: (tx, request) =>
      readActions(
        log,
        buildKernelReadTx(tx, { owner: KERNEL_OWNER, nowMs: opening.clock.now() }),
        request,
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
    enterRead: (tx) =>
      buildKernelReadTx(opening.wired.readRead(tx.wired), { owner: KERNEL_OWNER, nowMs: tx.nowMs }),
    featureRead: (ktx, feature, reads) =>
      buildFeatureReadTx(
        ktx.tx,
        buildTxScope(
          { env, log, ids: opening.ids },
          { feature, actorID: 'kernel', nowMs: ktx.nowMs, reads, writes: null },
        ),
      ),
  };

  for (const [name, entry] of buildKernelOperations(kit)) {
    fixed.set(name, {
      name,
      feature: 'kernel',
      about:
        'review actions and proposals, see what is held or failing, and pause or resume nixie.',
      operation: entry.operation,
      effects: entry.operation.effects ?? [name],
      outside: entry.outside,
      kernelImpact: entry.impact,
      storesResult: entry.storesResult !== false,
      ...(entry.isLook === true ? { isLook: true } : {}),
      broughtBy: null,
    });
  }

  return { context, actions, parts, env, kit, wakes, enterWrite };
}
