import { actionSettlers } from '@heynixie/actions';

// Empties the core lists that the wallet adds to, which it fills again when it is on. It runs
// before any part starts.
export function fillWalletLists(): void {
  actionSettlers.clear();
}
