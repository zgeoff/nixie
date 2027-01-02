import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import { z } from 'zod';
import type { StoredInput, WaitMarks } from '../act/types.ts';
import { withWriteSkippingWait } from '../act/with-write-skipping-wait.ts';
import type { JsonObject } from '../core-tier/types.ts';
import { writeHeldAnswer } from '../holds/write-held-answer.ts';
import type { Answerer, KernelContext, KernelParts, KernelWriteTx } from '../kernel-parts.ts';
import type { Answer, AnswerResult, Hold, Issue, UserEdit } from '../types.ts';
import {
  buildAnswerSnapshot,
  claimQuestion,
  isAsk,
  readAnswerFacts,
  readQuestionRow,
} from './claim-question.ts';
import { buildEditedInput } from './decisions/build-edited-input.ts';
import type { AnswerFacts } from './decisions/pick-answer-step.ts';
import { pickAnswerStep } from './decisions/pick-answer-step.ts';
import { QUESTION_SCHEMAS } from './question-schemas.ts';
import { readQuestionAccess } from './read-question-access.ts';
import type { GivenWhen, WriterClaim } from './types.ts';

export interface AnswerArea {
  readonly context: KernelContext;
  readonly parts: KernelParts;
}

// An approval of a held action goes to the action path, which prepares outside any transaction and
// claims the question in its commit. Every other answer is claimed and acted on in one transaction.
export async function answerQuestion(
  area: AnswerArea,
  answerer: Answerer,
  answer: Answer,
  when: GivenWhen,
): Promise<AnswerResult> {
  const heldAtMs = when.kind === 'held' ? when.atMs : null;

  const before = await area.context.read(async (ktx) => {
    const access = await readQuestionAccess(ktx, area.context, answerer, answer.questionID);

    const row = access === 'answer' ? await readQuestionRow(ktx, answer.questionID) : undefined;

    return row === undefined
      ? undefined
      : {
          row,
          answeredSeq: when.kind === 'held' ? when.seq : await area.context.log.readHeadSeq(ktx.tx),
          reading: await readAnswerFacts(ktx, area.parts, row, heldAtMs),
          heldBy:
            row.send_id === null
              ? []
              : await area
                  .parts()
                  .sends.readAnswerHolds(
                    ktx,
                    QUESTION_SCHEMAS.sendID.parse(row.send_id),
                    answer.choice,
                  ),
        };
  });

  if (before === undefined) {
    return { kind: 'unknown', questionID: answer.questionID };
  }

  const step = pickAnswerStep(buildAnswerSnapshot(before.row), answer, before.reading.facts);

  if (step.kind === 'invalid') {
    return { kind: 'invalid-edit', issues: step.issues };
  }

  if (step.kind === 'stale') {
    return { kind: 'stale', current: step.current };
  }

  const given = isAsk(before.row) ? buildGiven(before.reading.facts.current, answer) : null;

  if (given?.kind === 'invalid') {
    return { kind: 'invalid-edit', issues: given.issues };
  }

  // Whether a send happened changes nothing until its work goes on. The question stays open.
  if (step.kind === 'unknown-send' && before.heldBy.length > 0) {
    return writeHeld(area, answerer, answer, { by: before.heldBy, when });
  }

  if (step.kind !== 'approve-action') {
    const value = given?.value ?? null;

    return withWriteSkippingWait(area, async (ktx, marks) => {
      if (when.kind === 'now') {
        await when.checkAgain(ktx);
      }

      if ((await readQuestionAccess(ktx, area.context, answerer, answer.questionID)) !== 'answer') {
        return { kind: 'unknown', questionID: answer.questionID };
      }

      const claimed = await claimQuestion(ktx, area.parts, {
        answer,
        answerer,
        input: value,
        heldAtMs,
      });

      return runClaim(ktx, area.parts, claimed, {
        marks,
        answerer,
        given: value,
        note: answer.note,
        heldAtMs,
      });
    });
  }

  const input = buildApprovedInput(before.reading.stored, before.reading.facts.current, answer);

  if (input.kind === 'invalid') {
    return { kind: 'invalid-edit', issues: input.issues };
  }

  const actionID = QUESTION_SCHEMAS.actionID.parse(before.row.action_id);

  // The user edited the call, so its check runs again. The question stays open for another try.
  const checked =
    input.edits.length > 0
      ? await area.context.read((ktx) =>
          area.parts().actions.checkEdited(ktx, actionID, input.value, answerer.reads),
        )
      : null;

  if (checked !== null) {
    return checked.kind === 'invalid'
      ? { kind: 'invalid-edit', issues: checked.issues }
      : { kind: 'not-run', result: checked };
  }

  const resumed = await area.parts().actions.resume({
    checkHeld: when.kind === 'now' ? when.checkAgain : null,
    actionID,
    answer,
    answerer,
    input: input.value,
    edits: input.edits,
    check: {
      kind: 'answer',
      questionID: answer.questionID,
      answeredBy: answerer.actor,
      presence: answerer.presence,
      cause: answerer.cause,
      atMs: before.reading.facts.nowMs,
      answeredSeq: before.answeredSeq,
      ...(heldAtMs === null ? {} : { wasHeld: true }),
    },
    heldAtMs,
    onWaiting: when.kind === 'held' ? when.onWaiting : null,
  });

  if (resumed.kind === 'held') {
    return resumed;
  }

  if (resumed.kind === 'closed') {
    return resumed.result;
  }

  if (resumed.kind === 'not-run') {
    return resumed;
  }

  return { kind: 'answered', result: resumed };
}

