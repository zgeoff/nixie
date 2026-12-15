import { expect, expectTypeOf, test } from 'bun:test';
import { collectProviders } from './collect-providers';
import { serverProviders } from './server-providers';
import type { ServerProviders } from './types';

test('it requires every declared provider in the production catalogue', () => {
  expectTypeOf<Omit<ServerProviders, 'wallet'>>().not.toExtend<ServerProviders>();
  expectTypeOf<ServerProviders>().toExtend<Required<ServerProviders>>();
});

test('it selects providers in catalogue order regardless of the order the server enables them', () => {
  const providers = collectProviders([
    'phone',
    'wallet',
    'mail',
    'devices',
    'google',
    'vault',
    'voice',
  ]);

  expect(providers).toStrictEqual([
    serverProviders.voice,
    serverProviders.google,
    serverProviders.devices,
    serverProviders.always,
    serverProviders.vault,
    serverProviders.wallet,
    serverProviders.mail,
    serverProviders.phone,
  ]);
});

test('it selects only the permanent provider with no features enabled', () => {
  expect(collectProviders([])).toStrictEqual([serverProviders.always]);
});
