import { SendHeldError } from '@heynixie/kernel';
import { SecretRefusedError } from '../secret-refused-error.ts';
import { LOCKED_PREFIX } from './constants.ts';

export interface TypedSecret {
  readonly value: string;
  readonly isLocked: boolean;
}

// The value a page gets. A locked one needs the key of a tap, and without it the send goes back to
// the user, with nothing typed.
export async function openTypedValue(
  stored: string,
  takeKey: () => Promise<CryptoKey | null>,
): Promise<TypedSecret> {
  if (!stored.startsWith(LOCKED_PREFIX)) {
    return { value: stored, isLocked: false };
  }

  const key = await takeKey();

  if (key === null) {
    throw new SendHeldError('it needs your passkey again before nixie can use a locked secret');
  }

  const bytes = Buffer.from(stored.slice(LOCKED_PREFIX.length), 'base64');

  try {
    // oxlint-disable-next-line eslint/no-restricted-properties -- the event log can't open a seal whose key it must not hold
    const opened = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: bytes.subarray(0, 12) },
      key,
      bytes.subarray(12),
    );

    return { value: Buffer.from(opened).toString('utf8'), isLocked: true };
  } catch {
    throw new SecretRefusedError('the passkey tap does not open this locked secret');
  }
}
