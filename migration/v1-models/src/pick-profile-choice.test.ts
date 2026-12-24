import { expect, test } from 'bun:test';
import { pickProfileChoice } from './pick-profile-choice.ts';

function setupTest() {
  return {
    profile: {
      api: 'anthropic-messages',
      base_url: 'https://api.anthropic.com',
      credential: 'deployment:orchard',
      model: 'orchard-large',
      effort: 'max',
      context_window: 200_000,
    },
  };
}

test('it picks the provider that has the address, with the hour that the profile caches for', () => {
  const ctx = setupTest();

  expect(pickProfileChoice({ ...ctx.profile, cache_ttl: '1h' })).toStrictEqual({
    kind: 'choice',
    provider: 'anthropic-key',
    choice: {
      provider: 'anthropic-key',
      model: 'orchard-large',
      effort: 'max',
      cacheFor: 'hour',
    },
  });
});

test('it keeps the provider that a profile pins behind OpenRouter', () => {
  const ctx = setupTest();

  const picked = pickProfileChoice({
    ...ctx.profile,
    base_url: 'https://openrouter.ai/api',
    provider_pin: 'orchard-eu',
  });

  expect(picked).toMatchObject({ provider: 'openrouter', choice: { upstream: 'orchard-eu' } });
});

test.each([
  ['an address of its own', { base_url: 'https://models.orchard.test/v1' }, /only the deployment/u],
  [
    "a provider's address with another provider's API",
    { api: 'openai-responses' },
    /^it runs at the address of anthropic-key, which doesn't answer its API there: choose a model in the app$/u,
  ],
  ['a pin at another provider', { provider_pin: 'orchard-eu' }, /only behind OpenRouter/u],
  ['a ChatGPT plan', { api: 'openai-responses', plan_login: true }, /ChatGPT plan/u],
  ['no model', { model: undefined }, /no model/u],
  ['a base_url that is no URL', { base_url: 'orchard' }, /not a URL/u],
])('it picks none for %s', (_name, change, detail) => {
  const ctx = setupTest();

  expect(pickProfileChoice({ ...ctx.profile, ...change })).toStrictEqual({
    kind: 'none',
    detail: expect.stringMatching(detail),
  });
});

test('it picks none for a profile that is not a map', () => {
  expect(pickProfileChoice('orchard')).toStrictEqual({
    kind: 'none',
    detail: 'the profile is not a map of settings',
  });
});
