import { sql } from 'kysely';
import { z } from 'zod';
import type { KernelContext, KernelReadTx } from '../kernel-parts.ts';
import type { WaitingQuestion } from '../types.ts';
import { buildQuestionReason } from './decisions/build-question-reason.ts';
import { QUESTION_SCHEMAS } from './question-schemas.ts';
import { readRaisedText } from './read-raised-text.ts';
import type { QuestionRow } from './types.ts';

const CAUSE = z.array(z.object({ type: z.string(), id: z.string() }));

// Every open question, oldest first, with no card drawn, so it stays cheap to read after a commit.
export async function readWaitingQuestions(
  ktx: KernelReadTx,
  context: KernelContext,
): Promise<readonly WaitingQuestion[]> {
  const rows = await ktx.db
    .selectFrom('kernel_questions')
    .innerJoin('kernel_actions', 'kernel_actions.action_id', 'kernel_questions.action_id')
    .selectAll('kernel_questions')
    .select(['kernel_actions.operation', 'kernel_actions.actor_id', 'kernel_actions.cause'])
    .where('kernel_questions.state', '=', 'open')
    .orderBy('kernel_questions.raised_at_ms')
    .orderBy(sql`kernel_questions.rowid`)
    .execute();

  const waiting: WaitingQuestion[] = [];

  for (const row of rows) {
    const why = pickWhy(row);
    const detail = why === 'ruling' ? await readDetail(ktx, context, row) : null;

    waiting.push({
      questionID: QUESTION_SCHEMAS.questionID.parse(row.question_id),
      shortID: row.short_id,
      actionID: QUESTION_SCHEMAS.actionID.parse(row.action_id),
      operation: row.operation,
      actorID: row.actor_id,
      cause: CAUSE.parse(JSON.parse(row.cause)),
      why,
      detail,
      raisedAtMs: row.raised_at_ms,
      seenAtMs: row.seen_at_ms,
      laterUntilMs: row.later_until_ms,
      expiresAtMs: row.expires_at_ms,
    });
  }

  return waiting;
}

function pickWhy(row: QuestionRow): WaitingQuestion['why'] {
  if (row.reason === 'unknown-send') {
    return 'unknown-send';
  }

  return row.send_id === null ? 'ruling' : 'send';
}

async function readDetail(
  ktx: KernelReadTx,
  context: KernelContext,
  row: QuestionRow,
): Promise<WaitingQuestion['detail']> {
  const raised = await readRaisedText(ktx, context, row);

  const reason = buildQuestionReason(row, raised, null);

  return reason.kind === 'ruling' ? (reason.reason.detail ?? null) : null;
}
