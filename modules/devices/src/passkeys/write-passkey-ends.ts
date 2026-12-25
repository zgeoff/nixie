import type { WriteTx } from '@heynixie/kernel';
import { PASSKEY_SUBJECT_TYPE } from '../constants.ts';
import type { DeviceScope, DevicesOptions, PasskeyRow } from '../types.ts';

export interface PasskeyEndParts {
  // Whoever is told of each passkey in the write that adds or ends it.
  readonly hooks: DevicesOptions['passkeyHooks'];

  // Hears of each passkey once its end has committed.
  readonly onEnded: (passkeyID: string) => void;
}

interface PasskeyEnding {
  readonly passkeys: readonly Pick<PasskeyRow, 'passkey_id'>[];
  readonly how: 'revoked' | 'replaced';

  // The actor that revokes them, or the passkey that replaces them.
  readonly by: string;
}

export async function writePasskeyEnds(
  tx: WriteTx<DeviceScope>,
  parts: PasskeyEndParts,
  ending: PasskeyEnding,
): Promise<void> {
  for (const passkey of ending.passkeys) {
    await tx.append({
      kind: 'devices.passkey-ended',
      subject: { type: PASSKEY_SUBJECT_TYPE, id: passkey.passkey_id },
      copies: [],
      payload: { how: ending.how, by: ending.by },
    });

    await parts.hooks?.onEnd(tx.wired, passkey.passkey_id);

    tx.afterCommit(() => {
      parts.onEnded(passkey.passkey_id);
    });
  }
}
