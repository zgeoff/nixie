import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import { collectTouched } from '../act/collect-sources.ts';
import type { StoredInput } from '../act/types.ts';
import type { DrawnCard, KernelParts, KernelReadTx, KernelWriteTx } from '../kernel-parts.ts';
import { toStoredContacts } from '../places/to-stored-contacts.ts';
import type { QuestionID, WithdrawnBy } from '../types.ts';
import type { Closing } from './close-question.ts';
import { closeQuestion } from './close-question.ts';
import { buildQuestionState } from './decisions/build-question.ts';
import type { AnswerFacts, AnswerSnapshot, QuestionTarget } from './decisions/pick-answer-step.ts';
import { pickAnswerStep } from './decisions/pick-answer-step.ts';
import { QUESTION_SCHEMAS } from './question-schemas.ts';
import { readCanRetry } from './read-can-retry.ts';
import type { ClaimInput, ClosedState, QuestionRow, WriterClaim } from './types.ts';
import { writeLater } from './write-later.ts';

// Every answer is claimed under the writer, which repeats each check, so of two answers, an expiry
// and a withdrawal, the first to commit wins and the action never runs twice.
export async function claimQuestion(
  ktx: KernelWriteTx,
  parts: KernelParts,
  claim: ClaimInput,
): Promise<WriterClaim> {
  const row = await readQuestionRow(ktx, claim.answer.questionID);

  if (row === undefined) {
    return { kind: 'unknown' };
  }

  const reading = await readAnswerFacts(ktx, parts, row, claim.heldAtMs);

  const step = pickAnswerStep(buildAnswerSnapshot(row), claim.answer, reading.facts);

  return match(step)
    .returnType<Promise<WriterClaim> | WriterClaim>()
    .with({ kind: 'closed' }, () => ({ kind: 'closed', state: readClosedState(row), row }))
    .with({ kind: 'expire' }, (expire) =>
      closeAndReread(ktx, parts, row, { kind: 'expired', source: expire.source }),
    )
    .with({ kind: 'withdraw-erased' }, () => {
      const by: WithdrawnBy = {
        kind: 'forget',
        subject: { type: 'kernel.action', id: row.action_id },
      };

      return closeAndReread(ktx, parts, row, { kind: 'withdrawn', by });
    })
    .with({ kind: 'invalid' }, (invalid) => ({ kind: 'invalid', issues: invalid.issues }))
    .with({ kind: 'stale' }, (stale) => ({ kind: 'stale', current: stale.current }))
    .with({ kind: 'later' }, async (later) => {
      await writeLater(ktx, parts, row, { untilMs: later.untilMs, note: claim.answer.note });

      return { kind: 'claimed', step: later, row, reads: [] };
    })
    .with(
      { kind: 'approve-action' },
      { kind: 'reject-action' },
      { kind: 'attempt' },
      { kind: 'unknown-send' },
      async (route) => {
        const approved = await readApprovedCard(ktx, parts, claim, { row, card: reading.card });

        await writeClaimedAnswer(ktx, parts, claim, { row, approved });

        return { kind: 'claimed', step: route, row, reads: approved?.reads ?? [] };
      },
    )
    .exhaustive();
}

interface AnsweredCard {
  readonly row: Pick<QuestionRow, 'question_id' | 'action_id' | 'later_until_ms'>;
  readonly approved: DrawnCard | null;
}

// The caller has claimed the open question under the writer.
export async function writeClaimedAnswer(
  ktx: KernelWriteTx,
  parts: KernelParts,
  claim: ClaimInput,
  card: AnsweredCard,
): Promise<void> {
  const row = card.row;
  const approved = card.approved;
  const [from] = claim.answerer.cause;

  await ktx.append({
    kind: 'kernel.question-answered',
    subject: { type: 'kernel.question', id: row.question_id },
    references: collectTouched({
      reads: [{ type: 'kernel.action', id: row.action_id }, ...(approved?.reads ?? [])],
      writes: [],
    }).map((target) => ({ role: 'copies', target })),
    clear: {
      choice: claim.answer.choice,
      byActorID: claim.answerer.actor.id,
      presenceJSON: JSON.stringify(claim.answerer.presence),
      ...(from === undefined ? {} : { from: { type: from.type, id: from.id } }),
      ...(claim.heldAtMs === null ? {} : { givenAtMs: claim.heldAtMs }),
    },

    // The note is the user's own words, so it stays sealed, and a forget of the action
    // erases it.
    payload: {
      ...(approved === null ? {} : { contacts: toStoredContacts(approved.contacts ?? []) }),
      ...((claim.answer.edits ?? []).length > 0 ? { inputJSON: JSON.stringify(claim.input) } : {}),
      ...(claim.answer.note === undefined ? {} : { note: claim.answer.note }),
    },
  });

  // An answer given while it was put off takes the place of the word that it is back.
  if (row.later_until_ms !== null) {
    await parts().notices.take(ktx, QUESTION_SCHEMAS.actionID.parse(row.action_id));
  }
}

