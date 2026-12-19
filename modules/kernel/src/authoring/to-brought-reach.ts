// What a reach holds for the features that one feature brings, since nobody can name their
// operations when the reach is written. capabilityAllExcept adds one for each feature that brings
// others.
export type BroughtReach = `what ${string} brings`;

export function toBroughtReach(feature: string): BroughtReach {
  return `what ${feature} brings`;
}
