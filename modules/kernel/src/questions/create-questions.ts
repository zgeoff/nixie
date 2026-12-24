import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import { collectTouched } from '../act/collect-sources.ts';
import { describeError } from '../act/describe-error.ts';
import { isUnreadableRecord } from '../act/is-unreadable-record.ts';
import { readIsActionForgotten } from '../act/read-is-action-forgotten.ts';
import type { StoredInput } from '../act/types.ts';
import type { JsonObject, SubjectRef } from '../core-tier/types.ts';
import { runHeldAnswers } from '../holds/run-held-answers.ts';
import type {
  KernelContext,
  KernelParts,
  KernelReadTx,
  KernelWriteTx,
  Questions,
} from '../kernel-parts.ts';
import { readSendRow } from '../sends/steps/read-send-row.ts';
import type {
  ActionID,
  Description,
  Issue,
  Question,
  QuestionID,
  QuestionReason,
  QuestionsFilter,
  WithdrawnBy,
} from '../types.ts';
import { answerQuestion } from './answer-question.ts';
import { claimQuestion, readCurrentCard, readQuestionRow } from './claim-question.ts';
import { closeQuestion } from './close-question.ts';
import { buildQuestion, buildStoredDescription } from './decisions/build-question.ts';
import { buildShownDescription } from './decisions/build-shown-description.ts';
import { hasPrivateEdit } from './decisions/has-private-edit.ts';
import { isCausedBy } from './decisions/is-caused-by.ts';
import { isWithdrawnBy } from './decisions/is-withdrawn-by.ts';
import { pickExpiry } from './decisions/pick-expiry.ts';
import { QUESTION_SCHEMAS } from './question-schemas.ts';
import { readCanRetry } from './read-can-retry.ts';
import { readClosed } from './read-closed.ts';
import { readFileFacts } from './read-file-facts.ts';
import { readLater } from './read-later.ts';
import { readOpenQuestions } from './read-open-questions.ts';
import { readRaisedText } from './read-raised-text.ts';
import type { QuestionDraft, QuestionRow, RaisedText } from './types.ts';
import { withdrawAsked } from './withdraw-asked.ts';
import { withdrawUsing } from './withdraw-using.ts';
import { writeSeen } from './write-seen.ts';

export function createQuestions(context: KernelContext, parts: KernelParts): Questions {
  return {
    raise: (ktx, draft) => raiseQuestion(ktx, draft),
    claim: async (ktx, request) => {
      const claimed = await claimQuestion(ktx, parts, request);

      if (claimed.kind === 'unknown') {
        throw new Error(`no question ${request.questionID} was raised, so it can not be claimed`);
      }

      if (claimed.kind === 'claimed') {
        invariant(
          claimed.step.kind === 'approve-action',
          'the action path claims only an approval of a held action',
        );

        return {
          kind: 'claimed',
          row: claimed.row,
          card: claimed.card,
          reads: claimed.reads,
        };
      }

      if (claimed.kind === 'closed') {
        return { kind: 'closed', state: claimed.state };
      }

      return {
        kind: 'stale',
        current: claimed.kind === 'stale' ? claimed.current : buildUndescribed(claimed.issues),
      };
    },
    answer: (answerer, answer, checkAgain) =>
      answerQuestion({ context, parts }, answerer, answer, { kind: 'now', checkAgain }),
    runHeld: (write, closing) => runHeldAnswers(context, parts, write, closing),
    withdraw: (ktx, by, erasedEventIDs) =>
      withdrawQuestions(ktx, { context, parts }, by, erasedEventIDs),
    withdrawUsing: (ktx, subject, asker) => withdrawUsing(ktx, parts, subject, asker),
    withdrawAsked: (ktx, shortID, asker) => withdrawAsked(ktx, parts, shortID, asker),
    markSeen: (ktx, questionID) => writeSeen(ktx, questionID),
    readLater: (ktx, actionID) => readLater(ktx, context, actionID),
    readClosed: (ktx, actionID) => readClosed(ktx, context, actionID),
    read: (ktx, filter) => readQuestions(ktx, context, parts, filter),
    readPrivateCard: (ktx, actionID) => readPrivateCard(ktx, context, parts, actionID),
    readHasPrivateEdit: async (ktx, questionID, edits) => {
      const row = await readQuestionRow(ktx, questionID);

      if (row === undefined || edits.length === 0) {
        return edits.length > 0;
      }

      // An open card is judged as it stands now, because a line can turn private while it waits.
      const open = row.state === 'open' ? await readOpenCard(ktx, parts, row) : null;

      const raised = await readRaisedText(ktx, context, row);

      const card = open?.description ?? buildStoredDescription(row, raised);

      return card.kind !== 'drawn' || hasPrivateEdit(card.value, edits);
    },
    readOpen: (ktx, about) => readOpenQuestions(ktx, parts, about),
    expireDue: (write, closing) => expireDueQuestions({ ...context, write }, parts, closing),
    readNextExpiryAtMs: async (ktx) => {
      const next = await ktx.db
        .selectFrom('kernel_questions')
        .select((eb) => eb.fn.min('expires_at_ms').as('atMs'))
        .where('state', '=', 'open')
        .where('question_id', 'not in', (eb) =>
          eb.selectFrom('kernel_held_answers').select('kernel_held_answers.question_id'),
        )
        .executeTakeFirst();

      return next?.atMs ?? null;
    },
  };
}

