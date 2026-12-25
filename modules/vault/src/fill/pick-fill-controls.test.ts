import { expect, test } from 'bun:test';
import { buildPageField } from '../test-utils/build-page-field.ts';
import type { FillPurpose } from '../types.ts';
import { pickFillControls } from './pick-fill-controls.ts';

test.each<{
  readonly name: string;
  readonly purpose: FillPurpose;
  readonly roles: readonly string[];
  readonly expected: object;
}>([
  {
    name: 'the username and the password for a sign-in',
    purpose: 'sign-in',
    roles: ['username', 'password'],
    expected: { username: ['E0'], password: ['E1'] },
  },
  {
    name: 'the username alone for a sign-in that asks for it first',
    purpose: 'sign-in',
    roles: ['username'],
    expected: { username: ['E0'] },
  },
  {
    name: 'every field for a new password for a sign-up',
    purpose: 'sign-up',
    roles: ['username', 'new-password', 'new-password'],
    expected: { username: ['E0'], newPassword: ['E1', 'E2'] },
  },
  {
    name: 'a password field that nothing marks for a sign-up',
    purpose: 'sign-up',
    roles: ['username', 'password'],
    expected: { username: ['E0'], newPassword: ['E1'] },
  },
  {
    name: 'the old password and the new one for a change',
    purpose: 'change-password',
    roles: ['password', 'new-password', 'new-password'],
    expected: { password: ['E0'], newPassword: ['E1', 'E2'] },
  },
  {
    name: 'the new password alone for a change on a page that a reset mail opens',
    purpose: 'change-password',
    roles: ['password'],
    expected: { newPassword: ['E0'] },
  },
])('it picks $name', (row) => {
  const picked = pickFillControls(
    { purpose: row.purpose, hasUsername: true },
    {
      origin: 'https://tide.example',
      fields: row.roles.map((role, place) =>
        buildPageField({ control: `E${String(place)}`, role }),
      ),
    },
  );

  expect(picked).toStrictEqual({
    kind: 'picked',
    controls: { username: [], password: [], newPassword: [], ...row.expected },
  });
});

test('it types no username for an entry that has none', () => {
  const picked = pickFillControls(
    { purpose: 'sign-in', hasUsername: false },
    {
      origin: 'https://tide.example',
      fields: [
        buildPageField({ control: 'E1', role: 'username' }),
        buildPageField({ control: 'E2', role: 'password' }),
      ],
    },
  );

  expect(picked).toStrictEqual({
    kind: 'picked',
    controls: { username: [], password: ['E2'], newPassword: [] },
  });
});

test.each<{ readonly purpose: FillPurpose; readonly role: string }>([
  { purpose: 'sign-in', role: 'new-password' },
  { purpose: 'sign-up', role: 'username' },
  { purpose: 'change-password', role: 'username' },
])('it finds no field for a $purpose on a page that has only a $role', (row) => {
  const picked = pickFillControls(
    { purpose: row.purpose, hasUsername: true },
    {
      origin: 'https://tide.example',
      fields: [buildPageField({ control: 'E1', role: row.role })],
    },
  );

  expect(picked).toStrictEqual({ kind: 'no-field' });
});

test('it never types into a change of a password on a page that signs in', () => {
  const picked = pickFillControls(
    { purpose: 'change-password', hasUsername: true },
    {
      origin: 'https://tide.example',
      fields: [
        buildPageField({ control: 'E1', role: 'username' }),
        buildPageField({ control: 'E2', role: 'password' }),
      ],
    },
  );

  expect(picked).toStrictEqual({ kind: 'no-field' });
});

test('it leaves out a field that the page skips', () => {
  const picked = pickFillControls(
    { purpose: 'sign-in', hasUsername: true },
    {
      origin: 'https://tide.example',
      fields: [
        buildPageField({ control: 'E1', role: 'username', skipped: 'hidden' }),
        buildPageField({ control: 'E2', role: 'password' }),
      ],
    },
  );

  expect(picked).toStrictEqual({
    kind: 'picked',
    controls: { username: [], password: ['E2'], newPassword: [] },
  });
});

test('it says so when the form sends to another site', () => {
  const picked = pickFillControls(
    { purpose: 'sign-in', hasUsername: true },
    {
      origin: 'https://tide.example',
      fields: [
        buildPageField({
          control: 'E2',
          role: null,
          postsTo: 'https://reef.example',
          skipped: 'form posts to another origin',
        }),
      ],
    },
  );

  expect(picked).toStrictEqual({ kind: 'posts-elsewhere' });
});
