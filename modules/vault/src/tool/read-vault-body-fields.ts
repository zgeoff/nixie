import type { Log } from '@heynixie/log/records';
import type { BodyFields, BodyFieldsRequest } from '@heynixie/policy/action';
import { readEntryFacts } from '../entry/read-entry-facts';
import { readEntryLabel } from '../entry/read-entry-label';
import { readGroupByShortID } from '../store/read-group-by-short-id';
import { readExpectedWindow } from './read-expected-window';

const cardTools: ReadonlySet<string> = new Set([
  'account.sign_in',
  'account.rotate',
  'account.add_origin',
]);

// The card of a sign-in or an add_origin shows the account by its short ID, label, group name,
// username and the origin the call prepared for, and says when the entry was forgotten since. The
// add_origin card shows the entry's origins beside the new one. The password is never on it.
export async function readVaultBodyFields(
  log: Pick<Log, 'deploymentKey' | 'writer'>,
  request: BodyFieldsRequest,
): Promise<BodyFields> {
  if (request.tool === 'account.sign_up') {
    return readSignUpFields(log, request);
  }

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

  if (request.tool === 'account.rotate') {
    return {
      status: 'fields',
      fields: { ...own, origin },
      sentence: `Change the password of ${label ?? account} at ${origin}.`,
      approveLabel: 'Change the password',
      hiddenFields: ['tab', 'submit', 'passwordRules'],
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

// The card of a sign-up shows the label, the username, the group that the entry lands in and the
// origin the call prepared for. No password exists yet.
async function readSignUpFields(
  log: Pick<Log, 'deploymentKey' | 'writer'>,
  request: BodyFieldsRequest,
): Promise<BodyFields> {
  const window = readExpectedWindow(request.expectWindow);
  const origin = window?.origin ?? '';
  const rawLabel = request.input['label'];
  const label = typeof rawLabel === 'string' ? rawLabel : '';

  const group =
    window?.group === undefined ? undefined : await readGroupByShortID(log.writer.db, window.group);

  return {
    status: 'fields',
    fields: {
      label,
      ...(typeof request.input['username'] === 'string'
        ? { username: request.input['username'] }
        : {}),
      group: group?.name ?? '',
      origin,
    },
    sentence: `Sign up for ${label} at ${origin}.`,
    approveLabel: 'Sign up',
    hiddenFields: ['tab', 'submit', 'passwordRules', 'group'],
  };
}
