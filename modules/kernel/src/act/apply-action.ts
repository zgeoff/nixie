import type { SubjectRef } from '../core-tier/types.ts';
import { buildFeatureWriteTx } from '../host/build-feature-write-tx.ts';
import { buildTxScope } from '../host/build-tx-scope.ts';
import type { InstalledOperation, KernelWriteTx } from '../kernel-parts.ts';
import type { ActionID, Actor, AnyScope, Applied, ApplyTx, Impact } from '../types.ts';
import { buildTextDigest } from './build-text-digest.ts';
import { describeError } from './describe-error.ts';
import { markWaitStage } from './mark-wait-stage.ts';
import { pickRefusalSentence } from './pick-refusal-sentence.ts';
import { pickStoredForm } from './pick-stored-form.ts';
import { readStoppedCause } from './read-stopped-cause.ts';
import type { ActDeps, WaitMarks } from './types.ts';
import { writeSettled, writeSettledAs } from './write-settled.ts';
import type { SettledResult } from './write-settled.ts';

export interface ApplyRequest {
  readonly actionID: ActionID;
  readonly installed: InstalledOperation;
  readonly actor: Actor;
  readonly cause: readonly SubjectRef[];
  readonly askedAtMs: number;
  readonly startedSeq: number;
  readonly value: unknown;
  readonly impact: Impact;
  readonly prepared: unknown;

  // What prepare read, which counts among the action's reads.
  readonly reads: readonly SubjectRef[];
  readonly marks: WaitMarks;
}

interface Done {
  readonly kind: 'done';
  readonly value: unknown;
  readonly sources: readonly SubjectRef[];
  readonly privacy: { readonly isPrivate?: true };
}

// Carries a refusal out of the savepoint, so the savepoint rolls back what apply wrote.
class RefusedApplyError extends Error {
  readonly refusal: unknown;

  constructor(refusal: unknown) {
    super('apply refused');

    this.name = 'RefusedApplyError';
    this.refusal = refusal;
  }
}

// Runs apply in a savepoint, so a throw, a refusal, or an output its schema refuses rolls back every
// write it made and every send it collected. A send it made commits with the action and runs after
// commit.
export async function applyAction(
  deps: ActDeps,
  ktx: KernelWriteTx,
  request: ApplyRequest,
): Promise<SettledResult> {
  const stopped = await readStoppedCause(ktx, request.cause);

  if (stopped !== null) {
    return writeSettled(ktx, request.actionID, { kind: 'revoked', cause: stopped }, request.reads);
  }

  const sends = deps.parts().sends;

  if (request.marks.waited === 'apply') {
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

  const reads: SubjectRef[] = [...request.reads];
  const writes: SubjectRef[] = [];
  const intents: unknown[] = [];
  let applied: Done;

  markWaitStage(request.marks, 'apply');

  try {
    applied = await ktx.tx.withSavepoint(async (inner) => {
      // The list of writes misses a forget and a stop, which the log records as events.
      const headSeq = request.impact.changesData ? null : await deps.context.log.readHeadSeq(inner);

      const outcome = await runApply(
        buildApplyTx(deps, { ktx, inner, request, reads, writes, intents }),
        request,
        {
          reads,
          writes,
        },
      );

      if (outcome.kind === 'refused') {
        throw new RefusedApplyError(outcome.refusal);
      }

      if (headSeq !== null && (await deps.context.log.readHeadSeq(inner)) !== headSeq) {
        throw new Error(
          `${request.installed.name} changed data, but its impact says it changes none`,
        );
      }

      if (intents.length > 0 && request.impact.destinations.length === 0) {
        throw new Error(`${request.installed.name} sends, but its impact names no destination`);
      }

      return outcome;
    });
  } catch (error) {
    sends.discard(ktx, request.actionID);

    if (error instanceof RefusedApplyError) {
      return await writeSettled(
        ktx,
        request.actionID,
        {
          kind: 'refused',
          actionID: request.actionID,
          refusal: error.refusal,
          ...pickRefusalSentence(request.installed, error.refusal),
        },
        reads,
      );
    }

    return await writeSettled(
      ktx,
      request.actionID,
      { kind: 'failed', actionID: request.actionID, reason: describeError(error) },
      reads,
    );
  } finally {
    markWaitStage(request.marks, null);
  }

  const [sendID] = await sends.flush(ktx, request.actionID);

  const traced = { sources: applied.sources, ...applied.privacy };

  const result: SettledResult =
    sendID === undefined
      ? { kind: 'done', actionID: request.actionID, value: applied.value, ...traced }
      : { kind: 'sending', actionID: request.actionID, sendID, value: applied.value, ...traced };

  const digest = (text: string) =>
    buildTextDigest(deps.env.fingerprint, request.installed.feature, text);

  return writeSettledAs(ktx, {
    actionID: request.actionID,
    result,
    reads,
    stored: pickStoredForm(request.installed, result, digest),
  });
}

interface Touched {
  readonly reads: readonly SubjectRef[];
  readonly writes: readonly SubjectRef[];
}

type Outcome = Done | { readonly kind: 'refused'; readonly refusal: unknown };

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

  const applied = checkApplied(installed, returned);

  if (applied.kind === 'refused') {
    return applied;
  }

  const sources = collectSources(operation, applied.value, touched);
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

// A source must be a subject the action read or appended to, so a forget can follow it back.
function collectSources(
  operation: InstalledOperation['operation'],
  output: unknown,
  touched: Touched,
): readonly SubjectRef[] {
  const seen = new Map<string, SubjectRef>();

  for (const subject of [...touched.reads, ...touched.writes]) {
    seen.set(`${subject.type}/${subject.id}`, { type: subject.type, id: subject.id });
  }

  const all = [...seen.values()];

  if (operation.sources === undefined) {
    return all;
  }

  const named = operation.sources(output, all);
  const stray = named.find((subject) => !seen.has(`${subject.type}/${subject.id}`));

  if (stray !== undefined) {
    throw new Error(`a source the action neither read nor wrote: ${stray.type} ${stray.id}`);
  }

  return named.map((subject) => ({ type: subject.type, id: subject.id }));
}

interface ApplyScope {
  readonly ktx: KernelWriteTx;
  readonly inner: KernelWriteTx['tx'];
  readonly request: ApplyRequest;
  readonly reads: SubjectRef[];
  readonly writes: SubjectRef[];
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
        actorID: request.actor.id,
        nowMs: ktx.nowMs,
        reads,
        writes: scope.writes,
      },
    ),
  );

  return {
    ...ftx,
    action: {
      id: request.actionID,
      actor: request.actor,
      cause: request.cause,
      askedAtMs: request.askedAtMs,
      appliedAtMs: ktx.nowMs,
      startedSeq: request.startedSeq,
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

      return deps.parts().sends.collect(scope.ktx, {
        actionID: request.actionID,
        operation: installed.name,
        intent,
      });
    },
  };
}
