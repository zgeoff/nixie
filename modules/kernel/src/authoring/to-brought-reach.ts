// What a reach holds for the features that one feature brings, since nobody can name their
// operations when the reach is written. The capabilities table adds one to the column of each caller
// that the bringer's usableBy names.
export type BroughtReach = `what ${string} brings`;

export function toBroughtReach(feature: string): BroughtReach {
  return `what ${feature} brings`;
}
