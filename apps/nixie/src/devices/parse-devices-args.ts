export type DevicesCommandName = 'sessions' | 'session-label' | 'passkeys';

export type DevicesArgs =
  | { readonly kind: 'list-sessions' }
  | { readonly kind: 'rename-session'; readonly sessionID: string; readonly deviceName: string }
  | { readonly kind: 'list-passkeys' }
  | { readonly kind: 'revoke-passkey'; readonly passkeyID: string }
  | { readonly kind: 'usage'; readonly line: string };

// What the words after one of the devices commands ask for. A name may be several words, and any
// space between two of them counts as one.
export function parseDevicesArgs(
  command: DevicesCommandName,
  args: readonly string[],
): DevicesArgs {
  const [first = '', ...rest] = args;

  if (command === 'sessions') {
    return args.length === 0
      ? { kind: 'list-sessions' }
      : { kind: 'usage', line: 'nixie sessions takes no argument' };
  }

  if (command === 'session-label') {
    const deviceName = rest.join(' ').replaceAll(/\s+/gu, ' ').trim();

    return first === '' || deviceName === ''
      ? { kind: 'usage', line: 'nixie session-label takes a session ID and a label' }
      : { kind: 'rename-session', sessionID: first, deviceName };
  }

  if (args.length === 0) {
    return { kind: 'list-passkeys' };
  }

  const [passkeyID = '', ...extra] = rest;

  return first === 'revoke' && passkeyID !== '' && extra.length === 0
    ? { kind: 'revoke-passkey', passkeyID }
    : {
        kind: 'usage',
        line: 'nixie passkeys takes no argument, or revoke and a passkey ID',
      };
}
