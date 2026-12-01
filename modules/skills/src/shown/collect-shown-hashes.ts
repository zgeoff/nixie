import type { StepRunRef } from '@heynixie/tasks/task';

// One stored mark that a result showed a skill version in a context.
export interface ShownMark {
  readonly skillHash: string;

  // null for a mark of a call in no step, such as a worker's
  readonly step: StepRunRef | null;
  readonly resultSequence: number;
}

// The thread's records that decide whether a step kept what its calls showed.
export type StepRecord =
  | {
      readonly kind: 'started';
      readonly stepKey: string;
      readonly generation: number;
      readonly sequence: number;
    }
  | { readonly kind: 'committed'; readonly stepKey: string; readonly sequence: number }
  | { readonly kind: 'turn_ended'; readonly sequence: number };

// A failed attempt, a late call of an expired one, and a step that committed only a limit result
// leave the session at its earlier boundary, so the model's context lost what their marks showed.
export function collectShownHashes(
  marks: readonly ShownMark[],
  records: readonly StepRecord[],
  ownStep: StepRunRef | null,
): ReadonlySet<string> {
  return new Set(
    marks.filter((mark) => isMarkKept(mark, records, ownStep)).map((mark) => mark.skillHash),
  );
}

function isMarkKept(
  mark: ShownMark,
  records: readonly StepRecord[],
  ownStep: StepRunRef | null,
): boolean {
  const step = mark.step;

  if (step === null) {
    return true;
  }

  if (
    ownStep !== null &&
    step.stepKey === ownStep.stepKey &&
    step.generation === ownStep.generation
  ) {
    return true;
  }

  return records.some(
    (record) =>
      record.kind === 'committed' &&
      record.stepKey === step.stepKey &&
      record.sequence > mark.resultSequence &&
      findStartedGeneration(records, step.stepKey, record.sequence) === step.generation &&
      hasTurnEndedBetween(records, mark.resultSequence, record.sequence),
  );
}

function findStartedGeneration(
  records: readonly StepRecord[],
  stepKey: string,
  belowSequence: number,
): number | null {
  const started = records
    .filter((record) => record.kind === 'started')
    .filter((record) => record.stepKey === stepKey && record.sequence < belowSequence);

  return (
    started.reduce<{ sequence: number; generation: number } | null>(
      (newest, record) => (newest === null || record.sequence > newest.sequence ? record : newest),
      null,
    )?.generation ?? null
  );
}

function hasTurnEndedBetween(
  records: readonly StepRecord[],
  afterSequence: number,
  beforeSequence: number,
): boolean {
  return records.some(
    (record) =>
      record.kind === 'turn_ended' &&
      record.sequence > afterSequence &&
      record.sequence < beforeSequence,
  );
}
