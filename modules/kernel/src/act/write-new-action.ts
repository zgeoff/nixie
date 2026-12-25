import { toTagged } from '@zgeoff/std';
import { match } from 'ts-pattern';
import type { EventEnvelope, JsonValue, SubjectRef } from '../core-tier/types.ts';
import type { InstalledOperation, KernelWriteTx } from '../kernel-parts.ts';
import type { ActionID, ActionResult, JudgedImpact, Ruling } from '../types.ts';
import { applyAction } from './apply-action.ts';
import { buildStoredInput } from './build-stored-input.ts';
import { ACTION_STARTED, CUT_OFF_REASON, FORGOTTEN_REASON } from './constants.ts';
import type { CauseRun } from './create-cause-grants.ts';
import { hasForgottenRead } from './has-forgotten-read.ts';
import { judgeAction } from './judge-action.ts';
import type { Judgement } from './judge-action.ts';
import { readImpact } from './read-impact.ts';
import type { ReadImpact } from './read-impact.ts';
import { readOnceReplay } from './read-once-replay.ts';
import { runCheck } from './run-check.ts';
import type { Checked } from './run-check.ts';
import type { Prepared } from './run-prepare.ts';
import type { ActDeps, ActRequest, CardContacts, WaitMarks } from './types.ts';
import { withWriteSkippingWait } from './with-write-skipping-wait.ts';
import { writeFailed } from './write-failed.ts';
import type { FailedAction } from './write-failed.ts';
import { writeRuled } from './write-ruled.ts';
import { writeRulingOutcome } from './write-ruling-outcome.ts';
import type { RulingOutcome } from './write-ruling-outcome.ts';
import { writeSettled, writeSettledAs } from './write-settled.ts';

// The start an action under a key recorded before its prepare reached outside.
export interface ClaimedStart {
  readonly kind: 'claimed';
  readonly actionID: ActionID;
  readonly startedSeq: number;
}

export type FirstRuling = Pick<Extract<Judgement, { kind: 'ruled' }>, 'ruling' | 'cardContacts'>;

export interface NewAction {
  readonly request: ActRequest;
  readonly installed: InstalledOperation;
  readonly value: unknown;
  readonly plain: JsonValue;
  readonly inputDigest: string;
  readonly askedAtMs: number;
  readonly signal: AbortSignal;
  readonly run: CauseRun;
  readonly routine: boolean;

  // The ID an action under a key took before its own code ran, or null to draw one with its start.
  readonly actionID: ActionID | null;

  // The ruling before the prepare, or null when nothing ruled. It goes into the log with the start.
  readonly ruled: FirstRuling | null;

  // The start this call wrote before its prepare, or null when the commit writes it.
  readonly claimed: ClaimedStart | null;
  readonly before:
    | {
        readonly kind: 'ruled';
        readonly ruling: Ruling;
        readonly impact: JudgedImpact;
        readonly cardContacts: CardContacts;
        readonly prepared: Prepared | null;
      }
    | { readonly kind: 'revoked'; readonly cause: SubjectRef }
    | Exclude<Checked, { kind: 'invalid' }>;
}

// An allowed kernel operation whose work runs after this transaction commits.
export interface RunOutside {
  readonly kind: 'run-outside';
  readonly actionID: ActionID;
}

// Commits a new action in one transaction under the writer: the caller's key checked again, the
// policy asked again against the store as it now stands, then apply. Both rulings are kept.
export function writeNewAction(
  deps: ActDeps,
  action: NewAction,
): Promise<ActionResult | RunOutside> {
  return withWriteSkippingWait(deps, async (ktx, marks) => {
    if (action.claimed !== null) {
      return writeAfterStart(deps, ktx, { ...action.claimed, marks }, action);
    }

    const earlier = await readEarlier(deps, ktx, action);

    if (earlier !== null) {
      return earlier;
    }

    const actionID = action.actionID ?? toTagged<ActionID>(ktx.newID());

    const started = await writeStarted(ktx, actionID, action, pickRulingToKeep(action));

    return writeAfterStart(deps, ktx, { actionID, startedSeq: started.seq, marks }, action);
  });
}

