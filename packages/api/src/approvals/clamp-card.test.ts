import { expect, test } from 'bun:test';
import { cardLimits } from '@heynixie/contract';
import { clampCard } from './clamp-card.ts';

test('it cuts a long value to the limit and marks the cut', () => {
  const card = clampCard({
    sentence: 'Write a note',
    fields: [{ label: 'Text', value: 'x'.repeat(cardLimits.value + 50) }],
    approveLabel: 'Write note',
    drawnFrom: '',
  });

  expect(card.fields[0]?.value).toHaveLength(cardLimits.value);
  expect(card.fields[0]?.value.endsWith('…')).toBe(true);
});

test('it never leaves half of a two-unit character before the cut mark', () => {
  // The emoji's two UTF-16 units sit across the cut, one unit before the limit.
  const value = `${'x'.repeat(cardLimits.value - 2)}🌱tail`;

  const card = clampCard({
    sentence: 'Write a note',
    fields: [{ label: 'Text', value }],
    approveLabel: 'Write note',
    drawnFrom: '',
  });

  expect(card.fields[0]?.value).toBe(`${'x'.repeat(cardLimits.value - 2)}…`);
});

test('it keeps no more fields than the limit', () => {
  const fields = Array.from({ length: cardLimits.fields + 3 }, (_, index) => ({
    label: `Field ${index}`,
    value: 'v',
  }));

  expect(
    clampCard({ sentence: 's', fields, approveLabel: 'Go', drawnFrom: '' }).fields,
  ).toHaveLength(cardLimits.fields);
});

test('it leaves a card within the limits as it is, without the state it was drawn from', () => {
  const card = {
    sentence: 'Post',
    fields: [{ label: 'Message', value: 'Hi' }],
    approveLabel: 'Post',
  };

  expect(clampCard({ ...card, drawnFrom: 'present' })).toStrictEqual(card);
});
