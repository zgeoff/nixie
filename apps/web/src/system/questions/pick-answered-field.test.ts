import { expect, test } from 'bun:test';
import { pickAnsweredField } from './pick-answered-field.ts';

test.each([
  {
    title: 'the words you approved',
    drafts: { '["bed"]': 'Peas' },
    isApproved: true,
    value: 'Peas',
  },
  { title: 'its own words when you wrote none', drafts: {}, isApproved: true, value: 'Tomatoes' },
  {
    title: 'its own words when you approved nothing',
    drafts: { '["bed"]': 'Peas' },
    isApproved: false,
    value: 'Tomatoes',
  },
])('it shows $title', (row) => {
  const drafts = new Map(Object.entries(row.drafts));

  expect(
    pickAnsweredField(
      { label: 'Bed', value: 'Tomatoes', edit: { path: ['bed'], kind: 'text' } },
      drafts,
      row.isApproved,
    ),
  ).toStrictEqual({ label: 'Bed', value: row.value });
});

test.each([
  { title: 'what you sent in a form', isApproved: true, value: '12' },
  { title: 'no words of a form you did not send', isApproved: false, value: '' },
])('it shows $title', (row) => {
  expect(
    pickAnsweredField(
      { label: 'Code', edit: { path: ['code'], kind: 'text' } },
      new Map([['["code"]', '12']]),
      row.isApproved,
    ),
  ).toStrictEqual({ label: 'Code', value: row.value });
});
