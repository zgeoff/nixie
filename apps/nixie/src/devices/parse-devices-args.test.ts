import { expect, test } from 'bun:test';
import { parseDevicesArgs } from './parse-devices-args.ts';

test.each([
  ['sessions' as const, [], { kind: 'list-sessions' as const }],
  [
    'session-label' as const,
    ['session-1', 'Hall', 'tablet'],
    { kind: 'rename-session' as const, sessionID: 'session-1', deviceName: 'Hall tablet' },
  ],
  [
    'session-label' as const,
    ['session-1', ' Hall tablet '],
    { kind: 'rename-session' as const, sessionID: 'session-1', deviceName: 'Hall tablet' },
  ],
  [
    'session-label' as const,
    ['session-1', ' Hall   tablet', '', 'by\t\nthe door '],
    {
      kind: 'rename-session' as const,
      sessionID: 'session-1',
      deviceName: 'Hall tablet by the door',
    },
  ],
  ['passkeys' as const, [], { kind: 'list-passkeys' as const }],
  [
    'passkeys' as const,
    ['revoke', 'passkey-1'],
    { kind: 'revoke-passkey' as const, passkeyID: 'passkey-1' },
  ],
])('it reads nixie %s followed by %j', (command, args, expected) => {
  expect(parseDevicesArgs(command, args)).toStrictEqual(expected);
});

test.each([
  ['sessions' as const, ['now'], 'nixie sessions takes no argument'],
  ['session-label' as const, [], 'nixie session-label takes a session ID and a label'],
  ['session-label' as const, ['session-1'], 'nixie session-label takes a session ID and a label'],
  [
    'session-label' as const,
    ['session-1', ' '],
    'nixie session-label takes a session ID and a label',
  ],
  ['passkeys' as const, ['revoke'], 'nixie passkeys takes no argument, or revoke and a passkey ID'],
  [
    'passkeys' as const,
    ['delete', 'passkey-1'],
    'nixie passkeys takes no argument, or revoke and a passkey ID',
  ],
  [
    'passkeys' as const,
    ['revoke', 'passkey-1', 'passkey-2'],
    'nixie passkeys takes no argument, or revoke and a passkey ID',
  ],
])('it says how to call nixie %s when %j follows it', (command, args, line) => {
  expect(parseDevicesArgs(command, args)).toStrictEqual({ kind: 'usage', line });
});
