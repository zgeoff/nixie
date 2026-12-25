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
    name: 'a number of the input',
    value: '3',
    shown: { sentence: 'Sow some rows', values: [{ rows: 3 }] },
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
  expect(collectUnshownFields([{ label: 'Line', value: row.value }], row.shown)).toStrictEqual([]);
});

test('it keeps each of several lines with one label', () => {
  const fields = [
    { label: 'Contacts', value: 'https://seeds.test' },
    { label: 'Contacts', value: 'https://bulbs.test' },
  ];

  expect(collectUnshownFields(fields, { sentence: 'Order bulbs', values: [] })).toStrictEqual(
    fields,
  );
});
