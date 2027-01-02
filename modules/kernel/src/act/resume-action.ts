import { pick } from '@zgeoff/std';
import type { JsonValue } from '../core-tier/types.ts';
import { readActorHold } from '../holds/read-actor-hold.ts';
import { readHolds } from '../holds/read-holds.ts';
import type {
  InstalledOperation,
  KernelWriteTx,
  ResumeRequest,
  ResumeResult,
} from '../kernel-parts.ts';
import type { Claim } from '../questions/types.ts';
import type { ActionID, PolicyFacts, Ruling } from '../types.ts';
import { addEdits } from './add-edits.ts';
import { applyAction } from './apply-action.ts';
import { buildInputDigest } from './build-input-digest.ts';
import { buildPolicyFacts } from './build-policy-facts.ts';
import { FORGOTTEN_REASON } from './constants.ts';
import type { CauseRun } from './create-cause-grants.ts';
import { judgeAction } from './judge-action.ts';
import { parseActInput } from './parse-act-input.ts';
import type { ActInput } from './parse-act-input.ts';
import { readActionResult } from './read-action-result.ts';
import { readActionView } from './read-action-view.ts';
import { readIsActionForgotten } from './read-is-action-forgotten.ts';
import { readKeptEdits } from './read-kept-edits.ts';
import { readStoppedCause } from './read-stopped-cause.ts';
import { runPrepare } from './run-prepare.ts';
import type { Prepared } from './run-prepare.ts';
import type { ActDeps, CardContacts, FirstRuling, WaitMarks } from './types.ts';
import { UnresolvedCommitError } from './unresolved-commit-error.ts';
import { withWriteSkippingWait } from './with-write-skipping-wait.ts';
import { writeAnsweredAsk } from './write-answered-ask.ts';
import { writeEditedInput } from './write-edited-input.ts';
import { writeFailed } from './write-failed.ts';
import { writeKeptApproval } from './write-kept-approval.ts';
import { ActionStoppedError } from './write-new-action.ts';
import { writeOnceResolved } from './write-once-resolved.ts';
import { writeRuled } from './write-ruled.ts';
import { writeSettled } from './write-settled.ts';

// Runs an approved action: the approval is judged, claimed, prepared outside the writer, then judged
// again and applied. The claim comes before a prepare, so nothing
// prepares one approval twice, and with the commit for an operation with no prepare.
export async function resumeAction(deps: ActDeps, request: ResumeRequest): Promise<ResumeResult> {
  const view = await deps.context.read((ktx) => readActionView(deps, ktx, request.actionID));

  const installed = view === null ? undefined : deps.context.operations.get(view.operation);

  if (view === null || installed === undefined) {
    return { kind: 'unreachable', operation: view?.operation ?? 'an unknown action' };
  }

  const input = parseActInput(installed.operation, request.input);

  if (input.kind === 'invalid') {
    return { kind: 'invalid', issues: input.issues };
  }

  const run = deps.context.grants.startRun(request.actionID);

  try {
    const result = await runApproval(deps, request, { view, installed, input, run });

    if (result.kind === 'closed' || result.kind === 'held' || result.kind === 'not-run') {
      return result;
    }

    // Read back, because a forget may have erased them while the action ran.
    const edits = await deps.context.read((ktx) => readKeptEdits(deps, ktx, request.actionID));

    return addEdits(result, edits, deps.context.scrubText);
  } finally {
    run.end();
  }
}

interface Approval {
  readonly view: NonNullable<Awaited<ReturnType<typeof readActionView>>>;
  readonly installed: InstalledOperation;
  readonly input: Extract<ActInput, { kind: 'parsed' }>;

  // Forgetting this action cuts off its approved work.
  readonly run: CauseRun;
}

interface ApprovedInput {
  readonly installed: InstalledOperation;
  readonly plain: JsonValue;
  readonly inputDigest: string;

  // What the rules judged before the claim.
  readonly facts: PolicyFacts;

  // What they said of it, which the claim records.
  readonly ruled: FirstRuling;
  readonly run: CauseRun;
}

