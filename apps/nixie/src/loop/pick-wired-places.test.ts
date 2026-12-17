import { expect, test } from 'bun:test';
import { pickWiredPlaces } from './pick-wired-places.ts';

test('it marks a place wired when the reach holds one of its operations', () => {
  expect(pickWiredPlaces(['skills.read', 'time.now'])).toStrictEqual({
    memory: false,
    reminders: false,
    skills: true,
    notebook: false,
    tasks: false,
  });
});

test('it leaves a place unwired when only a feature with a longer name shares its prefix', () => {
  expect(pickWiredPlaces(['memory-extra.read', 'tasksets.list'])).toStrictEqual({
    memory: false,
    reminders: false,
    skills: false,
    notebook: false,
    tasks: false,
  });
});
