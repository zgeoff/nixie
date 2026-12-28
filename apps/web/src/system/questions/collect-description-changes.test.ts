import { expect, test } from 'bun:test';
import { collectDescriptionChanges } from './collect-description-changes.ts';

test('it leaves erased file facts and points out of the earlier drawing too', () => {
  const field = { label: 'Screen', file: { type: 'files.file', id: 'file-1' } } as const;
  const facts = { name: 'screen.png', type: 'image/png' };

  const changes = collectDescriptionChanges(
    { sentence: 'Click', fields: [{ ...field, facts, point: { x: 0.5, y: 0.2 } }] },
    { sentence: 'Click', fields: [field] },
  );

  expect(changes).toStrictEqual([]);
});

test('it gives each line that changed, was added or went, with what it read before and after', () => {
  const changes = collectDescriptionChanges(
    {
      sentence: 'Water the tomato bed',
      fields: [
        { label: 'Bed', value: 'Tomatoes' },
        { label: 'Litres', value: '10' },
        { label: 'Tank', value: 'North' },
      ],
    },
    {
      sentence: 'Water the tomato bed twice',
      fields: [
        { label: 'Bed', value: 'Tomatoes' },
        { label: 'Litres', value: '40' },
        { label: 'Hose', value: 'Green' },
      ],
    },
  );

  expect(changes).toStrictEqual([
    {
      label: 'What it does',
      before: 'Water the tomato bed',
      after: 'Water the tomato bed twice',
    },
    { label: 'Litres', before: '10', after: '40' },
    { label: 'Hose', before: null, after: 'Green' },
    { label: 'Tank', before: 'North', after: null },
  ]);
});

test('it says that a new line with only a form is a box to fill in', () => {
  const changes = collectDescriptionChanges(
    { sentence: 'Open the gate', fields: [] },
    {
      sentence: 'Open the gate',
      fields: [{ label: 'Code', edit: { path: ['code'], kind: 'text' } }],
    },
  );

  expect(changes).toStrictEqual([{ label: 'Code', before: null, after: 'a box to fill in' }]);
});

test('it pairs the lines that share a label by their order', () => {
  const changes = collectDescriptionChanges(
    {
      sentence: 'Order seeds',
      fields: [
        { label: 'Seed', value: 'Peas' },
        { label: 'Seed', value: 'Beans' },
      ],
    },
    {
      sentence: 'Order seeds',
      fields: [
        { label: 'Seed', value: 'Peas' },
        { label: 'Seed', value: 'Leeks' },
      ],
    },
  );

  expect(changes).toStrictEqual([{ label: 'Seed', before: 'Beans', after: 'Leeks' }]);
});
