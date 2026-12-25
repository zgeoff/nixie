import { match } from 'ts-pattern';
import type { LockClosed } from './types.ts';

export function describeLockClosed(why: LockClosed['why']): string {
  return match(why)
    .with(
      'no-copy',
      () =>
        'This passkey opens no locked secret yet. Open the Vault page to give it a copy of the key.',
    )
    .with(
      'no-key',
      () => 'This passkey can’t open locked secrets in this browser. Use another passkey.',
    )
    .with(
      'bad-copy',
      () =>
        'What nixie holds for this passkey did not open. Use another passkey or the recovery code.',
    )
    .exhaustive();
}
