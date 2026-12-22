import { isBroughtAllowed } from '../authoring/is-brought-allowed.ts';
import { isUseAllowed } from '../authoring/is-use-allowed.ts';
import type { UseLimit } from '../authoring/is-use-allowed.ts';
import type { ReadTransaction, SubjectRef } from '../core-tier/types.ts';
import type { InstalledOperation } from '../kernel-parts.ts';
import { KERNEL_OWNER } from '../schema/kernel-owner.ts';
import { buildFeatureReadTx } from '../transactions/build-feature-read-tx.ts';
import { buildKernelReadTx } from '../transactions/build-kernel-write-tx.ts';
import { buildTxScope } from '../transactions/build-tx-scope.ts';
import type {
  Actor,
  Check,
  Destination,
  Effect,
  Impact,
  Presence,
  Ruling,
  WiredRead,
} from '../types.ts';
import { describeError } from './describe-error.ts';
import { findEffectIssue } from './find-effect-issue.ts';
import { markWaitStage } from './mark-wait-stage.ts';
import { POLICY_STOPPED, runPolicy } from './run-policy.ts';
import type { ActDeps, WaitMarks } from './types.ts';

export interface JudgeRequest {
  readonly installed: InstalledOperation;
  readonly actor: Actor;
  readonly cause: readonly SubjectRef[];
  readonly onlyUses: readonly UseLimit[];
  readonly presence: Presence | null;
  readonly value: unknown;
  readonly inputDigest: string;
  readonly check: Check;
  readonly signal: AbortSignal;

  // Judged in place of the destinations the impact names, for a place an attempt found.
  readonly destination?: Destination;

  // Null for a judgement in a read, which the store does not watch.
  readonly marks: WaitMarks | null;
}

// A policy that waited outside the database at the commit check is a fault, like one that is late.
const POLICY_WAITED =
  'the policy waited on something outside the database, so it could not rule at the commit check';

export type Judgement =
  | {
      readonly kind: 'ruled';
      readonly ruling: Ruling;

      // The policy broke and nobody ruled, so the ruling is a deny that stands in for one.
      readonly isFault: boolean;
      readonly atMs: number;
      readonly impact: Impact;
    }
  | {
      readonly kind: 'failed';
      readonly reason: string;

      // what the impact read, which the reason can quote
      readonly reads: readonly SubjectRef[];
    }
  | typeof POLICY_STOPPED;

// Works out the action's impact from the store as it stands in this transaction, then asks the
// policy. The impact and the ruling are read again at commit, so a change in between counts.
export async function judgeAction(
  deps: ActDeps,
  tx: ReadTransaction,
  wired: WiredRead,
  request: JudgeRequest,
): Promise<Judgement> {
  const installed = request.installed;
  const atMs = deps.context.clock.now();
  const marks = request.marks;

  if (marks?.waited === 'impact') {
    return {
      kind: 'failed',
      reason: `the impact of ${installed.name} waited on something outside the database`,
      reads: [],
    };
  }

  const reads: SubjectRef[] = [];

  const ftx = buildFeatureReadTx(
    tx,
    buildTxScope(
      { env: deps.env, log: deps.context.log, ids: deps.context.ids },
      {
        feature: installed.feature,
        actorID: request.actor.id,
        nowMs: atMs,
        reads,
        writes: null,
      },
    ),
  );

  let impact: Impact;

  markWaitStage(marks, 'impact');

  try {
    impact =
      installed.kernelImpact === null
        ? await installed.operation.impact(request.value, {
            ...ftx,
            action: { actor: request.actor, cause: request.cause },
          })
        : await installed.kernelImpact(
            buildKernelReadTx(tx, { owner: KERNEL_OWNER, nowMs: atMs }),
            request.value,
          );
  } catch (error) {
    return {
      kind: 'failed',
      reason: `the impact of ${installed.name} failed: ${describeError(error)}`,
      reads,
    };
  } finally {
    markWaitStage(marks, null);
  }

  // An operation that borrows another action's impact sends nothing itself; that action keeps its
  // own send and is judged with the same destinations at its answer check.
  const borrowsImpact = installed.kernelImpact !== null;

  if (!borrowsImpact && impact.destinations.length > 0 && installed.operation.send === undefined) {
    return {
      kind: 'failed',
      reason: `${installed.name} reaches a destination but declares no send`,
      reads,
    };
  }

  // A borrowed impact says what the other action does, not what this one does.
  // The rules read an empty list as the operation's own name, which can miss a rule written
  // against the declared effects, so an empty list counts as all of them.
  const reported = impact.effects ?? [];

  const effects: readonly Effect[] =
    borrowsImpact || reported.length === 0 ? installed.effects : reported;

  const effectIssue = findEffectIssue(installed, effects, deps.context.operations);

  if (effectIssue !== null) {
    return { kind: 'failed', reason: effectIssue, reads };
  }

  // The work's own limits decide these, so no rule is asked.
  const broughtBy = installed.broughtBy;

  if (broughtBy !== null && !isBroughtAllowed(request.onlyUses, { ...installed, broughtBy })) {
    return { kind: 'ruled', ruling: buildDenial(installed.name), isFault: false, atMs, impact };
  }

  const refused = (impact.uses ?? []).find((used) => !isUseAllowed(request.onlyUses, used));

  if (refused !== undefined) {
    return {
      kind: 'ruled',
      ruling: buildDenial(`that ${refused.type}`),
      isFault: false,
      atMs,
      impact,
    };
  }

  if (marks?.waited === 'policy') {
    return { kind: 'ruled', ruling: buildFaultDenial(POLICY_WAITED), isFault: true, atMs, impact };
  }

  if (request.destination !== undefined) {
    impact = { ...impact, destinations: [request.destination] };
  }

  markWaitStage(marks, 'policy');

  const ruling = await runPolicy({
    policy: deps.context.policy,
    wired,
    input: {
      check: request.check,
      actor: request.actor,
      operation: installed.name,
      input: request.value,
      inputDigest: request.inputDigest,
      contentArgs: installed.operation.content ?? null,
      impact,
      effects,
      cause: request.cause,
      presence: request.presence,
      atMs,
    },
    clock: deps.context.clock,
    timeoutMs: deps.context.policyTimeoutMs,
    signal: request.signal,
  });

  markWaitStage(marks, null);

  if (ruling.kind === 'stopped') {
    return POLICY_STOPPED;
  }

  if (ruling.kind === 'fault') {
    return { kind: 'ruled', ruling: buildFaultDenial(ruling.reason), isFault: true, atMs, impact };
  }

  return { kind: 'ruled', ruling, isFault: false, atMs, impact };
}

function buildDenial(what: string): Ruling {
  return { kind: 'deny', reason: { text: `this work was not given ${what}`, credits: [] } };
}

function buildFaultDenial(text: string): Ruling {
  return { kind: 'deny', reason: { text, credits: [] } };
}