export function readQuestionRow(
  ktx: KernelReadTx,
  questionID: QuestionID,
): Promise<QuestionRow | undefined> {
  return ktx.db
    .selectFrom('kernel_questions')
    .selectAll()
    .where('question_id', '=', questionID)
    .executeTakeFirst();
}

export interface AnswerReading {
  readonly facts: AnswerFacts;

  // The card the facts judge, or null when nothing was drawn.
  readonly card: DrawnCard | null;
  readonly stored: StoredInput;
}

// The description is drawn again from the stored input, because the answerer saw the stored input.
// A describe that throws now reads as failed.
export async function readAnswerFacts(
  ktx: KernelReadTx,
  parts: KernelParts,
  row: QuestionRow,
  heldAtMs: number | null,
): Promise<AnswerReading> {
  // A held answer is judged at the time it was given, so an expiry since then doesn't undo it.
  const nowMs = heldAtMs ?? ktx.nowMs;
  const actionID = QUESTION_SCHEMAS.actionID.parse(row.action_id);

  const canRetry = await readCanRetry(ktx, parts, row);
  const stored = await parts().actions.readInput(ktx, actionID);

  if (stored.kind === 'erased') {
    return { stored, card: null, facts: { nowMs, input: 'erased', current: null, canRetry } };
  }

  // Nothing of a gone operation can run, so its input answers as one nixie cannot read.
  if (stored.kind === 'unreadable' || stored.kind === 'gone') {
    return {
      stored,
      card: null,
      facts: { nowMs, input: { unreadable: stored.detail }, current: null, canRetry },
    };
  }

  const card = await readCurrentCard(ktx, parts, row, stored.input);

  return {
    stored,
    card,
    facts: { nowMs, input: 'present', current: card.description, canRetry },
  };
}

const UNDRAWN: DrawnCard = { description: { kind: 'failed' }, contacts: null, reads: [] };

export async function readCurrentCard(
  ktx: KernelReadTx,
  parts: KernelParts,
  row: QuestionRow,
  input: unknown,
): Promise<DrawnCard> {
  if (isAsk(row)) {
    const raised = await parts().actions.readRaised(ktx, row.raised_event_id);

    return raised === null || row.description_version === null
      ? UNDRAWN
      : {
          description: { kind: 'drawn', value: raised, version: row.description_version },
          contacts: null,
          reads: [],
        };
  }

  try {
    return await parts().actions.redraw(ktx, QUESTION_SCHEMAS.actionID.parse(row.action_id), input);
  } catch {
    return UNDRAWN;
  }
}

// An attempt asked the user with NeedsUserError, so its card shows what the attempt asked, which
// nothing redraws, and what the user fills in goes to the next attempt, never into the action's
// input.
export function isAsk(row: QuestionRow): boolean {
  return (
    row.send_id !== null &&
    QUESTION_SCHEMAS.choices
      .parse(JSON.parse(row.choices_json))
      .some((spec) => spec.choice === 'approve' && spec.takesEdits === true)
  );
}

export function buildAnswerSnapshot(row: QuestionRow): AnswerSnapshot {
  return {
    state: row.state,
    expiry:
      row.expires_at_ms === null || row.expiry_source === null
        ? null
        : { atMs: row.expires_at_ms, source: row.expiry_source },
    deadlineMs: row.deadline_ms,
    target: pickTarget(row),
    choices: QUESTION_SCHEMAS.choices.parse(JSON.parse(row.choices_json)),
  };
}

function pickTarget(row: QuestionRow): QuestionTarget {
  if (row.reason === 'unknown-send') {
    return row.reason;
  }

  return row.send_id === null ? 'action' : 'attempt';
}

export function readClosedState(row: QuestionRow): ClosedState {
  const state = buildQuestionState(row);

  invariant(state.kind !== 'open', 'a question read as closed has left the open state');

  return state;
}

async function closeAndReread(
  ktx: KernelWriteTx,
  parts: KernelParts,
  row: QuestionRow,
  closing: Closing,
): Promise<WriterClaim> {
  await closeQuestion(ktx, parts, row, closing);

  const closed = await readQuestionRow(ktx, QUESTION_SCHEMAS.questionID.parse(row.question_id));

  invariant(closed !== undefined, 'a question just closed is still recorded');

  return { kind: 'closed', state: readClosedState(closed), row: closed };
}

interface ClaimedCard {
  readonly row: QuestionRow;

  // The card whose version the answer was checked against.
  readonly card: DrawnCard | null;
}

// The card whose places the answer approves, or null for an answer that approves none. An edit
// approves the places of the edited action, and what an attempt asked names no place.
function readApprovedCard(
  ktx: KernelWriteTx,
  parts: KernelParts,
  claim: ClaimInput,
  claimed: ClaimedCard,
): Promise<DrawnCard | null> | DrawnCard | null {
  const row = claimed.row;

  if (claim.answer.choice !== 'approve' || isAsk(row)) {
    return null;
  }

  return (claim.answer.edits ?? []).length === 0
    ? claimed.card
    : readCurrentCard(ktx, parts, row, claim.input);
}
