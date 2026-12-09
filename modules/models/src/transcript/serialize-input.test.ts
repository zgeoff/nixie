import { expect, test } from 'bun:test';
import { serializeInput } from './serialize-input';

test('it sorts the keys of each object at every depth', () => {
  expect(serializeInput({ zeta: { beta: 1, alpha: [{ y: 2, x: 1 }] }, alpha: 'a' })).toBe(
    '{"alpha":"a","zeta":{"alpha":[{"x":1,"y":2}],"beta":1}}',
  );
});

test('it sorts a key that reads as a whole number with the other keys', () => {
  expect(serializeInput({ '2': 'a', '10': 'b', beta: 'c' })).toBe('{"10":"b","2":"a","beta":"c"}');
});

test('it writes null for a hole in an array', () => {
  // oxlint-disable-next-line no-sparse-arrays -- the hole is the case under test
  expect(serializeInput([1, , 3])).toBe('[1,null,3]');
});

test('it writes no whitespace', () => {
  expect(serializeInput({ text: 'two words', list: [1, 2], nested: { key: 'v' } })).toBe(
    '{"list":[1,2],"nested":{"key":"v"},"text":"two words"}',
  );
});

test('it leaves out a key whose value is undefined', () => {
  expect(serializeInput({ kept: 1, dropped: undefined })).toBe('{"kept":1}');
});

test('it writes equal text for equal objects whose keys were added in different orders', () => {
  expect(serializeInput({ role: 'user', content: [] })).toBe(
    serializeInput({ content: [], role: 'user' }),
  );
});
