import { createKeyedLock } from '../held/create-keyed-lock';
import { CredentialRemovedError } from '../held/credential-removed-error';
import type { VaultBackend } from './types';

// A binding of the vault backend, with the label that an error names.
export interface VaultHandle {
  readonly entryID: string;
  readonly removalCounter: number;
  readonly label: string;
}

export interface VaultCredentials {
  readonly readCounter: (entryID: string) => Promise<number>;

  // Reads the secret under the entry's lock, which a removal takes too, and checks the removal
  // counter before it reads and again when it hands the secret off. A removed secret is
  // `[secret removed]`, never an error, so a client that reveals it learns that it is gone.
  readonly reveal: (handle: VaultHandle, device: string) => Promise<string>;

  // The same checks for a fill: `hand` gets the secret and sends it to its one destination while
  // the lock is held, so a removal lands before the secret is read or after it was handed off.
  readonly fill: <Result>(
    handle: VaultHandle,
    hand: (secret: string) => Promise<Result> | Result,
  ) => Promise<Result>;

  // Waits for each read and fill in flight on the entry, so the keys that the caller removes next
  // are no longer in use
  readonly remove: (entryID: string) => Promise<void>;
}

export const removedSecretText = '[secret removed]';

export function createVaultCredentials(backend: VaultBackend): VaultCredentials {
  const lock = createKeyedLock();

  const check = async (handle: VaultHandle): Promise<void> => {
    if ((await backend.readRemovalCounter(handle.entryID)) !== handle.removalCounter) {
      throw new CredentialRemovedError(handle.label);
    }
  };

  return {
    readCounter: backend.readRemovalCounter,
    reveal: (handle, device) =>
      lock.withLock(handle.entryID, async () => {
        try {
          await check(handle);
        } catch (error) {
          if (error instanceof CredentialRemovedError) {
            return removedSecretText;
          }

          throw error;
        }

        const secret = await backend.readSecret(handle.entryID, { kind: 'reveal', device });

        if (secret === null) {
          return removedSecretText;
        }

        try {
          await check(handle);
        } catch (error) {
          if (error instanceof CredentialRemovedError) {
            return removedSecretText;
          }

          throw error;
        }

        return secret;
      }),
    fill: (handle, hand) =>
      lock.withLock(handle.entryID, async () => {
        await check(handle);

        const secret = await backend.readSecret(handle.entryID, { kind: 'fill' });

        if (secret === null) {
          throw new CredentialRemovedError(handle.label);
        }

        await check(handle);

        return hand(secret);
      }),
    remove: (entryID) => lock.withLock(entryID, () => Promise.resolve()),
  };
}
