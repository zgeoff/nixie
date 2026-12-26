import { expect, test } from 'bun:test';
import type { WebModule } from '../modules/types.ts';
import { pickSubjectNamer } from './pick-subject-namer.ts';

test('it picks the module that names the subject type', () => {
  const beds = {
    types: ['garden.bed'],
    name: () => Promise.resolve('the tomato bed'),
  } satisfies WebModule<'garden'>['subjects'];

  expect(
    pickSubjectNamer([{ name: 'shed' }, { name: 'garden', subjects: beds }], {
      type: 'garden.bed',
      id: 'bed-1',
    }),
  ).toBe(beds);
});

test('it picks none when no module in the build names the type', () => {
  expect(
    pickSubjectNamer(
      [{ name: 'garden', subjects: { types: ['garden.bed'], name: () => Promise.resolve(null) } }],
      { type: 'shed.tool', id: 'tool-1' },
    ),
  ).toBeNull();
});
