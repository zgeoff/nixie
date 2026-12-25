import type { NixieEnvSettings } from '../types.ts';
import { WAKE_SETTINGS } from './constants.ts';

export interface NixieWakeSettings {
  // How often at most a wait wakes its thread, when it names no window.
  readonly windowMs: number;

  // How long an answer still wakes whoever sent the message.
  readonly replyExpiryMs: number;
}

type WakeSetting = Extract<keyof NixieEnvSettings, `NIXIE_WAKE_RULES_${string}`>;

type PickedWakes =
  | { readonly kind: 'picked'; readonly wakes: NixieWakeSettings }
  | { readonly kind: 'invalid'; readonly issue: string };

// How waits wake a thread, with the usual value of each setting left out. A window that outlasts the
// time of a reply is refused, because the wait would end before it wakes anybody.
export function pickWakeSettings(
  settings: Partial<Pick<NixieEnvSettings, WakeSetting>>,
): PickedWakes {
  const wakes = {
    windowMs: settings.NIXIE_WAKE_RULES_WINDOW ?? WAKE_SETTINGS.windowMs,
    replyExpiryMs: settings.NIXIE_WAKE_RULES_REPLY_EXPIRY ?? WAKE_SETTINGS.replyExpiryMs,
  };

  return wakes.windowMs > wakes.replyExpiryMs
    ? {
        kind: 'invalid',
        issue:
          'NIXIE_WAKE_RULES_WINDOW must be no longer than NIXIE_WAKE_RULES_REPLY_EXPIRY. Left out, they are 15m and 7d',
      }
    : { kind: 'picked', wakes };
}
