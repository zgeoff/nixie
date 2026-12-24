import { toTagged } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import type { SubjectRef } from '../core-tier/types.ts';
import type { InstalledOperation, KernelWriteTx } from '../kernel-parts.ts';
import { buildFeatureWriteTx } from '../transactions/build-feature-write-tx.ts';
import { buildTxScope } from '../transactions/build-tx-scope.ts';
import type {
  ActionID,
  AnyScope,
  Applied,
  ApplyTx,
  JudgedImpact,
  SendID,
  UserEdit,
} from '../types.ts';
import { buildActionOrigin } from './build-action-origin.ts';
import { collectSources, collectTouched } from './collect-sources.ts';
import type { Touched } from './collect-sources.ts';
import { FORGOTTEN_REASON } from './constants.ts';
import type { CauseRun } from './create-cause-grants.ts';
import { describeError } from './describe-error.ts';
import { drawDescription } from './draw-description.ts';
import { isPrivateEnd } from './is-private-end.ts';
import { markWaitStage } from './mark-wait-stage.ts';
import { pickRefusalSentence } from './pick-refusal-sentence.ts';
import { pickStoredForm } from './pick-stored-form.ts';
import { readActionPrivacy } from './read-action-privacy.ts';
import { readIsActionForgotten } from './read-is-action-forgotten.ts';
import { readStoppedCause } from './read-stopped-cause.ts';
import { readUseIssue } from './read-use-issue.ts';
import { readWrittenSubjects } from './read-written-subjects.ts';
import { resolveChanged } from './resolve-changed.ts';
import type { ActDeps, ActionAsker, CardContacts, WaitMarks } from './types.ts';
import { writeDescribed } from './write-described.ts';
import { writeFailed } from './write-failed.ts';
import { writeSettled, writeSettledAs } from './write-settled.ts';
import type { SettledResult } from './write-settled.ts';

export interface ApplyRequest {
  readonly actionID: ActionID;
  readonly installed: InstalledOperation;
  readonly asker: ActionAsker;
  readonly askedAtMs: number;
  readonly startedSeq: number;

  // the cause of the answer that approved it, or null when nobody was asked
  readonly approvedBy: readonly SubjectRef[] | null;

  // What the user changed as they approved the action, words and all, or none.
  readonly edits: readonly UserEdit[];
  readonly value: unknown;
  readonly impact: JudgedImpact;

  // Nothing says where a send of the action would go.
  readonly namesNoPlace: boolean;
  readonly cardContacts: CardContacts;
  readonly prepared: unknown;

  // What prepare read, which counts among the action's reads.
  readonly reads: readonly SubjectRef[];
  readonly marks: WaitMarks;
  readonly run: CauseRun;
}

interface Done {
  readonly kind: 'done';
  readonly value: unknown;
  readonly sources: readonly SubjectRef[];
  readonly privacy: { readonly isPrivate?: true };
}

// An apply that returned its send. Its value comes with the answer. Until the output can say whether
// it is private, an operation that may be private counts as private.
interface Waiting {
  readonly kind: 'waiting';
  readonly sources: readonly SubjectRef[];
  readonly privacy: { readonly isPrivate?: true };
}

// A refusal, or a result read from a subject a forget erased while the action ran.
type Unkept =
  | { readonly kind: 'refused'; readonly refusal: unknown }
  | { readonly kind: 'forgotten' };

// Carries an unkept result out of the savepoint, so the savepoint rolls back what apply wrote.
class UnkeptApplyError extends Error {
  readonly unkept: Unkept;

  constructor(unkept: Unkept) {
    super(`apply ended ${unkept.kind}`);

    this.name = 'UnkeptApplyError';
    this.unkept = unkept;
  }
}

