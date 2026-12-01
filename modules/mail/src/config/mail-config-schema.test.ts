import { expect, test } from 'bun:test';
import { mailConfigSchema } from './mail-config-schema';

test('it reads the address and takes the default poll interval', () => {
  const config = mailConfigSchema.parse({ address: 'assistant@nixie.example.org' });

  expect(config).toStrictEqual({
    address: 'assistant@nixie.example.org',
    host: 'memory',
    host_poll_interval: 30_000,
  });
});

test('it reads the fastmail host with its credential reference', () => {
  const config = mailConfigSchema.parse({
    address: 'assistant@nixie.example.org',
    host: 'fastmail',
    credential: 'deployment:fastmail',
  });

  expect(config).toStrictEqual({
    address: 'assistant@nixie.example.org',
    host: 'fastmail',
    credential: 'deployment:fastmail',
    host_poll_interval: 30_000,
  });
});

test('it reads the poll interval as a duration', () => {
  const config = mailConfigSchema.parse({
    address: 'assistant@nixie.example.org',
    host_poll_interval: '2m',
  });

  expect(config.host_poll_interval).toBe(120_000);
});

test.each([
  ['an address that is no address', { address: 'assistant' }],
  ['an interval that is no duration', { address: 'a@x.example.org', host_poll_interval: 'soon' }],
  ['the fastmail host with no credential', { address: 'a@x.example.org', host: 'fastmail' }],
  [
    'the memory host with a credential',
    { address: 'a@x.example.org', credential: 'deployment:fastmail' },
  ],
  [
    'a credential that is no reference',
    { address: 'a@x.example.org', host: 'fastmail', credential: 'fastmail-token' },
  ],
  [
    'a session URL that is not https',
    {
      address: 'a@x.example.org',
      host: 'fastmail',
      credential: 'deployment:fastmail',
      session_url: 'http://api.fastmail.example.org/jmap/session',
    },
  ],
  ['a key it does not know', { address: 'a@x.example.org', domain: 'x.example.org' }],
])('it refuses %s', (_name, config) => {
  expect(mailConfigSchema.safeParse(config).success).toBe(false);
});
