import { expect, test } from 'bun:test';
import { collectNixieEnv } from './collect-nixie-env.ts';

test("it keeps nixie's settings and leaves out the way through a credential broker", () => {
  const env = collectNixieEnv({
    NIXIE_PORT: '8081',
    HTTPS_PROXY: 'http://broker.example:3128',
    NO_PROXY: 'localhost',
    NODE_EXTRA_CA_CERTS: '/etc/orchard/ca.pem',
  });

  expect(env).toStrictEqual({ NIXIE_PORT: '8081' });
});
