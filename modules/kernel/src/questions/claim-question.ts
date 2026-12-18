import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import type { KernelParts, KernelReadTx, KernelWriteTx, StoredInput } from '../kernel-parts.ts';
import type { Question, QuestionID, WithdrawnBy } from '../types.ts';
import type { Closing } from './close-question.ts';
import { closeQuestion } from './close-question.ts';
import { buildQuestionState } from './decisions/build-question.ts';
import type { AnswerFacts, AnswerSnapshot, QuestionTarget } from './decisions/pick-answer-step.ts';
import { pickAnswerStep } from './decisions/pick-answer-step.ts';
import { QUESTION_SCHEMAS } from './question-schemas.ts';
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

  const reading = await readAnswerFacts(ktx, parts, row, claim.keptAtMs ?? null);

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

      return { kind: 'claimed', step: later, row };
    })
    .with(
      { kind: 'approve-action' },
      { kind: 'reject-action' },
      { kind: 'attempt' },
      { kind: 'unknown-send' },
      async (route) => {
        await ktx.append({
          kind: 'kernel.question-answered',
          subject: { type: 'kernel.question', id: row.question_id },
          references: [{ role: 'copies', target: { type: 'kernel.action', id: row.action_id } }],
          clear: {
            choice: claim.answer.choice,
            byActorID: claim.answerer.actor.id,
            presenceJSON: JSON.stringify(claim.answerer.presence),
          },
          payload: {
            ...((claim.answer.edits ?? []).length > 0
              ? { inputJSON: JSON.stringify(claim.input) }
              : {}),
            ...(claim.answer.note === undefined ? {} : { note: claim.answer.note }),
          },
        });

        // An answer given while it was put off takes the place of the word that it is back.
        if (row.later_until_ms !== null) {
          await parts().notices.take(ktx, QUESTION_SCHEMAS.actionID.parse(row.action_id));
        }

        return { kind: 'claimed', step: route, row };
      },
    )
    .exhaustive();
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
  readonly stored: StoredInput;
}

// The description is drawn again from the stored input, because the answerer saw the stored input.
// A describe that throws now reads as failed.
export async function readAnswerFacts(
  ktx: KernelReadTx,
  parts: KernelParts,
  row: QuestionRow,
  keptAtMs: number | null = null,
): Promise<AnswerReading> {
  const nowMs = keptAtMs ?? ktx.nowMs;
  const actionID = QUESTION_SCHEMAS.actionID.parse(row.action_id);

  const stored = await parts().actions.readInput(ktx, actionID);

  if (stored.kind === 'erased') {
    return { stored, facts: { nowMs, input: 'erased', current: null } };
  }

  if (stored.kind === 'gone') {
    const kept = await readCurrentDescription(ktx, parts, row, null);

    return { stored, facts: { nowMs, input: { gone: stored.detail }, current: kept } };
  }

  if (stored.kind === 'unreadable') {
    return {
      stored,
      facts: { nowMs, input: { unreadable: stored.detail }, current: null },
    };
  }

  const current = await readCurrentDescription(ktx, parts, row, stored.input);

  return { stored, facts: { nowMs, input: 'present', current } };
}

export async function readCurrentDescription(
  ktx: KernelReadTx,
  parts: KernelParts,
  row: QuestionRow,
  input: unknown,
): Promise<Question['description']> {
  if (isAsk(row)) {
    const value = await parts().actions.readRaised(ktx, row.raised_event_id);

    return value === null || row.description_version === null
      ? { kind: 'failed' }
      : { kind: 'drawn', value, version: row.description_version };
  }

  try {
    return await parts().actions.redraw(ktx, QUESTION_SCHEMAS.actionID.parse(row.action_id), input);
  } catch {
    return { kind: 'failed' };
  }
}

// An attempt asked the user for something, so what they fill in is theirs to give and no edit of the
// action's input.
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
    target: pickTarget(row),
    deadlineMs: row.deadline_ms,
    choices: QUESTION_SCHEMAS.choices.parse(JSON.parse(row.choices_json)),
  };
}

function pickTarget(row: QuestionRow): QuestionTarget {
  if (row.reason === 'unknown-send') {
    return 'unknown-send';
  }

  return row.send_id === null ? 'action' : 'attempt';
}

function readClosedState(row: QuestionRow): ClosedState {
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
