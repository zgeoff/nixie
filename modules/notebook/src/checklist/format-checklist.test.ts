import { expect, test } from 'bun:test';
import { formatChecklist } from './format-checklist.ts';

function setupTest() {
  const items = [
    { text: 'Order trays', detail: null, section: 'Spring', isChecked: true },
    { text: 'Weed', detail: 'by hand', section: null, isChecked: false },
    { text: 'Mend the vent', detail: null, section: 'Spring', isChecked: false },
  ];

  return { items };
}

test('it groups the items under their sections and keeps their numbers', () => {
  const ctx = setupTest();

  expect(formatChecklist(ctx.items, { includesChecked: true })).toBe(
    '- [ ] 2. Weed\n  by hand\n\n## Spring\n- [x] 1. Order trays\n- [ ] 3. Mend the vent',
  );
});

test('it leaves the checked items out, and a section with no other', () => {
  const ctx = setupTest();

  expect(
    formatChecklist(
      [
        ...ctx.items,
        { ...ctx.items[0], section: 'Done', text: 'x', detail: null, isChecked: true },
      ],
      {
        includesChecked: false,
      },
    ),
  ).toBe('- [ ] 2. Weed\n  by hand\n\n## Spring\n- [ ] 3. Mend the vent');
});

test('it leaves a gap for a removed item even when checked items are included', () => {
  const items = [
    { text: 'Pack a map', detail: null, section: null, isChecked: true },
    { text: '', detail: null, section: null, isChecked: false, isRemoved: true as const },
    { text: 'Pack a bottle', detail: null, section: null, isChecked: false },
  ];

  expect(formatChecklist(items, { includesChecked: true })).toBe(
    '- [x] 1. Pack a map\n- [ ] 3. Pack a bottle',
  );
});
