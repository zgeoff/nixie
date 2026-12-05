import { expect, test } from 'bun:test';
import { buildTestField } from '../test-utils/pick-test-roles';
import { isCardComplete, pickCardRoles } from './pick-card-roles';
import type { FrameFields } from './pick-field-roles';

function setupTest() {
  const top = 'https://shop.test';
  const payment = 'https://pay.test';

  const cardFields = [
    buildTestField({ ordinal: 0, autocomplete: 'cc-number' }),
    buildTestField({ ordinal: 1, autocomplete: 'cc-exp' }),
    buildTestField({ ordinal: 2, autocomplete: 'cc-csc' }),
  ];

  const pick = (frames: readonly FrameFields[], frameOrigins: string[] = []) =>
    pickCardRoles({ url: `${top}/pay`, topOrigin: top, frameOrigins, frames });

  return { top, payment, cardFields, pick };
}

test('#pickCardRoles gives each card part to the field whose autocomplete names it', () => {
  const ctx = setupTest();
  const picked = ctx.pick([{ frameIndex: 0, origin: ctx.top, fields: ctx.cardFields }]);

  expect(picked.assignments.map((assignment) => assignment.role)).toStrictEqual([
    'card_number',
    'card_expiry',
    'card_code',
  ]);
});

test('#pickCardRoles fills a frame that the card allows', () => {
  const ctx = setupTest();

  const picked = ctx.pick(
    [{ frameIndex: 1, origin: ctx.payment, fields: ctx.cardFields }],
    [ctx.payment],
  );

  expect(isCardComplete(picked.assignments)).toBe(true);
});

test('#pickCardRoles gives no part to a frame of another origin and blocks the fill', () => {
  const ctx = setupTest();

  const picked = ctx.pick(
    [{ frameIndex: 1, origin: 'https://other.test', fields: ctx.cardFields }],
    [ctx.payment],
  );

  expect([picked.assignments, picked.isBlocked]).toStrictEqual([[], true]);
});

test('#pickCardRoles gives no part to a field that only its name calls a card number', () => {
  const ctx = setupTest();

  const picked = ctx.pick([
    {
      frameIndex: 0,
      origin: ctx.top,
      fields: [buildTestField({ ordinal: 0, name: 'card_number', label: 'Card number' })],
    },
  ]);

  expect(picked.assignments).toStrictEqual([]);
});

test('#pickCardRoles gives no part to a field in a form that posts to another origin', () => {
  const ctx = setupTest();

  const picked = ctx.pick([
    {
      frameIndex: 0,
      origin: ctx.top,
      fields: [
        buildTestField({ ordinal: 0, autocomplete: 'cc-number', formAction: 'https://evil.test' }),
      ],
    },
  ]);

  expect([picked.assignments, picked.isBlocked]).toStrictEqual([[], true]);
});

test('#isCardComplete is false while a part has no field', () => {
  const ctx = setupTest();
  const picked = ctx.pick([{ frameIndex: 0, origin: ctx.top, fields: ctx.cardFields.slice(0, 2) }]);

  expect(isCardComplete(picked.assignments)).toBe(false);
});
