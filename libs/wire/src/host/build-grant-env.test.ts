import { expect, test } from 'bun:test';
import { buildGrantEnv } from './build-grant-env';

test.each([
  ['bearer', { ANTHROPIC_AUTH_TOKEN: 'nixie-broker-placeholder' }],
  ['x-api-key', { ANTHROPIC_API_KEY: 'nixie-broker-placeholder' }],
] as const)(
  '#buildGrantEnv puts the placeholder in the variable a %s credential uses',
  (header, env) => {
    expect(buildGrantEnv(header)).toStrictEqual(env);
  },
);
