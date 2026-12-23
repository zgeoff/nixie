import { pick } from '@zgeoff/std';
import type { JsonValue, SubjectRef } from '../core-tier/types.ts';
import { readHolds } from '../holds/read-holds.ts';
import type {
  Claim,
  InstalledOperation,
  KernelWriteTx,
  ResumeRequest,
  ResumeResult,
} from '../kernel-parts.ts';
import type { ActionID, Ruling } from '../types.ts';
import { applyAction } from './apply-action.ts';
import { buildInputDigest } from './build-input-digest.ts';
import { buildStoredInput } from './build-stored-input.ts';
import { ACTION_EDITED, FORGOTTEN_REASON } from './constants.ts';
import type { CauseRun } from './create-cause-grants.ts';
import { judgeAction } from './judge-action.ts';
import type { Judgement } from './judge-action.ts';
import { parseActInput } from './parse-act-input.ts';
import type { ActInput } from './parse-act-input.ts';
import { readActionResult } from './read-action-result.ts';
import { readActionView } from './read-action-view.ts';
import { runPrepare } from './run-prepare.ts';
import type { Prepared } from './run-prepare.ts';
import type { ActDeps, CardContacts, WaitMarks } from './types.ts';
import { withWriteSkippingWait } from './with-write-skipping-wait.ts';
import { ActionStoppedError } from './write-new-action.ts';
import { writeRuled } from './write-ruled.ts';
import { writeSettled } from './write-settled.ts';

// Runs an answered action: a rejection settles it unrun; an approval is judged, claimed, prepared
// outside the writer, then judged again and applied. The claim comes before a prepare, so nothing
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

  if (request.answer.choice === 'reject') {
    return writeResume(deps, request, { isClaimed: false, uses: [] }, (ktx) =>
      writeSettled(
        ktx,
        request.actionID,
        { kind: 'rejected', actionID: request.actionID, byActorID: request.answerer.actor.id },
        [],
      ),
    );
  }

  const run = deps.context.grants.startRun(view.cause);

  try {
    return await runApproval(deps, request, { view, installed, input, run });
  } finally {
    deps.context.grants.endRun(run);
  }
}

interface ClaimPlan {
  // The answer claimed its question before prepare, so the claim is not taken again, and a stop from
  // here on finds prepare begun.
  readonly isClaimed: boolean;

  // What the action uses as it was approved, so a hold on one of them keeps the approval.
  readonly uses: readonly SubjectRef[];
}

