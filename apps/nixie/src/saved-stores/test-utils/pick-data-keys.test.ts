import { expect, test } from 'bun:test';
import { pickDataKeys } from './pick-data-keys.ts';

test("it gives a feature's own event every path of the feature", () => {
  const paths = ['payload.input.**', 'input.beds'];
  const event = { kind: 'garden.planted', clear: {} };

  expect(pickDataKeys(event, new Map([['garden', paths]]))).toStrictEqual(paths);
});

test('it gives the start of a call only the input paths of the feature called', () => {
  const event = { kind: 'kernel.action-started', clear: { operation: 'garden.plant' } };

  const dataKeys = new Map([
    ['garden', ['payload.input.**', 'input.beds']],
    ['kernel', ['payload.actor']],
  ]);

  expect(pickDataKeys(event, dataKeys)).toStrictEqual(['payload.input.beds']);
});

test("it gives any other kernel event the kernel's paths", () => {
  const event = { kind: 'kernel.held', clear: { operation: 'garden.plant' } };

  const dataKeys = new Map([
    ['garden', ['input.beds']],
    ['kernel', ['payload.actor']],
  ]);

  expect(pickDataKeys(event, dataKeys)).toStrictEqual(['payload.actor']);
});

test('it gives none for a feature that names none', () => {
  expect(pickDataKeys({ kind: 'garden.planted', clear: {} }, new Map())).toStrictEqual([]);
});
