import { expect, test } from 'bun:test';
import { renderLimitNotice } from './render-limit-notice.ts';

test.each([
  {
    meter: 'turns',
    name: 'Robin',
    goesOn: 'goes on only when Robin raises its limits.',
  },
  { meter: 'turns', name: null, goesOn: 'goes on only when you raise its limits.' },
  { meter: 'dollars', name: null, goesOn: 'goes on only when you raise its limits.' },
  {
    meter: 'unpriced',
    name: 'Robin',
    goesOn:
      'goes on once Robin raises its limits. If the model has no price, Robin must also choose one with a known price.',
  },
  {
    meter: 'unpriced',
    name: null,
    goesOn:
      'goes on once you raise its limits. If the model has no price, you must also choose one with a known price.',
  },
  {
    meter: 'no-price',
    name: 'Robin',
    goesOn: 'goes on once Robin chooses a model with a known price.',
  },
  { meter: 'no-price', name: null, goesOn: 'goes on once you choose a model with a known price.' },
  { meter: 'limits-damaged', name: 'Robin', goesOn: 'goes on once Robin sets them again.' },
  { meter: 'limits-damaged', name: null, goesOn: 'goes on once you set them again.' },
] as const)('it says what lets a run held at $meter go on, to a reader with $name', (row) => {
  const notice = renderLimitNotice(
    { name: 'Sow', meter: row.meter, usedTurns: 3, limitTurns: 3, failure: null },
    row.name,
  );

  expect(notice).toContain(row.goesOn);
});
