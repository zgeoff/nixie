import { expect, test } from 'bun:test';
import { pickATCFailure } from './pick-atc-failure.ts';

test.each([
  { code: 'insufficient_scope', kind: 'refused', canClear: false, reason: 'insufficient_scope' },
  { code: 'unauthorized', kind: 'refused', canClear: false, reason: 'unauthorized' },
  { code: 'protocol_mismatch', kind: 'refused', canClear: true, reason: 'protocol_mismatch' },
  { code: 'daemon_unavailable', kind: 'refused', canClear: true, reason: 'daemon_unavailable' },
  { code: 'FORBIDDEN', kind: 'refused', canClear: false, reason: 'forbidden' },
  { code: 'BAD_GATEWAY', kind: 'refused', canClear: true, reason: 'gateway_failed' },
])('#pickATCFailure maps the oRPC error $code to $reason', (row) => {
  const error = Object.assign(new Error(row.code), {
    code: row.code,
    defined: row.code === row.code.toLowerCase(),
    status: 500,
  });

  expect(pickATCFailure(error, { procedure: 'session.get', isKeyed: false })).toStrictEqual({
    kind: row.kind,
    canClear: row.canClear,
    reason: row.reason,
  });
});

test('#pickATCFailure tells a refused key from every other refusal', () => {
  const error = Object.assign(new Error('UNAUTHORIZED'), { code: 'UNAUTHORIZED', defined: false });

  expect(pickATCFailure(error, { procedure: 'session.get', isKeyed: false })).toStrictEqual({
    kind: 'key-refused',
    reason: 'it does not take this key',
  });
});

test('#pickATCFailure gives the unknown outcome to a connection that broke', () => {
  const error = Object.assign(new TypeError('ECONNRESET'), { code: 'ECONNRESET' });

  expect(pickATCFailure(error, { procedure: 'session.get', isKeyed: false })).toStrictEqual({
    kind: 'unknown',
    reason: 'connection_lost',
  });
});

test('#pickATCFailure gives the unknown outcome to a keyed call that a bad gateway answered', () => {
  const error = Object.assign(new Error('BAD_GATEWAY'), {
    code: 'BAD_GATEWAY',
    defined: false,
    status: 502,
  });

  expect(pickATCFailure(error, { procedure: 'session.spawn', isKeyed: true })).toStrictEqual({
    kind: 'unknown',
    reason: 'gateway_failed',
  });
});

test.each(['session.submit', 'session.kill'])(
  '#pickATCFailure gives the unknown outcome to %s when a proxy answered with an error',
  (procedure) => {
    const error = Object.assign(new Error('INTERNAL_SERVER_ERROR'), {
      code: 'INTERNAL_SERVER_ERROR',
      defined: false,
      status: 500,
    });

    expect(pickATCFailure(error, { procedure, isKeyed: false })).toStrictEqual({
      kind: 'unknown',
      reason: 'gateway_failed',
    });
  },
);
