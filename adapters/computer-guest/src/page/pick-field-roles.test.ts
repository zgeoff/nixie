import { expect, test } from 'bun:test';
import { buildTestField } from '../test-utils/build-test-field.ts';
import type { FrameFields, RawField } from './pick-field-roles.ts';
import { pickFieldRoles } from './pick-field-roles.ts';

function setupTest() {
  const shop = 'https://shop.example';
  const pay = 'https://pay.example';

  return {
    pay,
    field: buildTestField,
    cardFields: [
      buildTestField({ autocomplete: 'cc-number' }),
      buildTestField({ autocomplete: 'cc-exp' }),
      buildTestField({ autocomplete: 'cc-csc' }),
    ],

    // the roles of the fields of a page on their own
    pick: (fields: readonly RawField[]) =>
      pickFieldRoles([{ origin: shop, depth: 0, fields }]).map((field) => field.role),

    // the roles of the fields of a frame in that page
    pickFrame: (fields: readonly RawField[], frame: Omit<FrameFields, 'fields'>) =>
      pickFieldRoles([
        { origin: shop, depth: 0, fields: [] },
        { ...frame, fields },
      ]).map((field) => field.role),
  };
}

test.each([
  { title: 'a password input', overrides: { type: 'password' }, role: 'password' },
  {
    title: 'a password whose form posts to another origin',
    overrides: { type: 'password', postsTo: 'https://login.example' },
    role: 'password',
  },
  { title: 'an email input', overrides: { type: 'email' }, role: 'username' },
  { title: 'a text input named user', overrides: { name: 'user' }, role: 'username' },
  {
    title: 'a text input labelled by email',
    overrides: { label: 'Your e-mail' },
    role: 'username',
  },
  {
    title: 'an input for a code',
    overrides: { type: 'number', autocomplete: 'one-time-code' },
    role: 'one-time-code',
  },
] as const)('it gives $title the role $role', (row) => {
  const ctx = setupTest();

  expect(ctx.pick([ctx.field(row.overrides)])).toStrictEqual([row.role]);
});

test.each([
  { title: 'a checkbox', overrides: { type: 'checkbox', name: 'account' } },
  { title: 'an invisible password', overrides: { type: 'password', isVisible: false } },
  { title: 'a disabled password', overrides: { type: 'password', isDisabled: true } },
  { title: 'an unmarked text input', overrides: { name: 'q' } },
])('it gives $title no role', (row) => {
  const ctx = setupTest();

  expect(ctx.pick([ctx.field(row.overrides)])).toStrictEqual([null]);
});

test('it says why a field takes no role, and where it sits', () => {
  const field = buildTestField({
    type: 'password',
    postsTo: 'https://login.example',
    isDisabled: true,
  });

  expect(
    pickFieldRoles([
      {
        origin: 'https://shop.example',
        depth: 0,
        fields: [field, buildTestField({ control: '' })],
      },
    ]),
  ).toStrictEqual([
    {
      control: 'E1',
      role: null,
      origin: 'https://shop.example',
      depth: 0,
      postsTo: 'https://login.example',
      form: 0,
      skipped: 'disabled',
    },
  ]);
});

test.each([
  { title: 'a password', overrides: { type: 'password' } },
  { title: 'a username', overrides: { name: 'user' } },
  { title: 'a new password', overrides: { type: 'password', autocomplete: 'new-password' } },
])('it gives no role to $title in a frame of another origin', (row) => {
  const ctx = setupTest();

  expect(ctx.pickFrame([ctx.field(row.overrides)], { origin: ctx.pay, depth: 1 })).toStrictEqual([
    null,
  ]);
});

test('it gives a role to the first field only when two fields of a form compete for it', () => {
  const ctx = setupTest();

  expect(ctx.pick([ctx.field({ name: 'user' }), ctx.field({ name: 'login' })])).toStrictEqual([
    'username',
    null,
  ]);
});

test('it gives each form of a page its own username and password', () => {
  const ctx = setupTest();

  expect(
    ctx.pick([
      ctx.field({ name: 'user' }),
      ctx.field({ type: 'password' }),
      ctx.field({ name: 'user', form: 1 }),
      ctx.field({ type: 'password', form: 1 }),
      ctx.field({ type: 'password', form: 1 }),
    ]),
  ).toStrictEqual(['username', 'password', 'username', 'new-password', 'new-password']);
});

test('it gives every new-password field the new-password role', () => {
  const ctx = setupTest();
  const field = ctx.field({ type: 'password', autocomplete: 'new-password' });

  expect(ctx.pick([field, { ...field }])).toStrictEqual(['new-password', 'new-password']);
});

test('it gives each password field of a sign-up with no hint the new-password role', () => {
  const ctx = setupTest();

  expect(
    ctx.pick([ctx.field({ type: 'password' }), ctx.field({ type: 'password' })]),
  ).toStrictEqual(['new-password', 'new-password']);
});

