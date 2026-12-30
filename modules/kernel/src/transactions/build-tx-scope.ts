import type { ActionsEnv } from '../act/types.ts';
import type { EventLog, SubjectRef } from '../core-tier/types.ts';
import type { FeatureTxScope } from '../kernel-parts.ts';
import type { ActionID, IDSource } from '../types.ts';

export interface TxScopeRequest {
  readonly feature: string;
  readonly actorID: string;
  readonly nowMs: number;
  readonly reads: SubjectRef[] | null;
  readonly writes: SubjectRef[] | null;
  readonly recorded?: Set<string> | null;
  readonly forgotten?: SubjectRef[] | null;

  // The kinds that the operation or port itself may append for an action that changes nothing.
  readonly recordsUse?: readonly string[];

  // The cause of the action the transaction runs for, whose subjects the feature may ask about.
  readonly cause?: readonly SubjectRef[];

  // The action the transaction applies, or whose send it records, which a forget in it leaves to
  // finish.
  readonly actionID?: ActionID | null;
}

export interface TxScopeDeps {
  readonly env: ActionsEnv;
  readonly log: EventLog;
  readonly ids: IDSource;
}

// The scope of one feature transaction: the feature's own tables, its own events, this host's
// key ring and short ID prefixes.
export function buildTxScope(deps: TxScopeDeps, request: TxScopeRequest): FeatureTxScope {
  const owner = deps.env.owners.get(request.feature);

  if (owner === undefined) {
    throw new Error(`the feature ${request.feature} has no tables in this host`);
  }

  const facts = {
    actorID: request.actorID,
    nowMs: request.nowMs,
    reads: request.reads,
    writes: request.writes,
    recorded: request.recorded ?? null,
    forgotten: request.forgotten ?? null,
    actionID: request.actionID ?? null,
  };

  return {
    feature: request.feature,
    owner,
    log: deps.log,
    ids: deps.ids,
    actorID: request.actorID,
    nowMs: request.nowMs,
    shortIDPrefixes: deps.env.shortIDPrefixes,
    reads: request.reads,
    writes: request.writes,
    forgotten: request.forgotten ?? null,
    markAppended: (eventID, kind) => {
      if (request.recordsUse?.includes(kind) === true) {
        request.recorded?.add(eventID);
      }
    },
    wire: (tx) => deps.env.wired.wireWrite(tx, facts),
    wireRead: (tx) => deps.env.wired.wireRead(tx, facts),
    fingerprint: deps.env.fingerprint,
    forget: async (tx, subject) => {
      const result = await deps.env.forget(tx, {
        subject,
        actorID: request.actorID,
        atMs: request.nowMs,
        actionID: request.actionID ?? null,
      });

      if (result.erasedEvents > 0) {
        request.forgotten?.push(subject);
      }

      return result;
    },
    dropWords: (tx, subject) =>
      deps.env.dropWords(tx, { subject, actorID: request.actorID, atMs: request.nowMs }),
    cause: request.cause ?? [],
    actionID: request.actionID ?? null,
    readOpenQuestions: deps.env.readOpenQuestions,
    readActions: deps.env.readActions,
    rejectHeldApprovals: (tx, cause, note) =>
      deps.env.rejectHeldApprovals(tx, {
        cause,
        note,
        actorID: request.actorID,
        atMs: request.nowMs,
        actionID: request.actionID ?? null,
      }),
    stopCause: (tx, cause) =>
      deps.env.stopCause(tx, { cause, actorID: request.actorID, atMs: request.nowMs }),
    withdrawQuestions: (tx, subject, matches) =>
      deps.env.withdrawQuestions(tx, {
        subject,
        actorID: request.actorID,
        atMs: request.nowMs,
        selection: matches === undefined ? undefined : { feature: request.feature, matches },
      }),
    writeHold: (tx, change) =>
      deps.env.writeHold(tx, { change, actorID: request.actorID, atMs: request.nowMs }),
    readHolds: deps.env.readHolds,
  };
}
