import type { Log } from '@heynixie/log/records';
import type { BodyFields, BodyFieldsRequest } from '@heynixie/policy/action';
import { readEntryFacts } from '../entry/read-entry-facts';
import { readEntryLabel } from '../entry/read-entry-label';
import { readExpectedWindow } from './read-expected-window';

const cardTools: ReadonlySet<string> = new Set(['account.sign_in', 'account.add_origin']);

// The card of a sign-in or an add_origin shows the account by its short ID, label, group name,
// username and the origin the call prepared for, and says when the entry was forgotten since. The
// add_origin card shows the entry's origins beside the new one. The password is never on it.
export async function readVaultBodyFields(
  log: Pick<Log, 'deploymentKey' | 'writer'>,
  request: BodyFieldsRequest,
): Promise<BodyFields> {
  const account = request.input['account'];

  if (!cardTools.has(request.tool) || typeof account !== 'string') {
    return { status: 'none' };
  }

  const entry = await readEntryFacts(log.writer.db, account);

  if (entry === null) {
    return { status: 'none' };
  }

  const label = await readEntryLabel(log, account);

  const window = readExpectedWindow(request.expectWindow);
  const origin = window?.origin ?? '';
  const isForgotten = entry.state === 'forgotten';

  const own = {
    account,
    label: label ?? 'forgotten',
    group: entry.groupName,
    ...(entry.username === null ? {} : { username: entry.username }),
    ...(isForgotten ? { state: 'forgotten' } : {}),
  };

  if (request.tool === 'account.add_origin') {
    return {
      status: 'fields',
      fields: { ...own, origins: entry.origins.join(', '), 'new origin': origin },
      sentence: `Let ${label ?? account} sign in at ${origin}, besides ${entry.origins.join(', ')}.`,
      approveLabel: 'Add the origin',
      hiddenFields: ['tab'],
    };
  }

  return {
    status: 'fields',
    fields: { ...own, origin },
    sentence: `Sign in to ${label ?? account} at ${origin}.`,
    approveLabel: 'Sign in',
    hiddenFields: ['tab', 'submit'],
  };
}