async function runApproval(
  deps: ActDeps,
  request: ResumeRequest,
  approval: Approval,
): Promise<ResumeResult> {
  const view = approval.view;
  const installed = approval.installed;
  const input = approval.input;
  const inputDigest = buildInputDigest(installed, input.plain, deps.env.fingerprint);

  const judged = await deps.context.read((ktx) =>
    judgeAction(deps, ktx, deps.env.wired.wireRead(ktx.tx), {
      installed,
      asker: view,
      presence: request.answerer.presence,
      value: input.value,
      inputDigest,
      check: request.check,
      signal: deps.context.signal,
      marks: null,
    }),
  );

  if (judged.kind === 'stopped') {
    return { kind: 'not-run', result: { kind: 'stopped', hasBegun: false } };
  }

  if (judged.kind === 'failed') {
    request.answerer.reads?.push(...judged.reads);

    return {
      kind: 'not-run',
      result: { kind: 'failed', actionID: request.actionID, reason: judged.reason },
    };
  }

  if (judged.ruling.kind === 'deny') {
    // The rules refuse what they can't resolve, which holds the approval and doesn't spend it.
    const kept = await writeKeptWhileUnresolved(deps, request, view);

    return (
      kept ??
      writeRefusedAnswer(deps, request, {
        phase: 'before-prepare',
        ruling: judged.ruling,
        cardContacts: judged.cardContacts,
      })
    );
  }

  const approved: ApprovedInput = {
    installed,
    plain: input.plain,
    inputDigest,
    facts: buildPolicyFacts({
      installed,
      asker: view,
      value: input.value,
      inputDigest,
      impact: judged.impact,
      answers: null,
      atMs: judged.atMs,
    }),
    ruled: judged,
    run: approval.run,
  };

  const isClaimed = installed.operation.prepare !== undefined;

  if (isClaimed) {
    const unclaimed = await writeEarlyClaim(deps, { request, approved });

    if (unclaimed !== null) {
      return unclaimed;
    }
  }

  const prepared = await runPrepare(deps, {
    installed,
    asker: view,
    value: input.value,
    signal: AbortSignal.any([deps.context.signal, approval.run.signal]),
    isClaimed,
  });

  if (prepared.kind === 'stopped' && !deps.context.signal.aborted) {
    return { kind: 'failed', actionID: request.actionID, reason: FORGOTTEN_REASON };
  }

  if (prepared.kind === 'stopped') {
    return { kind: 'not-run', result: prepared };
  }

  if (prepared.kind === 'failed') {
    return writeResume(deps, request, { isClaimed: true, approved }, (ktx) =>
      writeFailed(ktx, {
        actionID: request.actionID,
        reason: prepared.reason,
        reads: prepared.reads,
      }),
    );
  }

  const write = (): Promise<ResumeResult> =>
    writeResume(deps, request, { isClaimed, approved }, (ktx, marks) =>
      writeApproved(deps, ktx, marks, {
        request,
        installed,
        view,
        value: input.value,
        inputDigest,
        prepared,
        isClaimed,
      }),
    );

  const waiting = {
    actionID: request.actionID,
    runSignal: approval.run.signal,
    isClaimed,
    onWaiting: request.onWaiting,
  };

  return writeOnceResolved(deps.context, waiting, write);
}

function writeKeptWhileUnresolved(
  deps: ActDeps,
  request: ResumeRequest,
  view: Approval['view'],
): Promise<ResumeResult | null> {
  return deps.context.write(async (ktx): Promise<ResumeResult | null> => {
    const unresolved = await readActorHold(ktx, deps.context, {
      actorID: view.actor.id,
      cause: view.cause,
    });

    if (unresolved === null) {
      return null;
    }

    const kept = await writeKeptApproval(ktx, request, [unresolved]);

    return readUnclaimed(deps, ktx, request, kept);
  });
}

async function readUnclaimed(
  deps: ActDeps,
  ktx: KernelWriteTx,
  request: ResumeRequest,
  claim: Exclude<Claim, { kind: 'claimed' }>,
): Promise<ResumeResult> {
  if (claim.kind === 'unknown') {
    return { kind: 'closed', result: { kind: 'unknown', questionID: request.answer.questionID } };
  }

  if (claim.kind === 'held') {
    return claim;
  }

  if (claim.kind === 'stale') {
    return { kind: 'closed', result: { kind: 'stale', current: claim.current } };
  }

  const result = await readActionResult(deps, ktx, request.actionID);

  return { kind: 'closed', result: { kind: 'closed', state: claim.state, result } };
}

type Deny = Extract<Ruling, { kind: 'deny' }>;

interface RefusedAnswer {
  readonly phase: 'before-prepare' | 'commit';
  readonly ruling: Deny;
  readonly cardContacts: CardContacts;
}

