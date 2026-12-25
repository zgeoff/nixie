import { toPlainBase64url } from '@heynixie/secrets';
import { lockInputs } from '../lock/lock-inputs.ts';

// A passkey's copy as nixie keeps one, or null for text that is no copy.
export function toLockCopy(text: string): string | null {
  const copy = lockInputs.addCopy.shape.copy.safeParse(toPlainBase64url(text));

  return copy.success ? copy.data : null;
}
