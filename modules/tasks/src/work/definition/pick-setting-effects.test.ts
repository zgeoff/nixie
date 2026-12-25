import { expect, test } from 'bun:test';
import { pickSettingEffects } from './pick-setting-effects.ts';

test.each([
  {
    title: 'a new task with nothing marked',
    before: null,
    model: 'heron',
    ownNotes: false,
    count: 0,
  },
  {
    title: 'a new task on a marked model',
    before: null,
    model: 'stork',
    ownNotes: false,
    count: 1,
  },
  { title: 'a new task with own notes', before: null, model: null, ownNotes: true, count: 1 },
  { title: 'a new task with both', before: null, model: 'stork', ownNotes: true, count: 2 },
  {
    title: 'a task that had both',
    before: { model: 'stork', ownNotes: true },
    model: 'stork',
    ownNotes: true,
    count: 0,
  },
  {
    title: 'a task that moves to a marked model',
    before: { model: 'heron', ownNotes: false },
    model: 'stork',
    ownNotes: false,
    count: 1,
  },
])('it asks for each thing newly given to $title', (row) => {
  const effects = pickSettingEffects(row.before, { model: row.model, ownNotes: row.ownNotes }, [
    { name: 'heron', about: 'Quick.', asksFirst: false },
    { name: 'stork', about: 'Slow and dear.', asksFirst: true },
  ]);

  expect(effects).toHaveLength(row.count);
});
