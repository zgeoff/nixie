import { expect, test } from 'bun:test';
import type { EffectOverride } from '@heynixie/policy/rules';
import { renameSeedEffects } from './rename-seed-effects';

test('it moves a stored override of a renamed tool to the current name', () => {
  const renamed = renameSeedEffects(new Map([['web_fetch', { add: ['read'], remove: [] }]]));

  expect([...renamed.keys()]).toStrictEqual(['web.fetch']);
});

test('it keeps an override already under the current name over one under the old name', () => {
  const current: EffectOverride = { add: ['fetch'], remove: [] };

  const renamed = renameSeedEffects(
    new Map([
      ['web_fetch', { add: ['read'], remove: [] }],
      ['web.fetch', current],
    ]),
  );

  expect([...renamed]).toStrictEqual([['web.fetch', current]]);
});
