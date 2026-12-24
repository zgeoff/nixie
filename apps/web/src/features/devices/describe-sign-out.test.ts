import { expect, test } from 'bun:test';
import { describeSignOut, describeSignedOut } from './describe-sign-out.ts';

test.each([
  {
    title: 'nothing when it ends alone',
    plan: { ends: [], mayEnd: [], endsThisOne: 'no' as const },
    sentences: [],
  },
  {
    title: 'each browser that ends too',
    plan: { ends: ['Phone', 'Porch', 'Shed'], mayEnd: [], endsThisOne: 'no' as const },
    sentences: ['This also signs out “Phone”, “Porch” and “Shed”, signed in from it.'],
  },
  {
    title: 'a browser that may end',
    plan: { ends: [], mayEnd: ['Porch'], endsThisOne: 'no' as const },
    sentences: ['It may also sign out “Porch”, because the browser that signed it in is gone.'],
  },
  {
    title: 'the browser in use, when it ends',
    plan: { ends: [], mayEnd: [], endsThisOne: 'yes' as const },
    sentences: [
      'This browser was signed in from it, so it ends too. You then need a code from nixie enrol-code, which you run on the host.',
    ],
  },
  {
    title: 'the browser in use, when it may end',
    plan: { ends: [], mayEnd: ['Porch', 'Shed'], endsThisOne: 'maybe' as const },
    sentences: [
      'It may also sign out “Porch” and “Shed”, because the browser that signed them in is gone.',
      'This browser may end too, because the browser that signed it in is gone. You then need a code from nixie enrol-code, which you run on the host.',
    ],
  },
])('#describeSignOut says $title', (row) => {
  expect(describeSignOut(row.plan)).toStrictEqual(row.sentences);
});

test.each([
  { ended: [], sentence: 'It was signed out already.' },
  { ended: ['Phone', null], sentence: 'Signed out “Phone” and a browser with no name.' },
])('#describeSignedOut says "$sentence"', (row) => {
  expect(describeSignedOut(row.ended)).toBe(row.sentence);
});
