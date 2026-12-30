// The evaluation is synchronous, so one record serves the one evaluation that runs. CEL settles
// `false && x` without the error of x, so reading your local time without your zone sets `isMissed`,
// whatever the value.
interface ConditionZone {
  zone: string | null;
  isMissed: boolean;
}

export const conditionZone: ConditionZone = { zone: 'UTC', isMissed: false };
