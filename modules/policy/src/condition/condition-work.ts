// The evaluation is synchronous, so one tally serves the one evaluation that runs.
// CEL settles `false && x` and `true || x` without the error of x, so a call that went over a limit
// sets `exceeded`, and the result is an error whatever value the condition gave.
export const conditionWork = {
  loweredUnits: 0,
  comparedValues: 0,
  exceeded: false,
};
