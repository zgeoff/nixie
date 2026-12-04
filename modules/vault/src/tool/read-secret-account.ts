import type { JSONObject } from '@heynixie/log/records';

const secretReadingTools: ReadonlySet<string> = new Set(['account.sign_in', 'account.rotate']);

// The account whose secret a call reads, or null for a call that reads none: sign_in and rotate fill
// the secret, and add_origin and a group change never do
export function readSecretAccount(tool: string, input: JSONObject): string | null {
  const account = input['account'];

  return secretReadingTools.has(tool) && typeof account === 'string' ? account : null;
}
