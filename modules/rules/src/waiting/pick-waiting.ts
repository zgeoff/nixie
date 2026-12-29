import type { KernelPorts, SubjectRef } from '@heynixie/kernel';
import { isRecord } from '@zgeoff/std';

export type WaitingQuestions = Awaited<ReturnType<KernelPorts['readWaitingQuestions']>>;

// What a client shows as waiting for the user, in the shape that notifications read.
export interface WaitingItem {
  readonly subject: SubjectRef;
  readonly sinceMs: number;
  readonly level: 'silent' | 'alert' | 'urgent';

  // What a notice says of it.
  readonly text: string;
}

export interface WaitingRead {
  readonly items: readonly WaitingItem[];

  // When the answer changes with no event, or null when it doesn't.
  readonly nextAtMs: number | null;
}

type Question = WaitingQuestions[number];

interface WaitingFacts {
  readonly nowMs: number;
  readonly questions: WaitingQuestions;

  // The operations whose cards never count, such as the one that would tell you of them.
  readonly leavesOut: readonly string[];
}

// One item for each card that waits. A card that you put off is none until its time, and from then on
// it waits since that time and alerts, because you asked to see it then.
export function pickWaiting(facts: WaitingFacts): WaitingRead {
  const counted = facts.questions.filter((one) => !facts.leavesOut.includes(one.operation));
  const isAway = (one: Question) => one.laterUntilMs !== null && facts.nowMs < one.laterUntilMs;

  const returnsAtMs = counted.flatMap((one) =>
    one.laterUntilMs !== null && isAway(one) ? [one.laterUntilMs] : [],
  );

  return {
    items: counted
      .filter((one) => !isAway(one))
      .map((one) => ({
        subject: { type: 'kernel.question', id: one.questionID },
        sinceMs: one.laterUntilMs ?? one.raisedAtMs,
        level: pickLevel(one),
        text: one.sentence ?? 'A card needs your answer.',
      })),
    nextAtMs: returnsAtMs.length === 0 ? null : Math.min(...returnsAtMs),
  };
}

function pickLevel(question: Question): WaitingItem['level'] {
  if (question.why === 'unknown-send') {
    return 'urgent';
  }

  const isRoutine = isRecord(question.detail) && question.detail['answerTakes'] === 'none';

  return isRoutine && question.laterUntilMs === null ? 'silent' : 'alert';
}
