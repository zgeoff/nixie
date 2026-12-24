import type { TapOptions } from '../passkeys/types.ts';
import type { AskedTap } from './types.ts';

// The same options for those passkeys alone, so the browser offers no other. null when none of them can
// answer here.
export function pickTapOptions(
  asked: Pick<AskedTap, 'options' | 'passkeys'>,
  passkeyIDs: readonly string[],
): TapOptions | null {
  const credentialIDs = new Set(
    asked.passkeys
      .filter((passkey) => passkeyIDs.includes(passkey.passkeyID))
      .map((passkey) => passkey.credentialID),
  );

  const allowCredentials = asked.options.allowCredentials.filter((credential) =>
    credentialIDs.has(credential.id),
  );

  return allowCredentials.length === 0 ? null : { ...asked.options, allowCredentials };
}
