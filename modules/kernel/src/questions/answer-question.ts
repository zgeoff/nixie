import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import { z } from 'zod';
import type { JsonObject } from '../core-tier/types.ts';
import { writeKeptAnswer } from '../holds/write-kept-answer.ts';
import type {
  Answerer,
  KernelContext,
  KernelParts,
  KernelWriteTx,
  StoredInput,
} from '../kernel-parts.ts';
import type { Answer, AnswerResult, Issue } from '../types.ts';
import {
  buildAnswerSnapshot,
  claimQuestion,
  readAnswerFacts,
  readQuestionRow,
} from './claim-question.ts';
import { buildEditedInput } from './decisions/build-edited-input.ts';
import type { AnswerFacts } from './decisions/pick-answer-step.ts';
import { pickAnswerStep } from './decisions/pick-answer-step.ts';
import { QUESTION_SCHEMAS } from './question-schemas.ts';
import type { WriterClaim } from './types.ts';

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
  keptAtMs: number | null = null,
): Promise<AnswerResult> {
  const before = await area.context.read(async (ktx) => {
    const row = await readQuestionRow(ktx, answer.questionID);

    return row === undefined
      ? undefined
      : { row, reading: await readAnswerFacts(ktx, area.parts, row, keptAtMs) };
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

  const given = step.kind === 'attempt' ? buildGiven(before.reading.facts.current, answer) : null;

  if (given?.kind === 'invalid') {
    return { kind: 'invalid-edit', issues: given.issues };
  }

  if (step.kind !== 'approve-action') {
    return area.context.write(async (ktx) => {
      const claimed = await claimQuestion(ktx, area.parts, {
        answer,
        answerer,
        input: given?.value ?? null,
        keptAtMs,
      });

      return runClaim(ktx, area.parts, claimed, {
        answerer,
        note: answer.note,
        given: given?.value ?? null,
      });
    });
  }

  const input = buildApprovedInput(before.reading.stored, before.reading.facts.current, answer);

  if (input.kind === 'invalid') {
    return { kind: 'invalid-edit', issues: input.issues };
  }

  const actionID = QUESTION_SCHEMAS.actionID.parse(before.row.action_id);
  const isEdited = (answer.edits ?? []).length > 0;

  // The user edited the call, so its check runs again. The question stays open for another try.
  const checked = isEdited
    ? await area.context.read((ktx) => area.parts().actions.checkEdited(ktx, actionID, input.value))
    : null;

  if (checked !== null) {
    return checked.kind === 'invalid'
      ? { kind: 'invalid-edit', issues: checked.issues }
      : { kind: 'not-run', result: checked };
  }

  const resumed = await area.parts().actions.resume({
    actionID,
    answer,
    answerer,
    input: input.value,
    check: {
      kind: 'answer',
      questionID: answer.questionID,
      answeredBy: answerer.actor,
      presence: answerer.presence,
      atMs: before.reading.facts.nowMs,
    },
    keptAtMs,
  });

  if (resumed.kind === 'held') {
    // Given again for a kept answer, it stays as it was first given.
    return keptAtMs === null
      ? area.context.write((ktx) => writeKeptAnswer(ktx, answerer, answer, resumed.by))
      : { kind: 'kept', by: resumed.by };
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

// What the user filled in for an attempt that asked, under each line's path.
function buildGiven(current: AnswerFacts['current'], answer: Answer): Given | null {
  const edits = answer.edits ?? [];

  if (edits.length === 0 || current?.kind !== 'drawn') {
    return null;
  }

  const filled = buildEditedInput({}, current.value, edits);

  if (filled.kind === 'invalid-edit') {
    return { kind: 'invalid', issues: filled.issues };
  }

  const value = z.record(z.string(), z.json()).parse(filled.input);

  return { kind: 'given', value };
}

interface GivenAnswer {
  readonly answerer: Answerer;
  readonly given: JsonObject | null;
  readonly note: string | undefined;
}

async function runClaim(
  ktx: KernelWriteTx,
  parts: KernelParts,
  claimed: WriterClaim,
  given: GivenAnswer,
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
      await parts().actions.settle(ktx, actionID, {
        kind: 'rejected',
        actionID,
        byActorID: given.answerer.actor.id,
        ...(given.note === undefined ? {} : { note: given.note }),
      });

      await parts().notices.notifyLate(ktx, actionID);
    })
    .with({ kind: 'attempt' }, async (attempt) => {
      await parts().sends.onAttemptAnswered(ktx, QUESTION_SCHEMAS.sendID.parse(sendID), {
        choice: attempt.choice,
        given: given.given,
        atMs: ktx.nowMs,
      });
    })
    .with({ kind: 'unknown-send' }, async (unknown) => {
      await parts().sends.onUnknownAnswered(ktx, QUESTION_SCHEMAS.sendID.parse(sendID), {
        choice: unknown.choice,
        by: given.answerer.actor,
        atMs: ktx.nowMs,
      });
    })
    .with({ kind: 'approve-action' }, () => {
      throw new Error('an approval of a held action runs through the action path, never here');
    })
    .exhaustive();

  return { kind: 'answered', result: await parts().actions.readResult(ktx, actionID) };
}

type ApprovedInput =
  | { readonly kind: 'parsed'; readonly value: unknown }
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
    return { kind: 'parsed', value: stored.input };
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
    ? { kind: 'parsed', value: edited.input }
    : { kind: 'invalid', issues: parsed.issues };
}