// An answer refused before anything began runs nothing and leaves the question open; the
// ruling is kept, so the refusal shows. A question about an answer would need its own answer, so
// an ask refuses too.
async function writeRefusedAnswer(
  deps: ActDeps,
  request: ResumeRequest,
  refused: RefusedAnswer,
): Promise<ResumeResult> {
  const ruling = refused.ruling;

  await deps.context.write(async (ktx) => {
    // The input was read before the action began to run, so only the log tells of every forget of it.
    const isActionForgotten = await readIsActionForgotten(deps.context.log, ktx, request.actionID);

    if (isActionForgotten) {
      return;
    }

    await writeRuled(ktx, {
      actionID: request.actionID,
      position: await readRulingCount(ktx, request.actionID),
      check: request.check.kind,
      phase: refused.phase,
      ruling: refused.ruling,
      contacts: refused.cardContacts.contacts,
      routine: false,
    });
  });

  return {
    kind: 'not-run',
    result: {
      kind: 'denied',
      actionID: request.actionID,
      reason: ruling.reason,
      ...pick(ruling, ['canRetry']),
    },
  };
}

async function readRulingCount(ktx: KernelWriteTx, actionID: ActionID): Promise<number> {
  const row = await ktx.db
    .selectFrom('kernel_rulings')
    .select((eb) => eb.fn.countAll<number>().as('count'))
    .where('action_id', '=', actionID)
    .executeTakeFirstOrThrow();

  return row.count;
}

interface ApprovalClaim {
  readonly request: ResumeRequest;
  readonly approved: ApprovedInput;
}

// A stop before the claim leaves the question open, since nothing of the action began.
function writeEarlyClaim(deps: ActDeps, claim: ApprovalClaim): Promise<ResumeResult | null> {
  return withWriteSkippingWait(deps, async (ktx, marks): Promise<ResumeResult | null> => {
    if (deps.context.signal.aborted) {
      return { kind: 'not-run', result: { kind: 'stopped', hasBegun: false } };
    }

    const claimed = await writeClaim(deps, ktx, marks, claim);

    return claimed.kind === 'claimed' ? null : readUnclaimed(deps, ktx, claim.request, claimed);
  });
}

// An approval of held work claims nothing, so its question stays open and nothing of it begins. What
// the user changed and the ruling on the approval commit with the claim, so an action that then fails
// still shows both.
async function writeClaim(
  deps: ActDeps,
  ktx: KernelWriteTx,
  marks: WaitMarks,
  claim: ApprovalClaim,
): Promise<Claim> {
  const request = claim.request;
  const approved = claim.approved;

  // What the action uses as it was approved, so a hold on one of them keeps the approval.
  const held = await readHolds(ktx, [
    ...approved.facts.cause,
    ...(approved.facts.impact.uses ?? []),
  ]);

  const unbound = await readActorHold(ktx, deps.context, {
    actorID: approved.facts.actor.id,
    cause: approved.facts.cause,
  });

  const by = unbound === null ? held : [...held, unbound];

  if (by.length > 0) {
    return writeKeptApproval(ktx, request, by);
  }

  const claimed = await deps.parts().questions.claim(ktx, {
    questionID: request.answer.questionID,
    answerer: request.answerer,
    answer: request.answer,
    input: request.input,
    heldAtMs: request.heldAtMs,
  });

  if (claimed.kind !== 'claimed') {
    return claimed;
  }

  const isEdited = await writeEditedInput(ktx, {
    actionID: request.actionID,
    installed: approved.installed,
    plain: approved.plain,
    inputDigest: approved.inputDigest,
    edits: request.edits,
  });

  await writeAnsweredAsk(deps, ktx, marks, {
    row: claimed.row,
    answerer: request.answerer,
    heldAtMs: request.heldAtMs,
    given: { choice: 'approve', asked: isEdited ? null : approved.facts },
  });

  const ruled = approved.ruled;

  await writeRuled(ktx, {
    actionID: request.actionID,
    position: await readRulingCount(ktx, request.actionID),
    check: request.check.kind,
    phase: 'before-prepare',
    ruling: ruled.ruling,
    contacts: ruled.cardContacts.contacts,
    routine: false,
  });

  return claimed;
}

interface ClaimPlan {
  // The answer claimed its question before prepare, so the claim is not taken again, and a stop from
  // here on finds prepare begun.
  readonly isClaimed: boolean;

  readonly approved: ApprovedInput;
}

