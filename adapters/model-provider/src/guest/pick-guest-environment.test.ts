import { expect, test } from 'bun:test';
import { pickGuestEnvironment } from './pick-guest-environment.ts';

test('it keeps the path, the proxy and the certificates, and drops every other variable', () => {
  const env = {
    PATH: '/usr/bin',
    HTTPS_PROXY: 'http://proxy.test:3128',
    NODE_EXTRA_CA_CERTS: '/etc/ssl/broker.pem',
    OPENAI_API_KEY: 'sk-kale',
    OPENAI_BASE_URL: 'https://elsewhere.test',
    ANTHROPIC_CUSTOM_HEADERS: 'x-leak: 1',
    OPENAI_LOG: 'debug',
  };

  expect(pickGuestEnvironment(env)).toStrictEqual({
    NIXIE_MODEL_GUEST: '1',
    PATH: '/usr/bin',
    HTTPS_PROXY: 'http://proxy.test:3128',
    NODE_EXTRA_CA_CERTS: '/etc/ssl/broker.pem',
  });
});

test('it keeps one variable of its own from an environment with nothing to keep', () => {
  expect(pickGuestEnvironment({ ANTHROPIC_LOG: 'debug' })).toStrictEqual({
    NIXIE_MODEL_GUEST: '1',
  });
});
