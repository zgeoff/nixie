// The evaluation is synchronous, so one tally serves the one evaluation that runs. CEL settles
// `false && x` without the error of x, so going over a limit sets `exceeded` whatever the value.
export const conditionWork = {
  loweredUnits: 0,
  comparedValues: 0,
  exceeded: false,
  zone: 'UTC',
};
