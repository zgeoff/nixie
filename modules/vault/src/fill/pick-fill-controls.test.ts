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
    { purpose: row.purpose, hasUsername: true, submit: 'E9' },
    {
      origin: 'https://tide.example',
      controls: [{ control: 'E9', depth: 0, form: 0, point: null }],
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
    { purpose: 'sign-in', hasUsername: false, submit: 'E9' },
    {
      origin: 'https://tide.example',
      controls: [{ control: 'E9', depth: 0, form: 0, point: null }],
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

test('it picks fields of the form that the control submits, and of a frame, alone', () => {
  const picked = pickFillControls(
    { purpose: 'sign-in', hasUsername: true, submit: 'E9' },
    {
      origin: 'https://tide.example',
      controls: [
        { control: 'E8', depth: 0, form: 0, point: null },
        { control: 'E9', depth: 0, form: 1, point: null },
      ],
      fields: [
        buildPageField({ control: 'E1', role: 'username', form: 0 }),
        buildPageField({ control: 'E2', role: 'password', form: 0 }),
        buildPageField({ control: 'E3', role: 'password', form: -1 }),
        buildPageField({ control: 'E4', role: 'username', form: 1 }),
        buildPageField({ control: 'E5', role: 'password', form: 0, depth: 1 }),
      ],
    },
  );

  expect(picked).toStrictEqual({
    kind: 'picked',
    controls: { username: ['E4'], password: ['E5'], newPassword: [] },
  });
});

test('it picks no field of the page for a control in a frame', () => {
  const picked = pickFillControls(
    { purpose: 'sign-in', hasUsername: true, submit: 'E9' },
    {
      origin: 'https://tide.example',
      controls: [{ control: 'E9', depth: 1, form: 0, point: null }],
      fields: [
        buildPageField({ control: 'E1', role: 'password', form: 0 }),
        buildPageField({ control: 'E2', role: 'password', form: 0, depth: 1 }),
      ],
    },
  );

  expect(picked).toStrictEqual({
    kind: 'picked',
    controls: { username: [], password: ['E2'], newPassword: [] },
  });
});

test('it picks fields from the selected form when sibling frames share the same address', () => {
  const picked = pickFillControls(
    { purpose: 'sign-in', hasUsername: true, submit: 'E9' },
    {
      origin: 'https://tide.example',
      controls: [
        { control: 'E2', depth: 1, frameIndex: 1, form: 0, point: null },
        { control: 'E3', depth: 1, frameIndex: 2, form: 0, point: null },
        { control: 'E9', depth: 1, frameIndex: 2, form: 0, point: null },
      ],
      fields: [
        buildPageField({ control: 'E2', role: 'password', depth: 1 }),
        buildPageField({ control: 'E3', role: 'password', depth: 1 }),
      ],
    },
  );

  expect(picked).toStrictEqual({
    kind: 'picked',
    controls: { username: [], password: ['E3'], newPassword: [] },
  });
});

test.each<{ readonly purpose: FillPurpose; readonly role: string }>([
  { purpose: 'sign-in', role: 'new-password' },
  { purpose: 'sign-up', role: 'username' },
  { purpose: 'change-password', role: 'username' },
])('it finds no field for a $purpose on a page that has only a $role', (row) => {
  const picked = pickFillControls(
    { purpose: row.purpose, hasUsername: true, submit: 'E9' },
    {
      origin: 'https://tide.example',
      controls: [{ control: 'E9', depth: 0, form: 0, point: null }],
      fields: [buildPageField({ control: 'E1', role: row.role })],
    },
  );

  expect(picked).toStrictEqual({ kind: 'no-field' });
});

test('it never types into a change of a password on a page that signs in', () => {
  const picked = pickFillControls(
    { purpose: 'change-password', hasUsername: true, submit: 'E9' },
    {
      origin: 'https://tide.example',
      controls: [{ control: 'E9', depth: 0, form: 0, point: null }],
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
    { purpose: 'sign-in', hasUsername: true, submit: 'E9' },
    {
      origin: 'https://tide.example',
      controls: [{ control: 'E9', depth: 0, form: 0, point: null }],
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

test('it picks a password field from a form that sends to another site', () => {
  const picked = pickFillControls(
    { purpose: 'sign-in', hasUsername: true, submit: 'E9' },
    {
      origin: 'https://tide.example',
      controls: [{ control: 'E9', depth: 0, form: 0, point: null }],
      fields: [
        buildPageField({
          control: 'E2',
          role: 'password',
          postsTo: 'https://reef.example',
        }),
      ],
    },
  );

  expect(picked).toStrictEqual({
    kind: 'picked',
    controls: { username: [], password: ['E2'], newPassword: [] },
  });
});