// Runs apply in a savepoint, so a throw, a refusal, or an output its schema refuses rolls back every
// write it made and every send it collected. A send it made commits with the action and runs after
// commit. A forget while the action ran of what its cause holds or it read keeps nothing.
export async function applyAction(
  deps: ActDeps,
  ktx: KernelWriteTx,
  request: ApplyRequest,
): Promise<SettledResult> {
  const stopped = await readStoppedCause(ktx, request.asker.cause);

  if (stopped !== null) {
    return writeSettled(ktx, request.actionID, { kind: 'revoked', cause: stopped }, request.reads);
  }

  if (request.run.signal.aborted) {
    return writeSettled(
      ktx,
      request.actionID,
      { kind: 'failed', actionID: request.actionID, reason: FORGOTTEN_REASON },
      request.reads,
    );
  }

  // A forget this apply runs leaves the action to finish.
  request.run.actionID = request.actionID;

  const sends = deps.parts().sends;

  if (request.marks.waited.has('apply')) {
    return writeSettled(
      ktx,
      request.actionID,
      {
        kind: 'failed',
        actionID: request.actionID,
        reason: `the work of ${request.installed.name} waited on something outside the database, such as a timer or a fetch`,
      },
      request.reads,
    );
  }

  // Drawn before apply changes what the words name. A read inside nixie keeps no words, so a turn's
  // own reads add nothing to the log.
  let drawn =
    request.impact.changesData || isGoingOutside(request.impact)
      ? await drawDescription(deps, ktx.tx, request)
      : null;

  const uses = request.impact.uses ?? [];

  const keepWords = (isPrivate: boolean, wrote: readonly SubjectRef[]): Promise<void> =>
    drawn === null
      ? Promise.resolve()
      : writeDescribed(ktx, {
          actionID: request.actionID,
          installed: request.installed,
          description: drawn.description,
          reads: drawn.reads,
          isPrivate,
          changesData: request.impact.changesData,
          touched: collectTouched({ reads: uses, writes: wrote }),
        });

  // An action that returned no output can't say its result is private, so an operation that may
  // keep its result private keeps these words private too.
  const mayBePrivate = request.installed.operation.isPrivate !== undefined;
  const reads: SubjectRef[] = [...request.reads];
  const writes: SubjectRef[] = [];

  const recorded = new Set<string>();

  const intents: unknown[] = [];
  let applied: Done | Waiting;
  let written: readonly SubjectRef[] = [];

  markWaitStage(request.marks, 'apply');

  try {
    applied = await ktx.tx.withSavepoint(
      async (inner) => {
        const headSeq = await deps.context.log.readHeadSeq(inner);

        const outcome = await runApply(
          buildApplyTx(deps, { ktx, inner, request, reads, writes, recorded, intents }),
          request,
          {
            reads,
            writes,
          },
        );

        // Before a refusal, whose text may come from what the forget erased.
        if (hasForgottenRead(reads, request.run.erased)) {
          throw new UnkeptApplyError({ kind: 'forgotten' });
        }

        if (outcome.kind === 'refused') {
          throw new UnkeptApplyError({ kind: 'refused', refusal: outcome.refusal });
        }

        // The list of writes misses a forget and a stop, which the log records as events.
        const useIssue = request.impact.changesData
          ? null
          : await readUseIssue(deps, inner, {
              operation: request.installed.name,
              headSeq,
              recorded,
            });

        if (useIssue !== null) {
          throw new Error(useIssue);
        }

        if (intents.length > 0 && request.namesNoPlace) {
          throw new Error(
            `${request.installed.name} sends, but its impact names no destination and no contacts`,
          );
        }

        if (intents.length > 0 && outcome.kind === 'done') {
          throw new Error(
            `${request.installed.name} sends, so its apply returns what tx.send gave it; the result comes from the send's record`,
          );
        }

        written = await readWrittenSubjects(deps, inner, {
          headSeq,
          touched: collectTouched({ reads: [], writes }),
        });

        return outcome;
      },
      { covers: true },
    );
  } catch (error) {
    sends.discard(ktx, request.actionID);

    await keepWords(mayBePrivate, []);

    const unkept = error instanceof UnkeptApplyError ? error.unkept : null;

    if (unkept?.kind === 'refused') {
      const refused = await resolveRefused(deps, ktx, request, unkept.refusal);

      return await writeSettled(ktx, request.actionID, refused, reads);
    }

    const reason = unkept === null ? describeError(error) : FORGOTTEN_REASON;

    return await writeFailed(deps, ktx, {
      actionID: request.actionID,
      isShared: request.approvedBy !== null,
      installed: request.installed,
      value: request.value,
      reason,
      reads,
    });
  } finally {
    markWaitStage(request.marks, null);
  }

  const hasErasedWords = await readHasErased(deps, ktx, drawn?.reads ?? []);

  if (hasErasedWords) {
    drawn = await drawDescription(deps, ktx.tx, request);
  }

  await keepWords(applied.privacy.isPrivate === true, writes);

  const [sendID] = await sends.flush(ktx, request.actionID, request.impact);

  const result = buildAppliedResult(request.actionID, applied, sendID);

  const settled = await writeSettledAs(ktx, {
    actionID: request.actionID,
    result,
    reads,
    writes: written,
    stored: pickStoredForm(request.installed, result),
    ...(result.kind === 'sending' ? { reach: request.asker.reach } : {}),
  });

  return settled.kind === 'done' && request.impact.changesData
    ? resolveChanged(deps, ktx, settled)
    : settled;
}

function isGoingOutside(impact: JudgedImpact): boolean {
  return impact.destinations.length > 0 || impact.contacts === 'any' || impact.contacts.length > 0;
}

type Outcome = Done | Waiting | { readonly kind: 'refused'; readonly refusal: unknown };

async function runApply(
  tx: ApplyTx<AnyScope, unknown>,
  request: ApplyRequest,
  touched: Touched,
): Promise<Outcome> {
  const installed = request.installed;
  const operation = installed.operation;

  if (installed.outside !== null) {
    throw new Error(`${installed.name} runs only on its own, outside an action's transaction`);
  }

  const returned = await operation.apply(tx, request.value, request.prepared);

  if (returned.kind === 'sending') {
    return {
      kind: 'waiting',
      sources: collectTouched(touched),
      privacy: operation.isPrivate === undefined ? {} : { isPrivate: true },
    };
  }

  const applied = checkApplied(installed, returned);

  if (applied.kind === 'refused') {
    return applied;
  }

  const sources = collectSources(installed, applied.value, touched);
  const isPrivate = operation.isPrivate?.(request.value, applied.value) === true;

  return {
    kind: 'done',
    value: applied.value,
    sources,
    privacy: isPrivate ? { isPrivate: true } : {},
  };
}

