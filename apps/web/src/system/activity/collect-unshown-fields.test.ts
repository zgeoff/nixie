import { expect, test } from 'bun:test';
import { collectUnshownFields } from './collect-unshown-fields.ts';

test.each([
  {
    name: 'a value that nothing on the row says',
    value: 'https://push.garden.test',
    shown: { sentence: 'Send one of your browsers a notification', values: [{ browserID: 'b1' }] },
  },
  {
    name: 'a site when the sentence names only a page on it',
    value: 'https://seeds.test',
    shown: { sentence: 'Read https://seeds.test/peas', values: [] },
  },
  {
    name: 'a site when the sentence names only another port of it',
    value: 'https://seeds.test',
    shown: { sentence: 'Read https://seeds.test:8443', values: [] },
  },
  {
    name: 'a site that a longer text of the input quotes',
    value: 'https://post.test',
    shown: { sentence: 'Send a letter', values: [{ text: 'See https://post.test for more.' }] },
  },
  {
    name: 'a word that the sentence holds only inside another',
    value: 'pea',
    shown: { sentence: 'Sow the peanuts', values: [] },
  },
])('it keeps $name', (row) => {
  const field = { label: 'Contacts', value: row.value };

  expect(collectUnshownFields([field], row.shown)).toStrictEqual([field]);
});

test.each([
  {
    name: 'a value that the sentence quotes',
    value: 'North bed',
    shown: { sentence: 'Water “North bed”.', values: [] },
  },
  {
    name: 'a text of the input',
    value: 'Two rows of peas',
    shown: { sentence: 'Sow a bed', values: [{ plan: { note: 'Two rows of peas\n' } }] },
  },
  {
    name: 'a number that the label names',
    value: '3',
    shown: { sentence: 'Sow a bed', values: [{ rows: 3 }] },
  },
  {
    name: 'a yes or no that the label names',
    value: 'true',
    shown: { sentence: 'Sow a bed', values: [{ rows: true }] },
  },
  {
    name: 'an object of the input written as JSON',
    value: '{"peas":3}',
    shown: { sentence: 'Sow a bed', values: [{ plan: { peas: 3 } }] },
  },
  {
    name: 'a list of numbers of the input written as JSON',
    value: '[3,4]',
    shown: { sentence: 'Sow a bed', values: [{ plan: [3, 4] }] },
  },
  {
    name: 'a list of the input written as one line',
    value: 'robin@garden.test, wren@garden.test',
    shown: {
      sentence: 'Send a letter',
      values: [{ to: ['robin@garden.test', 'wren@garden.test'] }],
    },
  },
  {
    name: 'a text of the result',
    value: 'Bed 4',
    shown: { sentence: 'Sow a bed', values: [{}, { bed: 'Bed 4' }] },
  },
])('it leaves out $name', (row) => {
  expect(collectUnshownFields([{ label: 'Rows', value: row.value }], row.shown)).toStrictEqual([]);
});

test.each(['Links that go', 'Versions that go'])(
  'it keeps the number of %p when a field with another meaning equals it',
  (label) => {
    const field = { label, value: '3' };

    expect(
      collectUnshownFields([field], { sentence: 'Forget a bed', values: [{ version: 3 }] }),
    ).toStrictEqual([field]);
  },
);

test('it keeps each of several lines with one label', () => {
  const fields = [
    { label: 'Contacts', value: 'https://seeds.test' },
    { label: 'Contacts', value: 'https://bulbs.test' },
  ];

  expect(collectUnshownFields(fields, { sentence: 'Order bulbs', values: [] })).toStrictEqual(
    fields,
  );
});
