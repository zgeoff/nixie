import { expect, test } from 'bun:test';
import { pickTagRules } from './pick-tag-rules.ts';

test('it picks each tag of turbo.json in order, with the tags it may depend on', () => {
  expect(
    pickTagRules({
      boundaries: {
        tags: {
          lib: { dependencies: { allow: ['lib'] } },
          feature: { dependencies: { allow: ['core', 'lib'] } },
        },
      },
    }),
  ).toStrictEqual([
    { tag: 'lib', allow: ['lib'] },
    { tag: 'feature', allow: ['core', 'lib'] },
  ]);
});

test('it picks an empty allow list for a tag with no dependency rule', () => {
  expect(pickTagRules({ boundaries: { tags: { lib: {} } } })).toStrictEqual([
    { tag: 'lib', allow: [] },
  ]);
});

test('it picks no tags from a turbo.json with no boundaries', () => {
  expect(pickTagRules({ tasks: {} })).toStrictEqual([]);
});
