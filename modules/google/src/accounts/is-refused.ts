import type { Account } from '../types.ts';

// Google refuses a token of the account, though the sign-in still renews. Other services may take it.
export function isRefused(account: Account): boolean {
  return account.state === 'failing' && account.why === 'unauthorised';
}