async function raiseQuestion(
  ktx: KernelWriteTx,
  draft: QuestionDraft,
): Promise<{ readonly questionID: QuestionID; readonly shortID: string }> {
  const questionID = QUESTION_SCHEMAS.questionID.parse(ktx.newID());
  const expiry = pickExpiry(draft.expiry);
  const description = draft.description;

  const envelope = await ktx.append({
    kind: 'kernel.question-raised',
    subject: { type: 'kernel.question', id: questionID },
    references: collectTouched({
      reads: [{ type: 'kernel.action', id: draft.actionID }, ...(draft.copies ?? [])],
      writes: [],
    }).map((target) => ({ role: 'copies', target })),
    clear: {
      actionID: draft.actionID,
      reason: draft.reason.kind,
      reasonJSON: JSON.stringify(pickClearReason(draft.reason)),
      sendID: draft.reason.sendID,
      choicesJSON: JSON.stringify(draft.choices),
      expiresAtMs: expiry?.atMs ?? null,
      expirySource: expiry?.source ?? null,
      descriptionVersion: description.kind === 'drawn' ? description.version : null,
      deadlineMs: draft.expiry.operationAtMs,
      ...(draft.uses === undefined || draft.uses.length === 0
        ? {}
        : { uses: draft.uses.map((used) => ({ type: used.type, id: used.id })) }),
    },
    payload: {
      ...(description.kind === 'drawn'
        ? { descriptionJSON: JSON.stringify(description.value) }
        : {}),
      ...pickSealedReason(draft.reason),
    },
  });

  invariant(envelope.shortID !== null, "the kernel mints a short ID on a question's first event");

  return { questionID, shortID: envelope.shortID };
}

// Credits name rules by ID and version, so they stay readable after a forget.
function pickClearReason(reason: QuestionReason): JsonObject {
  return match(reason)
    .returnType<JsonObject>()
    .with({ kind: 'unknown-send' }, (unknown) => ({
      kind: unknown.kind,
      sendID: unknown.sendID,
      attempts: unknown.attempts,
      why: unknown.why,
      probes: unknown.probes.map((probe) => ({ found: probe.found, atMs: probe.atMs })),
    }))
    .with({ kind: 'ruling' }, (ruling) => ({
      kind: ruling.kind,
      sendID: ruling.sendID,
      credits: ruling.reason.credits.map((credit) => ({
        item: { type: credit.item.type, id: credit.item.id },
        version: credit.version,
      })),
    }))
    .exhaustive();
}

// A ruling's text quotes the owner's rules and its detail is free data, so both stay sealed.
function pickSealedReason(reason: QuestionReason): { readonly reasonJSON?: string } {
  return match(reason)
    .returnType<{ readonly reasonJSON?: string }>()
    .with({ kind: 'unknown-send' }, () => ({}))
    .with({ kind: 'ruling' }, (ruling) => {
      const sealed =
        ruling.reason.detail === undefined
          ? { text: ruling.reason.text }
          : { text: ruling.reason.text, detail: ruling.reason.detail };

      return { reasonJSON: JSON.stringify(sealed) };
    })
    .exhaustive();
}

