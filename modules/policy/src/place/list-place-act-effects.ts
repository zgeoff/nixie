import type { Effect } from '../types';
import { effectNames } from '../utils/effect-names';

// No place rule allows these: only a rule that names the tool or the effect does.
const neverPlaceEffects: ReadonlySet<Effect> = new Set([
  'spend',
  'account_origin',
  'account_create',
  'install_package',
]);

export const placeReadEffects: readonly Effect[] = ['read', 'fetch'];

// The effects that place-act lists: every effect but those that no place allows.
export function listPlaceActEffects(): readonly Effect[] {
  return effectNames.filter((effect) => !neverPlaceEffects.has(effect));
}
