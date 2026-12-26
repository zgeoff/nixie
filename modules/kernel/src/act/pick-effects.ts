import type { InstalledOperation } from '../kernel-parts.ts';
import type { Effect, Impact } from '../types.ts';

// What one action does. The rules read an empty list as the operation's own name, which can miss a
// rule written against the declared effects, so an impact that names none counts as all of them.
export function pickEffects(
  installed: Pick<InstalledOperation, 'effects'>,
  impact: Pick<Impact, 'effects'>,
): readonly Effect[] {
  const reported = impact.effects ?? [];

  return reported.length === 0 ? installed.effects : reported;
}
