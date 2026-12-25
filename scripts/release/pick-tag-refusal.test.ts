import { expect, test } from 'bun:test';
import { pickTagRefusal } from './pick-tag-refusal.ts';

test.each([
  ['no tag exists yet', null, null],
  ['the tag already names the same image', 'sha256:aaaa', null],
  [
    'the tag names another image',
    'sha256:dddd',
    "r/nixie:1.2.3 already names sha256:dddd, so it can't name sha256:aaaa",
  ],
])('it decides on the tag when %s', (_name, current, refusal) => {
  const code = { tag: 'r/nixie-code:1.2.3', digest: 'sha256:cccc', current: null };
  const nixie = { tag: 'r/nixie:1.2.3', digest: 'sha256:aaaa', current };

  expect(pickTagRefusal([code, nixie])).toBe(refusal);
});
