import { expect, test } from 'bun:test';
import { buildConnectionURL } from './build-connection-url.ts';

test.each([
  ['https://nixie.test', 'wss://nixie.test'],
  ['http://127.0.0.1:4080', 'ws://127.0.0.1:4080'],
])('it opens a page served from %s at %s, with the input in the address', (origin, expected) => {
  const url = new URL(buildConnectionURL(origin, 'beds.watch', { bed: 'north & south' }));

  expect({
    at: `${url.protocol}//${url.host}${url.pathname}`,
    input: url.searchParams.get('input'),
  }).toStrictEqual({ at: `${expected}/rpc/connect/beds.watch`, input: '{"bed":"north & south"}' });
});
