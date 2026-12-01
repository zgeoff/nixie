import { expect, test } from 'bun:test';
import { buildConnectionUnavailable } from './build-connection-unavailable';

test('#buildConnectionUnavailable gives a forgotten connection an error with no fields', () => {
  expect(buildConnectionUnavailable()).toStrictEqual({
    status: 'error',
    message: '{"origin":"nixie","kind":"connection_unavailable"}',
    failure: { code: 'connection_unavailable' },
  });
});

test('#buildConnectionUnavailable carries the reconnectUrl in the message the model reads', () => {
  const outcome = buildConnectionUnavailable({ reconnectPath: '/settings/connections' });

  expect(outcome).toStrictEqual({
    status: 'error',
    message:
      '{"origin":"nixie","kind":"connection_unavailable","reconnectUrl":"/settings/connections"}',
    failure: {
      code: 'connection_unavailable',
      unavailable: { reconnectPath: '/settings/connections' },
    },
  });
});
