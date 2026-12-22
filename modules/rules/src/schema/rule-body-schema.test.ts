import { expect, test } from 'bun:test';
import { ruleBodySchema } from './rule-body-schema.ts';

function setupTest() {
  return {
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