type Given =
  | { readonly kind: 'given'; readonly value: JsonObject }
  | { readonly kind: 'invalid'; readonly issues: readonly Issue[] };

// What the user filled in for an attempt that asked, under each field's edit path. An approval with
// no edits gives an empty object, so the next attempt never reads an older answer.
function buildGiven(current: AnswerFacts['current'], answer: Answer): Given | null {
  if (answer.choice !== 'approve' || current?.kind !== 'drawn') {
    return null;
  }

  const filled = buildEditedInput({}, current.value, answer.edits ?? []);

  if (filled.kind === 'invalid-edit') {
    return { kind: 'invalid', issues: filled.issues };
  }

  const value = z.record(z.string(), z.json()).parse(filled.input);

  return { kind: 'given', value };
}

interface Held {
  readonly by: readonly Hold[];
  readonly when: GivenWhen;
}

// Given again for a held answer, it stays as it was first given.
function writeHeld(
  area: AnswerArea,
  answerer: Answerer,
  answer: Answer,
  held: Held,
): Promise<AnswerResult> {
  const when = held.when;

  return when.kind === 'now'
    ? area.context.write(async (ktx) => {
        await when.checkAgain(ktx);

        return writeHeldAnswer(ktx, answerer, answer, held.by);
      })
    : Promise.resolve({ kind: 'held', by: held.by });
}

interface GivenAnswer {
  readonly marks: WaitMarks;
  readonly answerer: Answerer;
  readonly given: JsonObject | null;
  readonly note: string | undefined;
  readonly heldAtMs: number | null;
}

async function runClaim(
  ktx: KernelWriteTx,
  parts: KernelParts,
  claimed: WriterClaim,
  answered: GivenAnswer,
): Promise<AnswerResult> {
  if (claimed.kind === 'unknown' || claimed.kind === 'invalid' || claimed.kind === 'stale') {
    invariant(claimed.kind !== 'unknown', 'a question read before the claim is still recorded');

    return claimed.kind === 'invalid' ? { kind: 'invalid-edit', issues: claimed.issues } : claimed;
  }

  const actionID = QUESTION_SCHEMAS.actionID.parse(claimed.row.action_id);

  if (claimed.kind === 'closed') {
    return {
      kind: 'closed',
      state: claimed.state,
      result: await parts().actions.readResult(ktx, actionID),
    };
  }

  const sendID = claimed.row.send_id;
  const step = claimed.step;

  if (step.kind === 'later') {
    return { kind: 'later', untilMs: step.untilMs };
  }

  await match(step)
    .with({ kind: 'reject-action' }, async () => {
      await parts().actions.tellRejected(ktx, answered.marks, {
        row: claimed.row,
        answerer: answered.answerer,
        heldAtMs: answered.heldAtMs,
      });

      await parts().actions.settle(ktx, actionID, {
        kind: 'rejected',
        actionID,
        byActorID: answered.answerer.actor.id,
        ...(answered.note === undefined ? {} : { note: answered.note }),
      });

      await parts().notices.notifyLate(ktx, actionID);
    })
    .with({ kind: 'attempt' }, async (attempt) => {
      await parts().sends.onAttemptAnswered(ktx, QUESTION_SCHEMAS.sendID.parse(sendID), {
        choice: attempt.choice,
        given: answered.given,
        atMs: answered.heldAtMs ?? ktx.nowMs,
      });
    })
    .with({ kind: 'unknown-send' }, async (unknown) => {
      await parts().sends.onUnknownAnswered(ktx, QUESTION_SCHEMAS.sendID.parse(sendID), {
        choice: unknown.choice,
        by: answered.answerer.actor,
        atMs: answered.heldAtMs ?? ktx.nowMs,
      });
    })
    .with({ kind: 'approve-action' }, () => {
      throw new Error('an approval of a held action runs through the action path, never here');
    })
    .exhaustive();

  return { kind: 'answered', result: await parts().actions.readResult(ktx, actionID) };
}

type ApprovedInput =
  | { readonly kind: 'parsed'; readonly value: unknown; readonly edits: readonly UserEdit[] }
  | { readonly kind: 'invalid'; readonly issues: readonly Issue[] };

// The stored input stays on the action; an edited copy goes back through the operation's schema.
function buildApprovedInput(
  stored: StoredInput,
  current: AnswerFacts['current'],
  answer: Answer,
): ApprovedInput {
  invariant(stored.kind === 'present', 'an approval reaches here only while the input is present');

  const edits = answer.edits ?? [];

  if (edits.length === 0) {
    return { kind: 'parsed', value: stored.input, edits: [] };
  }

  const json = z.json().safeParse(stored.input);

  if (!json.success || current?.kind !== 'drawn') {
    return {
      kind: 'invalid',
      issues: [{ path: ['edits'], message: 'this input can not be edited' }],
    };
  }

  const edited = buildEditedInput(json.data, current.value, edits);

  if (edited.kind === 'invalid-edit') {
    return { kind: 'invalid', issues: edited.issues };
  }

  const parsed = stored.parse(edited.input);

  // The action path parses the input it runs, so it takes the edited JSON and never a parsed value.
  return parsed.ok
    ? { kind: 'parsed', value: edited.input, edits: edited.changes }
    : { kind: 'invalid', issues: parsed.issues };
}