// A description that fails to draw at the claim leaves only a rejection, so the claim reports it as
// stale with a sentence saying so.
function buildUndescribed(issues: readonly Issue[]): Description {
  return { sentence: issues.map((issue) => issue.message).join('; '), fields: [] };
}

interface WithdrawDeps {
  readonly context: KernelContext;
  readonly parts: KernelParts;
}

async function withdrawQuestions(
  ktx: KernelWriteTx,
  deps: WithdrawDeps,
  by: WithdrawnBy,
  erasedEventIDs: readonly string[],
): Promise<number> {
  const rows = await ktx.db
    .selectFrom('kernel_questions')
    .selectAll()
    .where('state', '=', 'open')
    .execute();

  const erased = new Set(erasedEventIDs);

  let withdrawn = 0;

  for (const row of rows) {
    const actionID = QUESTION_SCHEMAS.actionID.parse(row.action_id);

    const action = await deps.parts().actions.readActionFacts(ktx, actionID);

    const candidate = {
      actionID: row.action_id,
      questionID: row.question_id,
      reason: row.reason,
      cause: action?.cause ?? [],
      uses: row.uses === null ? [] : QUESTION_SCHEMAS.uses.parse(JSON.parse(row.uses)),
      isActionForgotten: await readIsActionForgotten(deps.context.log, ktx, actionID),
      raisedEventErased: erased.has(row.raised_event_id),
      isSendOver: await readIsSendOver(ktx, row.send_id),
    };

    if (isWithdrawnBy(by, candidate)) {
      await closeQuestion(ktx, deps.parts, row, { kind: 'withdrawn', by });

      withdrawn += 1;
    }
  }

  return withdrawn;
}

// A forget ends a send before it withdraws the question about it.
async function readIsSendOver(ktx: KernelWriteTx, sendID: string | null): Promise<boolean> {
  const send = sendID === null ? undefined : await readSendRow(ktx, sendID);

  return send !== undefined && send.outcome_event_id !== null;
}

const CHOICES_THAT_START: ReadonlySet<string> = new Set(['approve', 'retry', 'later']);

async function readQuestions(
  ktx: KernelReadTx,
  context: KernelContext,
  parts: KernelParts,
  filter: QuestionsFilter & { readonly uses?: SubjectRef },
): Promise<readonly Question[]> {
  const rows = await ktx.db
    .selectFrom('kernel_questions')
    .selectAll()
    .$if(filter.state !== undefined, (query) => query.where('state', '=', filter.state ?? 'open'))
    .$if(filter.questionID !== undefined, (query) =>
      query.where('question_id', '=', filter.questionID ?? ''),
    )
    .orderBy('raised_at_ms')
    .orderBy('question_id')
    .execute();

  const questions: Question[] = [];
  const cause = filter.cause;
  const uses = filter.uses;

  for (const row of rows.filter((asked) => uses === undefined || isUsing(asked, uses))) {
    const action = await parts().actions.readActionFacts(
      ktx,
      QUESTION_SCHEMAS.actionID.parse(row.action_id),
    );

    const caused = cause === undefined || (action !== null && isCausedBy(action.cause, cause));

    if (action !== null && caused) {
      // An open question about an unknown send draws its card now and its reason holds no words, so
      // it needs nothing from the sealed payload.
      const raised: RaisedText =
        row.reason === 'unknown-send' && row.state === 'open'
          ? { kind: 'unreadable' }
          : await readRaisedText(ktx, context, row);

      const opened = row.state === 'open' ? await readOpenCard(ktx, parts, row) : null;
      const description = opened?.description ?? buildStoredDescription(row, raised);

      const shown = await readFileFacts(ktx, context, toShown(description));

      const question = buildQuestion(row, action, shown, raised);

      // Nothing of a gone operation can run, and a send whose action nixie can't describe, such as a
      // forgotten one, can't be sent again. Either card offers only what starts nothing.
      const isUndescribedSend =
        row.reason === 'unknown-send' && opened?.description.kind === 'failed';

      const startsNothing = opened?.isGone === true || isUndescribedSend;

      const canRetry = await readCanRetry(ktx, parts, row);

      const choices = question.choices.filter(
        (spec) =>
          !(startsNothing && CHOICES_THAT_START.has(spec.choice)) &&
          (canRetry || spec.choice !== 'retry'),
      );

      questions.push({ ...question, choices });
    }
  }

  return questions;
}