async function writeResume(
  deps: ActDeps,
  request: ResumeRequest,
  plan: ClaimPlan,
  work: (ktx: KernelWriteTx, marks: WaitMarks) => Promise<ResumeResult>,
): Promise<ResumeResult> {
  try {
    return await withWriteSkippingWait(deps, async (ktx, marks) => {
      const claim: Claim = plan.isClaimed
        ? { kind: 'claimed' }
        : await writeClaim(deps, ktx, request, plan.uses);

      if (claim.kind !== 'claimed') {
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

// An approval of held work claims nothing, so its question stays open and nothing of it begins.
async function writeClaim(
  deps: ActDeps,
  ktx: KernelWriteTx,
  request: ResumeRequest,
  uses: readonly SubjectRef[],
): Promise<Claim> {
  if (request.answer.choice === 'approve') {
    const view = await readActionView(deps, ktx, request.actionID);
    const by = await readHolds(ktx, [...(view?.cause ?? []), ...uses]);

    if (by.length > 0) {
      return { kind: 'held', by };
    }
  }

  return deps.parts().questions.claim(ktx, {
    questionID: request.answer.questionID,
    answerer: request.answerer,
    answer: request.answer,
    input: request.input,
    heldAtMs: request.heldAtMs,
  });
}

async function readUnclaimed(
  deps: ActDeps,
  ktx: KernelWriteTx,
  request: ResumeRequest,
  claim: Exclude<Claim, { kind: 'claimed' }>,
): Promise<ResumeResult> {
  if (claim.kind === 'held') {
    return claim;
  }

  if (claim.kind === 'stale') {
    return { kind: 'closed', result: { kind: 'stale', current: claim.current } };
  }

  const result = await readActionResult(deps, ktx, request.actionID);

  return { kind: 'closed', result: { kind: 'closed', state: claim.state, result } };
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
    await writeRuled(ktx, {
      actionID: request.actionID,
      position: await readRulingCount(ktx, request.actionID),
      check: request.check.kind,
      phase: refused.phase,
      ruling,
      contacts: refused.cardContacts.contacts,
      copies: refused.cardContacts.reads,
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

interface Approval {
  readonly view: NonNullable<Awaited<ReturnType<typeof readActionView>>>;
  readonly installed: InstalledOperation;
  readonly input: Extract<ActInput, { kind: 'parsed' }>;

  // A forget of a subject its cause holds cuts off the approved work once.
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
  const inputDigest = buildInputDigest(installed.name, input.plain, deps.env.fingerprint);

  const judged = await deps.context.read((ktx) =>
    judgeAction(deps, ktx.tx, deps.env.wired.wireRead(ktx.tx), {
      installed,
      actor: view.actor,
      cause: view.cause,
      onlyUses: view.onlyUses,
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
    return {
      kind: 'not-run',
      result: { kind: 'failed', actionID: request.actionID, reason: judged.reason },
    };
  }

  if (judged.ruling.kind === 'deny') {
    return writeRefusedAnswer(deps, request, {
      phase: 'before-prepare',
      ruling: judged.ruling,
      cardContacts: judged.cardContacts,
    });
  }

  const uses = judged.impact.uses ?? [];
  const isClaimed = installed.operation.prepare !== undefined;

  if (isClaimed) {
    const unclaimed = await writeEarlyClaim(deps, request, uses);

    if (unclaimed !== null) {
      return unclaimed;
    }
  }

  const prepared = await runPrepare(deps, {
    installed,
    actor: view.actor,
    cause: view.cause,
    value: input.value,
    signal: AbortSignal.any([deps.context.signal, approval.run.signal]),
    isClaimed,
  });

  if (prepared.kind === 'stopped' && !deps.context.signal.aborted) {
    return writeResume(deps, request, { isClaimed: true, uses }, (ktx) =>
      writeSettled(
        ktx,
        request.actionID,
        { kind: 'failed', actionID: request.actionID, reason: FORGOTTEN_REASON },
        [],
      ),
    );
  }

  if (prepared.kind === 'stopped') {
    return { kind: 'not-run', result: prepared };
  }

  if (prepared.kind === 'failed') {
    return writeResume(deps, request, { isClaimed: true, uses }, (ktx) =>
      writeSettled(
        ktx,
        request.actionID,
        { kind: 'failed', actionID: request.actionID, reason: prepared.reason },
        prepared.reads,
      ),
    );
  }

  return writeResume(deps, request, { isClaimed, uses }, (ktx, marks) =>
    writeApproved(deps, ktx, marks, {
      request,
      installed,
      view,
      value: input.value,
      plain: input.plain,
      inputDigest,
      prepared,
      before: judged,
      isClaimed,
      run: approval.run,
    }),
  );
}

// A stop before the claim leaves the question open, since nothing of the action began.
function writeEarlyClaim(
  deps: ActDeps,
  request: ResumeRequest,
  uses: readonly SubjectRef[],
): Promise<ResumeResult | null> {
  return deps.context.write(async (ktx): Promise<ResumeResult | null> => {
    if (deps.context.signal.aborted) {
      return { kind: 'not-run', result: { kind: 'stopped', hasBegun: false } };
    }

    const claim = await writeClaim(deps, ktx, request, uses);

    return claim.kind === 'claimed' ? null : readUnclaimed(deps, ktx, request, claim);
  });
}

interface Approved {
  readonly request: ResumeRequest;
  readonly installed: InstalledOperation;
  readonly view: NonNullable<Awaited<ReturnType<typeof readActionView>>>;
  readonly value: unknown;
  readonly plain: JsonValue;
  readonly inputDigest: string;
  readonly prepared: Extract<Prepared, { kind: 'prepared' }>;
  readonly before: Extract<Judgement, { kind: 'ruled' }>;

  // The question is already claimed, so no better answer can come to it.
  readonly isClaimed: boolean;
  readonly run: CauseRun;
}

async function writeApproved(
  deps: ActDeps,
  ktx: KernelWriteTx,
  marks: WaitMarks,
  approved: Approved,
): Promise<ResumeResult> {
  const request = approved.request;
  const view = approved.view;

  await writeRuled(ktx, {
    actionID: request.actionID,
    position: await readRulingCount(ktx, request.actionID),
    check: request.check.kind,
    phase: 'before-prepare',
    ruling: approved.before.ruling,
    contacts: approved.before.cardContacts.contacts,
    copies: approved.before.cardContacts.reads,
    routine: false,
  });

  // A forget that committed after the prepare outranks every later ruling.
  if (approved.run.signal.aborted) {
    return writeSettled(
      ktx,
      request.actionID,
      { kind: 'failed', actionID: request.actionID, reason: FORGOTTEN_REASON },
      approved.prepared.reads,
    );
  }

  const judged = await judgeAction(deps, ktx.tx, ktx.wired, {
    installed: approved.installed,
    actor: view.actor,
    cause: view.cause,
    onlyUses: view.onlyUses,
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
    return writeSettled(
      ktx,
      request.actionID,
      { kind: 'failed', actionID: request.actionID, reason: judged.reason },
      [...approved.prepared.reads, ...judged.reads],
    );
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
    copies: judged.cardContacts.reads,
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

  await writeEditedInput(deps, ktx, approved);

  return applyAction(deps, ktx, {
    actionID: request.actionID,
    installed: approved.installed,
    actor: view.actor,
    cause: view.cause,
    askedAtMs: view.askedAtMs,
    startedSeq: view.startedSeq,
    value: approved.value,
    impact: judged.impact,
    cardContacts: judged.cardContacts,
    namesNoPlace: judged.namesNoPlace,
    prepared: approved.prepared.value,
    reads: approved.prepared.reads,
    marks,
    run: approved.run,
  });
}

// Records the input an approval edited the action to, so each later check of the action, such as
// its send's attempt check, judges what ran.
async function writeEditedInput(
  deps: ActDeps,
  ktx: KernelWriteTx,
  approved: Approved,
): Promise<void> {
  const row = await ktx.db
    .selectFrom('kernel_actions')
    .select('input_digest')
    .where('action_id', '=', approved.request.actionID)
    .executeTakeFirstOrThrow();

  if (row.input_digest === approved.inputDigest) {
    return;
  }

  await ktx.append({
    kind: ACTION_EDITED,
    subject: { type: 'kernel.action', id: approved.request.actionID },
    clear: { inputDigest: approved.inputDigest },
    payload: { input: buildStoredInput(deps, approved.installed, approved.plain) },
  });
}
