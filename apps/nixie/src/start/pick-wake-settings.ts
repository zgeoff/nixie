import type { NixieEnvSettings } from '../types.ts';
import { WAKE_SETTINGS } from './constants.ts';
import type { WakeSettings } from './types.ts';

const SHORTEST_MS = 60_000;
const LONGEST_MS = 3650 * 24 * 60 * 60 * 1000;

export type PickedWakes =
  | { readonly kind: 'picked'; readonly wakes: WakeSettings }
  | { readonly kind: 'invalid'; readonly issue: string };

// How long a wait collects news before it wakes, and how long an answer wakes whoever sent the mail,
// each at its default when the deployment leaves it out.
export function pickWakeSettings(settings: NixieEnvSettings): PickedWakes {
  const windowMs = settings.NIXIE_WAKE_RULES_WINDOW ?? WAKE_SETTINGS.windowMs;
  const replyExpiryMs = settings.NIXIE_WAKE_RULES_REPLY_EXPIRY ?? WAKE_SETTINGS.replyExpiryMs;

  const outside = [
    { name: 'NIXIE_WAKE_RULES_WINDOW', durationMs: windowMs },
    { name: 'NIXIE_WAKE_RULES_REPLY_EXPIRY', durationMs: replyExpiryMs },
  ].find((one) => one.durationMs < SHORTEST_MS || one.durationMs > LONGEST_MS);

  if (outside !== undefined) {
    return { kind: 'invalid', issue: `${outside.name} must be a duration from 1m to 3650d` };
  }

  return windowMs > replyExpiryMs
    ? {
        kind: 'invalid',
        issue: 'NIXIE_WAKE_RULES_WINDOW must be at most NIXIE_WAKE_RULES_REPLY_EXPIRY',
      }
    : { kind: 'picked', wakes: { windowMs, replyExpiryMs } };
}
