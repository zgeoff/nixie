import { expect, test } from 'bun:test';
import { isAnswerCutShort } from './is-answer-cut-short';

test.each([
  {
    name: 'the answer spoken word for word',
    sent: 'You have a dentist at nine.',
    spoken: 'You have a dentist at nine.',
    expected: false,
  },
  {
    name: 'the answer paraphrased to its end',
    sent: 'You have a dentist at nine.',
    spoken: "You've got the dentist at 9.",
    expected: false,
  },
  {
    name: 'the answer paraphrased with its facts in another order and another ending',
    sent: 'You have a dentist at nine and a call at eleven.',
    spoken: "At eleven there's a call, and the dentist is at nine.",
    expected: false,
  },
  {
    name: 'the answer paraphrased with other words',
    sent: 'The meeting starts at noon.',
    spoken: 'The meeting begins at midday.',
    expected: false,
  },
  {
    name: 'the answer shortened to its facts',
    sent: 'You have a dentist at nine.',
    spoken: 'Dentist at nine.',
    expected: false,
  },
  {
    name: 'the answer padded with filler and stopped short, which passes as whole',
    sent: 'You have a dentist at nine.',
    spoken: 'Okay, so, you have a dentist',
    expected: false,
  },
  {
    name: 'the answer shortened past its facts',
    sent: 'You have a dentist appointment at nine tomorrow morning.',
    spoken: 'Dentist tomorrow.',
    expected: true,
  },
  {
    name: 'the answer stopped partway through its only sentence',
    sent: 'You have a dentist at nine.',
    spoken: 'You have a dentist',
    expected: true,
  },
  {
    name: 'only the last sentence of the answer spoken',
    sent: 'You have a dentist at nine. Your sister called about Sunday lunch.',
    spoken: 'Your sister called about Sunday lunch.',
    expected: true,
  },
  {
    name: 'only the last sentence spoken, after a first sentence of short words',
    sent: 'Yes, it is. Your sister called about Sunday lunch.',
    spoken: 'Your sister called about Sunday lunch.',
    expected: true,
  },
  {
    name: 'only a long last sentence spoken, after a short first sentence',
    sent: 'You have a dentist at nine. Your sister called about Sunday lunch and asked whether you could bring the apple crumble and the folding chairs from the shed.',
    spoken:
      'Your sister called about Sunday lunch and asked whether you could bring the apple crumble and the folding chairs from the shed.',
    expected: true,
  },
  {
    name: 'only the first sentence of the answer spoken',
    sent: 'You have a dentist at nine. Your sister called about Sunday lunch.',
    spoken: "You've got the dentist at nine.",
    expected: true,
  },
  {
    name: 'a short answer of filler words spoken in full',
    sent: 'Yes, I can.',
    spoken: 'Yes I can!',
    expected: false,
  },
  {
    name: 'nothing spoken',
    sent: 'Yes, I can.',
    spoken: '',
    expected: true,
  },
])('it estimates whether the speech layer left part of the answer unsaid: $name', (row) => {
  expect(isAnswerCutShort(row.sent, row.spoken)).toBe(row.expected);
});
