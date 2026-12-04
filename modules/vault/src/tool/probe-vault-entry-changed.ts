import type { BodyFieldsRequest } from '@heynixie/policy/action';
import { readEntryFacts } from '../entry/read-entry-facts';
import { readExpectedWindow } from './read-expected-window';

const accountTools: ReadonlySet<string> = new Set([
  'account.sign_in',
  'account.rotate',
  'account.add_origin',
]);

// Whether the entry an account call names is not the version the call was proposed on, or is
// forgotten, so a card that shows it is stale
export async function probeVaultEntryChanged(
  db: Parameters<typeof readEntryFacts>[0],
  request: BodyFieldsRequest,
): Promise<boolean> {
  const account = request.input['account'];
  const window = readExpectedWindow(request.expectWindow);

  if (!accountTools.has(request.tool) || typeof account !== 'string' || window === null) {
    return false;
  }

  const entry = await readEntryFacts(db, account);

  return entry === null || entry.state === 'forgotten' || entry.version !== window.entryVersion;
}
