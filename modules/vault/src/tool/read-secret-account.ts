import type { JSONObject } from '@heynixie/log/records';
import type { ExpectedWindow } from './read-expected-window';

const secretReadingTools: ReadonlySet<string> = new Set([
  'account.sign_in',
  'account.rotate',
  'wallet.pay',
]);

// The account whose secret a call reads, or null for a call that reads none: sign_in, rotate and a
// payment fill the secret, and add_origin and a group change never do. A call that names no account
// in its input, such as a payment that leaves its card out, takes the account its window holds.
export function readSecretAccount(
  tool: string,
  input: JSONObject,
  window: ExpectedWindow | null,
): string | null {
  if (!secretReadingTools.has(tool)) {
    return null;
  }

  const account = input['account'];

  return typeof account === 'string' ? account : (window?.account ?? null);
}
