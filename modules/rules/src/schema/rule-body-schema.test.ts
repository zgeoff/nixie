import { expect, test } from 'bun:test';
import { ruleBodySchema } from './rule-body-schema.ts';

function setupTest() {
  return {
    parsePlace: (place: Readonly<Record<string, unknown>>) =>
      ruleBodySchema.safeParse({
        name: 'the model at home',
        ruling: 'allow',
        impact: { destinations: [place] },
      }),
    parseKind: (kind: string) =>
      ruleBodySchema.safeParse({
        name: 'post anywhere',
        ruling: 'allow',
        impact: { destinations: [{ kind }] },
      }),
  };
}

test.each(['email', 'host', 'service', 'web-page', 'ipv6'])(
  'it accepts a place of the kind %s',
  (kind) => {
    const ctx = setupTest();

    expect(ctx.parseKind(kind).success).toBe(true);
  },
);

test.each([
  'web page, but only one you saved',
  'email when you asked',
  'Email',
  '`email`',
  'email\nonce',
  '-',
  '',
])('it refuses %j as a kind of place, because a card prints the kind as plain words', (kind) => {
  const ctx = setupTest();

  expect(ctx.parseKind(kind).success).toBe(false);
});

test.each([
  { kind: 'origin', in: ['http://192.168.1.20:11434'], within: '192.168.1.20/32' },
  { kind: 'origin', in: ['https://*.shop.example:8443'] },
  { kind: 'origin', in: ['@known'] },
  { kind: 'origin' },
])('it accepts the place %j', (place) => {
  const ctx = setupTest();

  expect(ctx.parsePlace(place).success).toBe(true);
});

test.each([
  ['a range on a host', { kind: 'host', in: ['nas.example'], within: '192.168.1.0/24' }],
  ['a range that is no network', { kind: 'origin', in: ['http://nas.example'], within: 'home' }],
  ['an origin with a path', { kind: 'origin', in: ['https://shop.example/pay'] }],
  ['an origin with its usual port', { kind: 'origin', in: ['https://shop.example:443'] }],
  ['an origin with no scheme', { kind: 'origin', in: ['shop.example:8443'] }],
])('it refuses %s, which no action could ever match', (_name, place) => {
  const ctx = setupTest();

  expect(ctx.parsePlace(place).success).toBe(false);
});
