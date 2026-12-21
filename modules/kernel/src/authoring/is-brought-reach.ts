import type { BroughtReach } from './to-brought-reach.ts';

// Whether a name in a reach stands for what a feature brings, which no row of the capabilities
// table names.
export function isBroughtReach(name: string): name is BroughtReach {
  return name.startsWith('what ') && name.endsWith(' brings');
}
