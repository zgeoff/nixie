import { expect, test } from 'bun:test';
import { parseNoteContent } from './parse-note-content';

test('it keeps a checklist with its sections, details and checked items, and the date to retire on', () => {
  const parsed = parseNoteContent(
    {
      title: 'Spring jobs',
      body: [
        { text: 'Lime the soil', section: 'Soil', checked: true },
        { text: 'Order seed', note: 'Kale', checked: false },
      ],
      tags: ['spring'],
    },
    { isPrivate: true, retireAtMs: 1_900_000_000_000, atMs: 1_800_000_000_000 },
  );

  expect(parsed).toStrictEqual({
    kind: 'picked',
    content: {
      title: 'Spring jobs',
      body: null,
      checklist: [
        { text: 'Lime the soil', detail: null, section: 'Soil', isChecked: true },
        { text: 'Order seed', detail: 'Kale', section: null, isChecked: false },
      ],
      tags: ['spring'],
      isPrivate: true,
      retire: { atMs: 1_900_000_000_000, setAtMs: 1_800_000_000_000 },
    },
  });
});

test('it keeps a text as v1 wrote it, with no date', () => {
  const parsed = parseNoteContent(
    { title: 'Beds', body: 'Sow beans.', tags: [] },
    { isPrivate: false, retireAtMs: undefined, atMs: 1_800_000_000_000 },
  );

  expect(parsed).toStrictEqual({
    kind: 'picked',
    content: {
      title: 'Beds',
      body: 'Sow beans.',
      checklist: null,
      tags: [],
      isPrivate: false,
      retire: null,
    },
  });
});

test.each([
  [{ title: ' ', body: 'x', tags: [] }, undefined],
  [{ title: 'Beds', body: 7, tags: [] }, undefined],
  [{ title: 'Beds', body: [{ text: 'Sow' }], tags: [] }, undefined],
  [{ title: 'Beds', body: 'x', tags: [''] }, undefined],
  [{ title: 'Beds', body: 'x', tags: [] }, 'soon'],
])('it refuses %j retiring at %p', (fields, retireAtMs) => {
  const parsed = parseNoteContent(fields, { isPrivate: false, retireAtMs, atMs: 1 });

  expect(parsed).toMatchObject({ kind: 'refused', code: 'note-version-unreadable' });
});
