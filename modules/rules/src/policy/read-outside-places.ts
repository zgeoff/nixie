import type { WiredRead } from '@heynixie/kernel';
import type { RulesOptions } from '../create-rules.ts';
import { joinPlaceEntries } from '../grant/join-place-entries.ts';
import { toPlaceEntry } from '../grant/to-place-entry.ts';
import { isPlacesMatch } from '../match/is-places-match.ts';
import type { RuledAction } from '../types.ts';

interface PlaceScopeOptions {
  readonly consent: Pick<RulesOptions['consent'], 'you'>;
  readonly readPlaceScope?: RulesOptions['readPlaceScope'] | undefined;
}

// Whether the action goes outside the places that its agent is held to. Your own action never does.
export async function readOutsidePlaces(
  options: PlaceScopeOptions,
  wired: WiredRead,
  action: Pick<RuledAction, 'actorID' | 'impact'>,
): Promise<boolean> {
  if (action.actorID === options.consent.you || isPlacesMatch('none', action.impact, true)) {
    return false;
  }

  const scope = await options.readPlaceScope?.(wired, action.actorID);

  if (scope === null || scope === undefined) {
    return false;
  }

  const entries = joinPlaceEntries(scope.map((line) => toPlaceEntry(line)));

  return !isPlacesMatch(entries, action.impact, true, { includePaymentFrames: true });
}