// What an action under the same key already became, or null for a key that never acted, or none.
// The caller waited for any action under the key that ran in this process, so one left unsettled
// is from a run that ended, and reads as cut off.
export async function readEarlier(
  deps: ActDeps,
  ktx: KernelWriteTx,
  action: Omit<NewAction, 'before'>,
): Promise<ActionResult | null> {
  const once = action.request.once;

  if (once === null) {
    return null;
  }

  const replay = await readOnceReplay(
    deps,
    ktx,
    { operation: action.installed.name, once },
    action.inputDigest,
  );

  return match(replay)
    .with({ kind: 'none' }, () => null)
    .with({ kind: 'unsettled' }, (unsettled) => ({
      kind: 'failed' as const,
      actionID: unsettled.actionID,
      reason: CUT_OFF_REASON,
    }))
    .with({ kind: 'result' }, (found) => found.result)
    .exhaustive();
}

// Records the start and the ruling it began under in one commit, so the rule shows however the action
// ends.
export async function writeStarted(
  ktx: KernelWriteTx,
  actionID: ActionID,
  action: Omit<NewAction, 'before'>,
  ruled: FirstRuling | null,
): Promise<EventEnvelope> {
  const once = action.request.once;
  const input = buildStoredInput(action.installed, action.plain);
  const readQuoted = action.installed.readQuoted;
  const quoted = readQuoted === undefined ? [] : await readQuoted(ktx, action.value);

  const started = await ktx.append({
    kind: ACTION_STARTED,
    subject: { type: 'kernel.action', id: actionID },
    references: quoted.map((target) => ({ role: 'copies', target })),
    clear: {
      operation: action.installed.name,
      actorID: action.request.actor.id,
      cause: action.request.cause.map((ref) => ({ type: ref.type, id: ref.id })),
      ...(action.request.onlyUses.length === 0
        ? {}
        : {
            onlyUses: action.request.onlyUses.map((limit) => ({
              type: limit.type,
              in: [...limit.in],
            })),
          }),
      inputDigest: action.inputDigest,
      askedAtMs: action.askedAtMs,
      ...(once === null ? {} : { once }),
      ...(action.routine ? { routine: true } : {}),
    },
    payload: {
      input,
      actor: { id: action.request.actor.id, label: action.request.actor.label },
    },
  });

  if (ruled !== null) {
    await writeRuled(ktx, {
      actionID,
      position: 0,
      check: 'new',
      phase: 'before-prepare',
      ruling: ruled.ruling,
      contacts: ruled.cardContacts.contacts,
      copies: ruled.cardContacts.reads,
      routine: action.routine,
    });
  }

  action.request.onStarted?.(actionID);

  return started;
}

// The action's ID, the log seq of its start, and the step of this write now running.
interface Started {
  readonly actionID: ActionID;
  readonly startedSeq: number;
  readonly marks: WaitMarks;
}

function writeAfterStart(
  deps: ActDeps,
  ktx: KernelWriteTx,
  started: Started,
  action: NewAction,
): Promise<ActionResult | RunOutside> {
  const actionID = started.actionID;
  const before = action.before;

  if (before.kind === 'failed') {
    return writeFailed(deps, ktx, { ...before, ...pickRan(action), actionID, isShared: true });
  }

  if (before.kind === 'revoked') {
    return writeSettled(ktx, actionID, before, []);
  }

  if (before.kind === 'refused') {
    return writeRefused(ktx, actionID, action, before);
  }

  if (before.ruling.kind !== 'allow') {
    return writeHeld(deps, ktx, {
      actionID,
      action,
      ruling: pickOutsideRuling(action.installed, before.ruling),
      impact: before.impact,
      cardContacts: before.cardContacts,
    });
  }

  if (before.prepared === null || before.prepared.kind === 'stopped') {
    throw new Error('a new action reached commit without a prepare');
  }

  if (before.prepared.kind === 'failed') {
    return writeFailed(deps, ktx, { ...before.prepared, ...pickRan(action), actionID });
  }

  return writeAtCommit(deps, ktx, { started, action, prepared: before.prepared });
}

