import { store } from '../mocks/store';
import { vaultStore } from '../mocks/vault-store';
import { seedMockLock } from './seed-mock-lock';

export interface SealedCheckInput {
  // the proposal ID or the action ID whose answer opens the entry
  readonly target: string;

  // the credential that holds the vault's one lock copy
  readonly holderID: string;
}

// Gives the mock vault an entry sealed to the lock public key that an approval or a held action
// opens, and one passkey that holds a lock copy. The copy is wrapped under 32 bytes of 7, the PRF
// output that the stub passkey prompt returns for its first credential.
export async function seedSealedCheck(input: SealedCheckInput): Promise<void> {
  await store.passkeyRows.create({ credentialID: input.holderID, label: 'Desk key' });

  await vaultStore.entries.create({
    account: 'acct-sealed',
    label: 'Tool library',
    group: 'default',
    origins: ['https://tools.example.org'],
    password: 'pw-not-real-30',
  });

  const seeded = await seedMockLock({
    salt: 'c2FsdC1vZi10aGUtdmF1bHQ',
    holders: [
      {
        credentialID: input.holderID,
        prfOutput: new Uint8Array(32).fill(7).toBase64({ alphabet: 'base64url' }),
      },
    ],
    recoveryCode: new Uint8Array(32).fill(3),
  });

  await seeded.sealEntry('acct-sealed');
  await vaultStore.lockedChecks.create({ target: input.target, account: 'acct-sealed' });
}
