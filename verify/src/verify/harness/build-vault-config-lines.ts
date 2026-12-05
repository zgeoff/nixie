// The config lines of a start with NIXIE_VERIFY_VAULT=1, which gives nixie a vault that needs the
// computer's section. A start with NIXIE_VERIFY_WALLET=1 also gives nixie a wallet over the vault.
export function buildVaultConfigLines(env: Readonly<Record<string, string | undefined>>): string[] {
  const hasWallet = env['NIXIE_VERIFY_WALLET'] === '1';
  const hasVault = env['NIXIE_VERIFY_VAULT'] === '1' || hasWallet;

  return [
    ...(hasVault ? ['vault:', '  default_group: household'] : []),
    ...(hasWallet ? ['wallet: {}'] : []),
  ];
}
