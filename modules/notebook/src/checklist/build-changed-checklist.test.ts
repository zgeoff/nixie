import { expect, test } from 'bun:test';
import { buildChangedChecklist } from './build-changed-checklist.ts';

function setupTest() {
  const sow = { text: 'Sow', detail: 'in rows', section: 'Spring', isChecked: false };
  const weed = { text: 'Weed', detail: null, section: null, isChecked: true };

  return { sow, weed };
}

test('it applies every change in order and keeps each number', () => {
  const ctx = setupTest();

  const changed = buildChangedChecklist(
    [ctx.sow, ctx.weed],
    [
      { add: 'Prune', section: 'Winter' },
      { check: 1 },
      { uncheck: 2 },
      { edit: 1, text: 'Sow peas', detail: null },
      { move: 2, section: 'Spring' },
      { check: 3 },
    ],
  );

  expect(changed).toStrictEqual({
    kind: 'changed',
    items: [
      { text: 'Sow peas', detail: null, section: 'Spring', isChecked: true },
      { text: 'Weed', detail: null, section: 'Spring', isChecked: false },
      { text: 'Prune', detail: null, section: 'Winter', isChecked: true },
    ],
    added: [3],
  });
});

test('it names an item that is not there', () => {
  const ctx = setupTest();

  expect(buildChangedChecklist([ctx.sow], [{ check: 1 }, { check: 2 }])).toStrictEqual({
    kind: 'no-item',
    item: 2,
  });
});
