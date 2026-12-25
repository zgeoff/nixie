import { expect, test } from 'bun:test';
import { pickSettingEffects } from './pick-setting-effects.ts';

test.each([
  { title: 'a new task without own notes', before: null, ownNotes: false, effects: [] },
  {
    title: 'a new task with own notes',
    before: null,
    ownNotes: true,
    effects: ['tasks.give-own-note'],
  },
  {
    title: 'a task that gets own notes',
    before: { ownNotes: false },
    ownNotes: true,
    effects: ['tasks.give-own-note'],
  },
  { title: 'a task that had them', before: { ownNotes: true }, ownNotes: true, effects: [] },
])('it finds $effects in $title', (row) => {
  const effects = pickSettingEffects(row.before, { ownNotes: row.ownNotes });

  expect(effects).toHaveLength(row.effects.length);
  expect(effects.join(' ')).toBe(row.effects.join(' '));
});
