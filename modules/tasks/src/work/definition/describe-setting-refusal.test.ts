import { expect, test } from 'bun:test';
import { describeSettingRefusal } from './describe-setting-refusal.ts';
import type { SettingRefusal } from './setting-refusal.ts';

test.each<[SettingRefusal, string]>([
  [{ kind: 'unknown-model', models: [] }, 'There is no model for tasks yet.'],
  [
    {
      kind: 'unknown-model',
      models: [
        { name: 'Quick', about: 'short work' },
        { name: 'Careful', about: 'slow work' },
      ],
    },
    'Pick one of the models for tasks: Quick (short work), Careful (slow work).',
  ],
  [
    { kind: 'unknown-skills', unknown: ['weeding'], skills: ['pruning', 'sowing'] },
    'There is no skill named weeding. A task may have: pruning, sowing.',
  ],
  [
    { kind: 'unknown-skills', unknown: ['weeding'], skills: [] },
    'There is no skill named weeding. There is none that a task may have.',
  ],
  [
    { kind: 'unknown-accounts', unknown: ['Green box'], accounts: ['Red box', 'Blue box'] },
    'There is no account Green box that this task may be given. A task may have: Red box, Blue box.',
  ],
  [
    { kind: 'unknown-accounts', unknown: ['Green box'], accounts: [] },
    'There is no account Green box that this task may be given. There is none that a task may have.',
  ],
])('it describes %j', (refusal, sentence) => {
  expect(describeSettingRefusal(refusal)).toBe(sentence);
});
