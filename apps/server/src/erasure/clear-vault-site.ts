import type { VaultService } from '@heynixie/vault';

// Clears the cookies and storage of a forgotten entry's origins in the browser profile. It throws
// when the vault is off, because a forget that finished then would leave the site's session in the
// browser, and the forget stays open until the vault is on.
export async function clearVaultSite(
  vault: { readonly service: Pick<VaultService, 'clearSite'> } | null,
  entryID: string,
): Promise<void> {
  if (vault === null) {
    throw new Error(
      'the vault is off, so the cookies and storage of the entry stay in the browser profile. Turn the vault on to finish the forget',
    );
  }

  await vault.service.clearSite(entryID);
}
