import { expect, test } from 'bun:test';
import type { DevicesRequests } from '@heynixie/local-server';
import { runDevicesCommand } from './run-devices-command.ts';

// A host that no command reaches, but for the request that a test answers.
function setupTest() {
  const lines: string[] = [];

  const requests: DevicesRequests = {
    listSessions: () => Promise.reject(new Error('no test asked for this')),
    renameSession: () => Promise.reject(new Error('no test asked for this')),
    listPasskeys: () => Promise.reject(new Error('no test asked for this')),
    revokePasskey: () => Promise.reject(new Error('no test asked for this')),
  };

  return {
    lines,
    requests,
    socketPath: '/shed/nixie.db.host.sock',
    print: (line: string) => {
      lines.push(line);
    },
  };
}

test.each([
  [
    'refused not-found: No passkey has that ID.',
    {
      kind: 'answered' as const,
      answer: {
        kind: 'refused' as const,
        reason: 'not-found' as const,
        detail: 'No passkey has that ID.',
      },
    },
  ],
  [
    'refused asked: your rules ask first, so nixie asks you in the web app; approve it there',
    { kind: 'answered' as const, answer: { kind: 'asked' as const } },
  ],
  [
    'refused not-running: no nixie answers at /shed/nixie.db.host.sock; run nixie start first',
    { kind: 'not-running' as const, detail: 'no socket' },
  ],
  [
    'refused failed: nixie answered this nixie has no such command',
    { kind: 'failed' as const, detail: 'this nixie has no such command' },
  ],
  [
    'refused cut-off: nixie stopped answering, and may have done it: socket closed',
    { kind: 'cut-off' as const, detail: 'socket closed' },
  ],
  [
    'refused unfinished: nixie took the ask, and has not answered it yet',
    { kind: 'unfinished' as const },
  ],
])('it prints "%s" and exits 1', async (line, requested) => {
  const ctx = setupTest();

  const code = await runDevicesCommand({
    parsed: { kind: 'revoke-passkey', passkeyID: 'passkey-1' },
    requests: { ...ctx.requests, revokePasskey: () => Promise.resolve(requested) },
    socketPath: ctx.socketPath,
    print: ctx.print,
  });

  expect({ code, lines: ctx.lines }).toStrictEqual({ code: 1, lines: [line] });
});

test('it prints how to call a command, asks nixie nothing and exits 2', async () => {
  const ctx = setupTest();

  const code = await runDevicesCommand({
    parsed: { kind: 'usage', line: 'nixie sessions takes no argument' },
    requests: ctx.requests,
    socketPath: ctx.socketPath,
    print: ctx.print,
  });

  expect({ code, lines: ctx.lines }).toStrictEqual({
    code: 2,
    lines: ['nixie sessions takes no argument'],
  });
});