function isUsing(row: QuestionRow, subject: SubjectRef): boolean {
  const uses = row.uses === null ? [] : QUESTION_SCHEMAS.uses.parse(JSON.parse(row.uses));

  return uses.some((used) => used.type === subject.type && used.id === subject.id);
}

interface OpenCard {
  readonly description: Question['description'];
  readonly isGone: boolean;
}

// An open question shows the description as it would be drawn now, so its version is the one an
// approval must name. One whose operation has gone shows the words the action kept.
async function readOpenCard(
  ktx: KernelReadTx,
  parts: KernelParts,
  row: QuestionRow,
): Promise<OpenCard> {
  const stored = await readInputOrDamage(ktx, parts, row);

  if (stored.kind !== 'present' && stored.kind !== 'gone') {
    return { description: { kind: 'failed' }, isGone: false };
  }

  const input = stored.kind === 'present' ? stored.input : null;

  const card = await readCurrentCard(ktx, parts, row, input);

  return { description: card.description, isGone: stored.kind === 'gone' };
}

// A damaged record reads as an input nixie can't read, so its question shows no description and the
// others still list.
async function readInputOrDamage(
  ktx: KernelReadTx,
  parts: KernelParts,
  row: QuestionRow,
): Promise<StoredInput> {
  try {
    return await parts().actions.readInput(ktx, QUESTION_SCHEMAS.actionID.parse(row.action_id));
  } catch (error) {
    if (isUnreadableRecord(error)) {
      return { kind: 'unreadable', detail: describeError(error) };
    }

    throw error;
  }
}

// Every reader of a card gets a private line's label alone, open or closed.
function toShown(description: Question['description']): Question['description'] {
  return description.kind === 'drawn'
    ? { ...description, value: buildShownDescription(description.value) }
    : description;
}

async function readPrivateCard(
  ktx: KernelReadTx,
  context: KernelContext,
  parts: KernelParts,
  actionID: ActionID,
): Promise<Description | null> {
  const row = await ktx.db
    .selectFrom('kernel_questions')
    .selectAll()
    .where('action_id', '=', actionID)
    .where('state', '=', 'open')
    .executeTakeFirst();

  if (row === undefined) {
    return null;
  }

  const card = await readOpenCard(ktx, parts, row);
  const shown = await readFileFacts(ktx, context, card.description);

  return shown.kind === 'drawn' ? shown.value : null;
}

// Each expiry commits on its own, so one that fails leaves the others expired, and the round throws
// once every due question was tried. Those left when nixie begins to stop expire after the next start.
async function expireDueQuestions(
  context: KernelContext,
  parts: KernelParts,
  closing: AbortSignal,
): Promise<void> {
  const due = await context.read((ktx) =>
    ktx.db
      .selectFrom('kernel_questions')
      .select('question_id')
      .where('state', '=', 'open')
      .where('expires_at_ms', '<=', ktx.nowMs)
      .where('question_id', 'not in', (eb) =>
        eb.selectFrom('kernel_held_answers').select('kernel_held_answers.question_id'),
      )
      .orderBy('expires_at_ms')
      .orderBy('question_id')
      .execute(),
  );

  const failures: unknown[] = [];

  for (const dueRow of due) {
    if (closing.aborted) {
      break;
    }

    try {
      await context.write(async (ktx) => {
        const questionID = QUESTION_SCHEMAS.questionID.parse(dueRow.question_id);

        const row = await readQuestionRow(ktx, questionID);

        if (row?.state === 'open' && row.expires_at_ms !== null && row.expires_at_ms <= ktx.nowMs) {
          await closeQuestion(ktx, parts, row, {
            kind: 'expired',
            source: row.expiry_source ?? 'operation',
          });
        }
      });
    } catch (error) {
      failures.push(error);
    }
  }

  if (failures.length > 0) {
    throw new AggregateError(
      failures,
      `${failures.length} of ${due.length} due questions failed to expire`,
    );
  }
}
