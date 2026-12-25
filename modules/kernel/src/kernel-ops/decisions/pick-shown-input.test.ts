import { expect, test } from 'bun:test';
import { pickShownInput } from './pick-shown-input.ts';
import type { InputFacts } from './pick-shown-input.ts';

function setupTest() {
  // An action the operation could have marked private, of which nothing says that it did or did not.
  const unknown: InputFacts = {
    input: { kind: 'present', value: { title: 'Tulips' } },
    isJudgedPublic: false,
    isSummaryPrivate: null,
    mayBePrivate: true,
    hasPrivateLine: false,
  };

  return { pick: (facts: Partial<InputFacts>) => pickShownInput({ ...unknown, ...facts }) };
}

test('it closes an input while nothing says whether the action is private', () => {
  const ctx = setupTest();

  expect(ctx.pick({})).toStrictEqual({ kind: 'private' });
});

test('it closes the input of an action with a private summary', () => {
  const ctx = setupTest();

  expect(ctx.pick({ isSummaryPrivate: true })).toStrictEqual({ kind: 'private' });
});

test('it opens the input of a done action that its operation judges public', () => {
  const ctx = setupTest();

  expect(ctx.pick({ isJudgedPublic: true })).toStrictEqual({
    kind: 'present',
    value: { title: 'Tulips' },
  });
});

test('it opens the input of an action with a public summary', () => {
  const ctx = setupTest();

  expect(ctx.pick({ isSummaryPrivate: false })).toStrictEqual({
    kind: 'present',
    value: { title: 'Tulips' },
  });
});

test('it opens a waiting input of an operation that marks nothing private', () => {
  const ctx = setupTest();

  expect(ctx.pick({ mayBePrivate: false })).toStrictEqual({
    kind: 'present',
    value: { title: 'Tulips' },
  });
});

test('it closes the input of a public action with a private line', () => {
  const ctx = setupTest();

  expect(
    ctx.pick({ isJudgedPublic: true, isSummaryPrivate: false, hasPrivateLine: true }),
  ).toStrictEqual({ kind: 'private' });
});

test('it says an erased input was forgotten, whether or not it was private', () => {
  const ctx = setupTest();

  expect(ctx.pick({ input: { kind: 'erased' }, isSummaryPrivate: true })).toStrictEqual({
    kind: 'forgotten',
  });
});

test('it says a public input that cannot be read is damaged', () => {
  const ctx = setupTest();

  expect(
    ctx.pick({ input: { kind: 'damaged', detail: 'bad seal' }, mayBePrivate: false }),
  ).toStrictEqual({ kind: 'damaged' });
});