async function writeResume(
  deps: ActDeps,
  request: ResumeRequest,
  plan: ClaimPlan,
  work: (ktx: KernelWriteTx, marks: WaitMarks) => Promise<ResumeResult>,
): Promise<ResumeResult> {
  try {
    return await withWriteSkippingWait(deps, async (ktx, marks) => {
      if (plan.approved.run.signal.aborted) {
        return { kind: 'failed', actionID: request.actionID, reason: FORGOTTEN_REASON };
      }

      const claim = plan.isClaimed
        ? null
        : await writeClaim(deps, ktx, marks, { request, approved: plan.approved });

      if (claim !== null && claim.kind !== 'claimed') {
        return readUnclaimed(deps, ktx, request, claim);
      }

      const result = await work(ktx, marks);

      // An approved send tells the thread once, when its answer comes.
      if (result.kind !== 'sending') {
        await deps.parts().notices.notifyLate(ktx, request.actionID);
      }

      return result;
    });
  } catch (error) {
    if (error instanceof ActionStoppedError) {
      return { kind: 'not-run', result: { kind: 'stopped', hasBegun: plan.isClaimed } };
    }

    if (error instanceof LiftableDenyError) {
      return writeRefusedAnswer(deps, request, {
        phase: 'commit',
        ruling: error.ruling,
        cardContacts: error.cardContacts,
      });
    }

    throw error;
  }
}

// Thrown inside the commit transaction to roll the claim back, so the question stays open for an
// answer with better evidence.
class LiftableDenyError extends Error {
  readonly ruling: Deny;

  readonly cardContacts: CardContacts;

  constructor(ruling: Deny, cardContacts: CardContacts) {
    super('the policy refused the answer at its commit, and better evidence may lift that');

    this.name = 'LiftableDenyError';
    this.ruling = ruling;
    this.cardContacts = cardContacts;
  }
}

interface Approved {
  readonly request: ResumeRequest;
  readonly installed: InstalledOperation;
  readonly view: NonNullable<Awaited<ReturnType<typeof readActionView>>>;
  readonly value: unknown;
  readonly inputDigest: string;
  readonly prepared: Extract<Prepared, { kind: 'prepared' }>;

  // The question is already claimed, so no better answer can come to it.
  readonly isClaimed: boolean;
}

async function writeApproved(
  deps: ActDeps,
  ktx: KernelWriteTx,
  marks: WaitMarks,
  approved: Approved,
): Promise<ResumeResult> {
  const request = approved.request;
  const view = approved.view;

  // A prepare can outlast the host's answer for who asked, and nothing of theirs then commits.
  const unresolved = await readActorHold(ktx, deps.context, {
    actorID: view.actor.id,
    cause: view.cause,
  });

  if (unresolved !== null) {
    const stopped = deps.context.actors.isRetired(view.actor.id)
      ? { type: 'kernel.actor', id: view.actor.id }
      : await readStoppedCause(ktx, view.cause);

    if (stopped === null) {
      throw new UnresolvedCommitError();
    }

    const revoked = { kind: 'revoked', cause: stopped } as const;

    return writeSettled(ktx, request.actionID, revoked, approved.prepared.reads);
  }

  const judged = await judgeAction(deps, ktx, ktx.wired, {
    installed: approved.installed,
    asker: view,
    presence: request.answerer.presence,
    value: approved.value,
    inputDigest: approved.inputDigest,
    check: request.check,
    signal: deps.context.signal,
    marks,
  });

  if (judged.kind === 'stopped') {
    throw new ActionStoppedError();
  }

  if (judged.kind === 'failed') {
    return writeFailed(ktx, {
      actionID: request.actionID,
      reason: judged.reason,
      reads: [...approved.prepared.reads, ...judged.reads],
    });
  }

  if (judged.ruling.kind === 'deny' && judged.ruling.canRetry === true && !approved.isClaimed) {
    throw new LiftableDenyError(judged.ruling, judged.cardContacts);
  }

  await writeRuled(ktx, {
    actionID: request.actionID,
    position: await readRulingCount(ktx, request.actionID),
    check: request.check.kind,
    phase: 'commit',
    ruling: judged.ruling,
    contacts: judged.cardContacts.contacts,
    routine: false,
  });

  if (judged.ruling.kind === 'deny') {
    return writeSettled(
      ktx,
      request.actionID,
      { kind: 'denied', actionID: request.actionID, reason: judged.ruling.reason },
      [],
    );
  }

  return applyAction(deps, ktx, {
    actionID: request.actionID,
    installed: approved.installed,
    asker: view,
    askedAtMs: view.askedAtMs,
    startedSeq: view.startedSeq,
    approvedBy: request.answerer.cause,
    edits: request.edits,
    value: approved.value,
    impact: judged.impact,
    cardContacts: judged.cardContacts,
    namesNoPlace: judged.namesNoPlace,
    prepared: approved.prepared.value,
    reads: approved.prepared.reads,
    marks,
  });
}
