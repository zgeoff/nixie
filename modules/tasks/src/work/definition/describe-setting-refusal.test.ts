import { expect, test } from 'bun:test';
import { describeSettingRefusal } from './describe-setting-refusal.ts';
import type { SettingRefusal } from './setting-refusal.ts';

test.each<[SettingRefusal, string]>([
  [
    { kind: 'over-limit', limit: 'turns', max: 9 },
    'The limit of a task is at most 9 turns, so nothing was done. Ask for a lower one, or leave it out.',
  ],
  [
    { kind: 'over-limit', limit: 'dollars', max: 2 },
    'The limit of a task is at most $2, so nothing was done. Ask for a lower one, or leave it out.',
  ],
  [{ kind: 'unknown-model', models: [] }, 'There is no model for tasks yet.'],
  [
    {
      kind: 'unknown-model',
      models: [
        { name: 'Quick', about: 'short work' },
        { name: 'Careful', about: 'slow work' },
      ],
    },
    'Pick one of the models for tasks: Quick, Careful.',
  ],
])('it describes %j', (refusal, sentence) => {
  expect(describeSettingRefusal(refusal)).toBe(sentence);
});