function pickRan(action: NewAction): Pick<FailedAction, 'installed' | 'value' | 'isShared'> {
  return { installed: action.installed, value: action.value, isShared: false };
}

function writeRefused(
  ktx: KernelWriteTx,
  actionID: ActionID,
  action: NewAction,
  refusal: Extract<Checked, { kind: 'refused' }>,
): Promise<ActionResult> {
  const { reads, ...refused } = refusal;

  return writeSettledAs(ktx, {
    actionID,
    result: { ...refused, actionID, ...pickPrivacy(action.installed) },
    reads,
    stored: { kind: 'whole' },
    sources: reads,
  });
}

// No output says whether a result that never came is private, so an operation that may keep one private
// keeps why it has none private too.
function pickPrivacy(installed: InstalledOperation): { readonly isPrivate?: true } {
  return installed.operation.isPrivate === undefined ? {} : { isPrivate: true };
}

interface HeldAction extends Pick<
  RulingOutcome,
  'actionID' | 'ruling' | 'impact' | 'cardContacts'
> {
  readonly action: NewAction;
}

// Another action can change the store between the check and this write, so the check runs again under
// the writer before a card goes up. An action that can no longer work is refused in place of it.
async function writeHeld(
  deps: ActDeps,
  ktx: KernelWriteTx,
  held: HeldAction,
): Promise<ActionResult> {
  const actionID = held.actionID;
  const action = held.action;

  const checked =
    held.ruling.kind === 'ask'
      ? await runCheck(deps, ktx.tx, {
          installed: action.installed,
          asker: action.request,
          sent: action.plain,
          value: action.value,
        })
      : null;

  if (checked === null) {
    const read = await readUses(deps, ktx, held);

    if (read.kind === 'failed') {
      return writeFailed(deps, ktx, {
        ...pickRan(action),
        actionID,
        isShared: true,
        reason: read.reason,
        reads: read.reads,
      });
    }

    return writeRulingOutcome(deps, ktx, {
      actionID,
      ruling: held.ruling,
      impact: { ...held.impact, uses: read.uses },
      cardContacts: held.cardContacts,
      installed: action.installed,
      value: action.value,
      run: action.request.run,
      reach: action.request.reach,
      inputDigest: action.inputDigest,
    });
  }

  return match(checked)
    .with({ kind: 'refused' }, (refused) => writeRefused(ktx, actionID, action, refused))
    .with({ kind: 'failed' }, (failed) =>
      writeFailed(deps, ktx, { ...failed, ...pickRan(action), actionID, isShared: true }),
    )
    .with({ kind: 'invalid' }, (invalid) =>
      writeFailed(deps, ktx, {
        ...pickRan(action),
        actionID,
        isShared: true,
        reason: invalid.issues.map((issue) => issue.message).join('; '),
        reads: [],
      }),
    )
    .exhaustive();
}

type ReadUses =
  | { readonly kind: 'read'; readonly uses: readonly SubjectRef[] }
  | Extract<ReadImpact, { kind: 'failed' }>;

// What the action uses as the store stands under the writer. A card that named what it used before
// would stay open after the thing it now needs is gone.
async function readUses(deps: ActDeps, ktx: KernelWriteTx, held: HeldAction): Promise<ReadUses> {
  if (held.ruling.kind !== 'ask') {
    return { kind: 'read', uses: held.impact.uses ?? [] };
  }

  const read = await readImpact(deps, ktx, {
    installed: held.action.installed,
    asker: held.action.request,
    value: held.action.value,
  });

  return read.kind === 'read' ? { kind: 'read', uses: read.impact.uses ?? [] } : read;
}

