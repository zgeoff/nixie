import { expect, test } from 'bun:test';
import { skillsConfigSchema } from './skills-config-schema';

test('it gives the catalog 2% of the context window and the checker 20 s by default', () => {
  expect(skillsConfigSchema.parse({})).toStrictEqual({
    catalogShare: 0.02,
    checkerTimeoutMs: 20_000,
  });
});

test('it reads a catalog share the deployment sets', () => {
  expect(skillsConfigSchema.parse({ catalog_share: 0.05 })).toStrictEqual({
    catalogShare: 0.05,
    checkerTimeoutMs: 20_000,
  });
});

test('it reads a checker timeout the deployment sets', () => {
  expect(skillsConfigSchema.parse({ checker_timeout_ms: 45_000 })).toStrictEqual({
    catalogShare: 0.02,
    checkerTimeoutMs: 45_000,
  });
});

test('it refuses a checker timeout of 0', () => {
  const result = skillsConfigSchema.safeParse({ checker_timeout_ms: 0 });

  expect(result.error?.issues).toPartiallyContain({ path: ['checker_timeout_ms'] });
});

test('it refuses a catalog share of 0', () => {
  const result = skillsConfigSchema.safeParse({ catalog_share: 0 });

  expect(result.error?.issues).toPartiallyContain({ path: ['catalog_share'] });
});

test('it refuses a catalog share past half the window', () => {
  const result = skillsConfigSchema.safeParse({ catalog_share: 0.6 });

  expect(result.error?.issues).toPartiallyContain({ path: ['catalog_share'] });
});

test('it refuses an unknown key', () => {
  const result = skillsConfigSchema.safeParse({ catalog_shares: 0.05 });

  expect(result.error?.issues).toPartiallyContain({ path: [] });
});
