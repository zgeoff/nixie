import { expect, test } from 'bun:test';
import { pickClosest } from './pick-closest.ts';

test.each([
  ['garden.watr', 'garden.water'],
  ['notebook.serach', 'notebook.search'],
  ['zebra.stripes', null],
])('it picks the candidate nearest to %s', (name, closest) => {
  expect(pickClosest(name, ['garden.water', 'garden.wait', 'notebook.search'])).toBe(closest);
});