// Work that runs outside a transaction cannot wait on a question, so an ask denies it.
function pickOutsideRuling(
  installed: InstalledOperation,
  ruling: Exclude<Ruling, { kind: 'allow' }>,
): Exclude<Ruling, { kind: 'allow' }> {
  if (installed.outside === null || ruling.kind === 'deny') {
    return ruling;
  }

  return { kind: 'deny', reason: ruling.reason };
}

interface AtCommit {
  readonly started: Started;
  readonly action: NewAction;
  readonly prepared: Extract<Prepared, { kind: 'prepared' }>;
}

async function writeAtCommit(
  deps: ActDeps,
  ktx: KernelWriteTx,
  commit: AtCommit,
): Promise<ActionResult | RunOutside> {
  const actionID = commit.started.actionID;
  const action = commit.action;
  const prepared = commit.prepared;

  // A forget that committed after the prepare outranks the commit's ruling.
  if (action.run.signal.aborted) {
    return writeSettled(
      ktx,
      actionID,
      { kind: 'failed', actionID, reason: FORGOTTEN_REASON },
      prepared.reads,
    );
  }

  const judged = await judgeAction(deps, ktx, ktx.wired, {
    installed: action.installed,
    asker: action.request,
    presence: action.request.presence,
    value: action.value,
    inputDigest: action.inputDigest,
    check: { kind: 'new' },
    signal: action.signal,
    marks: commit.started.marks,
  });

  if (judged.kind === 'stopped') {
    throw new ActionStoppedError();
  }

  if (judged.kind === 'failed') {
    return writeFailed(deps, ktx, {
      ...judged,
      ...pickRan(action),
      actionID,
      reads: [...prepared.reads, ...judged.reads],
    });
  }

  await writeRuled(ktx, {
    actionID,
    position: 1,
    check: 'new',
    phase: 'commit',
    ruling: judged.ruling,
    contacts: judged.cardContacts.contacts,
    copies: judged.cardContacts.reads,
    routine: action.routine,
  });

  if (judged.ruling.kind !== 'allow') {
    return writeHeld(deps, ktx, {
      actionID,
      action,
      ruling: pickCommitRuling(action.installed, judged.ruling),
      impact: judged.impact,
      cardContacts: judged.cardContacts,
    });
  }

  if (action.installed.outside !== null) {
    return { kind: 'run-outside', actionID };
  }

  return applyAction(deps, ktx, {
    actionID,
    installed: action.installed,
    asker: action.request,
    askedAtMs: action.askedAtMs,
    startedSeq: commit.started.startedSeq,
    approvedBy: null,
    edits: [],
    value: action.value,
    impact: judged.impact,
    cardContacts: judged.cardContacts,
    namesNoPlace: judged.namesNoPlace,
    prepared: prepared.value,
    reads: prepared.reads,
    marks: commit.started.marks,
    run: action.run,
  });
}

// Once a prepare ran, a deny keeps the key, because the same request would run the prepare again.
function pickCommitRuling(
  installed: InstalledOperation,
  ruling: Exclude<Ruling, { kind: 'allow' }>,
): Exclude<Ruling, { kind: 'allow' }> {
  const picked = pickOutsideRuling(installed, ruling);

  return picked.kind === 'deny' && installed.operation.prepare !== undefined
    ? { kind: 'deny', reason: picked.reason }
    : picked;
}

// A forget may have erased what the ruling copied while the action ran. An action that ended there
// leaves that ruling out, so it writes nothing forgotten back.
function pickRulingToKeep(action: NewAction): FirstRuling | null {
  const isCopyErased =
    action.before.kind !== 'ruled' &&
    hasForgottenRead(action.ruled?.cardContacts.reads ?? [], action.run.erased);

  return isCopyErased ? null : action.ruled;
}

// Thrown inside the commit transaction when the host stops during the policy's second look, so
// the transaction rolls back and the action is never recorded.
export class ActionStoppedError extends Error {
  constructor() {
    super('the host stopped while the action committed');

    this.name = 'ActionStoppedError';
  }
}
