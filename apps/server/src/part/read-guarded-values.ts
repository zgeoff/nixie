import type { OwnValueSet } from '@heynixie/credentials';
import type { GuardedValue } from '@heynixie/egress/credential';
import { removedMarker } from '@heynixie/egress/credential';
import type { VaultGuard } from '@heynixie/vault';

// Every value that no tool result may carry: each value nixie holds as its own, and each secret of
// the vault, including the locked secrets that a running attempt holds open. The minimum length is
// the recorder's to apply.
export async function readGuardedValues(
  ownValues: Pick<OwnValueSet, 'read'>,
  vault: Pick<VaultGuard, 'readGuardedValues'> | undefined,
): Promise<readonly GuardedValue[]> {
  const own = ownValues
    .read({ minChars: 1 })
    .map((value): GuardedValue => ({ value, kind: 'text', marker: removedMarker }));

  return [...own, ...(vault === undefined ? [] : await vault.readGuardedValues())];
}