test('it tells the current password from the new ones on a change-password page by their marks', () => {
  const ctx = setupTest();

  expect(
    ctx.pick([
      ctx.field({ type: 'password', name: 'new_pw' }),
      ctx.field({ type: 'password', name: 'confirm_pw' }),
      ctx.field({ type: 'password', name: 'old_pw' }),
    ]),
  ).toStrictEqual(['new-password', 'new-password', 'password']);
});

test('it reads the first of 3 unmarked password fields as the current one', () => {
  const ctx = setupTest();

  expect(
    ctx.pick([
      ctx.field({ type: 'password' }),
      ctx.field({ type: 'password' }),
      ctx.field({ type: 'password' }),
    ]),
  ).toStrictEqual(['password', 'new-password', 'new-password']);
});

test('it reads the one unmarked password field of a form with 2 new-password fields as the current one', () => {
  const ctx = setupTest();

  expect(
    ctx.pick([
      ctx.field({ type: 'password', name: 'new_pw' }),
      ctx.field({ type: 'password', name: 'confirm_pw' }),
      ctx.field({ type: 'password' }),
    ]),
  ).toStrictEqual(['new-password', 'new-password', 'password']);
});

test('it gives each card part to the field whose autocomplete names it', () => {
  const ctx = setupTest();

  expect(
    ctx.pick([
      ...ctx.cardFields,
      ctx.field({ autocomplete: 'billing cc-name' }),
      ctx.field({ tag: 'select', type: null, autocomplete: 'cc-exp-month' }),
      ctx.field({ tag: 'select', type: null, autocomplete: 'cc-exp-year' }),
    ]),
  ).toStrictEqual([
    'card-number',
    'card-expiry',
    'card-code',
    'card-name',
    'card-expiry-month',
    'card-expiry-year',
  ]);
});

test('it gives card parts to a frame that the page embeds directly', () => {
  const ctx = setupTest();

  expect(ctx.pickFrame(ctx.cardFields, { origin: ctx.pay, depth: 1 })).toStrictEqual([
    'card-number',
    'card-expiry',
    'card-code',
  ]);
});

test('it gives no card part to a frame nested deeper than the page embeds it', () => {
  const ctx = setupTest();

  expect(ctx.pickFrame(ctx.cardFields, { origin: ctx.pay, depth: 2 })).toStrictEqual([
    null,
    null,
    null,
  ]);
});

test('it gives no card part to a frame that is not HTTPS', () => {
  const ctx = setupTest();

  expect(ctx.pickFrame(ctx.cardFields, { origin: 'http://pay.example', depth: 1 })).toStrictEqual([
    null,
    null,
    null,
  ]);
});

test('it gives no card part to a page that is not HTTPS', () => {
  const roles = pickFieldRoles([
    {
      origin: 'http://shop.example',
      depth: 0,
      fields: [buildTestField({ autocomplete: 'cc-number' })],
    },
  ]).map((field) => field.role);

  expect(roles).toStrictEqual([null]);
});

test('it gives a card part that 2 visible fields name to neither', () => {
  const ctx = setupTest();

  expect(ctx.pick([...ctx.cardFields, ctx.field({ autocomplete: 'cc-number' })])).toStrictEqual([
    null,
    'card-expiry',
    'card-code',
    null,
  ]);
});

test.each([
  { title: 'not visible', overrides: { isVisible: false } },
  { title: 'hidden from assistive technology', overrides: { isAriaHidden: true } },
  { title: 'out of the tab order', overrides: { tabIndex: -1 } },
  { title: 'disabled', overrides: { isDisabled: true } },
])('it skips a decoy of a card field that is $title', (row) => {
  const ctx = setupTest();

  expect(
    ctx.pick([ctx.field({ autocomplete: 'cc-exp', ...row.overrides }), ...ctx.cardFields]),
  ).toStrictEqual([null, 'card-number', 'card-expiry', 'card-code']);
});

test('it gives no part to a field that only its name calls a card number', () => {
  const ctx = setupTest();

  expect(ctx.pick([ctx.field({ name: 'card_number', label: 'Card number' })])).toStrictEqual([
    null,
  ]);
});

test('it identifies a card field whose form posts to another origin', () => {
  const ctx = setupTest();

  expect(
    ctx.pick([ctx.field({ autocomplete: 'cc-number', postsTo: 'https://till.example' })]),
  ).toStrictEqual(['card-number']);
});

test('it lets the form of a card frame post to the origin of that frame', () => {
  const ctx = setupTest();

  expect(
    ctx.pickFrame([ctx.field({ autocomplete: 'cc-number', postsTo: ctx.pay })], {
      origin: ctx.pay,
      depth: 1,
    }),
  ).toStrictEqual(['card-number']);
});