// Holds a result to the operation's own schemas, so nothing outside them is ever recorded.
export function checkApplied(
  installed: InstalledOperation,
  applied: Applied<unknown, unknown>,
): Applied<unknown, unknown> {
  const operation = installed.operation;
  const name = installed.name;

  if (applied.kind === 'done') {
    const output = operation.output.safeParse(applied.value);

    if (!output.success) {
      throw new Error(`${name} returned an output its schema refuses: ${output.error.message}`);
    }

    return { kind: 'done', value: output.data };
  }

  if (operation.refusal === undefined) {
    throw new Error(`${name} refused, but declares no refusal`);
  }

  const refusal = operation.refusal.safeParse(applied.refusal);

  if (!refusal.success) {
    throw new Error(`${name} refused with a value its schema refuses: ${refusal.error.message}`);
  }

  return { kind: 'refused', refusal: refusal.data };
}

interface ApplyScope {
  readonly ktx: KernelWriteTx;
  readonly inner: KernelWriteTx['tx'];
  readonly request: ApplyRequest;
  readonly reads: SubjectRef[];
  readonly writes: SubjectRef[];
  readonly recorded: Set<string>;
  readonly intents: unknown[];
}

function buildApplyTx(deps: ActDeps, scope: ApplyScope): ApplyTx<AnyScope, unknown> {
  const ktx = scope.ktx;
  const request = scope.request;
  const reads = scope.reads;
  const installed = request.installed;

  const ftx = buildFeatureWriteTx(
    scope.inner,
    buildTxScope(
      { env: deps.env, log: deps.context.log, ids: deps.context.ids },
      {
        feature: installed.feature,
        actorID: request.asker.actor.id,
        nowMs: ktx.nowMs,
        reads,
        writes: scope.writes,
        recorded: scope.recorded,
        recordsUse: installed.operation.recordsUse ?? [],
        cause: request.asker.cause,
        actionID: request.actionID,
      },
    ),
  );

  return {
    ...ftx,
    action: {
      ...buildActionOrigin(deps.context.operations, request.asker),
      id: request.actionID,
      askedAtMs: request.askedAtMs,
      widensAccess: request.impact.widensAccess,
      appliedAtMs: ktx.nowMs,
      startedSeq: request.startedSeq,
      approvedBy: request.approvedBy,
      edits: request.edits,
    },
    send: (intent) => {
      // Abandoned work can still run; a send it collected would wait in memory for no commit.
      if (scope.inner.signal.aborted) {
        throw new Error('this transaction has ended');
      }

      if (installed.operation.send === undefined) {
        throw new Error(`${installed.name} declares no send`);
      }

      scope.intents.push(intent);

      const sendID = deps.parts().sends.collect(scope.ktx, {
        actionID: request.actionID,
        operation: installed.name,
        intent,
      });

      return { kind: 'sending', sendID };
    },
  };
}

function hasForgottenRead(reads: readonly SubjectRef[], erased: readonly SubjectRef[]): boolean {
  return reads.some((read) =>
    erased.some((subject) => subject.type === read.type && subject.id === read.id),
  );
}

async function resolveRefused(
  deps: ActDeps,
  ktx: KernelWriteTx,
  request: ApplyRequest,
  refusal: unknown,
): Promise<SettledResult> {
  const refused = {
    kind: 'refused',
    actionID: request.actionID,
    refusal,
    ...pickRefusalSentence(request.installed, refusal),
  } as const;

  // The reply to an approval says how the action ended to anyone who reads it.
  if (request.approvedBy === null) {
    return refused;
  }

  const privacy = await readActionPrivacy(deps, ktx, {
    actionID: request.actionID,
    installed: request.installed,
    values: [request.value],
    isShared: true,
  });

  return isPrivateEnd(refused, privacy) ? { ...refused, isPrivate: true } : refused;
}

async function readHasErased(
  deps: ActDeps,
  ktx: KernelWriteTx,
  subjects: readonly SubjectRef[],
): Promise<boolean> {
  for (const subject of subjects) {
    const isErased = await (subject.type === 'kernel.action'
      ? readIsActionForgotten(deps.context.log, ktx, toTagged<ActionID>(subject.id))
      : deps.context.log.readIsErased(ktx.tx, subject));

    if (isErased) {
      return true;
    }
  }

  return false;
}

function buildAppliedResult(
  actionID: ActionID,
  applied: Done | Waiting,
  sendID: SendID | undefined,
): SettledResult {
  if (applied.kind === 'done') {
    return {
      kind: 'done',
      actionID,
      value: applied.value,
      sources: applied.sources,
      ...applied.privacy,
    };
  }

  invariant(sendID !== undefined, 'only tx.send gives an apply what it returns for a send');

  return {
    kind: 'sending',
    actionID,
    sendID,
    sources: applied.sources,
    ...applied.privacy,
  };
}
