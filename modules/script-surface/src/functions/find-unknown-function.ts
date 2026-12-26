import type { UsedFunction } from '@heynixie/script-replay';
import { HELP_FUNCTION, SHOW_FUNCTION } from '../constants.ts';
import { pickClosest } from './pick-closest.ts';
import type { PickedFunctions } from './pick-functions.ts';

const OWN_FUNCTIONS: readonly string[] = [HELP_FUNCTION, SHOW_FUNCTION];

// Says which function of a script nixie doesn't have, and the closest that it has, or null when it has
// them all.
export function findUnknownFunction(
  used: readonly UsedFunction[],
  picked: PickedFunctions,
): string | null {
  const known = [...picked.functions.keys(), ...OWN_FUNCTIONS];
  const unknown = used.find((one) => !known.includes(`${one.area}.${one.name}`));

  if (unknown === undefined) {
    return null;
  }

  const path = `${unknown.area}.${unknown.name}`;
  const clash = picked.clashes.find((one) => one.path === path);
  const where = `uses nixie.${path} on line ${String(unknown.line)}`;

  if (clash !== undefined) {
    return `${where}, which stands for ${clash.operations.join(' and ')}, so a script has neither. If you have their own tools, use those`;
  }

  const closest = pickClosest(path, known);

  return closest === null
    ? `${where}, which nixie doesn't have. nixie.scripts.help({ area }) gives what it has`
    : `${where}, which nixie doesn't have. The closest is nixie.${closest}`;
}
