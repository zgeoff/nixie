import { expect, test } from 'bun:test';
import { classifyProbe } from './classify-probe.ts';

test.each([
  [
    'an answer',
    { kind: 'ok' as const, type: '', bytes: new Uint8Array(), body: null },
    'granted' as const,
  ],
  [
    'an API that is off',
    { kind: 'refused' as const, status: 403, reasons: ['accessNotConfigured'] },
    'api-off' as const,
  ],
  [
    'a disabled service',
    { kind: 'refused' as const, status: 403, reasons: ['PERMISSION_DENIED', 'SERVICE_DISABLED'] },
    'api-off' as const,
  ],
  [
    'a missing permission',
    { kind: 'refused' as const, status: 403, reasons: ['insufficientPermissions'] },
    'left-out' as const,
  ],
  ['a missing page', { kind: 'refused' as const, status: 404, reasons: ['notFound'] }, null],
  ['a limit', { kind: 'rate-limited' as const, retryAfterMs: null }, null],
  ['an error of the server', { kind: 'server-error' as const, status: 500 }, null],
  ['a token that no longer counts', { kind: 'unauthorised' as const }, null],
  ['a sign-in that ended', { kind: 'ended' as const }, null],
])('it reads %s', (_title, reply, expected) => {
  const state = classifyProbe(reply);

  expect(state).toBe(expected);
});
