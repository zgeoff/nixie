import { expect, test } from 'bun:test';
import { buildTestField, pickTestRoles } from '../test-utils/pick-test-roles';
import { pickFieldRoles } from './pick-field-roles';

function setupTest() {
  return { field: buildTestField, pick: pickTestRoles };
}

test.each([
  { title: 'a password input', overrides: { type: 'password' }, role: 'password' },
  { title: 'an email input', overrides: { type: 'email' }, role: 'email' },
  { title: 'a text input named user', overrides: { name: 'user' }, role: 'username' },
  { title: 'a text input labelled by email', overrides: { label: 'Your e-mail' }, role: 'email' },
])('it gives $title the role $role', (row) => {
  const ctx = setupTest();

  expect(ctx.pick([ctx.field(row.overrides)])).toStrictEqual([row.role]);
});

test.each([
  { title: 'a hidden input', overrides: { type: 'hidden' } },
  { title: 'an invisible password', overrides: { type: 'password', isVisible: false } },
  { title: 'a disabled password', overrides: { type: 'password', isDisabled: true } },
  {
    title: 'a form that posts to another origin',
    overrides: { type: 'password', formAction: 'https://evil.test' },
  },
  {
    title: 'a password in another form than the submit',
    overrides: { type: 'password', formKey: 3 },
  },
  { title: 'an unmarked text input', overrides: { name: 'q' } },
])('it gives $title no role', (row) => {
  const ctx = setupTest();

  expect(ctx.pick([ctx.field(row.overrides)])).toStrictEqual([]);
});

test('it gives no role to a password in a frame of another origin', () => {
  const ctx = setupTest();

  expect(ctx.pick([ctx.field({ type: 'password' })], 'https://ads.test')).toStrictEqual([]);
});

test('it gives a role to the first field only when two fields compete for it', () => {
  const ctx = setupTest();

  const roles = ctx.pick([
    ctx.field({ type: 'password', ordinal: 0 }),
    ctx.field({ type: 'password', ordinal: 1, element: 'E2' }),
  ]);

  expect(roles).toStrictEqual(['password']);
});

test.each([
  {
    title: 'a password in a frame of another origin',
    frameOrigin: 'https://ads.test',
    overrides: {},
    isBlocked: true,
  },
  {
    title: 'a password whose form posts to another origin',
    frameOrigin: 'https://site.test',
    overrides: { formAction: 'https://evil.test' },
    isBlocked: true,
  },
  {
    title: 'a password that is not visible',
    frameOrigin: 'https://site.test',
    overrides: { isVisible: false },
    isBlocked: false,
  },
])('it reports $title as blocked: $isBlocked', (row) => {
  const picked = pickFieldRoles({
    url: 'https://site.test/login',
    topOrigin: 'https://site.test',
    frames: [
      {
        frameIndex: 0,
        origin: row.frameOrigin,
        fields: [buildTestField({ type: 'password', ...row.overrides })],
      },
    ],
    roles: ['password'],
    submit: { formKey: 0 },
  });

  expect(picked.isBlocked).toBe(row.isBlocked);
});
