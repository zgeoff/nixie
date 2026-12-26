import { expect, test } from 'bun:test';
import { WringerError } from '@wringer/core';
import { buildProdEndpoints } from './build-prod-endpoints.ts';

test('it takes the web origin from NIXIE_PROD_URL', () => {
  expect(buildProdEndpoints({ NIXIE_PROD_URL: 'https://nixie.example.test/chat' })).toStrictEqual({
    web: 'https://nixie.example.test',
  });
});

test('it names no endpoint when NIXIE_PROD_URL is unset', () => {
  expect(buildProdEndpoints({})).toStrictEqual({});
});

test.each(['nixie.example.test', 'ftp://nixie.example.test'])(
  'it refuses the address %s by the name of its variable, and never prints it',
  (address) => {
    expect(() => buildProdEndpoints({ NIXIE_PROD_URL: address })).toThrowWithMessage(
      WringerError,
      'NIXIE_PROD_URL is not a web address.',
    );
  },
);
