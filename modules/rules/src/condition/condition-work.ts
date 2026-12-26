// The evaluation is synchronous, so one tally serves the one evaluation that runs. CEL settles
// `false && x` without the error of x, so going over a limit sets `exceeded`, and reading your local
// time without your zone sets `missedZone`, whatever the value.
interface ConditionWork {
  loweredUnits: number;
  comparedValues: number;
  exceeded: boolean;
  missedZone: boolean;
  zone: string | null;
}

export const conditionWork: ConditionWork = {
  loweredUnits: 0,
  comparedValues: 0,
  exceeded: false,
  missedZone: false,
  zone: 'UTC',
};
