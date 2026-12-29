import { expect, test } from 'bun:test';
import { ActionFailureError } from '../../system/act/action-failure-error.ts';
import { NoAnswerError } from '../../system/act/no-answer-error.ts';
import { describePlaceError } from './describe-place-error.ts';

test.each([
  [
    { kind: 'unreadable', place: 'the shed' },
    "nixie can't read “the shed” as a place. Write a site, an email address, a mail domain such as @shop.example, or a phone number with its country, such as +44 7700 900123.",
  ],
  [
    { kind: 'public-suffix', place: '*.co.uk' },
    '“*.co.uk” would cover every site that ends in it. Write one site instead.',
  ],
  [
    { kind: 'yours', place: 'robin@home.example' },
    "“robin@home.example” is one of your own places, so you can't change it here.",
  ],
  [
    { kind: 'blocked', placeID: 'place-1' },
    'This place is blocked. To lift the block, press Mark known beside it in the list.',
  ],
  [{ kind: 'not-blocked' }, "This place isn't blocked any more."],
  [{ kind: 'missing' }, 'This place is no longer on the list.'],
  [
    { kind: 'refused-places', places: [{ kind: 'public-suffix', place: '*.co.uk' }] },
    '“*.co.uk” would cover every site that ends in it. Write one site instead.',
  ],
])('it says why nixie refused with %j', (refusal, expected) => {
  const error = new ActionFailureError('places.mark', {
    kind: 'refused',
    actionID: 'action-1',
    refusal,
  });

  expect(describePlaceError('The place was not added.', error)).toBe(expected);
});

test('it says what did not happen when nixie refused for a reason this page does not know', () => {
  const error = new ActionFailureError('places.mark', {
    kind: 'refused',
    actionID: 'action-1',
    refusal: { kind: 'twice', place: 'seeds.example' },
    sentence: 'seeds.example is in the list twice.',
  });

  expect(describePlaceError('The place was not added.', error)).toBe(
    'The place was not added. seeds.example is in the list twice.',
  );
});

test('it never says that nothing happened when no answer came', () => {
  expect(
    describePlaceError('The place was not added.', new NoAnswerError('places.mark')),
  ).toStartWith('nixie did not answer, and may have done it.');
});
