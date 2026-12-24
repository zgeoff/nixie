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
    parseEffect: (effect: string) =>
      ruleBodySchema.safeParse({ name: 'the orchard', ruling: 'allow', effects: [effect] }),
  };
}

test.each(['orchard.count_trees', 'orchard.getSoil_v2', 'orchard.*'])(
  'it accepts the effect %s, which can carry a name that a connected server chose',
  (effect) => {
    const ctx = setupTest();

    expect(ctx.parseEffect(effect).success).toBe(true);
  },
);

test.each(['Orchard.prune', 'orchard', 'orchard.prune trees', 'orchard.`prune`'])(
  'it refuses %j as an effect, which no operation can have',
  (effect) => {
    const ctx = setupTest();

    expect(ctx.parseEffect(effect).success).toBe(false);
  },
);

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
  { kind: 'origin', in: ['https://Shop.example:443'] },
  { kind: 'origin' },
])('it accepts the place %j', (place) => {
  const ctx = setupTest();

  expect(ctx.parsePlace(place).success).toBe(true);
});

test.each([
  ['a range on a host', { kind: 'host', in: ['nas.example'], within: '192.168.1.0/24' }],
  ['a range that is no network', { kind: 'origin', in: ['http://nas.example'], within: 'home' }],
])('it refuses %s, which no action could ever match', (_name, place) => {
  const ctx = setupTest();

  expect(ctx.parsePlace(place).success).toBe(false);
});
