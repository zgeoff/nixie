import type { TapOpener } from '../../system/passkeys/types.ts';
import { describeLockClosed } from './describe-lock-closed.ts';
import { openTapKey } from './open-tap-key.ts';
import { pickTapOptions } from './pick-tap-options.ts';

// Opens what a press needs from your locks, with the copy of the passkey that answers its tap.
export const lockTapOpener: TapOpener = {
  pickOptions: (asked) => {
    const needs = asked.tapKey;

    if (needs?.opens === undefined) {
      return { kind: 'offered', options: asked.options };
    }

    // only a passkey with a copy of the lock's key can open something locked
    const options = pickTapOptions(
      asked,
      needs.copies.map((copy) => copy.passkeyID),
    );

    return options === null
      ? { kind: 'lock-closed', sentence: describeLockClosed('no-copy') }
      : { kind: 'offered', options };
  },
  openKey: async (asked, answered) => {
    const opened = await openTapKey(asked, answered);

    return opened.kind === 'closed'
      ? { kind: 'lock-closed', sentence: describeLockClosed(opened.why) }
      : opened;
  },
};
