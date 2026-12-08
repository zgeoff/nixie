import { expect, test } from 'bun:test';
import { buildTestField } from '../test-utils/pick-test-roles';
import { isCardComplete, pickCardRoles } from './pick-card-roles';
import type { FrameFields, RawField } from './pick-field-roles';

function setupTest() {
  const top = 'https://shop.test';
  const payment = 'https://pay.test';
  const numberField = buildTestField({ ordinal: 0, autocomplete: 'cc-number' });
  const expiryField = buildTestField({ ordinal: 1, autocomplete: 'cc-exp' });
  const codeField = buildTestField({ ordinal: 2, autocomplete: 'cc-csc' });
  const cardFields = [numberField, expiryField, codeField];

  const topFrame = (fields: RawField[]): FrameFields => ({
    frameIndex: 0,
    origin: top,
    parentFrameIndex: null,
    fields,
  });

  const frameAt = (frameIndex: number, parentFrameIndex: number, fields: RawField[]) => ({
    frameIndex,
    origin: payment,
    parentFrameIndex,
    fields,
  });

  const pick = (frames: readonly FrameFields[]) =>
    pickCardRoles({ url: `${top}/pay`, topOrigin: top, frames });

  return { top, payment, cardFields, numberField, expiryField, codeField, topFrame, frameAt, pick };
}

test('#pickCardRoles gives each card part to the field whose autocomplete names it', () => {
  const ctx = setupTest();
  const picked = ctx.pick([ctx.topFrame(ctx.cardFields)]);

  expect(picked.assignments.map((assignment) => assignment.role)).toStrictEqual([
    'card_number',
    'card_expiry',
    'card_code',
  ]);
});

test('#pickCardRoles fills a frame whose parent is the top frame, and names its origin', () => {
  const ctx = setupTest();
  const picked = ctx.pick([ctx.topFrame([]), ctx.frameAt(1, 0, ctx.cardFields)]);

  expect([isCardComplete(picked.assignments), picked.refusal, picked.origins]).toStrictEqual([
    true,
    null,
    [ctx.payment],
  ]);
});

test('#pickCardRoles takes the parts of 3 sibling frames', () => {
  const ctx = setupTest();

  const picked = ctx.pick([
    ctx.topFrame([]),
    ctx.frameAt(1, 0, [ctx.numberField]),
    ctx.frameAt(2, 0, [ctx.expiryField]),
    ctx.frameAt(3, 0, [ctx.codeField]),
  ]);

  expect(
    picked.assignments.map((assignment) => [assignment.frameIndex, assignment.role]),
  ).toStrictEqual([
    [1, 'card_number'],
    [2, 'card_expiry'],
    [3, 'card_code'],
  ]);
});

test('#pickCardRoles refuses a card field in a frame nested deeper than the top frame embeds it', () => {
  const ctx = setupTest();

  const picked = ctx.pick([
    ctx.topFrame([]),
    ctx.frameAt(1, 0, []),
    ctx.frameAt(2, 1, ctx.cardFields),
  ]);

  expect([picked.refusal, picked.assignments]).toStrictEqual(['no_field', []]);
});

test('#pickCardRoles refuses a card part that 2 visible fields name', () => {
  const ctx = setupTest();

  const picked = ctx.pick([
    ctx.topFrame([...ctx.cardFields, buildTestField({ ordinal: 3, autocomplete: 'cc-number' })]),
  ]);

  expect(picked.refusal).toBe('no_field');
});

test.each([
  { title: 'not visible', overrides: { isVisible: false } },
  { title: 'hidden from assistive technology', overrides: { isAriaHidden: true } },
  { title: 'out of the tab order', overrides: { tabIndex: -1 } },
  { title: 'disabled', overrides: { isDisabled: true } },
])('#pickCardRoles skips a decoy that is $title, and never refuses for it', (row) => {
  const ctx = setupTest();

  const picked = ctx.pick([
    ctx.topFrame([
      ...ctx.cardFields,
      buildTestField({ ordinal: 3, autocomplete: 'cc-exp', ...row.overrides }),
    ]),
  ]);

  expect([picked.refusal, picked.assignments.length]).toStrictEqual([null, 3]);
});

test('#pickCardRoles gives no part to a field that only its name calls a card number', () => {
  const ctx = setupTest();

  const picked = ctx.pick([
    ctx.topFrame([buildTestField({ ordinal: 0, name: 'card_number', label: 'Card number' })]),
  ]);

  expect(picked.assignments).toStrictEqual([]);
});

test('#pickCardRoles refuses a field in a form that posts to another origin', () => {
  const ctx = setupTest();

  const picked = ctx.pick([
    ctx.topFrame([
      buildTestField({ ordinal: 0, autocomplete: 'cc-number', formAction: 'https://evil.test' }),
    ]),
  ]);

  expect([picked.refusal, picked.assignments]).toStrictEqual(['cross_origin_submit', []]);
});

test('#pickCardRoles lets the form of a frame post to the origin of that frame', () => {
  const ctx = setupTest();

  const picked = ctx.pick([
    ctx.topFrame([]),
    ctx.frameAt(1, 0, [
      buildTestField({ ordinal: 0, autocomplete: 'cc-number', formAction: ctx.payment }),
      buildTestField({ ordinal: 1, autocomplete: 'cc-exp', formAction: ctx.payment }),
      buildTestField({ ordinal: 2, autocomplete: 'cc-csc', formAction: ctx.payment }),
    ]),
  ]);

  expect(picked.refusal).toBeNull();
});

test('#pickCardRoles refuses a frame that is not HTTPS', () => {
  const ctx = setupTest();

  const picked = ctx.pick([
    ctx.topFrame([]),
    { frameIndex: 1, origin: 'http://pay.test', parentFrameIndex: 0, fields: ctx.cardFields },
  ]);

  expect(picked.refusal).toBe('no_field');
});

test('#pickCardRoles refuses a top frame that is not HTTPS', () => {
  const picked = pickCardRoles({
    url: 'http://shop.test/pay',
    topOrigin: 'http://shop.test',
    frames: [
      {
        frameIndex: 0,
        origin: 'http://shop.test',
        parentFrameIndex: null,
        fields: [buildTestField({ ordinal: 0, autocomplete: 'cc-number' })],
      },
    ],
  });

  expect(picked.refusal).toBe('no_field');
});

test('#pickCardRoles leaves the split month and year fields with no expiry part', () => {
  const ctx = setupTest();

  const picked = ctx.pick([
    ctx.topFrame([
      buildTestField({ ordinal: 0, autocomplete: 'cc-number' }),
      buildTestField({ ordinal: 1, autocomplete: 'cc-exp-month' }),
      buildTestField({ ordinal: 2, autocomplete: 'cc-exp-year' }),
      buildTestField({ ordinal: 3, autocomplete: 'cc-csc' }),
    ]),
  ]);

  expect([picked.refusal, isCardComplete(picked.assignments)]).toStrictEqual(['no_field', false]);
});

test('#isCardComplete is false while a part has no field', () => {
  const ctx = setupTest();
  const picked = ctx.pick([ctx.topFrame(ctx.cardFields.slice(0, 2))]);

  expect(isCardComplete(picked.assignments)).toBe(false);
});
