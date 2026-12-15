import { expect, test } from 'bun:test';
import type { LeveledPlace } from './build-place-rules';
import { buildPlaceRules } from './build-place-rules';
import { listPlaceActEffects } from './list-place-act-effects';

function setupTest() {
  return {
    library: { kind: 'site', domain: 'library.example.org', subdomains: false } as const,
    private: { kind: 'site', domain: 'private.example.org', subdomains: false } as const,
    wide: { kind: 'site', domain: 'example.org', subdomains: true } as const,
    sam: { kind: 'address', address: 'sam@example.com' } as const,
    readRule: (places: readonly LeveledPlace[], id: string) =>
      buildPlaceRules(places).find((built) => built.id === id)?.rule,
  };
}

test('#buildPlaceRules writes a blocked place as a deny rule with only its destinations', () => {
  const ctx = setupTest();
  const rule = ctx.readRule([{ key: ctx.library, level: 'blocked' }], 'place-blocked');

  expect(rule).toMatchObject({ outcome: 'deny', destinations: ['library.example.org'] });
  expect(rule).not.toHaveProperty('effects');
});

test('#buildPlaceRules lists a place at read in place-read, for reading effects only', () => {
  const ctx = setupTest();
  const rule = ctx.readRule([{ key: ctx.library, level: 'read' }], 'place-read');

  expect(rule).toMatchObject({
    outcome: 'allow',
    effects: ['read', 'fetch'],
    destinations: ['library.example.org'],
  });
});

test('#buildPlaceRules lists a place at act in place-read and in place-act, which keeps @owner', () => {
  const ctx = setupTest();
  const places: readonly LeveledPlace[] = [{ key: ctx.library, level: 'act' }];

  expect([
    ctx.readRule(places, 'place-read')?.destinations,
    ctx.readRule(places, 'place-act')?.destinations,
  ]).toStrictEqual([['library.example.org'], ['@owner', 'library.example.org']]);
});

test('#buildPlaceRules lets place-act cover every effect but a purchase, an origin, an account and an install', () => {
  const ctx = setupTest();
  const effects = ctx.readRule([], 'place-act')?.effects ?? [];

  expect(effects).toStrictEqual([...listPlaceActEffects()]);

  const never = new Set(['spend', 'account_origin', 'account_create', 'install_package', 'note']);

  expect(effects.filter((effect) => never.has(effect))).toStrictEqual([]);
});

test('#buildPlaceRules writes place-act with @owner even when no place is at act', () => {
  const ctx = setupTest();

  expect(ctx.readRule([], 'place-act')?.destinations).toStrictEqual(['@owner']);
});

test('#buildPlaceRules gives a place at known or self no rule of its own', () => {
  const ctx = setupTest();

  const rules = buildPlaceRules([
    { key: ctx.library, level: 'known' },
    { key: ctx.sam, level: 'self' },
  ]);

  expect(rules.map((built) => built.id)).toStrictEqual(['place-act', 'place-act-personal']);
});

test('#buildPlaceRules keeps an address, a number and a handle in the personal rules', () => {
  const ctx = setupTest();

  const rules = buildPlaceRules([
    { key: ctx.sam, level: 'act' },
    { key: { kind: 'phone', e164: '+61455501234' }, level: 'read' },
    { key: ctx.library, level: 'act' },
  ]);

  expect(rules.map((built) => [built.id, built.rule.destinations])).toStrictEqual([
    ['place-read', ['library.example.org']],
    ['place-act', ['@owner', 'library.example.org']],
    ['place-read-personal', ['sam@example.com', '+61455501234']],
    ['place-act-personal', ['@owner', 'sam@example.com']],
  ]);
});

test('#buildPlaceRules writes a mail domain with the star that the text matcher reads', () => {
  const ctx = setupTest();

  const rule = ctx.readRule(
    [{ key: { kind: 'mail_domain', domain: 'acme.example', subdomains: true }, level: 'read' }],
    'place-read',
  );

  expect(rule?.destinations).toStrictEqual(['*@*.acme.example']);
});

test.each([
  {
    title: 'a place at read inside a place at act',
    narrow: 'read',
    broad: 'act',
    gained: 'writes',
  },
  {
    title: 'a place at known inside a place at read',
    narrow: 'known',
    broad: 'read',
    gained: 'reads',
  },
  { title: 'a place at known inside a place at act', narrow: 'known', broad: 'act', gained: 'all' },
] as const)(
  '#buildPlaceRules asks for the effects that a broader place gains for $title',
  (row) => {
    const ctx = setupTest();
    const allEffects = listPlaceActEffects();

    const effects = {
      writes: allEffects.filter((effect) => effect !== 'read' && effect !== 'fetch'),
      reads: ['read', 'fetch'],
      all: allEffects,
    }[row.gained];

    const rule = ctx.readRule(
      [
        { key: ctx.wide, level: row.broad },
        { key: ctx.private, level: row.narrow },
      ],
      'place-limits',
    );

    expect(rule).toMatchObject({ outcome: 'ask', effects, destinations: ['private.example.org'] });
  },
);

test('#buildPlaceRules writes no limit for a place at a level as high as the place that covers it', () => {
  const ctx = setupTest();

  const rules = buildPlaceRules([
    { key: ctx.wide, level: 'act' },
    { key: ctx.private, level: 'act' },
  ]);

  expect(rules.map((built) => built.id)).not.toContain('place-limits');
});

test('#buildPlaceRules writes no limit for a place that no other place covers', () => {
  const ctx = setupTest();

  const rules = buildPlaceRules([
    { key: ctx.library, level: 'read' },
    { key: { kind: 'site', domain: 'elsewhere.test', subdomains: false }, level: 'act' },
  ]);

  expect(rules.map((built) => built.id)).not.toContain('place-limits');
});
