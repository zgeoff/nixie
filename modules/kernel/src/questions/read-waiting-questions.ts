import { sql } from 'kysely';
import { z } from 'zod';
import { parseWork } from '../act/parse-work.ts';
import type { KernelContext, KernelReadTx } from '../kernel-parts.ts';
import type { ActionID, KernelReads, WaitingQuestion } from '../types.ts';
import { buildQuestionReason } from './decisions/build-question-reason.ts';
import { buildStoredDescription } from './decisions/build-question.ts';
import { isReplacedBy } from './decisions/is-replaced-by.ts';
import { isWithdrawnOnStop } from './decisions/is-withdrawn-on-stop.ts';
import { QUESTION_SCHEMAS } from './question-schemas.ts';
import { readRaisedText } from './read-raised-text.ts';
import type { QuestionRow, RaisedText } from './types.ts';

type Withdrawal = NonNullable<Parameters<KernelReads['readWaitingQuestions']>[1]>;

const CAUSE = z.array(z.object({ type: z.string(), id: z.string() }));

interface WaitingFilter {
  readonly viewerID: string | undefined;
  readonly actionBeingDescribed: ActionID | null | undefined;
}

// Every open question, oldest first, with no card drawn, so it stays cheap to read after a commit.
export async function readWaitingQuestions(
  ktx: KernelReadTx,
  context: KernelContext,
  withdrawnBy: Withdrawal | undefined,
  filter: WaitingFilter,
): Promise<readonly WaitingQuestion[]> {
  const viewerID = filter.viewerID;

  if (viewerID !== undefined && context.actors.isRetired(viewerID)) {
    return [];
  }

  const rows = await ktx.db
    .selectFrom('kernel_questions')
    .innerJoin('kernel_actions', 'kernel_actions.action_id', 'kernel_questions.action_id')
    .selectAll('kernel_questions')
    .select([
      'kernel_actions.operation',
      'kernel_actions.cause',
      'kernel_actions.actor_id',
      'kernel_actions.work',
    ])
    .where('kernel_questions.state', '=', 'open')
    .orderBy('kernel_questions.raised_at_ms')
    .orderBy(sql`kernel_questions.rowid`)
    .execute();

  const waiting: WaitingQuestion[] = [];

  for (const row of rows) {
    const cause = CAUSE.parse(JSON.parse(row.cause));
    const work = parseWork(row.work);

    if (
      viewerID === undefined
        ? work !== undefined
        : context.authority.questionAccess(viewerID, {
            actorID: row.actor_id,
            cause,
            operation: row.operation,
            ...(work === undefined ? {} : { work }),
          }) === 'hidden'
    ) {
      continue;
    }

    if (
      withdrawnBy !== undefined &&
      (row.action_id === filter.actionBeingDescribed || !isWithdrawn(row, cause, withdrawnBy))
    ) {
      continue;
    }

    const why = pickWhy(row);

    const raised = await readRaisedText(ktx, context, row);

    const description = buildStoredDescription(row, raised);

    waiting.push({
      questionID: QUESTION_SCHEMAS.questionID.parse(row.question_id),
      shortID: row.short_id,
      operation: row.operation,
      cause,
      why,
      sentence: description.kind === 'drawn' ? description.value.sentence : null,
      detail: why === 'ruling' ? pickDetail(row, raised) : null,
      raisedAtMs: row.raised_at_ms,
      laterUntilMs: row.later_until_ms,
    });
  }

  return waiting;
}

function isWithdrawn(
  row: QuestionRow,
  cause: WaitingQuestion['cause'],
  withdrawnBy: Withdrawal,
): boolean {
  if (isWithdrawnOnStop(row.reason, cause, withdrawnBy.stop)) {
    return true;
  }

  const uses = row.uses === null ? [] : QUESTION_SCHEMAS.uses.parse(JSON.parse(row.uses));

  return isReplacedBy({ reason: row.reason, uses, actorID: '', cause }, withdrawnBy.change, null);
}

function pickWhy(row: QuestionRow): WaitingQuestion['why'] {
  if (row.reason === 'unknown-send') {
    return 'unknown-send';
  }

  return row.send_id === null ? 'ruling' : 'send';
}

function pickDetail(row: QuestionRow, raised: RaisedText): WaitingQuestion['detail'] {
  const reason = buildQuestionReason(row, raised);

  return reason.kind === 'ruling' ? (reason.reason.detail ?? null) : null;
}
