// What a reach holds for the features that one feature brings, since nobody can name their operations
// while the table is written. defineCapabilities adds it, and nobody writes it by hand.
export type BroughtReach = `what ${string} brings`;

export function toBroughtReach(feature: string): BroughtReach {
  return `what ${feature} brings`;
}
